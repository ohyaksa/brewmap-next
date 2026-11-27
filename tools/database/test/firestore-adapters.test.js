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
      query: (...args) => args,
      where: (...args) => args,
      doc: (...args) => args,
      async updateDoc() {},
      async deleteDoc() {}
    },
    locators: { collection: () => ({}), document: ({ id }) => ({ id }) },
    ownerField: "approved_owner_field",
    serialize: (value) => value,
    deserialize: (snapshot) => ({ id: snapshot.id, ...snapshot.data() })
  });
  assert.deepEqual(await adapter.listByOwnerUserId("owner-a"), []);
});
