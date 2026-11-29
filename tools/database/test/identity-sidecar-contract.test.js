import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const root = resolve(process.cwd(), "..", "..");
const sidecarRoot = resolve(root, ".deps", "identity-sidecar");
const schema = JSON.parse(readFileSync(
  resolve(sidecarRoot, "docs/contracts/platform-support-identity-sidecar-schema-1.0-draft.json"),
  "utf8"
));
const contract = readFileSync(
  resolve(sidecarRoot, "docs/contracts/PLATFORM-SUPPORT-IDENTITY-SIDECAR-SCHEMA-1.0-DRAFT.md"),
  "utf8"
);
const testPlan = readFileSync(
  resolve(sidecarRoot, "docs/testing/PLATFORM-SUPPORT-IDENTITY-SIDECAR-DEMO-EMULATOR-TEST-PLAN-1.0-DRAFT.md"),
  "utf8"
);
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validate = ajv.compile(schema);

const ownerUserId = "usr1_" + "A".repeat(43);
const requestId = "prv_12345678-1234-4abc-8abc-1234567890ab";
const timestamp = "2026-11-29T10:00:00.000Z";
const aliasFixture = "fixture-only@placeholder.invalid";

function record(record_type, record) {
  return { record_type, record };
}

function validUserAccount(overrides = {}) {
  return record("USER_ACCOUNT", {
    owner_user_id: ownerUserId,
    canonical_user_id: "user123",
    internal_alias: aliasFixture,
    account_lifecycle_status: "PENDING_ACTIVATION",
    auth_uid: null,
    actor_id: null,
    active_provisioning_request_id: requestId,
    provisioning_lease_owner_id: null,
    provisioning_lease_expires_at: null,
    provisioning_lease_generation: 0,
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides
  });
}

function validCrosswalk(overrides = {}) {
  return record("IDENTITY_CROSSWALK", {
    auth_uid: "synthetic-verified-uid",
    owner_user_id: ownerUserId,
    provisioning_request_id: requestId,
    created_at: timestamp,
    ...overrides
  });
}

function validProvisioningRequest(overrides = {}) {
  return record("PROVISIONING_REQUEST", {
    request_id: requestId,
    owner_user_id: ownerUserId,
    canonical_user_id: "user123",
    status: "REQUESTED",
    auth_uid: null,
    attempt_count: 0,
    claim_generation: 0,
    last_error_code: null,
    created_at: timestamp,
    updated_at: timestamp,
    completed_at: null,
    ...overrides
  });
}

test("PR #37 JSON Schema validates all three Sidecar record types with approved ID shapes", () => {
  for (const candidate of [
    validUserAccount(),
    validCrosswalk(),
    validProvisioningRequest()
  ]) {
    assert.equal(validate(candidate), true, JSON.stringify(validate.errors));
  }
  assert.equal(ownerUserId.length, 48);
  assert.equal(requestId.length, 40);
});

test("OwnerUserId rejects legacy/random identifiers and malformed HMAC output length", () => {
  for (const invalid of ["owner-1", "usr1_short", "usr1_" + "A".repeat(42), "usr1_" + "A".repeat(44)]) {
    assert.equal(validate(validCrosswalk({ owner_user_id: invalid })), false, invalid);
  }
});

test("Provisioning Request ID accepts UUIDv4 only and rejects other UUID versions/variants", () => {
  const invalidIds = [
    "prv_12345678-1234-1234-8abc-1234567890ab",
    "prv_12345678-1234-4abc-7abc-1234567890ab",
    "prv_12345678-1234-4abc-8abc-1234567890a",
    "prv_not-a-uuid"
  ];
  for (const invalid of invalidIds) {
    assert.equal(validate(validProvisioningRequest({ request_id: invalid })), false, invalid);
  }
});

test("last_error_code is null or a bounded uppercase safe code", () => {
  assert.equal(validate(validProvisioningRequest({ last_error_code: null })), true);
  assert.equal(validate(validProvisioningRequest({ last_error_code: "AUTH_CREATE_FAILED_01" })), true);
  for (const invalid of ["lowercase", "HAS SPACE", "EXTERNAL/ERROR", "A".repeat(65)]) {
    assert.equal(validate(validProvisioningRequest({ last_error_code: invalid })), false, invalid);
  }
});

test("schema rejects undeclared fields and unsupported lifecycle or request states", () => {
  assert.equal(validate(validUserAccount({ new_unapproved_field: "x" })), false);
  assert.equal(validate(validUserAccount({ account_lifecycle_status: "DISABLED" })), false);
  assert.equal(validate(validProvisioningRequest({ status: "UNKNOWN" })), false);
});

test("Sidecar resolver proof semantics remain separate from HostSessionAuthority composite proof", () => {
  assert.match(contract, /identityMappingVerified/);
  assert.match(contract, /must not be copied directly to HostSessionAuthority\.oneToOneVerified/);
  assert.match(contract, /composite trusted Actor result/);
  assert.match(contract, /Alias Domain remains unapproved/);
  assert.match(contract, /FAILED cleanup rule/);
});

test("Demo Emulator test plan distinguishes HMAC, missing alias domain and stale FAILED cleanup", () => {
  assert.match(testPlan, /usr1_/);
  assert.match(testPlan, /unapproved Alias Domain/);
  assert.match(testPlan, /stale worker attempts FAILED cleanup/i);
  assert.match(testPlan, /FAILED attempted while Auth\/Crosswalk side effect remains unresolved/);
});

test("test-only alias fixture is never an approved runtime domain", () => {
  assert.match(contract, /no operating alias domain is selected or approved/i);
  assert.match(contract, /account provisioning is blocked/);
  assert.match(contract, /No domain may be inferred/);
});
