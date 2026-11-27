import test from "node:test";
import assert from "node:assert/strict";
import { resolveOwnerContext, DATA_ERROR_CODES } from "../src/index.js";

function readers({ mappings = [{ authUid: "uid-a", ownerUserId: "owner-a" }], account = { ownerUserId: "owner-a", lifecycleStatus: "ACTIVE" } } = {}) {
  return {
    crosswalkReader: {
      async listByAuthUid(uid) { return mappings.filter((item) => item.authUid === uid); },
      async listByOwnerUserId(owner) { return mappings.filter((item) => item.ownerUserId === owner); }
    },
    accountReader: { async getByOwnerUserId() { return account; } }
  };
}

test("resolves an ACTIVE owner through a unique bidirectional mapping", async () => {
  const context = await resolveOwnerContext({ authUid: "uid-a", ...readers() });
  assert.deepEqual(context, { authUid: "uid-a", ownerUserId: "owner-a", lifecycleStatus: "ACTIVE" });
  assert.equal(Object.isFrozen(context), true);
});

test("rejects missing Auth UID", async () => {
  await assert.rejects(() => resolveOwnerContext(readers()), { code: DATA_ERROR_CODES.AUTH_UID_REQUIRED });
});

test("rejects zero or multiple Crosswalk mappings", async () => {
  await assert.rejects(() => resolveOwnerContext({ authUid: "uid-x", ...readers({ mappings: [] }) }), { code: DATA_ERROR_CODES.IDENTITY_MAPPING_NOT_UNIQUE });
  await assert.rejects(() => resolveOwnerContext({ authUid: "uid-a", ...readers({ mappings: [
    { authUid: "uid-a", ownerUserId: "owner-a" }, { authUid: "uid-a", ownerUserId: "owner-b" }
  ] }) }), { code: DATA_ERROR_CODES.IDENTITY_MAPPING_NOT_UNIQUE });
});

test("rejects inconsistent reverse mapping", async () => {
  const crosswalkReader = {
    async listByAuthUid() { return [{ authUid: "uid-a", ownerUserId: "owner-a" }]; },
    async listByOwnerUserId() { return [{ authUid: "uid-b", ownerUserId: "owner-a" }]; }
  };
  await assert.rejects(() => resolveOwnerContext({ authUid: "uid-a", crosswalkReader, accountReader: readers().accountReader }), { code: DATA_ERROR_CODES.IDENTITY_MAPPING_MISMATCH });
});

test("fails closed for non-ACTIVE or unknown account lifecycle", async () => {
  for (const status of ["PENDING_ACTIVATION", "INACTIVE", "UNKNOWN", undefined]) {
    await assert.rejects(() => resolveOwnerContext({ authUid: "uid-a", ...readers({ account: { ownerUserId: "owner-a", lifecycleStatus: status } }) }), {
      code: status === "UNKNOWN" || status === undefined ? DATA_ERROR_CODES.ACCOUNT_STATE_UNKNOWN : DATA_ERROR_CODES.ACCOUNT_STATE_NOT_ACTIVE
    });
  }
});
