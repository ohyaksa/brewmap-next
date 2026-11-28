import test from "node:test";
import assert from "node:assert/strict";
import { createOpenHostSessionGate } from "../../tools/timer-authority/src/host-session-gate.mjs";
import { createFirestoreRestHostSessionGateTransactionPort } from "../../tools/timer-authority/src/firestore-rest-timer-persistence.mjs";

function toValue(value) {
  if (value === null) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") return { integerValue: String(value) };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(toValue) } };
  return { mapValue: { fields: toFields(value) } };
}
function toFields(value) {
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toValue(item)]));
}
function fromValue(value) {
  if ("nullValue" in value) return null;
  if ("stringValue" in value) return value.stringValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("booleanValue" in value) return value.booleanValue;
  if ("mapValue" in value) return fromFields(value.mapValue.fields || {});
  if ("arrayValue" in value) return (value.arrayValue.values || []).map(fromValue);
  throw new Error("UNSUPPORTED_TEST_VALUE");
}
function fromFields(fields) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, fromValue(value)]));
}

const sessionId = "session-host-1";
const ownerScopeId = "actor-host-1";
const relativeGatePath = "brew_sessions/" + sessionId + "/host_session_gate/current";
const projectId = "demo-brewmap-next";
const databaseId = "(default)";
const documentName = "projects/" + projectId + "/databases/" + databaseId + "/documents/" + relativeGatePath;

function gateFields(logical, revision = 0) {
  return toFields({
    extension_id: "BM-SDB-RAE",
    extension_version: "1.0.0",
    brew_session_id: sessionId,
    owner_actor_id: ownerScopeId,
    gate_revision: revision,
    status: logical.status,
    winner_kind: logical.winnerKind,
    winning_operation_id: logical.winningOperationId,
    request_fingerprint: logical.requestFingerprint,
    committed_at_server_utc_ms: logical.committedAtMs,
    result: logical.result,
  });
}

function createTransaction({ withOpenGate = false } = {}) {
  const documents = new Map();
  const writes = [];
  if (withOpenGate) {
    const logical = createOpenHostSessionGate({ ownerScopeId, sessionId });
    documents.set(relativeGatePath, {
      name: documentName,
      fields: gateFields(logical, 0),
      updateTime: "2026-11-28T12:00:00Z",
    });
  }
  return {
    documents,
    writes,
    async getDocument({ documentPath }) {
      return documents.get(documentPath) || null;
    },
    stageWrite(write) {
      writes.push(write);
    },
  };
}

function createPort() {
  return createFirestoreRestHostSessionGateTransactionPort({
    projectId,
    databaseId,
  });
}

test("Host/BrewSession creation stages OPEN Gate in the caller's exact transaction", () => {
  const tx = createTransaction();
  const port = createPort();
  // Simulate the BrewSession service staging its parent document in this
  // transaction. The Gate helper receives the same transaction object.
  tx.stageWrite({
    update: {
      name: "projects/" + projectId + "/databases/" + databaseId + "/documents/brew_sessions/" + sessionId,
      fields: toFields({ owner_actor_id: ownerScopeId }),
    },
    currentDocument: { exists: false },
  });
  const logical = port.stageOpenGate({ transaction: tx, sessionId, sessionDocumentId: sessionId, ownerScopeId });

  assert.equal(logical.status, "OPEN");
  assert.equal(tx.writes.length, 2);
  assert.equal(tx.writes[1].update.name, documentName);
  assert.equal(tx.writes[1].currentDocument.exists, false);
  assert.equal(fromFields(tx.writes[1].update.fields).status, "OPEN");
  assert.equal(fromFields(tx.writes[1].update.fields).owner_actor_id, ownerScopeId);
});

test("Host Cancel stages CANCEL_COMMITTED Gate mutation in caller's transaction", async () => {
  const tx = createTransaction({ withOpenGate: true });
  const decision = await createPort().stageHostCancel({
    transaction: tx,
    sessionId,
    sessionDocumentId: sessionId,
    ownerScopeId,
    operationId: "host-cancel-1",
    requestFingerprint: "a".repeat(64),
    committedAtMs: 1_800_000_000_000,
    result: { command: "HOST_CANCEL", operationId: "host-cancel-1" },
  });

  assert.equal(decision.allowed, true);
  assert.equal(decision.nextGate.status, "CANCEL_COMMITTED");
  assert.equal(tx.writes.length, 1);
  assert.equal(tx.writes[0].update.name, documentName);
  assert.equal(tx.writes[0].currentDocument.updateTime, "2026-11-28T12:00:00Z");
  const physical = fromFields(tx.writes[0].update.fields);
  assert.equal(physical.status, "CANCEL_COMMITTED");
  assert.equal(physical.winner_kind, "HOST_CANCEL");
  assert.equal(physical.gate_revision, 1);
});

test("Host Cancel cannot overwrite a Timer START winner", async () => {
  const tx = createTransaction({ withOpenGate: true });
  const logical = createOpenHostSessionGate({ ownerScopeId, sessionId });
  const startResult = { command: "START", operationId: "timer-start-1" };
  const start = (await import("../../tools/timer-authority/src/host-session-gate.mjs"))
    .evaluateHostSessionGate({
      gate: logical,
      ownerScopeId,
      sessionId,
      action: "TIMER_START",
      operationId: "timer-start-1",
      requestFingerprint: "b".repeat(64),
      committedAtMs: 1_800_000_000_000,
      result: startResult,
    });
  tx.documents.set(relativeGatePath, {
    name: documentName,
    fields: gateFields(start.nextGate, 1),
    updateTime: "2026-11-28T12:00:01Z",
  });

  await assert.rejects(
    createPort().stageHostCancel({
      transaction: tx,
      sessionId,
      sessionDocumentId: sessionId,
      ownerScopeId,
      operationId: "host-cancel-2",
      requestFingerprint: "c".repeat(64),
      committedAtMs: 1_800_000_000_001,
      result: { command: "HOST_CANCEL", operationId: "host-cancel-2" },
    }),
    (error) => error.code === "TIMER_START_WON",
  );
  assert.equal(tx.writes.length, 0);
});

test("exact Host Cancel replay returns stored Gate result without another write", async () => {
  const tx = createTransaction({ withOpenGate: true });
  const result = { command: "HOST_CANCEL", operationId: "host-cancel-replay" };
  const cancel = (await import("../../tools/timer-authority/src/host-session-gate.mjs"))
    .evaluateHostSessionGate({
      gate: createOpenHostSessionGate({ ownerScopeId, sessionId }),
      ownerScopeId,
      sessionId,
      action: "HOST_CANCEL",
      operationId: "host-cancel-replay",
      requestFingerprint: "d".repeat(64),
      committedAtMs: 1_800_000_000_000,
      result,
    });
  tx.documents.set(relativeGatePath, {
    name: documentName,
    fields: gateFields(cancel.nextGate, 1),
    updateTime: "2026-11-28T12:00:02Z",
  });

  const decision = await createPort().stageHostCancel({
    transaction: tx,
    sessionId,
    sessionDocumentId: sessionId,
    ownerScopeId,
    operationId: "host-cancel-replay",
    requestFingerprint: "d".repeat(64),
    committedAtMs: 1_800_000_000_000,
    result,
  });
  assert.equal(decision.replay, true);
  assert.deepEqual(decision.result, result);
  assert.equal(tx.writes.length, 0);
});

test("missing HostSessionGate fails closed and never creates OPEN during Cancel", async () => {
  const tx = createTransaction();
  await assert.rejects(
    createPort().stageHostCancel({
      transaction: tx,
      sessionId,
      sessionDocumentId: sessionId,
      ownerScopeId,
      operationId: "cancel-without-gate",
      requestFingerprint: "e".repeat(64),
      committedAtMs: 1_800_000_000_000,
      result: { command: "HOST_CANCEL" },
    }),
    (error) => error.code === "HOST_SESSION_GATE_UNAVAILABLE",
  );
  assert.equal(tx.writes.length, 0);
});

test("HostSessionGate transaction helper requires caller-owned transaction", () => {
  const port = createPort();
  assert.throws(
    () => port.stageOpenGate({ sessionId, ownerScopeId }),
    /HOST_SESSION_GATE_TRANSACTION_REQUIRED/,
  );
});
