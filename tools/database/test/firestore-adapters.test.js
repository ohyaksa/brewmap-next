import test from "node:test";
import assert from "node:assert/strict";
import {
  createFirestoreIdentityReaders,
  createFirestorePasswordAuditAdapter,
  createFirestoreOwnerRepositoryAdapter
} from "../src/index.js";

function fakeSnapshot(docs = [], data = null) {
  return {
    docs,
    exists: () => data !== null,
    data: () => data
  };
}

test("identity readers require explicit locators and physical mappers", async () => {
  assert.throws(() => createFirestoreIdentityReaders({ db: {}, sdk: {}, locators: {}, mappers: {} }), /Firestore SDK requires/);
  const calls = [];
  const readers = createFirestoreIdentityReaders({
    db: { name: "test-db" },
    sdk: {
      async getDocs(query) { calls.push(["query", query]); return fakeSnapshot([{ id: "x" }]); },
      async getDoc(ref) { calls.push(["doc", ref]); return fakeSnapshot([], { stored: true }); }
    },
    locators: {
      crosswalkByAuthUidQuery: ({ authUid }) => ({ kind: "uid-query", authUid }),
      crosswalkByOwnerUserIdQuery: ({ ownerUserId }) => ({ kind: "owner-query", ownerUserId }),
      userAccountByOwnerUserIdDocument: ({ ownerUserId }) => ({ kind: "account-doc", ownerUserId })
    },
    mappers: {
      crosswalkFromDocument: () => ({ authUid: "uid-a", ownerUserId: "owner-a" }),
      userAccountFromDocument: () => ({ ownerUserId: "owner-a", lifecycleStatus: "ACTIVE" })
    }
  });
  assert.deepEqual(await readers.crosswalkReader.listByAuthUid("uid-a"), [{ authUid: "uid-a", ownerUserId: "owner-a" }]);
  assert.deepEqual(await readers.crosswalkReader.listByOwnerUserId("owner-a"), [{ authUid: "uid-a", ownerUserId: "owner-a" }]);
  assert.deepEqual(await readers.accountReader.getByOwnerUserId("owner-a"), { ownerUserId: "owner-a", lifecycleStatus: "ACTIVE" });
  assert.equal(calls.length, 3);
});

test("identity readers fail closed on malformed mapped records", async () => {
  const readers = createFirestoreIdentityReaders({
    db: {},
    sdk: { async getDocs() { return fakeSnapshot([{}]); }, async getDoc() { return fakeSnapshot([], {}); } },
    locators: {
      crosswalkByAuthUidQuery: () => ({}),
      crosswalkByOwnerUserIdQuery: () => ({}),
      userAccountByOwnerUserIdDocument: () => ({})
    },
    mappers: {
      crosswalkFromDocument: () => ({ authUid: "uid-a", ownerUserId: "" }),
      userAccountFromDocument: () => ({ ownerUserId: "owner-a", lifecycleStatus: "ACTIVE" })
    }
  });
  await assert.rejects(() => readers.crosswalkReader.listByAuthUid("uid-a"), /CROSSWALK_MAPPER_CONTRACT_INVALID/);
});

test("password audit adapter only writes existing Schema v1.1.0 fields and rejects secrets", async () => {
  const writes = [];
  const adapter = createFirestorePasswordAuditAdapter({
    db: {},
    sdk: { async addDoc(collection, record) { writes.push({ collection, record }); return { id: "audit-1" }; } },
    auditEventsCollection: () => ({ name: "existing-audit-events" }),
    mapPasswordChangedAudit: () => ({
      audit_event_id: "audit-1", entity_type: "USER_ACCOUNT", entity_id: "account-1",
      action: "PASSWORD_CHANGED", actor_id: "actor-1", occurred_at: "2026-11-28T00:00:00.000Z"
    })
  });
  await adapter.appendPasswordChanged({ uid: "uid-a" });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].record.action, "PASSWORD_CHANGED");

  const unsafe = createFirestorePasswordAuditAdapter({
    db: {},
    sdk: { async addDoc() { throw new Error("must not write"); } },
    auditEventsCollection: () => ({}),
    mapPasswordChangedAudit: () => ({
      audit_event_id: "x", entity_type: "USER_ACCOUNT", entity_id: "x",
      action: "PASSWORD_CHANGED", actor_id: "x", occurred_at: "2026-11-28T00:00:00Z",
      password: "must-never-persist"
    })
  });
  await assert.rejects(() => unsafe.appendPasswordChanged({ uid: "uid-a" }), /AUDIT_SECRET_FIELD_REJECTED/);
});

test("owner repository adapter refuses guessed physical mapping", async () => {
  assert.throws(() => createFirestoreOwnerRepositoryAdapter({ db: {}, sdk: {}, locators: {} }), /Firestore SDK requires/);
  const adapter = createFirestoreOwnerRepositoryAdapter({
    db: {},
    sdk: {
      async addDoc() { return { id: "id-1" }; },
      async getDoc(ref) { return { exists: () => true, id: ref.id, data: () => ({ owner: "owner-a" }) }; },
      async getDocs() { return { docs: [] }; },
      async runTransaction(_db, callback) {
        return callback({
          async get() { return { exists: () => false, data: () => undefined }; },
          update() {},
          delete() {}
        });
      },
      query: (...args) => args,
      where: (...args) => args
    },
    locators: { collection: () => ({}), document: ({ id }) => ({ id }) },
    ownerField: "approved_owner_field",
    serialize: (value) => value,
    deserialize: (snapshot) => ({ id: snapshot.id, ...snapshot.data() })
  });
  assert.deepEqual(await adapter.listByOwnerUserId("owner-a"), []);
});


test("owner repository mutations require trusted owner and enforce it inside Firestore transactions", async () => {
  const rows = new Map([
    ["owned", { owner_key: "owner-a", value: "before" }],
    ["foreign", { owner_key: "owner-b", value: "secret" }]
  ]);
  const writes = [];
  const sdk = {
    async addDoc() { throw new Error("not used"); },
    async getDoc(ref) {
      const data = rows.get(ref.id);
      return { id: ref.id, exists: () => data !== undefined, data: () => data };
    },
    async getDocs() { return { docs: [] }; },
    query: (...args) => args,
    where: (...args) => args,
    async runTransaction(_db, callback) {
      return callback({
        async get(ref) {
          const data = rows.get(ref.id);
          return { exists: () => data !== undefined, data: () => data };
        },
        update(ref, patch) {
          writes.push(["update", ref.id, patch]);
          rows.set(ref.id, { ...rows.get(ref.id), ...patch });
        },
        delete(ref) {
          writes.push(["delete", ref.id]);
          rows.delete(ref.id);
        }
      });
    }
  };
  const adapter = createFirestoreOwnerRepositoryAdapter({
    db: {},
    sdk,
    locators: { collection: () => ({}), document: ({ id }) => ({ id }) },
    ownerField: "owner_key",
    serialize: (value) => value,
    deserialize: (snapshot) => ({ id: snapshot.id, ownerUserId: snapshot.data().owner_key, value: snapshot.data().value })
  });

  assert.equal(await adapter.updateById("foreign", { value: "hijacked" }, { ownerUserId: "owner-a" }), null);
  assert.equal(rows.get("foreign").value, "secret");
  await assert.rejects(() => adapter.updateById("owned", { value: "x" }), /OWNER_SCOPE_REQUIRED_FOR_UPDATE/);
  await assert.rejects(
    () => adapter.updateById("owned", { owner_key: "owner-b" }, { ownerUserId: "owner-a" }),
    /OWNER_FIELD_PATCH_REJECTED/
  );
  await assert.rejects(
    () => adapter.updateById("owned", { value: "blocked" }, {
      ownerUserId: "owner-a",
      assertMutable: () => { throw new Error("IMMUTABLE_RECORD"); }
    }),
    /IMMUTABLE_RECORD/
  );
  assert.equal(rows.get("owned").value, "before");
  const updated = await adapter.updateById("owned", { value: "after" }, { ownerUserId: "owner-a" });
  assert.equal(updated.value, "after");
  await assert.rejects(
    () => adapter.deleteById("owned", {
      ownerUserId: "owner-a",
      assertDeletable: () => { throw new Error("DELETE_NOT_ALLOWED"); }
    }),
    /DELETE_NOT_ALLOWED/
  );
  assert.equal(rows.has("owned"), true);
  assert.equal(await adapter.deleteById("foreign", { ownerUserId: "owner-a" }), false);
  assert.equal(rows.has("foreign"), true);
  await assert.rejects(() => adapter.deleteById("owned"), /OWNER_SCOPE_REQUIRED_FOR_DELETE/);
  assert.equal(await adapter.deleteById("owned", { ownerUserId: "owner-a" }), true);
  assert.equal(rows.has("owned"), false);
  assert.deepEqual(writes.map((entry) => entry[0]), ["update", "delete"]);
});


test("owner repository create validates canonical owner mapping before any Firestore write", async () => {
  const rows = new Map();
  let addCalls = 0;
  const sdk = {
    async addDoc(_collection, data) {
      addCalls += 1;
      const ref = { id: "created-owner-record" };
      rows.set(ref.id, data);
      return ref;
    },
    async getDoc(ref) {
      const data = rows.get(ref.id);
      return { id: ref.id, exists: () => data !== undefined, data: () => data };
    },
    async getDocs() { return { docs: [] }; },
    query: (...args) => args,
    where: (...args) => args,
    async runTransaction(_db, callback) {
      return callback({ async get() { return { exists: () => false, data: () => undefined }; }, update() {}, delete() {} });
    }
  };
  const locators = { collection: () => ({}), document: ({ id }) => ({ id }) };
  const good = createFirestoreOwnerRepositoryAdapter({
    db: {}, sdk, locators, ownerField: "owner_key",
    serialize: (record) => ({ owner_key: record.ownerUserId, value: record.value }),
    deserialize: (snapshot) => ({ id: snapshot.id, ownerUserId: snapshot.data().owner_key, value: snapshot.data().value })
  });
  const created = await good.create({ ownerUserId: "owner-a", value: "bean" });
  assert.equal(created.ownerUserId, "owner-a");
  assert.equal(addCalls, 1);

  const bad = createFirestoreOwnerRepositoryAdapter({
    db: {}, sdk, locators, ownerField: "owner_key",
    serialize: (record) => ({ owner_key: "owner-b", value: record.value }),
    deserialize: (snapshot) => ({ id: snapshot.id, ownerUserId: snapshot.data().owner_key, value: snapshot.data().value })
  });
  await assert.rejects(
    () => bad.create({ ownerUserId: "owner-a", value: "wrong-owner" }),
    /OWNER_FIELD_SERIALIZATION_MISMATCH/
  );
  await assert.rejects(() => good.create({ value: "missing-owner" }), /OWNER_SCOPE_REQUIRED_FOR_CREATE/);
  assert.equal(addCalls, 1);
});
