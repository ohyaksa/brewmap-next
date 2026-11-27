import test from "node:test";
import assert from "node:assert/strict";
import { createSchemaValidator } from "../src/index.js";

const schema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  required: ["schema_version", "created_at"],
  properties: {
    schema_version: { const: "1.1.0" },
    created_at: { type: "string", format: "date-time" }
  },
  additionalProperties: false
};

test("Draft 2020-12 validator accepts matching documents", () => {
  const validate = createSchemaValidator(schema);
  assert.equal(validate({ schema_version: "1.1.0", created_at: "2026-11-28T00:00:00Z" }).valid, true);
});

test("Draft 2020-12 validator reports required, const and additional property errors", () => {
  const validate = createSchemaValidator(schema);
  const result = validate({ schema_version: "2.0.0", extra: true });
  assert.equal(result.valid, false);
  assert.equal(result.errors.some((error) => error.keyword === "required"), true);
  assert.equal(result.errors.some((error) => error.keyword === "const"), true);
  assert.equal(result.errors.some((error) => error.keyword === "additionalProperties"), true);
});
