import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

export function createSchemaValidator(schema, { allErrors = true } = {}) {
  if (!schema || typeof schema !== "object") throw new TypeError("JSON Schema object is required");
  const ajv = new Ajv2020({ allErrors, strict: false, validateFormats: true });
  addFormats(ajv);
  const validate = ajv.compile(schema);
  return (document) => {
    const valid = validate(document);
    return Object.freeze({
      valid,
      errors: valid ? [] : (validate.errors || []).map((error) => Object.freeze({
        instancePath: error.instancePath,
        schemaPath: error.schemaPath,
        keyword: error.keyword,
        message: error.message || "Schema validation failed"
      }))
    });
  };
}

export function validateDatabaseFile({ schemaPath, dataPath }) {
  if (!schemaPath || !dataPath) throw new TypeError("Both schemaPath and dataPath are required");
  const schema = JSON.parse(fs.readFileSync(schemaPath, "utf8"));
  const document = JSON.parse(fs.readFileSync(dataPath, "utf8"));
  const validate = createSchemaValidator(schema);
  const result = validate(document);
  return Object.freeze({
    schemaId: schema.$id || null,
    schemaVersion: schema.properties?.meta?.properties?.schema_version?.const || null,
    ...result
  });
}

function readFlag(args, flag) {
  const index = args.indexOf(flag);
  if (index < 0 || !args[index + 1] || args[index + 1].startsWith("--")) {
    throw new Error(`${flag} <path> is required`);
  }
  return args[index + 1];
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    const result = validateDatabaseFile({
      schemaPath: readFlag(args, "--schema"),
      dataPath: readFlag(args, "--data")
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    process.exitCode = result.valid ? 0 : 1;
  } catch (error) {
    process.stderr.write(`SCHEMA_VALIDATION_ERROR: ${error.message}\n`);
    process.exitCode = 2;
  }
}
