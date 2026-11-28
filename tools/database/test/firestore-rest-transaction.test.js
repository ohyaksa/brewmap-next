import test from "node:test";
import assert from "node:assert/strict";
import { createFirestoreRestTransactionClient } from "../src/firestore-rest-transaction.js";

function response(status, payload) {
  return new Response(payload === null ? "" : JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("REST transaction reads before writes and commits all staged writes once", async () => {
  const calls = [];
  const client = createFirestoreRestTransactionClient({
    projectId: "demo-brewmap-next",
    getAccessToken: async () => "test-access-token",
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (url.endsWith(":beginTransaction")) return response(200, { transaction: "tx-1" });
      if (url.includes("/documents/brew_sessions/session-a?")) return response(200, { name: "session-a" });
      if (url.endsWith(":commit")) return response(200, { commitTime: "2026-11-28T10:00:00Z" });
      if (url.endsWith(":rollback")) return response(200, {});
      throw new Error("Unexpected request: " + url);
    },
  });

  const outcome = await client.runReadWriteTransaction(async (tx) => {
    const session = await tx.getDocument("brew_sessions/session-a");
    assert.equal(session.name, "session-a");
    tx.create("brew_sessions/session-a/timer_lifecycle/current", {
      status: { stringValue: "RUNNING" },
    });
    assert.equal(tx.stagedWriteCount, 1);
    return "staged";
  });

  assert.equal(outcome.result, "staged");
  assert.equal(outcome.commitTime, "2026-11-28T10:00:00Z");
  assert.equal(calls.filter((call) => call.url.endsWith(":commit")).length, 1);
  const commit = calls.find((call) => call.url.endsWith(":commit"));
  const body = JSON.parse(commit.init.body);
  assert.equal(body.transaction, "tx-1");
  assert.equal(body.writes.length, 1);
  assert.deepEqual(body.writes[0].currentDocument, { exists: false });
});

test("REST transaction rejects reads after first staged write", async () => {
  const client = createFirestoreRestTransactionClient({
    projectId: "demo-brewmap-next",
    getAccessToken: async () => "token",
    fetchImpl: async (url) => {
      if (url.endsWith(":beginTransaction")) return response(200, { transaction: "tx-2" });
      if (url.endsWith(":rollback")) return response(200, {});
      throw new Error("Unexpected request: " + url);
    },
  });
  await assert.rejects(() => client.runReadWriteTransaction(async (tx) => {
    tx.create("brew_sessions/s1/timer_operations/op1", { operation_id: { stringValue: "op1" } });
    await tx.getDocument("brew_sessions/s1");
  }), /FIRESTORE_TRANSACTION_READ_AFTER_WRITE/);
});

test("ABORTED retries the whole transaction with a fresh transaction id", async () => {
  let begins = 0;
  let commits = 0;
  const client = createFirestoreRestTransactionClient({
    projectId: "demo-brewmap-next",
    getAccessToken: async () => "token",
    fetchImpl: async (url, init) => {
      if (url.endsWith(":beginTransaction")) {
        begins += 1;
        return response(200, { transaction: "tx-" + begins });
      }
      if (url.includes("/documents/brew_sessions/s1?")) return response(200, { name: "session" });
      if (url.endsWith(":commit")) {
        commits += 1;
        if (commits === 1) return response(409, { error: { status: "ABORTED", message: "retry" } });
        return response(200, { commitTime: "2026-11-28T10:00:01Z" });
      }
      if (url.endsWith(":rollback")) return response(200, {});
      throw new Error("Unexpected request: " + url);
    },
  });

  let callbackRuns = 0;
  const result = await client.runReadWriteTransaction(async (tx) => {
    callbackRuns += 1;
    await tx.getDocument("brew_sessions/s1");
    tx.create("brew_sessions/s1/timer_operations/op1", {
      operation_id: { stringValue: "op1" },
    });
    return callbackRuns;
  });
  assert.equal(callbackRuns, 2);
  assert.equal(begins, 2);
  assert.equal(result.result, 2);
});

test("transaction rejects invalid project configuration and path traversal", async () => {
  assert.throws(() => createFirestoreRestTransactionClient({
    projectId: "",
    getAccessToken: async () => "token",
  }), /projectId/);

  const client = createFirestoreRestTransactionClient({
    projectId: "demo-brewmap-next",
    getAccessToken: async () => "token",
    fetchImpl: async (url) => url.endsWith(":beginTransaction")
      ? response(200, { transaction: "tx-4" })
      : response(200, {}),
  });
  await assert.rejects(() => client.runReadWriteTransaction((tx) => {
    tx.create("brew_sessions/../timer_operations/op", {});
  }), /one Firestore path segment/);
});
