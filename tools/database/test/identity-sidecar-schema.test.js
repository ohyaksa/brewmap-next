import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import test from "node:test";

const schemaPath = new URL("../../../docs/contracts/platform-support-identity-sidecar-schema-1.0-draft.json", import.meta.url);
const schema = JSON.parse(await readFile(fileURLToPath(schemaPath), "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);

test("Sidecar JSON Schema is valid Draft 2020-12 and compiles", () => {
  assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.equal(ajv.validateSchema(schema), true, JSON.stringify(ajv.errors));
  assert.doesNotThrow(() => ajv.compile(schema));
});

const ownerUserId = "usr1_" + "A".repeat(42) + "A";
const requestId = "prv_00000000-0000-4000-8000-000000000001";
const timestamp = "2026-11-30T00:00:00Z";
const validRecords = [
  { record_type: "USER_ACCOUNT", record: {
    owner_user_id: ownerUserId, canonical_user_id: "user123",
    internal_alias: "user123@example.invalid", account_lifecycle_status: "PENDING_ACTIVATION",
    auth_uid: null, actor_id: null, active_provisioning_request_id: requestId,
    provisioning_lease_owner_id: null, provisioning_lease_expires_at: null,
    provisioning_lease_generation: 0, created_at: timestamp, updated_at: timestamp
  } },
  { record_type: "IDENTITY_CROSSWALK", record: {
    auth_uid: "firebase-uid-001", owner_user_id: ownerUserId,
    provisioning_request_id: requestId, created_at: timestamp
  } },
  { record_type: "PROVISIONING_REQUEST", record: {
    request_id: requestId, owner_user_id: ownerUserId, canonical_user_id: "user123",
    status: "REQUESTED", auth_uid: null, attempt_count: 0, claim_generation: 0,
    last_error_code: null, created_at: timestamp, updated_at: timestamp, completed_at: null
  } }
];

test("USER_ACCOUNT, IDENTITY_CROSSWALK and PROVISIONING_REQUEST valid fixtures pass", () => {
  const validate = ajv.compile(schema);
  for (const record of validRecords) {
    assert.equal(validate(record), true, JSON.stringify(validate.errors));
  }
});

test("Sidecar rejects missing required fields and unexpected properties", () => {
  const validate = ajv.compile(schema);
  const missing = structuredClone(validRecords[1]);
  delete missing.record.created_at;
  assert.equal(validate(missing), false);
  const extra = structuredClone(validRecords[0]);
  extra.record.unapproved_field = "must-not-pass";
  assert.equal(validate(extra), false);
});

test("Sidecar rejects malformed identifiers and unapproved lifecycle/status tokens", () => {
  const validate = ajv.compile(schema);
  const badOwner = structuredClone(validRecords[0]);
  badOwner.record.owner_user_id = "usr1_" + "A".repeat(42) + "B";
  assert.equal(validate(badOwner), false);
  const badUid = structuredClone(validRecords[1]);
  badUid.record.auth_uid = "bad/uid";
  assert.equal(validate(badUid), false);
  const badLifecycle = structuredClone(validRecords[0]);
  badLifecycle.record.account_lifecycle_status = "INACTIVE";
  assert.equal(validate(badLifecycle), false);
  const badRequestStatus = structuredClone(validRecords[2]);
  badRequestStatus.record.status = "UNKNOWN";
  assert.equal(validate(badRequestStatus), false);
});

test("Sidecar enforces the exact UUIDv4 Request ID form", () => {
  const validate = ajv.compile(schema);
  const bad = structuredClone(validRecords[2]);
  bad.record.request_id = "prv_00000000-0000-4000-7000-000000000001";
  assert.equal(validate(bad), false);
});
