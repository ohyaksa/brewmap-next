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


const schemaWithDefinitions = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://example.test/brewmap-schema-v1.1.0.json",
  $defs: {
    EventId: { type: "string", minLength: 1 },
    PourEvent: {
      type: "object",
      required: ["event_id", "sequence", "event_type", "label", "timing", "water", "motion", "agitation", "trigger_condition", "evidence_refs"],
      properties: {
        event_id: { $ref: "#/$defs/EventId" },
        sequence: { type: "integer", minimum: 1 },
        event_type: { type: "string", enum: ["PREPARE", "POUR", "WAIT", "AGITATION", "DRAWDOWN", "PRESS", "RELEASE", "STEEP", "OTHER"] },
        label: { type: "string" },
        timing: { type: "object" },
        water: {
          type: "object",
          required: ["added_g", "cumulative_g"],
          properties: {
            added_g: {
              type: "object",
              required: ["value", "status", "unit", "raw_text"],
              properties: {
                value: { type: ["number", "integer", "string", "object", "null"] },
                status: { type: "string" },
                unit: { type: ["string", "null"] },
                raw_text: { type: ["string", "null"] }
              }
            },
            cumulative_g: {
              type: "object",
              required: ["value", "status", "unit", "raw_text"],
              properties: {
                value: { type: ["number", "integer", "string", "object", "null"] },
                status: { type: "string" },
                unit: { type: ["string", "null"] },
                raw_text: { type: ["string", "null"] }
              }
            }
          },
          additionalProperties: false
        },
        motion: { type: "object", required: ["status"], properties: { status: { type: "string" } }, additionalProperties: true },
        agitation: { type: "object" },
        trigger_condition: { type: "object" },
        evidence_refs: { type: "array", items: { type: "string" } }
      },
      additionalProperties: false
    }
  }
};

function validUnknownMass() {
  const fact = { value: null, status: "unknown", unit: "g", raw_text: null };
  return {
    event_id: "event-1",
    sequence: 1,
    event_type: "POUR",
    label: "Pour",
    timing: {},
    water: { added_g: { ...fact }, cumulative_g: { ...fact } },
    motion: { status: "not_stated" },
    agitation: {},
    trigger_condition: {},
    evidence_refs: []
  };
}

test("named schema definition validator validates a source $defs entry and preserves Unknown facts", async () => {
  const { createSchemaDefinitionValidator } = await import("../src/index.js");
  const validate = createSchemaDefinitionValidator(schemaWithDefinitions, "PourEvent");
  const event = validUnknownMass();
  const result = validate(event);
  assert.equal(result.valid, true);
  assert.equal(event.water.added_g.value, null);
  assert.equal(event.water.added_g.status, "unknown");
  assert.equal(event.water.added_g.unit, "g");
  assert.equal(event.water.added_g.raw_text, null);
});

test("named PourEvent schema definition rejects invalid event structure without partial normalization", async () => {
  const { createSchemaDefinitionValidator } = await import("../src/index.js");
  const validate = createSchemaDefinitionValidator(schemaWithDefinitions, "PourEvent");

  const invalidSequence = { ...validUnknownMass(), sequence: 0 };
  const sequenceResult = validate(invalidSequence);
  assert.equal(sequenceResult.valid, false);
  assert.equal(sequenceResult.errors.some((error) => error.keyword === "minimum"), true);

  const invalidType = { ...validUnknownMass(), event_type: "MANUAL_PRACTICE" };
  assert.equal(validate(invalidType).valid, false);

  const invalidExtra = { ...validUnknownMass(), unapproved_execution_flag: true };
  assert.equal(validate(invalidExtra).valid, false);

  const missingWaterFact = validUnknownMass();
  delete missingWaterFact.water.added_g.raw_text;
  assert.equal(validate(missingWaterFact).valid, false);
  assert.equal(missingWaterFact.water.added_g.value, null);
});

test("named schema definition validator requires an existing definition and schema identifier", async () => {
  const { createSchemaDefinitionValidator } = await import("../src/index.js");
  assert.throws(
    () => createSchemaDefinitionValidator(schemaWithDefinitions, "MissingDefinition"),
    /SCHEMA_DEFINITION_NOT_FOUND/
  );
  assert.throws(
    () => createSchemaDefinitionValidator({ $defs: { PourEvent: { type: "object" } } }, "PourEvent"),
    /JSON Schema \$id is required/
  );
});


test("PourEvent facts keep null Unknown, numeric zero, and absent value distinct", async () => {
  const { createSchemaDefinitionValidator } = await import("../src/index.js");
  const validate = createSchemaDefinitionValidator(schemaWithDefinitions, "PourEvent");

  const unknown = validUnknownMass();
  const unknownResult = validate(unknown);
  assert.equal(unknownResult.valid, true);
  assert.equal(unknown.water.added_g.value, null);
  assert.equal(unknown.water.added_g.status, "unknown");

  const measuredZero = validUnknownMass();
  measuredZero.water.added_g = {
    value: 0,
    status: "source_reported",
    unit: "g",
    raw_text: "0"
  };
  measuredZero.water.cumulative_g = {
    value: 0,
    status: "source_reported",
    unit: "g",
    raw_text: "0"
  };
  const zeroResult = validate(measuredZero);
  assert.equal(zeroResult.valid, true);
  assert.equal(measuredZero.water.added_g.value, 0);
  assert.equal(measuredZero.water.added_g.status, "source_reported");
  assert.equal(measuredZero.water.added_g.raw_text, "0");

  const absentValue = validUnknownMass();
  delete absentValue.water.added_g.value;
  const absentResult = validate(absentValue);
  assert.equal(absentResult.valid, false);
  assert.equal(absentResult.errors.some((error) => error.keyword === "required"), true);
  assert.equal(Object.hasOwn(absentValue.water.added_g, "value"), false);
});
