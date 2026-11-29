import test from "node:test";
import assert from "node:assert/strict";
import {
  createFirestoreRestTransactionClient,
  encodeFirestoreOperationKey,
  encodeFirestoreSequenceKey,
} from "../../tools/database/src/firestore-rest-transaction-client.mjs";

function response(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() { return payload === null ? "" : JSON.stringify(payload); },
  };
}

function makeClient(fetchImpl, options = {}) {
  return createFirestoreRestTransactionClient({
    projectId: "demo-brewmap-next",
    databaseId: "(default)",
    getAccessToken: async () => "test-oauth-token",
    fetchImpl,
    apiRoot: "https://firestore.test/v1",
    ...options,
  });
}

test("Firestore REST transaction stages writes and commits them atomically", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith(":beginTransaction")) return response(200, { transaction: "txn-1" });
    if (url.endsWith(":commit")) return response(200, { commitTime: "2026-11-28T00:00:00Z" });
    if (url.endsWith(":rollback")) return response(200, {});
    throw new Error("UNEXPECTED_URL:" + url);
  };
  const client = makeClient(fetchImpl);

  const result = await client.runTransaction(async (tx) => {
    tx.stageWrite({
      update: { name: "projects/demo-brewmap-next/databases/(default)/documents/brew_sessions/s1/timer_lifecycle/current" },
      updateMask: { fieldPaths: ["last_sequence"] },
    });
    return "committed";
  });

  assert.equal(result.result, "committed");
  assert.equal(result.attempts, 1);
  assert.equal(calls.length, 2);
  assert.ok(calls[0].url.endsWith(":beginTransaction"));
  assert.ok(calls[1].url.endsWith(":commit"));
  assert.equal(JSON.parse(calls[1].init.body).transaction, "txn-1");
  assert.equal(JSON.parse(calls[1].init.body).writes.length, 1);
  assert.equal(calls[1].init.headers.authorization, "Bearer test-oauth-token");
});

test("document and collection reads use the same transaction ID", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith(":beginTransaction")) return response(200, { transaction: "txn/read" });
    if (url.endsWith(":batchGet")) {
      const body = JSON.parse(init.body);
      assert.equal(body.transaction, "txn/read");
      assert.deepEqual(body.documents, [
        "projects/demo-brewmap-next/databases/(default)/documents/brew_sessions/s 1",
      ]);
      return response(200, [{ found: { name: "session-doc", fields: {} } }]);
    }
    if (url.endsWith(":runQuery")) return response(200, [{ document: { name: "event-1" } }, { readTime: "2026-11-28T00:00:00Z" }]);
    if (url.endsWith(":rollback")) return response(200, {});
    throw new Error("UNEXPECTED_URL:" + url);
  };
  const client = makeClient(fetchImpl);

  const result = await client.runTransaction(async (tx) => {
    const session = await tx.getDocument({ documentPath: "brew_sessions/s 1" });
    const events = await tx.runQuery({
      parentDocumentPath: "brew_sessions/s 1",
      collectionId: "timer_lifecycle_events",
      structuredQuery: { from: [{ collectionId: "timer_lifecycle_events" }] },
    });
    return { session, events };
  });

  assert.equal(result.result.session.name, "session-doc");
  assert.deepEqual(result.result.events, [{ name: "event-1" }]);
  assert.ok(calls[1].url.endsWith(":batchGet"));
  assert.equal(JSON.parse(calls[1].init.body).transaction, "txn/read");
  assert.ok(calls[2].url.includes("/documents/brew_sessions/s%201:runQuery"));
  assert.equal(JSON.parse(calls[2].init.body).transaction, "txn/read");
  assert.ok(calls[3].url.endsWith(":rollback"));
});

test("transaction rejects reads after a staged write", async () => {
  const fetchImpl = async (url) => {
    if (url.endsWith(":beginTransaction")) return response(200, { transaction: "txn-1" });
    if (url.endsWith(":rollback")) return response(200, {});
    throw new Error("UNEXPECTED_URL:" + url);
  };
  const client = makeClient(fetchImpl);

  await assert.rejects(
    client.runTransaction(async (tx) => {
      tx.stageWrite({ delete: { name: "projects/p/databases/(default)/documents/a/b" } });
      await tx.getDocument({ documentPath: "a/b" });
    }),
    /FIRESTORE_TRANSACTION_READ_AFTER_WRITE/,
  );
});

test("ABORTED commit restarts from a new transaction and reruns work", async () => {
  const calls = [];
  let commits = 0;
  let workRuns = 0;
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith(":beginTransaction")) return response(200, { transaction: "txn-" + (calls.filter((x) => x.url.endsWith(":beginTransaction")).length) });
    if (url.endsWith(":commit")) {
      commits += 1;
      if (commits === 1) return response(409, { error: { status: "ABORTED", message: "conflict" } });
      return response(200, { commitTime: "2026-11-28T00:00:01Z" });
    }
    if (url.endsWith(":rollback")) return response(200, {});
    throw new Error("UNEXPECTED_URL:" + url);
  };
  const client = makeClient(fetchImpl);

  const result = await client.runTransaction(async (tx) => {
    workRuns += 1;
    tx.stageWrite({ update: { name: "projects/p/databases/(default)/documents/a/b" } });
    return tx.transactionId;
  });

  assert.equal(workRuns, 2);
  assert.equal(commits, 2);
  assert.equal(result.result, "txn-2");
  assert.equal(result.attempts, 2);
});

test("Firestore quota exhaustion becomes a fail-closed typed error", async () => {
  const fetchImpl = async (url) => {
    if (url.endsWith(":beginTransaction")) {
      return response(200, { transaction: "txn-1" });
    }
    if (url.endsWith(":commit")) {
      return response(429, { error: { status: "RESOURCE_EXHAUSTED", message: "quota" } });
    }
    if (url.endsWith(":rollback")) return response(200, {});
    throw new Error("UNEXPECTED_URL:" + url);
  };
  const client = makeClient(fetchImpl);

  await assert.rejects(
    client.runTransaction(async (tx) => {
      tx.stageWrite({ delete: { name: "projects/p/databases/(default)/documents/a/b" } });
      return true;
    }),
    (error) => error.code === "FIRESTORE_FREE_QUOTA_EXCEEDED" && error.status === "RESOURCE_EXHAUSTED",
  );
});

test("no-write replay rolls back the read transaction without an empty commit", async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    if (url.endsWith(":beginTransaction")) return response(200, { transaction: "txn-1" });
    if (url.endsWith(":rollback")) return response(200, {});
    throw new Error("UNEXPECTED_URL:" + url);
  };
  const client = makeClient(fetchImpl);
  const result = await client.runTransaction(async () => ({ replay: true }));

  assert.deepEqual(result.result, { replay: true });
  assert.ok(urls.some((url) => url.endsWith(":rollback")));
  assert.equal(urls.some((url) => url.endsWith(":commit")), false);
});

test("Timer Firestore keys are stable and bounded", () => {
  assert.equal(encodeFirestoreSequenceKey(1), "s0000000000000001");
  assert.equal(encodeFirestoreSequenceKey(Number.MAX_SAFE_INTEGER), "s9007199254740991");
  assert.throws(() => encodeFirestoreSequenceKey(0), /TIMER_SEQUENCE_INVALID/);
  assert.equal(encodeFirestoreOperationKey("op/01"), "op1_b3AvMDE");
  assert.throws(() => encodeFirestoreOperationKey(""), /TIMER_OPERATION_ID_REQUIRED/);
});


test("409 ABORTED exhaustion stops at the default bounded retry count with no successful commit", async () => {
  const calls = [];
  let beginCount = 0;
  let commitCount = 0;
  let rollbackCount = 0;
  let workCount = 0;
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith(":beginTransaction")) {
      beginCount += 1;
      return response(200, { transaction: "bounded-" + beginCount });
    }
    if (url.endsWith(":commit")) {
      commitCount += 1;
      return response(409, {
        error: { status: "ABORTED", message: "Transaction lock timeout." }
      });
    }
    if (url.endsWith(":rollback")) {
      rollbackCount += 1;
      return response(200, {});
    }
    throw new Error("UNEXPECTED_URL:" + url);
  };
  const client = makeClient(fetchImpl);

  await assert.rejects(
    client.runTransaction(async tx => {
      workCount += 1;
      tx.stageWrite({
        update: {
          name: "projects/demo-brewmap-next/databases/(default)/documents/brew_sessions/bounded-retry-session"
        }
      });
      return tx.transactionId;
    }),
    error => error.code === "FIRESTORE_TRANSACTION_ABORTED" &&
      error.status === "ABORTED" &&
      error.httpStatus === 409 &&
      /Transaction lock timeout/.test(error.message)
  );

  assert.equal(beginCount, 3, "default retry budget must open exactly three transactions");
  assert.equal(workCount, 3, "transaction callback must not exceed the bounded retry budget");
  assert.equal(commitCount, 3, "all three commit attempts must be bounded");
  assert.equal(rollbackCount, 3, "each failed attempt must be rolled back");
  assert.equal(
    calls.filter(call => call.url.endsWith(":commit")).every(call =>
      call.init.method === "POST" && JSON.parse(call.init.body).writes.length === 1
    ),
    true
  );

  await assert.rejects(
    client.runTransaction(async () => "must-not-run", { attempts: 6 }),
    /FIRESTORE_TRANSACTION_ATTEMPTS_INVALID/
  );
  assert.equal(beginCount, 3, "invalid retry limit must fail before opening another transaction");
});
