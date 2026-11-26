import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeUserId,
  createVirtualEmailAlias
} from "../src/identity.js";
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
  assert.equal(createVirtualEmailAlias("User123", "auth.brewmap.example"), "user123@auth.brewmap.example");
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
