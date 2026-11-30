import test from "node:test";
import assert from "node:assert/strict";
import { deriveProvisioningAuthUid } from "../src/identity.js";

const REQUEST_A = "prv_11111111-1111-4111-8111-111111111111";
const REQUEST_B = "prv_22222222-2222-4222-8222-222222222222";

test("derives the exact versioned Firebase Auth UID from the canonical Request ID", () => {
  assert.equal(
    deriveProvisioningAuthUid(REQUEST_A),
    "bma1_11111111-1111-4111-8111-111111111111",
  );
});

test("derivation is deterministic and stable across repeated calls", () => {
  const first = deriveProvisioningAuthUid(REQUEST_A);
  for (let index = 0; index < 20; index += 1) {
    assert.equal(deriveProvisioningAuthUid(REQUEST_A), first);
  }
});

test("different Request IDs derive different Auth UIDs", () => {
  assert.notEqual(
    deriveProvisioningAuthUid(REQUEST_A),
    deriveProvisioningAuthUid(REQUEST_B),
  );
});

test("derived Auth UID uses the v1 namespace and Firebase-compatible length", () => {
  const uid = deriveProvisioningAuthUid(REQUEST_A);
  assert.match(uid, /^bma1_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(uid.length, 41);
  assert.ok(uid.length >= 1 && uid.length <= 128);
  assert.equal(uid.includes("/"), false);
});

test("non-canonical, non-v4, malformed and non-string Request IDs are rejected", async t => {
  const invalid = [
    null,
    123,
    "",
    "prv_11111111-1111-1111-8111-111111111111",
    "prv_11111111-1111-4111-7111-111111111111",
    "PRV_11111111-1111-4111-8111-111111111111",
    "prv_11111111-1111-4111-8111-111111111111 ",
    "prv_11111111-1111-4111-8111-111111111111-extra",
    "11111111-1111-4111-8111-111111111111",
  ];
  for (const value of invalid) {
    await t.test(String(value), () => {
      assert.throws(() => deriveProvisioningAuthUid(value), /REQUEST_ID_FORMAT_INVALID/);
    });
  }
});
