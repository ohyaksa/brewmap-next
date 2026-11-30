import test from "node:test";
import assert from "node:assert/strict";
import { createFirestoreIdempotentDocumentWriter } from "../src/index.js";

function fixture() {
  const rows = new Map();
  const sdk = {
    async runTransaction(_db, callback) {
      const writes = [];
      const transaction = {
        async get(ref) {
          const data = rows.get(ref.id);
          return { exists: () => data !== undefined, data: () => data };
        },
        set(ref, data) { writes.push([ref.id, data]); }
      };
      const result = await callback(transaction);
      for (const [id, data] of writes) rows.set(id, data);
      return result;
    },
    async getDoc(ref) {
      const data = rows.get(ref.id);
      return { id: ref.id, exists: () => data !== undefined, data: () => data };
    }
  };
  const writer = createFirestoreIdempotentDocumentWriter({
    db: {},
    sdk,
    document: ({ id }) => ({ id }),
    serialize: (record) => ({ owner_user_id: record.ownerUserId, value: record.value }),
    deserialize: (snapshot) => ({ id: snapshot.id, ...snapshot.data() })
  });
  return { writer, rows };
}

test("idempotent writer creates once and returns the same record for identical retries", async () => {
  const { writer, rows } = fixture();
  const first = await writer.createOnce({
    id: "stable-record-1",
    record: { ownerUserId: "owner-a", value: "bean" }
  });
  const retry = await writer.createOnce({
    id: "stable-record-1",
    record: { value: "bean", ownerUserId: "owner-a" }
  });
  assert.equal(first.status, "CREATED");
  assert.equal(retry.status, "EXISTING");
  assert.equal(rows.size, 1);
  assert.equal(retry.record.id, "stable-record-1");
});

test("idempotent writer rejects reuse of an ID with a different payload", async () => {
  const { writer, rows } = fixture();
  await writer.createOnce({
    id: "stable-record-2",
    record: { ownerUserId: "owner-a", value: "first" }
  });
  await assert.rejects(() => writer.createOnce({
    id: "stable-record-2",
    record: { ownerUserId: "owner-a", value: "different" }
  }), /IDEMPOTENCY_CONFLICT/);
  assert.equal(rows.get("stable-record-2").value, "first");
});

test("idempotent writer requires explicit stable identity and valid serialization", async () => {
  const { writer } = fixture();
  await assert.rejects(() => writer.createOnce({ id: "", record: { value: "x" } }), /stable, caller-approved/);
  const invalid = createFirestoreIdempotentDocumentWriter({
    db: {},
    sdk: { runTransaction: async () => "CREATED", getDoc: async () => ({ exists: () => false }) },
    document: () => ({}),
    serialize: () => null,
    deserialize: () => ({})
  });
  await assert.rejects(() => invalid.createOnce({ id: "x", record: { value: "x" } }), /IDEMPOTENCY_SERIALIZER_CONTRACT_INVALID/);
});


test("idempotent writer rejects ambiguous non-JSON serializer values before transaction", async () => {
  let transactionCalls = 0;
  const writer = createFirestoreIdempotentDocumentWriter({
    db: {},
    sdk: {
      async runTransaction() { transactionCalls += 1; throw new Error("transaction must not run"); },
      async getDoc() { throw new Error("getDoc must not run"); }
    },
    document: ({ id }) => ({ id }),
    serialize: (record) => ({ ...record }),
    deserialize: (snapshot) => snapshot.data()
  });
  const invalidPayloads = [
    { optional: undefined },
    { amount: Number.NaN },
    { amount: Number.POSITIVE_INFINITY },
    { createdAt: new Date("2026-11-28T00:00:00.000Z") },
    { nested: () => "not-json" }
  ];
  for (let index = 0; index < invalidPayloads.length; index += 1) {
    await assert.rejects(
      () => writer.createOnce({ id: `invalid-json-payload-${index}`, record: invalidPayloads[index] }),
      /IDEMPOTENCY_SERIALIZER_CONTRACT_INVALID/
    );
  }
  assert.equal(transactionCalls, 0);
});


test("idempotent writer rejects a post-transaction payload mismatch", async () => {
  const writer = createFirestoreIdempotentDocumentWriter({
    db: {},
    sdk: {
      async runTransaction(_db, callback) {
        const transaction = {
          async get() { return { exists: () => false, data: () => undefined }; },
          set() {}
        };
        return callback(transaction);
      },
      async getDoc() {
        return { id: "stable-race", exists: () => true, data: () => ({ owner_user_id: "owner-a", value: "concurrent-overwrite" }) };
      }
    },
    document: ({ id }) => ({ id }),
    serialize: (record) => ({ owner_user_id: record.ownerUserId, value: record.value }),
    deserialize: (snapshot) => ({ id: snapshot.id, ...snapshot.data() })
  });
  await assert.rejects(
    () => writer.createOnce({ id: "stable-race", record: { ownerUserId: "owner-a", value: "original" } }),
    /IDEMPOTENT_WRITE_POSTCONDITION_FAILED/
  );
});


test("idempotent writer rejects lossy arrays and non-enumerable payload properties before transaction", async () => {
  let transactionCalls = 0;
  const writer = createFirestoreIdempotentDocumentWriter({
    db: {},
    sdk: {
      async runTransaction() { transactionCalls += 1; throw new Error("transaction must not run"); },
      async getDoc() { throw new Error("getDoc must not run"); }
    },
    document: ({ id }) => ({ id }),
    serialize: (record) => ({ payload: record.payload }),
    deserialize: (snapshot) => snapshot.data()
  });

  const sparse = [];
  sparse.length = 1;
  const extended = ["value"];
  extended.extra = "must not disappear";
  const symbolArray = ["value"];
  symbolArray[Symbol("extra")] = "must not disappear";
  const accessorArray = [];
  Object.defineProperty(accessorArray, "0", {
    enumerable: true,
    get() { return "dynamic"; }
  });
  accessorArray.length = 1;

  const nonEnumerable = {};
  Object.defineProperty(nonEnumerable, "hidden", {
    enumerable: false,
    value: "must not disappear"
  });

  const invalidPayloads = [sparse, extended, symbolArray, accessorArray, nonEnumerable];
  for (let index = 0; index < invalidPayloads.length; index += 1) {
    await assert.rejects(
      () => writer.createOnce({
        id: `invalid-array-payload-${index}`,
        record: { payload: invalidPayloads[index] }
      }),
      /IDEMPOTENCY_SERIALIZER_CONTRACT_INVALID/
    );
  }
  assert.equal(transactionCalls, 0);
});
