import test from "node:test";
import assert from "node:assert/strict";
import { createFirestoreAuthAccountStateAdapter } from "../src/index.js";

function makeReaders({
  byUid = [{ authUid: "auth-1", ownerUserId: "owner-1" }],
  byOwner = [{ authUid: "auth-1", ownerUserId: "owner-1" }],
  account = { ownerUserId: "owner-1", lifecycleStatus: "ACTIVE" },
  failAt = null
} = {}) {
  const calls = [];
  const crosswalkReader = {
    async listByAuthUid(uid) {
      calls.push(["byUid", uid]);
      if (failAt === "byUid") throw new Error("private Firestore failure");
      return byUid;
    },
    async listByOwnerUserId(ownerUserId) {
      calls.push(["byOwner", ownerUserId]);
      if (failAt === "byOwner") throw new Error("private Firestore failure");
      return byOwner;
    }
  };
  const accountReader = {
    async getByOwnerUserId(ownerUserId) {
      calls.push(["account", ownerUserId]);
      if (failAt === "account") throw new Error("private Firestore failure");
      return account;
    }
  };
  return { crosswalkReader, accountReader, calls };
}

test("Auth service accountState adapter verifies both IdentityCrosswalk directions", async () => {
  const readers = makeReaders();
  const adapter = createFirestoreAuthAccountStateAdapter(readers);
  assert.equal(await adapter.getOwnAccountLifecycleStatus({ uid: "auth-1" }), "ACTIVE");
  assert.deepEqual(readers.calls, [
    ["byUid", "auth-1"],
    ["byOwner", "owner-1"],
    ["account", "owner-1"]
  ]);
});

test("PENDING_ACTIVATION is returned unchanged for the Auth service password-change policy", async () => {
  const readers = makeReaders({ account: { ownerUserId: "owner-1", lifecycleStatus: "PENDING_ACTIVATION" } });
  const adapter = createFirestoreAuthAccountStateAdapter(readers);
  assert.equal(await adapter.getOwnAccountLifecycleStatus({ uid: "auth-1" }), "PENDING_ACTIVATION");
});

test("missing UID and missing/duplicate forward mappings fail closed", async t => {
  await t.test("missing UID", async () => {
    const adapter = createFirestoreAuthAccountStateAdapter(makeReaders());
    await assert.rejects(
      () => adapter.getOwnAccountLifecycleStatus({ uid: " " }),
      error => error?.code === "AUTH_UID_REQUIRED"
    );
  });
  for (const [label, byUid] of [
    ["zero", []],
    ["duplicate", [
      { authUid: "auth-1", ownerUserId: "owner-1" },
      { authUid: "auth-1", ownerUserId: "owner-2" }
    ]]
  ]) {
    await t.test(label, async () => {
      const readers = makeReaders({ byUid });
      const adapter = createFirestoreAuthAccountStateAdapter(readers);
      await assert.rejects(
        () => adapter.getOwnAccountLifecycleStatus({ uid: "auth-1" }),
        error => error?.code === "IDENTITY_MAPPING_NOT_UNIQUE"
      );
      assert.equal(readers.calls.some(call => call[0] === "byOwner"), false);
    });
  }
});

test("reverse mapping must be unique and match the original Auth UID", async t => {
  for (const [label, byOwner, expected] of [
    ["zero", [], "IDENTITY_MAPPING_NOT_UNIQUE"],
    ["duplicate", [
      { authUid: "auth-1", ownerUserId: "owner-1" },
      { authUid: "auth-1", ownerUserId: "owner-1" }
    ], "IDENTITY_MAPPING_NOT_UNIQUE"],
    ["different UID", [{ authUid: "auth-2", ownerUserId: "owner-1" }], "IDENTITY_MAPPING_MISMATCH"],
    ["different owner", [{ authUid: "auth-1", ownerUserId: "owner-2" }], "IDENTITY_MAPPING_MISMATCH"]
  ]) {
    await t.test(label, async () => {
      const adapter = createFirestoreAuthAccountStateAdapter(makeReaders({ byOwner }));
      await assert.rejects(
        () => adapter.getOwnAccountLifecycleStatus({ uid: "auth-1" }),
        error => error?.code === expected
      );
    });
  }
});

test("missing, mismatched or unreadable USER_ACCOUNT fails closed", async t => {
  for (const [label, account, expected] of [
    ["missing", null, "ACCOUNT_NOT_FOUND"],
    ["different owner", { ownerUserId: "owner-2", lifecycleStatus: "ACTIVE" }, "IDENTITY_MAPPING_MISMATCH"],
    ["missing status", { ownerUserId: "owner-1", lifecycleStatus: "" }, "ACCOUNT_STATE_UNKNOWN"]
  ]) {
    await t.test(label, async () => {
      const adapter = createFirestoreAuthAccountStateAdapter(makeReaders({ account }));
      await assert.rejects(
        () => adapter.getOwnAccountLifecycleStatus({ uid: "auth-1" }),
        error => error?.code === expected
      );
    });
  }

  for (const stage of ["byUid", "byOwner", "account"]) {
    await t.test(stage + " read failure", async () => {
      const adapter = createFirestoreAuthAccountStateAdapter(makeReaders({ failAt: stage }));
      await assert.rejects(() => adapter.getOwnAccountLifecycleStatus({ uid: "auth-1" }));
    });
  }
});
