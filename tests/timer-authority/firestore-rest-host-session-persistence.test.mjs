import test from "node:test";
import assert from "node:assert/strict";
import { createFirestoreRestHostSessionPersistence } from "../../tools/timer-authority/src/firestore-rest-host-session-persistence.mjs";

const projectId = "demo-brewmap-next";
const databaseId = "(default)";
const sessionId = "session-host-adapter-1";
const actorId = "actor-host-adapter-1";
const documentId = sessionId;
const now = "2026-11-28T14:00:00.000Z";
const deviceId = "DEV-BLUE-BOTTLE-DRIPPER";

function encode(value) {
  if (value === null) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") return { integerValue: String(value) };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)])) } };
}
function encodeFields(value) {
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)]));
}
function decode(value) {
  if ("nullValue" in value) return null;
  if ("stringValue" in value) return value.stringValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("booleanValue" in value) return value.booleanValue;
  if ("arrayValue" in value) return (value.arrayValue.values || []).map(decode);
  if ("mapValue" in value) return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([k, v]) => [k, decode(v)]));
  throw new Error("TEST_VALUE_UNSUPPORTED");
}
function decodeFields(fields) {
  return Object.fromEntries(Object.entries(fields || {}).map(([k, v]) => [k, decode(v)]));
}

function fixture({
  actorStatus = "active",
  identityVerified = true,
  failSecondWrite = false,
  getAuthenticatedUid = async () => "auth-uid-1",
  transactionRetries = 0,
  deviceLocatorConfigured = true,
} = {}) {
  const documents = new Map();
  const committedWrites = [];
  const actorPath = "actors/" + actorId;
  documents.set(actorPath, {
    name: "projects/" + projectId + "/databases/" + databaseId + "/documents/" + actorPath,
    fields: encodeFields({
      actor_id: actorId,
      actor_type: "person",
      display_name: "Test Actor",
      status: actorStatus,
      created_at: now,
    }),
    updateTime: now,
  });
  documents.set("brewing_devices/" + deviceId, {
    name: "projects/" + projectId + "/databases/" + databaseId + "/documents/brewing_devices/" + deviceId,
    fields: encodeFields({ device_id: deviceId }),
    updateTime: now,
  });

  let transactionCount = 0;
  const uidProviderTransactionEntryCounts = [];
  const resolverAuthUids = [];
  const client = {
    async runTransaction(work) {
      for (let attempt = 0; attempt <= transactionRetries; attempt += 1) {
        transactionCount += 1;
        const currentTransactionCount = transactionCount;
        const pending = [];
        const tx = {
          transactionId: "tx-" + currentTransactionCount,
          async getDocument({ documentPath }) {
            return documents.get(documentPath) || null;
          },
          stageWrite(write) {
            if (failSecondWrite && pending.length === 1) throw new Error("INJECTED_GATE_STAGE_FAILURE");
            pending.push(write);
          },
        };
        const result = await work(tx);
        // Simulate a Firestore retry: discard this attempt's staged writes and
        // invoke the callback again with a fresh transaction object.
        if (attempt < transactionRetries) continue;
        for (const write of pending) {
          const relative = write.update.name.split("/documents/")[1];
          const current = documents.get(relative);
          if (write.currentDocument?.exists === false && current) {
            const error = new Error("ALREADY_EXISTS");
            error.code = "ALREADY_EXISTS";
            throw error;
          }
          documents.set(relative, {
            name: write.update.name,
            fields: write.update.fields,
            updateTime: "2026-11-28T14:00:" + String(currentTransactionCount).padStart(2, "0") + "Z",
          });
          committedWrites.push({ transactionId: tx.transactionId, path: relative, fields: decodeFields(write.update.fields) });
        }
        return { result, commit: { writeResults: pending.map(() => ({})) } };
      }
      throw new Error("TEST_TRANSACTION_RETRY_EXHAUSTED");
    },
  };

  const adapter = createFirestoreRestHostSessionPersistence({
    client,
    projectId,
    databaseId,
    getAuthenticatedUid: async () => {
      uidProviderTransactionEntryCounts.push(transactionCount);
      return getAuthenticatedUid();
    },
    ...(deviceLocatorConfigured ? {
      // Explicit test-only locator; this does not establish the Production physical path.
      getDeviceMasterDocumentPath: ({ deviceId: inputDeviceId }) => "brewing_devices/" + inputDeviceId,
    } : {}),
    resolveOwnerActorInTransaction: async ({ tx, authUid }) => {
      resolverAuthUids.push(authUid);
      assert.ok(tx.transactionId);
      const actorDocument = await tx.getDocument({ documentPath: "actors/" + actorId });
      const actorFields = decodeFields(actorDocument?.fields || {});
      return {
        authUid,
        ownerUserId: "owner-user-1",
        ownerActorId: actorId,
        lifecycleStatus: "ACTIVE",
        identityMappingVerified: identityVerified,
        actorOwnershipVerified: identityVerified,
        actorStatusVerified: actorFields.status === "active",
        oneToOneVerified: identityVerified,
      };
    },
    mapBrewSessionDraft: ({ sessionId: inputSessionId, ownerActorId, sessionDraft }) => ({
      brew_session_id: inputSessionId,
      owner_actor_id: ownerActorId,
      brew_type: sessionDraft.brew_type,
      device_id: sessionDraft.device_id,
      plan_snapshot: sessionDraft.plan_snapshot,
      execution_events: [],
      session_status: "committed",
      created_at: now,
    }),
    validateBrewSessionRecord: (record) => ({
      valid: record.brew_session_id === sessionId &&
        record.owner_actor_id === actorId &&
        Array.isArray(record.execution_events) &&
        Array.isArray(record.plan_snapshot?.pour_events),
    }),
  });

  return {
    adapter,
    documents,
    committedWrites,
    client,
    uidProviderTransactionEntryCounts,
    resolverAuthUids,
    get transactionEntryCount() { return transactionCount; },
  };
}

test("Host Create and Host Cancel reject malformed UIDs before transaction entry", async () => {
  const invalidUids = [
    "",
    "auth/uid",
    "x".repeat(129),
    "\uD800",
    "__reserved__",
  ];

  for (const invalidUid of invalidUids) {
    const createFixture = fixture({ getAuthenticatedUid: async () => invalidUid });
    await assert.rejects(
      createFixture.adapter.runCreateBrewSessionTransaction(async () => "must-not-run"),
      /AUTHENTICATED_UID_INVALID/,
    );
    assert.equal(createFixture.transactionEntryCount, 0);

    const cancelFixture = fixture({ getAuthenticatedUid: async () => invalidUid });
    await assert.rejects(
      cancelFixture.adapter.runHostCancelTransaction(async () => "must-not-run"),
      /AUTHENTICATED_UID_INVALID/,
    );
    assert.equal(cancelFixture.transactionEntryCount, 0);
  }
});

test("Host Create and Host Cancel stop before transaction entry when verified UID provider fails", async () => {
  const providerError = new Error("AUTH_PROVIDER_UNAVAILABLE");
  for (const operation of ["create", "cancel"]) {
    const fixtureState = fixture({
      getAuthenticatedUid: async () => { throw providerError; },
    });
    const execute = operation === "create"
      ? () => fixtureState.adapter.runCreateBrewSessionTransaction(async () => "must-not-run")
      : () => fixtureState.adapter.runHostCancelTransaction(async () => "must-not-run");
    await assert.rejects(execute, /AUTH_PROVIDER_UNAVAILABLE/);
    assert.equal(fixtureState.transactionEntryCount, 0);
  }
});

test("Host Create captures one preflight UID and reuses it across transaction retries", async () => {
  const fixtureState = fixture({ transactionRetries: 1 });
  const { adapter, uidProviderTransactionEntryCounts, resolverAuthUids } = fixtureState;

  const result = await adapter.runCreateBrewSessionTransaction(async (tx) =>
    tx.resolveOwnerActor()
  );

  assert.equal(result.authUid, "auth-uid-1");
  assert.deepEqual(uidProviderTransactionEntryCounts, [0]);
  assert.deepEqual(resolverAuthUids, ["auth-uid-1", "auth-uid-1"]);
  assert.equal(fixtureState.transactionEntryCount, 2);
});

test("Host Cancel captures one preflight UID and reuses it across transaction retries", async () => {
  const fixtureState = fixture({ transactionRetries: 1 });
  const {
    adapter,
    documents,
    uidProviderTransactionEntryCounts,
    resolverAuthUids,
  } = fixtureState;

  const sessionPath = "brew_sessions/" + documentId;
  documents.set(sessionPath, {
    name: "projects/" + projectId + "/databases/" + databaseId + "/documents/" + sessionPath,
    fields: encodeFields({ brew_session_id: sessionId, owner_actor_id: actorId }),
    updateTime: now,
  });

  const result = await adapter.runHostCancelTransaction(async (tx) =>
    tx.assertSessionOwner({ sessionId })
  );

  assert.equal(result.authorized, true);
  assert.deepEqual(uidProviderTransactionEntryCounts, [0]);
  assert.deepEqual(resolverAuthUids, ["auth-uid-1", "auth-uid-1"]);
  assert.equal(fixtureState.transactionEntryCount, 2);
});

test("Host create adapter writes BrewSession and OPEN Gate in one REST transaction", async () => {
  const { adapter, documents, committedWrites } = fixture();
  const created = await adapter.runCreateBrewSessionTransaction(async (tx) => {
    const actor = await tx.resolveOwnerActor();
    const parent = await tx.createBrewSession({
      sessionId,
      operationId: "create-operation-1",
      ownerActorId: actor.ownerActorId,
      sessionDraft: { brew_type: "single", device_id: deviceId, plan_snapshot: { parameters: {}, pour_events: [] } },
    });
    const gate = await tx.stageOpenGate({
      sessionId,
      sessionDocumentId: parent.sessionDocumentId,
      ownerScopeId: actor.ownerScopeId,
    });
    return { parent, gate };
  });

  assert.equal(created.parent.sessionDocumentId, sessionId);
  assert.equal(created.gate.status, "OPEN");
  assert.equal(committedWrites.length, 2);
  assert.equal(committedWrites[0].transactionId, committedWrites[1].transactionId);
  assert.equal(committedWrites[0].path, "brew_sessions/" + sessionId);
  assert.equal(committedWrites[1].path, "brew_sessions/" + documentId + "/host_session_gate/current");
  assert.equal(decodeFields(documents.get("brew_sessions/" + sessionId).fields).brew_session_id, sessionId);
  assert.equal(decodeFields(documents.get("brew_sessions/" + sessionId).fields).owner_actor_id, actorId);
});

test("Host Create replay uses sessionId + canonical mapped payload; operationId is correlation-only", async () => {
  const { adapter, documents, committedWrites } = fixture();
  const runCreate = (operationId, sessionDraft) => adapter.runCreateBrewSessionTransaction(async (tx) => {
    const actor = await tx.resolveOwnerActor();
    const parent = await tx.createBrewSession({
      sessionId,
      operationId,
      ownerActorId: actor.ownerActorId,
      sessionDraft,
    });
    const gate = await tx.stageOpenGate({
      sessionId,
      sessionDocumentId: parent.sessionDocumentId,
      ownerScopeId: actor.ownerScopeId,
    });
    return { parent, gate };
  });

  const first = await runCreate("create-operation-first", {
    brew_type: "single", device_id: deviceId,
    plan_snapshot: { parameters: { grind: "14", water: { amount: 360, unit: "g" } }, pour_events: [] },
  });
  assert.equal(first.parent.replay, false);
  const writeCount = committedWrites.length;

  // Same logical Session and semantically equal mapped data, but different
  // object key insertion order and a different correlation-only operationId.
  const replay = await runCreate("create-operation-retry", {
    plan_snapshot: { parameters: { water: { unit: "g", amount: 360 }, grind: "14" }, pour_events: [] },
    device_id: deviceId, brew_type: "single",
  });
  assert.equal(replay.parent.replay, true);
  assert.equal(replay.gate.status, "OPEN");
  assert.equal(committedWrites.length, writeCount);

  const parentFields = decodeFields(documents.get("brew_sessions/" + documentId).fields);
  const gateFields = decodeFields(documents.get(
    "brew_sessions/" + documentId + "/host_session_gate/current"
  ).fields);
  assert.equal(Object.hasOwn(parentFields, "operation_id"), false);
  assert.equal(Object.hasOwn(parentFields, "operationId"), false);
  assert.equal(gateFields.status, "OPEN");
  assert.equal(gateFields.winning_operation_id, null);
  assert.equal(gateFields.request_fingerprint, null);
});

test("Host Create rejects a different canonical mapped BrewSession payload with zero additional writes", async () => {
  const { adapter, documents, committedWrites } = fixture();
  const runCreate = (operationId, sessionDraft) => adapter.runCreateBrewSessionTransaction(async (tx) => {
    const actor = await tx.resolveOwnerActor();
    const parent = await tx.createBrewSession({
      sessionId,
      operationId,
      ownerActorId: actor.ownerActorId,
      sessionDraft,
    });
    const gate = await tx.stageOpenGate({
      sessionId,
      sessionDocumentId: parent.sessionDocumentId,
      ownerScopeId: actor.ownerScopeId,
    });
    return { parent, gate };
  });

  await runCreate("create-operation-first", {
    brew_type: "single", device_id: deviceId,
    plan_snapshot: { parameters: { grind: "14" }, pour_events: [] },
  });
  const writeCount = committedWrites.length;
  const storedBefore = structuredClone(documents.get("brew_sessions/" + documentId));

  await assert.rejects(
    () => runCreate("create-operation-different", {
      brew_type: "blend", device_id: deviceId,
      plan_snapshot: { parameters: { grind: "14" }, pour_events: [] },
    }),
    error => error.code === "BREW_SESSION_IDEMPOTENCY_CONFLICT"
  );
  assert.equal(committedWrites.length, writeCount);
  assert.deepEqual(documents.get("brew_sessions/" + documentId), storedBefore);
});

test("Host create adapter rolls back parent when OPEN Gate staging fails", async () => {
  const { adapter, documents, committedWrites } = fixture({ failSecondWrite: true });
  await assert.rejects(
    adapter.runCreateBrewSessionTransaction(async (tx) => {
      const actor = await tx.resolveOwnerActor();
      const parent = await tx.createBrewSession({
        sessionId,
        operationId: "create-operation-1",
        ownerActorId: actor.ownerActorId,
        sessionDraft: { brew_type: "single", device_id: deviceId, plan_snapshot: { parameters: {}, pour_events: [] } },
      });
      await tx.stageOpenGate({
        sessionId,
        sessionDocumentId: parent.sessionDocumentId,
        ownerScopeId: actor.ownerScopeId,
      });
    }),
    /INJECTED_GATE_STAGE_FAILURE/,
  );
  assert.equal(documents.has("brew_sessions/" + documentId), false);
  assert.equal(committedWrites.length, 0);
});

test("Actor status must be the approved exact token active", async () => {
  for (const actorStatus of ["inactive", "ACTIVE", "unknown", null]) {
    const { adapter, documents, committedWrites } = fixture({ actorStatus });
    await assert.rejects(
      adapter.runCreateBrewSessionTransaction(async (tx) => {
        const actor = await tx.resolveOwnerActor();
        return tx.createBrewSession({ sessionId, operationId: "create-operation-1", ownerActorId: actor.ownerActorId, sessionDraft: { brew_type: "single", device_id: deviceId, plan_snapshot: { parameters: {}, pour_events: [] } } });
      }),
      (error) => error.code === "ACTOR_STATUS_UNVERIFIED",
    );
    assert.equal(documents.has("brew_sessions/" + documentId), false);
    assert.equal(committedWrites.length, 0);
  }
});

test("non-unique identity mapping fails before BrewSession writes", async () => {
  const { adapter, documents, committedWrites } = fixture({ identityVerified: false });
  await assert.rejects(
    adapter.runCreateBrewSessionTransaction(async (tx) => {
      const actor = await tx.resolveOwnerActor();
      return tx.createBrewSession({ sessionId, operationId: "create-operation-1", ownerActorId: actor.ownerActorId, sessionDraft: { brew_type: "single", device_id: deviceId, plan_snapshot: { parameters: {}, pour_events: [] } } });
    }),
  );
  assert.equal(documents.has("brew_sessions/" + documentId), false);
  assert.equal(committedWrites.length, 0);
});

test("Host Cancel writes durable result to the same shared Gate transaction", async () => {
  const { adapter, documents, committedWrites } = fixture();
  await adapter.runCreateBrewSessionTransaction(async (tx) => {
    const actor = await tx.resolveOwnerActor();
    const parent = await tx.createBrewSession({ sessionId, operationId: "create-operation-1", ownerActorId: actor.ownerActorId, sessionDraft: { brew_type: "single", device_id: deviceId, plan_snapshot: { parameters: {}, pour_events: [] } } });
    await tx.stageOpenGate({ sessionId, sessionDocumentId: parent.sessionDocumentId, ownerScopeId: actor.ownerScopeId });
  });
  committedWrites.length = 0;

  const result = {
    sessionId,
    operationId: "cancel-operation-1",
    status: "CANCELLED",
    reason: "USER_CANCELLED",
    committedAtMs: 1_800_000_000_000,
  };
  const decision = await adapter.runHostCancelTransaction(async (tx) => {
    const scope = await tx.assertSessionOwner({ sessionId });
    const gate = await tx.stageHostCancel({
      sessionId,
      sessionDocumentId: scope.sessionDocumentId,
      ownerScopeId: scope.ownerScopeId,
      operationId: result.operationId,
      requestFingerprint: "a".repeat(64),
      committedAtMs: result.committedAtMs,
      result,
    });
    await tx.persistHostCancelResult({
      sessionId,
      sessionDocumentId: scope.sessionDocumentId,
      operationId: result.operationId,
      result,
    });
    return gate;
  });

  assert.equal(decision.nextGate.status, "CANCEL_COMMITTED");
  assert.equal(committedWrites.length, 1);
  assert.equal(committedWrites[0].path, "brew_sessions/" + documentId + "/host_session_gate/current");
  assert.equal(committedWrites[0].fields.result.status, "CANCELLED");
  assert.equal(committedWrites[0].fields.result.operationId, result.operationId);
  assert.equal(documents.has("brew_sessions/" + documentId), true);
});

test("Host Cancel cannot commit after Timer START has won the shared Gate", async () => {
  const { adapter, committedWrites } = fixture();
  await adapter.runCreateBrewSessionTransaction(async (tx) => {
    const actor = await tx.resolveOwnerActor();
    const parent = await tx.createBrewSession({ sessionId, operationId: "create-operation-1", ownerActorId: actor.ownerActorId, sessionDraft: { brew_type: "single", device_id: deviceId, plan_snapshot: { parameters: {}, pour_events: [] } } });
    await tx.stageOpenGate({ sessionId, sessionDocumentId: parent.sessionDocumentId, ownerScopeId: actor.ownerScopeId });
  });
  const gatePath = "brew_sessions/" + documentId + "/host_session_gate/current";
  const existing = committedWrites.find((write) => write.path === gatePath);
  const gateFields = encodeFields({
    extension_id: "BM-SDB-RAE",
    extension_version: "1.0.0",
    brew_session_id: sessionId,
    owner_actor_id: actorId,
    gate_revision: 1,
    status: "START_COMMITTED",
    winner_kind: "TIMER_START",
    winning_operation_id: "timer-start-1",
    request_fingerprint: "b".repeat(64),
    committed_at_server_utc_ms: 1_800_000_000_000,
    result: { command: "START", operationId: "timer-start-1" },
  });
  const doc = {
    name: "projects/" + projectId + "/databases/" + databaseId + "/documents/" + gatePath,
    fields: gateFields,
    updateTime: now,
  };
  const { documents } = fixture();
  documents.set("brew_sessions/" + documentId, {
    name: "projects/" + projectId + "/databases/" + databaseId + "/documents/brew_sessions/" + documentId,
    fields: encodeFields({
      brew_session_id: sessionId,
      owner_actor_id: actorId,
      brew_type: "single",
      device_id: deviceId,
      plan_snapshot: { parameters: {}, pour_events: [] },
      execution_events: [],
      session_status: "committed",
      created_at: now,
    }),
    updateTime: now,
  });
  documents.set(gatePath, doc);
  const adapterAfterStart = createFirestoreRestHostSessionPersistence({
    client: {
      async runTransaction(work) {
        const pending = [];
        const tx = {
          transactionId: "tx-after-start",
          async getDocument({ documentPath }) { return documents.get(documentPath) || null; },
          stageWrite(write) { pending.push(write); },
        };
        const result = await work(tx);
        assert.equal(pending.length, 0);
        return { result, commit: null };
      },
    },
    projectId,
    databaseId,
    getAuthenticatedUid: async () => "auth-uid-1",
    resolveOwnerActorInTransaction: async ({ authUid }) => ({
      authUid, ownerUserId: "owner-user-1", ownerActorId: actorId,
      lifecycleStatus: "ACTIVE", identityMappingVerified: true,
      actorOwnershipVerified: true, actorStatusVerified: true, oneToOneVerified: true,
    }),
    mapBrewSessionDraft: () => ({}),
    validateBrewSessionRecord: () => ({ valid: true }),
  });

  await assert.rejects(
    adapterAfterStart.runHostCancelTransaction(async (tx) => {
      const scope = await tx.assertSessionOwner({ sessionId });
      return tx.stageHostCancel({
        sessionId, sessionDocumentId: scope.sessionDocumentId,
        ownerScopeId: scope.ownerScopeId, operationId: "cancel-after-start",
        requestFingerprint: "c".repeat(64), committedAtMs: 1_800_000_000_001,
        result: { status: "CANCELLED", operationId: "cancel-after-start" },
      });
    }),
    (error) => error.code === "TIMER_START_WON",
  );
});


test("Host Create fails closed without an approved Device Master physical locator", async () => {
  const state = fixture({ deviceLocatorConfigured: false });
  await assert.rejects(
    state.adapter.runCreateBrewSessionTransaction(async (tx) => {
      const actor = await tx.resolveOwnerActor();
      return tx.createBrewSession({
        sessionId,
        operationId: "create-operation-no-device-locator",
        ownerActorId: actor.ownerActorId,
        sessionDraft: {
          brew_type: "single",
          device_id: deviceId,
          plan_snapshot: { parameters: {}, pour_events: [] },
        },
      });
    }),
    (error) => error.code === "BREW_SESSION_DEVICE_LOCATOR_UNCONFIGURED",
  );
  assert.equal(state.documents.has("brew_sessions/" + documentId), false);
  assert.equal(state.committedWrites.length, 0);
});
