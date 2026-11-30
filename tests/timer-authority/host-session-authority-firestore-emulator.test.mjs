import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createFirestoreRestTransactionClient } from "../../tools/database/src/firestore-rest-transaction-client.mjs";
import { createUserAccountActorBindingAdapter } from "../../tools/database/src/user-account-actor-binding.mjs";
import { createFirestoreRestHostSessionPersistence } from "../../tools/timer-authority/src/firestore-rest-host-session-persistence.mjs";
import { createFirestoreRestTimerPersistence } from "../../tools/timer-authority/src/firestore-rest-timer-persistence.mjs";
import { createTimerAuthorityService } from "../../tools/timer-authority/src/timer-authority-service.mjs";
import { createHostSessionAuthority } from "../../.deps/03_4-host/tools/host-session-authority/src/host-session-authority.mjs";

const PROJECT_ID = "demo-brewmap-next";
const EMULATOR_ROOT = "http://127.0.0.1:8080";
const DATABASE_ID = "(default)";
const AUTH_UID = "synthetic-auth-uid-1";
const OWNER_USER_ID = "usr1_" + "A".repeat(43);
const ACTOR_ID = "synthetic-actor-1";
const SESSION_ID = "host-session-emulator-1";
const CANCEL_OPERATION_ID = "host-cancel-emulator-1";
const NOW_MS = 1_800_000_000_000;

function encode(value) {
  if (value === null) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    return Number.isSafeInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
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
  if ("doubleValue" in value) return Number(value.doubleValue);
  if ("booleanValue" in value) return value.booleanValue;
  if ("arrayValue" in value) return (value.arrayValue.values || []).map(decode);
  if ("mapValue" in value) return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([k, v]) => [k, decode(v)]));
  throw new Error("EMULATOR_VALUE_UNSUPPORTED");
}
function decodeFields(fields) {
  return Object.fromEntries(Object.entries(fields || {}).map(([k, v]) => [k, decode(v)]));
}

async function emulatorFetch(url, init = {}) {
  const parsed = new URL(String(url));
  if (parsed.origin !== new URL(EMULATOR_ROOT).origin) {
    throw new Error("NON_EMULATOR_FIRESTORE_REQUEST_BLOCKED:" + parsed.origin);
  }
  const headers = new Headers(init.headers || {});
  headers.set("authorization", "Bearer owner");
  return fetch(EMULATOR_ROOT + parsed.pathname + parsed.search, { ...init, headers });
}

const clearUrl = EMULATOR_ROOT + "/emulator/v1/projects/" + PROJECT_ID +
  "/databases/" + DATABASE_ID + "/documents";

async function clearDatabase() {
  const response = await fetch(clearUrl, { method: "DELETE" });
  if (!response.ok) throw new Error("EMULATOR_CLEAR_FAILED:" + response.status + ":" + await response.text());
}

function createClient() {
  return createFirestoreRestTransactionClient({
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    getAccessToken: async () => "owner",
    fetchImpl: emulatorFetch,
    apiRoot: EMULATOR_ROOT + "/v1",
  });
}

function identityResolver({ tx, authUid }) {
  if (!tx || authUid !== AUTH_UID) throw new Error("SYNTHETIC_IDENTITY_FIXTURE_MISMATCH");
  return {
    authUid,
    ownerUserId: OWNER_USER_ID,
    ownerActorId: ACTOR_ID,
    lifecycleStatus: "ACTIVE",
    identityMappingVerified: true,
    actorOwnershipVerified: true,
    actorStatusVerified: true,
    oneToOneVerified: true,
  };
}

function sessionLocator({ tx, sessionId, ownerActorId }) {
  if (!tx || ownerActorId !== ACTOR_ID) throw new Error("SYNTHETIC_SESSION_FIXTURE_MISMATCH");
  return {
    mappingVerified: true,
    sessionId,
    brewSessionId: sessionId,
    documentId: sessionId,
    ownerActorId,
  };
}

function mapBrewSessionDraft({ sessionId, ownerActorId, sessionDraft }) {
  return {
    brew_session_id: sessionId,
    owner_actor_id: ownerActorId,
    brew_type: sessionDraft.brew_type || "POUR_OVER",
    device_id: null,
    plan_snapshot: { parameters: {}, pour_events: [] },
    execution_events: [],
    session_status: "PLANNED",
    created_at: new Date(NOW_MS).toISOString(),
  };
}

function validateBrewSessionRecord(record) {
  return {
    valid: typeof record.brew_session_id === "string" &&
      typeof record.owner_actor_id === "string" &&
      typeof record.brew_type === "string" &&
      Object.hasOwn(record, "device_id") &&
      record.plan_snapshot && typeof record.plan_snapshot.parameters === "object" &&
      Array.isArray(record.plan_snapshot.pour_events) &&
      Array.isArray(record.execution_events) &&
      typeof record.session_status === "string" &&
      typeof record.created_at === "string",
  };
}

before(async () => { await clearDatabase(); });
after(async () => { await clearDatabase(); });

test("actual 03_4 HostSessionAuthority uses 02 REST transactions for create, cancel, replay and shared Timer Gate", async () => {
  const client = createClient();
  const getAuthenticatedUid = async () => AUTH_UID;
  const persistence = createFirestoreRestHostSessionPersistence({
    client,
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    getAuthenticatedUid,
    resolveOwnerActorInTransaction: identityResolver,
    resolveBrewSessionDocumentIdInTransaction: sessionLocator,
    mapBrewSessionDraft,
    validateBrewSessionRecord,
  });

  const timerPersistence = createFirestoreRestTimerPersistence({
    client,
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    getAuthenticatedUid,
    resolveOwnerActorInTransaction: identityResolver,
    resolveBrewSessionDocumentIdInTransaction: sessionLocator,
    now: () => NOW_MS,
    hostCancelGateIntegrationVerified: true, // Emulator fixture only.
  });
  const timerAuthority = createTimerAuthorityService({
    getAuthenticatedOwnerId: timerPersistence.resolveAuthenticatedOwnerId,
    persistence: timerPersistence,
    readServerUtcMs: async () => NOW_MS,
    createEventId: async () => randomUUID(),
  });

  const hostAuthority = createHostSessionAuthority({
    persistence,
    timerAuthority,
    readServerUtcMs: async () => NOW_MS,
  });

  const created = await hostAuthority.createBrewSession({
    sessionId: SESSION_ID,
    operationId: "host-create-emulator-1",
    sessionDraft: { brew_type: "POUR_OVER" },
  });
  assert.equal(created.sessionId, SESSION_ID);
  assert.equal(created.gateStatus, "OPEN");

  const createReplay = await hostAuthority.createBrewSession({
    sessionId: SESSION_ID,
    operationId: "host-create-emulator-1",
    sessionDraft: { brew_type: "POUR_OVER" },
  });
  assert.equal(createReplay.sessionId, SESSION_ID);
  assert.equal(createReplay.gateStatus, "OPEN");

  const cancelled = await hostAuthority.cancelSession({
    sessionId: SESSION_ID,
    operationId: CANCEL_OPERATION_ID,
    reason: "USER_CANCELLED",
  });
  assert.equal(cancelled.replay, false);
  assert.equal(cancelled.result.status, "CANCELLED");

  const cancelReplay = await hostAuthority.cancelSession({
    sessionId: SESSION_ID,
    operationId: CANCEL_OPERATION_ID,
    reason: "USER_CANCELLED",
  });
  assert.equal(cancelReplay.replay, true);
  assert.equal(cancelReplay.result.operationId, CANCEL_OPERATION_ID);

  const gatePath = "brew_sessions/" + SESSION_ID + "/host_session_gate/current";
  const verified = await client.runTransaction(async (tx) => {
    const parent = await tx.getDocument({ documentPath: "brew_sessions/" + SESSION_ID });
    const gate = await tx.getDocument({ documentPath: gatePath });
    return {
      parent: decodeFields(parent.fields),
      gate: decodeFields(gate.fields),
    };
  });
  assert.equal(verified.result.parent.owner_actor_id, ACTOR_ID);
  assert.equal(verified.result.gate.status, "CANCEL_COMMITTED");
  assert.equal(verified.result.gate.result.operationId, CANCEL_OPERATION_ID);
  assert.equal(verified.result.gate.result.status, "CANCELLED");

  await assert.rejects(
    timerAuthority.commitTransition({
      sessionId: SESSION_ID,
      command: "START",
      operationId: "timer-start-after-host-cancel",
      expectedSequence: 0,
    }),
  );
});


async function ensureActor(client) {
  await client.runTransaction(async (tx) => {
    const existing = await tx.getDocument({ documentPath: "actors/" + ACTOR_ID });
    if (existing) return;
    tx.stageWrite({
      update: {
        name: "projects/" + PROJECT_ID + "/databases/" + DATABASE_ID + "/documents/actors/" + ACTOR_ID,
        fields: encodeFields({
          actor_id: ACTOR_ID,
          actor_type: "person",
          display_name: "Synthetic Emulator Actor",
          status: "ACTIVE",
          created_at: new Date(NOW_MS).toISOString(),
        }),
      },
      currentDocument: { exists: false },
    });
  });
}

function createAuthorities(client, sessionId, cancelOperationId) {
  const getAuthenticatedUid = async () => AUTH_UID;
  const persistence = createFirestoreRestHostSessionPersistence({
    client,
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    getAuthenticatedUid,
    resolveOwnerActorInTransaction: identityResolver,
    resolveBrewSessionDocumentIdInTransaction: sessionLocator,
    mapBrewSessionDraft,
    validateBrewSessionRecord,
  });
  const timerPersistence = createFirestoreRestTimerPersistence({
    client,
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    getAuthenticatedUid,
    resolveOwnerActorInTransaction: identityResolver,
    resolveBrewSessionDocumentIdInTransaction: sessionLocator,
    now: () => NOW_MS,
    hostCancelGateIntegrationVerified: true, // Emulator fixture only.
  });
  const timerAuthority = createTimerAuthorityService({
    getAuthenticatedOwnerId: timerPersistence.resolveAuthenticatedOwnerId,
    persistence: timerPersistence,
    readServerUtcMs: async () => NOW_MS,
    createEventId: async () => randomUUID(),
  });
  const hostAuthority = createHostSessionAuthority({
    persistence,
    timerAuthority,
    readServerUtcMs: async () => NOW_MS,
  });
  return { hostAuthority, timerAuthority };
}

test("different logical Session IDs map to separate BrewSession documents", async () => {
  const client = createClient();
  await ensureActor(client);
  const firstSessionId = "host-session-distinct-a-" + randomUUID();
  const secondSessionId = "host-session-distinct-b-" + randomUUID();
  const first = createAuthorities(client, firstSessionId, "cancel-distinct-a");
  const second = createAuthorities(client, secondSessionId, "cancel-distinct-b");

  const [firstCreated, secondCreated] = await Promise.all([
    first.hostAuthority.createBrewSession({
      sessionId: firstSessionId,
      operationId: "create-distinct-a",
      sessionDraft: { brew_type: "POUR_OVER" },
    }),
    second.hostAuthority.createBrewSession({
      sessionId: secondSessionId,
      operationId: "create-distinct-b",
      sessionDraft: { brew_type: "IMMERSION" },
    }),
  ]);

  assert.equal(firstCreated.sessionDocumentId, firstSessionId);
  assert.equal(secondCreated.sessionDocumentId, secondSessionId);
  assert.notEqual(firstCreated.sessionDocumentId, secondCreated.sessionDocumentId);

  const stored = await client.runTransaction(async tx => ({
    first: await tx.getDocument({ documentPath: "brew_sessions/" + firstSessionId }),
    second: await tx.getDocument({ documentPath: "brew_sessions/" + secondSessionId }),
  }));
  assert.ok(stored.result.first);
  assert.ok(stored.result.second);
  assert.equal(decodeFields(stored.result.first.fields).brew_session_id, firstSessionId);
  assert.equal(decodeFields(stored.result.second.fields).brew_session_id, secondSessionId);
});

test("Host Cancel with a wrong logical Session ID performs zero writes and preserves the valid Session", async () => {
  const client = createClient();
  await ensureActor(client);
  const validSessionId = "host-session-cancel-valid-" + randomUUID();
  const wrongSessionId = "host-session-cancel-wrong-" + randomUUID();
  const { hostAuthority } = createAuthorities(client, validSessionId, "cancel-wrong-id");

  await hostAuthority.createBrewSession({
    sessionId: validSessionId,
    operationId: "create-valid-for-wrong-cancel-test",
    sessionDraft: { brew_type: "POUR_OVER" },
  });

  const before = await client.runTransaction(async tx => ({
    parent: await tx.getDocument({ documentPath: "brew_sessions/" + validSessionId }),
    gate: await tx.getDocument({
      documentPath: "brew_sessions/" + validSessionId + "/host_session_gate/current",
    }),
    wrongParent: await tx.getDocument({ documentPath: "brew_sessions/" + wrongSessionId }),
    wrongGate: await tx.getDocument({
      documentPath: "brew_sessions/" + wrongSessionId + "/host_session_gate/current",
    }),
  }));

  await assert.rejects(hostAuthority.cancelSession({
    sessionId: wrongSessionId,
    operationId: "cancel-wrong-logical-session",
    reason: "USER_CANCELLED",
  }), error => error.code === "BREW_SESSION_NOT_FOUND");

  const after = await client.runTransaction(async tx => ({
    parent: await tx.getDocument({ documentPath: "brew_sessions/" + validSessionId }),
    gate: await tx.getDocument({
      documentPath: "brew_sessions/" + validSessionId + "/host_session_gate/current",
    }),
    wrongParent: await tx.getDocument({ documentPath: "brew_sessions/" + wrongSessionId }),
    wrongGate: await tx.getDocument({
      documentPath: "brew_sessions/" + wrongSessionId + "/host_session_gate/current",
    }),
  }));

  assert.deepEqual(after.result.parent, before.result.parent);
  assert.deepEqual(after.result.gate, before.result.gate);
  assert.equal(after.result.wrongParent, null);
  assert.equal(after.result.wrongGate, null);
});

test("actual Host create rolls back BrewSession parent when OPEN Gate create precondition fails", async () => {
  const client = createClient();
  await ensureActor(client);
  const orphanSessionId = "host-session-orphan-gate";
  const gatePath = "brew_sessions/" + orphanSessionId + "/host_session_gate/current";

  await client.runTransaction(async (tx) => {
    tx.stageWrite({
      update: {
        name: "projects/" + PROJECT_ID + "/databases/" + DATABASE_ID + "/documents/" + gatePath,
        fields: encodeFields({
          extension_id: "BM-SDB-RAE",
          extension_version: "1.0.0",
          brew_session_id: orphanSessionId,
          owner_actor_id: ACTOR_ID,
          gate_revision: 0,
          status: "OPEN",
          winner_kind: null,
          winning_operation_id: null,
          request_fingerprint: null,
          committed_at_server_utc_ms: null,
          result: null,
        }),
      },
      currentDocument: { exists: false },
    });
  });

  const { hostAuthority } = createAuthorities(client, orphanSessionId, "cancel-orphan");
  await assert.rejects(hostAuthority.createBrewSession({
    sessionId: orphanSessionId,
    operationId: "create-orphan-operation",
    sessionDraft: { brew_type: "POUR_OVER" },
  }));

  const read = await client.runTransaction(async (tx) => ({
    parent: await tx.getDocument({ documentPath: "brew_sessions/" + orphanSessionId }),
    gate: await tx.getDocument({ documentPath: gatePath }),
  }));
  assert.equal(read.result.parent, null);
  assert.ok(read.result.gate);
});

test("actual Host Cancel and Timer START race on one shared Gate and produce exactly one winner", async () => {
  const client = createClient();
  await ensureActor(client);
  const raceSessionId = "host-session-cancel-start-race";
  const { hostAuthority, timerAuthority } = createAuthorities(
    client,
    raceSessionId,
    "host-cancel-race-operation",
  );

  await hostAuthority.createBrewSession({
    sessionId: raceSessionId,
    operationId: "create-race-operation",
    sessionDraft: { brew_type: "POUR_OVER" },
  });

  const outcomes = await Promise.allSettled([
    hostAuthority.cancelSession({
      sessionId: raceSessionId,
      operationId: "host-cancel-race-operation",
      reason: "USER_CANCELLED",
    }),
    timerAuthority.commitTransition({
      sessionId: raceSessionId,
      command: "START",
      operationId: "timer-start-race-operation",
      expectedSequence: 0,
    }),
  ]);
  assert.equal(outcomes.filter((item) => item.status === "fulfilled").length, 1);
  assert.equal(outcomes.filter((item) => item.status === "rejected").length, 1);

  const gatePath = "brew_sessions/" + raceSessionId + "/host_session_gate/current";
  const state = await client.runTransaction(async (tx) => {
    const gate = await tx.getDocument({ documentPath: gatePath });
    const events = await tx.runQuery({
      parentDocumentPath: "brew_sessions/" + raceSessionId,
      collectionId: "timer_lifecycle_events",
      structuredQuery: { from: [{ collectionId: "timer_lifecycle_events" }] },
    });
    return { gate: decodeFields(gate.fields), eventCount: events.length };
  });

  if (state.result.gate.winner_kind === "HOST_CANCEL") {
    assert.equal(state.result.gate.status, "CANCEL_COMMITTED");
    assert.equal(state.result.gate.result.operationId, "host-cancel-race-operation");
    assert.equal(state.result.eventCount, 0);
  } else {
    assert.equal(state.result.gate.winner_kind, "TIMER_START");
    assert.equal(state.result.gate.status, "START_COMMITTED");
    assert.equal(state.result.gate.result.operationId, "timer-start-race-operation");
    assert.equal(state.result.eventCount, 1);
  }
});


function linkedIdentityQuery(collectionId, fieldPath, value) {
  return {
    collectionId,
    structuredQuery: {
      from: [{ collectionId }],
      where: {
        fieldFilter: {
          field: { fieldPath },
          op: "EQUAL",
          value: { stringValue: value }
        }
      }
    }
  };
}

function createLinkedIdentityAdapter(client, localActorId) {
  return createUserAccountActorBindingAdapter({
    transactionClient: client,
    locators: {
      userAccountsByOwnerUserIdQuery: ({ ownerUserId }) =>
        linkedIdentityQuery("user_accounts", "owner_user_id", ownerUserId),
      userAccountsByActorIdQuery: ({ actorId }) =>
        linkedIdentityQuery("user_accounts", "actor_id", actorId),
      actorMasterDocument: ({ actorId }) => "actors/" + actorId,
      identityCrosswalkByAuthUidQuery: ({ authUid }) =>
        linkedIdentityQuery("identity_crosswalks", "auth_uid", authUid),
      identityCrosswalkByOwnerUserIdQuery: ({ ownerUserId }) =>
        linkedIdentityQuery("identity_crosswalks", "owner_user_id", ownerUserId)
    },
    mappers: {
      userAccountFromDocument: document => ({
        ownerUserId: document.fields.owner_user_id?.stringValue,
        canonicalUserId: document.fields.canonical_user_id?.stringValue,
        authUid: document.fields.auth_uid?.stringValue,
        actorId: document.fields.actor_id?.stringValue || null,
        lifecycleStatus: document.fields.account_lifecycle_status?.stringValue
      }),
      actorMasterFromDocument: document => ({
        actorId: document.fields.actor_id?.stringValue,
        actorType: document.fields.actor_type?.stringValue,
        status: document.fields.status?.stringValue
      }),
      mapActorBindingUpdate: () => {
        throw new Error("HOST_SESSION_IDENTITY_RESOLVER_IS_READ_ONLY");
      },
      identityCrosswalkFromDocument: document => ({
        authUid: document.fields.auth_uid?.stringValue,
        ownerUserId: document.fields.owner_user_id?.stringValue
      })
    },
    verifyActorStatus: ({ actorId, status }) =>
      actorId === localActorId && status === "ACTIVE"
  });
}

async function seedLocalActorLinkedIdentity(client, {
  localActorId,
  authUid = AUTH_UID,
  ownerUserId = OWNER_USER_ID,
  lifecycleStatus = "ACTIVE",
  actorStatus = "ACTIVE"
}) {
  const documentName = relativePath =>
    "projects/" + PROJECT_ID + "/databases/" + DATABASE_ID + "/documents/" + relativePath;
  await client.runTransaction(async tx => {
    tx.stageWrite({
      update: {
        name: documentName("identity_crosswalks/" + authUid),
        fields: {
          ...encodeFields({
            auth_uid: authUid,
            owner_user_id: ownerUserId,
            provisioning_request_id: "prv_00000000-0000-4000-8000-000000000001"
          }),
          created_at: { timestampValue: new Date(NOW_MS).toISOString() }
        }
      },
      currentDocument: { exists: false }
    });
    tx.stageWrite({
      update: {
        name: documentName("user_accounts/" + ownerUserId),
        fields: encodeFields({
          owner_user_id: ownerUserId,
          canonical_user_id: "user123",
          auth_uid: authUid,
          account_lifecycle_status: lifecycleStatus,
          actor_id: localActorId
        })
      },
      currentDocument: { exists: false }
    });
    tx.stageWrite({
      update: {
        name: documentName("actors/" + localActorId),
        fields: encodeFields({
          actor_id: localActorId,
          actor_type: "person",
          display_name: "Linked Local Actor",
          status: actorStatus,
          created_at: new Date(NOW_MS).toISOString()
        })
      },
      currentDocument: { exists: false }
    });
  });
}

test("Concurrent Host Create requests with one logical ID produce one BrewSession parent and one OPEN Gate", async () => {
  const client = createClient();
  const concurrentSessionId = "host-session-concurrent-" + randomUUID();
  const { hostAuthority } = createAuthorities(client, concurrentSessionId, "unused-cancel-op");
  const create = (operationId) => hostAuthority.createBrewSession({
    sessionId: concurrentSessionId,
    operationId,
    sessionDraft: { brew_type: "POUR_OVER" },
  });

  const results = await Promise.all([
    create("concurrent-create-operation-a"),
    create("concurrent-create-operation-b"),
  ]);
  assert.equal(results.length, 2);
  assert.ok(results.every((result) => result.sessionId === concurrentSessionId));
  assert.ok(results.every((result) => result.gateStatus === "OPEN"));

  const verified = await client.runTransaction(async (tx) => ({
    parent: await tx.getDocument({ documentPath: "brew_sessions/" + concurrentSessionId }),
    gate: await tx.getDocument({
      documentPath: "brew_sessions/" + concurrentSessionId + "/host_session_gate/current",
    }),
  }));
  assert.ok(verified.result.parent, "one deterministic parent document must exist");
  assert.ok(verified.result.gate, "one shared OPEN Gate document must exist");
  const parent = decodeFields(verified.result.parent.fields);
  const gate = decodeFields(verified.result.gate.fields);
  assert.equal(parent.brew_session_id, concurrentSessionId);
  assert.equal(parent.owner_actor_id, ACTOR_ID);
  assert.equal(gate.brew_session_id, concurrentSessionId);
  assert.equal(gate.status, "OPEN");
  assert.equal(gate.owner_actor_id, ACTOR_ID);
});

test("Local Actor account link uses Option A exact logical ID for the HostSessionAuthority parent path", async () => {
  const client = createClient();
  const localActorId = "local_host_integrated_001";
  const sessionId = "host-linked-local-actor-session";
  const sessionDocumentId = sessionId;
  const linkedAuthUid = "synthetic-auth-uid-local-host-001";
  const linkedOwnerId = "usr1_" + "B".repeat(42) + "A";
  await seedLocalActorLinkedIdentity(client, {
    localActorId, authUid: linkedAuthUid, ownerUserId: linkedOwnerId
  });

  const identityAdapter = createLinkedIdentityAdapter(client, localActorId);
  const getAuthenticatedUid = async () => AUTH_UID;
  const persistence = createFirestoreRestHostSessionPersistence({
    client,
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    getAuthenticatedUid: async () => linkedAuthUid,
    resolveOwnerActorInTransaction: identityAdapter.resolveOwnerActorInTransaction,
    mapBrewSessionDraft,
    validateBrewSessionRecord
  });

  const hostAuthority = createHostSessionAuthority({
    persistence,
    timerAuthority: { commitTransition: async () => { throw new Error("TIMER_NOT_USED_IN_CREATE_TEST"); } },
    readServerUtcMs: async () => NOW_MS
  });

  const created = await hostAuthority.createBrewSession({
    sessionId,
    operationId: "host-linked-local-actor-create-001",
    sessionDraft: { brew_type: "POUR_OVER" }
  });
  assert.equal(created.sessionId, sessionId);
  assert.equal(created.sessionDocumentId, sessionDocumentId);
  assert.equal(created.ownerActorId, localActorId);
  assert.equal(created.gateStatus, "OPEN");

  const verified = await client.runTransaction(async tx => ({
    parent: await tx.getDocument({ documentPath: "brew_sessions/" + sessionId }),
    gate: await tx.getDocument({
      documentPath: "brew_sessions/" + sessionId + "/host_session_gate/current"
    })
  }));
  assert.equal(decodeFields(verified.result.parent.fields).brew_session_id, sessionId);
  assert.equal(decodeFields(verified.result.parent.fields).owner_actor_id, localActorId);
  assert.equal(decodeFields(verified.result.gate.fields).owner_actor_id, localActorId);
  assert.equal(decodeFields(verified.result.gate.fields).status, "OPEN");
  assert.ok(verified.result.parent.name.endsWith("/documents/brew_sessions/" + sessionId),
    "Firestore document ID must exactly equal the logical BrewSession ID");
});

test("Local Actor account link in PENDING_ACTIVATION cannot create BrewSession or OPEN Gate", async () => {
  const client = createClient();
  const localActorId = "local_host_inactive_001";
  const sessionId = "host-linked-local-actor-inactive";
  const linkedAuthUid = "synthetic-auth-uid-local-host-inactive";
  const linkedOwnerId = "usr1_" + "C".repeat(42) + "A";
  await seedLocalActorLinkedIdentity(client, {
    localActorId,
    authUid: linkedAuthUid,
    ownerUserId: linkedOwnerId,
    lifecycleStatus: "PENDING_ACTIVATION"
  });

  const identityAdapter = createLinkedIdentityAdapter(client, localActorId);
  const persistence = createFirestoreRestHostSessionPersistence({
    client,
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    getAuthenticatedUid: async () => linkedAuthUid,
    resolveOwnerActorInTransaction: identityAdapter.resolveOwnerActorInTransaction,
    mapBrewSessionDraft,
    validateBrewSessionRecord
  });
  const hostAuthority = createHostSessionAuthority({
    persistence,
    timerAuthority: { commitTransition: async () => { throw new Error("TIMER_NOT_USED_IN_CREATE_TEST"); } },
    readServerUtcMs: async () => NOW_MS
  });

  await assert.rejects(hostAuthority.createBrewSession({
    sessionId,
    operationId: "host-linked-local-actor-inactive-001",
    sessionDraft: { brew_type: "POUR_OVER" }
  }), /USER_ACCOUNT_NOT_ACTIVE/);

  const read = await client.runTransaction(async tx => ({
    parent: await tx.getDocument({ documentPath: "brew_sessions/" + sessionId }),
    gate: await tx.getDocument({
      documentPath: "brew_sessions/" + sessionId + "/host_session_gate/current"
    })
  }));
  assert.equal(read.result.parent, null);
  assert.equal(read.result.gate, null);
});
