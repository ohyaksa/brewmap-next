import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeUserId,
  createVirtualEmailAlias
} from "../src/identity.js";
import { validateTemporaryPassword, validateUserPassword } from "../src/password-policy.js";
import {
  ProvisioningStatus,
  transitionProvisioningRequest,
  assertCrosswalkPairIsAvailable
} from "../src/provisioning-state.js";

test("normalizes permitted user IDs case-insensitively", () => {
  assert.equal(normalizeUserId("AbC123"), "abc123");
});

test("rejects user IDs outside the approved ASCII alphanumeric rule", () => {
  for (const value of ["abc", "ab cd", "user_name", "사용자123", "abc-123", "a".repeat(25)]) {
    assert.throws(() => normalizeUserId(value));
  }
});

test("requires an explicitly configured, non-placeholder alias domain", () => {
  assert.throws(() => createVirtualEmailAlias("user123", undefined));
  assert.throws(() => createVirtualEmailAlias("user123", "brewmap.invalid"));
  assert.throws(() => createVirtualEmailAlias("User123", "auth.brewmap.example"));
});

test("allows only the declared provisioning state transitions", () => {
  const request = { requestId: "prv_test", status: ProvisioningStatus.REQUESTED };
  assert.equal(
    transitionProvisioningRequest(request, ProvisioningStatus.AUTH_CREATED).status,
    ProvisioningStatus.AUTH_CREATED
  );
  assert.throws(() => transitionProvisioningRequest(request, ProvisioningStatus.COMPLETED));
});

test("prevents UID and owner reassignment in either direction", () => {
  assert.equal(assertCrosswalkPairIsAvailable({}, {}, "uid-1", "owner-1"), true);
  assert.throws(() => assertCrosswalkPairIsAvailable({ "uid-1": "owner-2" }, {}, "uid-1", "owner-1"), /UID_ALREADY_MAPPED/);
  assert.throws(() => assertCrosswalkPairIsAvailable({}, { "owner-1": "uid-2" }, "uid-1", "owner-1"), /OWNER_ALREADY_MAPPED/);
});

test("temporary password accepts exactly 6 characters and rejects 5 or 7", () => {
  assert.equal(validateTemporaryPassword("123456"), true);
  assert.throws(() => validateTemporaryPassword("12345"), /EXACTLY_6/);
  assert.throws(() => validateTemporaryPassword("1234567"), /EXACTLY_6/);
});

test("user password accepts lengths 6 through 12, including numeric-only", () => {
  assert.equal(validateUserPassword("123456"), true);
  assert.equal(validateUserPassword("123456789012"), true);
  assert.equal(validateUserPassword("123456789012".slice(0, 6)), true);
  assert.throws(() => validateUserPassword("12345"), /6_TO_12/);
  assert.throws(() => validateUserPassword("1234567890123"), /6_TO_12/);
});
