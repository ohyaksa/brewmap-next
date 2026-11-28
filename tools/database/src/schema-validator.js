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


/**
 * Compile one named definition from an approved JSON Schema document without
 * copying or modifying that definition. This keeps entity validation anchored
 * to the source schema (for example, BM-SDB v1.1.0 $defs.PourEvent).
 */
export function createSchemaDefinitionValidator(schema, definitionName, { allErrors = true } = {}) {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
    throw new TypeError("JSON Schema object is required");
  }
  if (typeof schema.$id !== "string" || !schema.$id) {
    throw new TypeError("JSON Schema $id is required for definition validation");
  }
  if (!schema.$defs || typeof schema.$defs !== "object" || Array.isArray(schema.$defs)) {
    throw new TypeError("JSON Schema $defs object is required");
  }
  if (typeof definitionName !== "string" || !definitionName.trim()) {
    throw new TypeError("A named JSON Schema definition is required");
  }
  if (!Object.prototype.hasOwnProperty.call(schema.$defs, definitionName)) {
    throw new Error(`SCHEMA_DEFINITION_NOT_FOUND:${definitionName}`);
  }

  const ajv = new Ajv2020({ allErrors, strict: false, validateFormats: true });
  addFormats(ajv);
  ajv.addSchema(schema);
  const pointerToken = definitionName.replace(/~/g, "~0").replace(/\\//g, "~1");
  const validate = ajv.compile({ $ref: `${schema.$id}#/$defs/${pointerToken}` });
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
