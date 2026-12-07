import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {createCommittedGateReader} from "../../tools/timer-authority/src/committed-motion-pair-reader.mjs";
import { createFirestoreRestTransactionClient } from "../../tools/database/src/firestore-rest-transaction-client.mjs";
import { createUserAccountActorBindingAdapter } from "../../tools/database/src/user-account-actor-binding.mjs";
import { createFirestoreRestHostSessionPersistence } from "../../tools/timer-authority/src/firestore-rest-host-session-persistence.mjs";
import { createFirestoreRestTimerPersistence } from "../../tools/timer-authority/src/firestore-rest-timer-persistence.mjs";
import { createTimerAuthorityService } from "../../tools/timer-authority/src/timer-authority-service.mjs";
import { createHostSessionAuthority } from "../../tools/host-session-authority/src/host-session-authority.mjs";

const PROJECT_ID = "demo-brewmap-next";
const EMULATOR_ROOT = "http://127.0.0.1:8080";
const DATABASE_ID = "(default)";
const AUTH_UID = "synthetic-auth-uid-1";
const OWNER_USER_ID = "usr1_" + "A".repeat(43);
const ACTOR_ID = "synthetic-actor-1";
const SESSION_ID = "host-session-emulator-1";
const CANCEL_OPERATION_ID = "host-cancel-emulator-1";
const NOW_MS = 1_800_000_000_000;
const DEVICE_ID = "DEV-BLUE-BOTTLE-DRIPPER";
// Explicit Emulator-only locator; Production physical mapping remains unapproved.
const DEVICE_MASTER_TEST_PATH = (deviceId) => "brewing_devices/" + deviceId;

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

async function identityResolver({ tx, authUid }) {
  if (!tx || authUid !== AUTH_UID) throw new Error("SYNTHETIC_IDENTITY_FIXTURE_MISMATCH");
  const actor = await tx.getDocument({ documentPath: "actors/" + ACTOR_ID });
  const fields = actor?.fields || {};
  return {
    authUid,
    ownerUserId: OWNER_USER_ID,
    ownerActorId: ACTOR_ID,
    lifecycleStatus: "ACTIVE",
    identityMappingVerified: true,
    actorOwnershipVerified: true,
    actorStatusVerified: fields.status?.stringValue === "active",
    oneToOneVerified: true,
  };
}

function mapBrewSessionDraft({ sessionId, ownerActorId, sessionDraft }) {
  return {
    brew_session_id: sessionId,
    owner_actor_id: ownerActorId,
    brew_type: sessionDraft.brew_type,
    device_id: sessionDraft.device_id,
    plan_snapshot: sessionDraft.plan_snapshot,
    execution_events: [],
    session_status: "committed",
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

async function seedDeviceMaster() {
  const client = createClient();
  const path = DEVICE_MASTER_TEST_PATH(DEVICE_ID);
  await client.runTransaction(async (tx) => {
    const existing = await tx.getDocument({ documentPath: path });
    if (existing) {
      if (existing.fields?.device_id?.stringValue !== DEVICE_ID) {
        throw new Error("HOST_EMULATOR_DEVICE_FIXTURE_MISMATCH");
      }
      return;
    }
    tx.stageWrite({
      update: {
        name: "projects/" + PROJECT_ID + "/databases/" + DATABASE_ID + "/documents/" + path,
        fields: encodeFields({ device_id: DEVICE_ID }),
      },
      currentDocument: { exists: false },
    });
  });
}

before(async () => { await clearDatabase(); await seedDeviceMaster(); });
after(async () => { await clearDatabase(); });

test("actual 03_4 HostSessionAuthority uses 02 REST transactions for create, cancel, replay and shared Timer Gate", async () => {
  const client = createClient();
  await client.runTransaction(async (tx) => {
    tx.stageWrite({
      update: {
        name: "projects/" + PROJECT_ID + "/databases/" + DATABASE_ID + "/documents/actors/" + ACTOR_ID,
        fields: encodeFields({
          actor_id: ACTOR_ID,
          actor_type: "person",
          display_name: "Synthetic Emulator Actor",
          status: "active",
          created_at: new Date(NOW_MS).toISOString(),
        }),
      },
      currentDocument: { exists: false },
    });
  });

  const getAuthenticatedUid = async () => AUTH_UID;
  const persistence = createFirestoreRestHostSessionPersistence({
    client,
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    getAuthenticatedUid,
    resolveOwnerActorInTransaction: identityResolver,
    mapBrewSessionDraft,
    validateBrewSessionRecord,
    getDeviceMasterDocumentPath: ({ deviceId }) => DEVICE_MASTER_TEST_PATH(deviceId),
  });

  const timerPersistence = createFirestoreRestTimerPersistence({
    client,
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    getAuthenticatedUid,
    resolveOwnerActorInTransaction: identityResolver,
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
    sessionDraft: {
      brew_type: "single",
      device_id: DEVICE_ID,
      plan_snapshot: { parameters: {}, pour_events: [] },
    },
  });
  assert.equal(created.sessionId, SESSION_ID);
  assert.equal(created.gateStatus, "OPEN");

  const createReplay = await hostAuthority.createBrewSession({
    sessionId: SESSION_ID,
    operationId: "host-create-emulator-1",
    sessionDraft: {
      brew_type: "single",
      device_id: DEVICE_ID,
      plan_snapshot: { parameters: {}, pour_events: [] },
    },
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
          status: "active",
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
    mapBrewSessionDraft,
    validateBrewSessionRecord,
    getDeviceMasterDocumentPath: ({ deviceId }) => DEVICE_MASTER_TEST_PATH(deviceId),
  });
  const timerPersistence = createFirestoreRestTimerPersistence({
    client,
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    getAuthenticatedUid,
    resolveOwnerActorInTransaction: identityResolver,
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
    sessionDraft: {
      brew_type: "single",
      device_id: DEVICE_ID,
      plan_snapshot: { parameters: {}, pour_events: [] },
    },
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
    sessionDraft: {
      brew_type: "single",
      device_id: DEVICE_ID,
      plan_snapshot: { parameters: {}, pour_events: [] },
    },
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
  });
}

async function seedLocalActorLinkedIdentity(client, {
  localActorId,
  authUid = AUTH_UID,
  ownerUserId = OWNER_USER_ID,
  lifecycleStatus = "ACTIVE",
  actorStatus = "active"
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

test("Local Actor account link drives actual 03_4 HostSessionAuthority create through the same 02 REST transaction", async () => {
  const client = createClient();
  const localActorId = "local_host_integrated_001";
  const sessionId = "host-linked-local-actor-session";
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
    validateBrewSessionRecord,
    getDeviceMasterDocumentPath: ({ deviceId }) => DEVICE_MASTER_TEST_PATH(deviceId)
  });

  const hostAuthority = createHostSessionAuthority({
    persistence,
    timerAuthority: { commitTransition: async () => { throw new Error("TIMER_NOT_USED_IN_CREATE_TEST"); } },
    readServerUtcMs: async () => NOW_MS
  });

  const created = await hostAuthority.createBrewSession({
    sessionId,
    operationId: "host-linked-local-actor-create-001",
    sessionDraft: {
      brew_type: "single",
      device_id: DEVICE_ID,
      plan_snapshot: { parameters: {}, pour_events: [] },
    }
  });
  assert.equal(created.sessionId, sessionId);
  assert.equal(created.ownerActorId, localActorId);
  assert.equal(created.gateStatus, "OPEN");

  const verified = await client.runTransaction(async tx => ({
    parent: await tx.getDocument({ documentPath: "brew_sessions/" + sessionId }),
    gate: await tx.getDocument({
      documentPath: "brew_sessions/" + sessionId + "/host_session_gate/current"
    }),
  }));
  assert.equal(decodeFields(verified.result.parent.fields).brew_session_id, sessionId);
  assert.equal(decodeFields(verified.result.parent.fields).owner_actor_id, localActorId);
  assert.equal(decodeFields(verified.result.gate.fields).owner_actor_id, localActorId);
  assert.equal(decodeFields(verified.result.gate.fields).status, "OPEN");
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
    validateBrewSessionRecord,
    getDeviceMasterDocumentPath: ({ deviceId }) => DEVICE_MASTER_TEST_PATH(deviceId)
  });
  const hostAuthority = createHostSessionAuthority({
    persistence,
    timerAuthority: { commitTransition: async () => { throw new Error("TIMER_NOT_USED_IN_CREATE_TEST"); } },
    readServerUtcMs: async () => NOW_MS
  });

  await assert.rejects(hostAuthority.createBrewSession({
    sessionId,
    operationId: "host-linked-local-actor-inactive-001",
    sessionDraft: {
      brew_type: "single",
      device_id: DEVICE_ID,
      plan_snapshot: { parameters: {}, pour_events: [] },
    }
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

test("isolated mapped plan persists with Host Gate before server-confirmed Timer projection", async () => {
  const {reviewManualPourSnapshot}=await import("../../tools/host-session-client/src/plan-snapshot-mapping-review.mjs");
  const {fixture}=await import("../host-session-client/plan-snapshot-review-fixture.mjs");
  const {createTimerCore}=await import("../../public/brewmotion/timer-core.mjs");
  const {RendererTimerRuntimeBridge}=await import("../../public/brewmotion/timer-runtime-bridge.mjs");
  const client=createClient();await ensureActor(client);
  const sessionId="host-mapped-snapshot-demo";
  const {hostAuthority,timerAuthority}=createAuthorities(client,sessionId,"unused-cancel-mapped");
  const draft=reviewManualPourSnapshot(fixture()).candidateSessionDraft;
  const request={sessionId,operationId:"host-create-mapped-demo",sessionDraft:draft};
  const saved=await hostAuthority.createBrewSession(request);
  assert.equal(saved.gateStatus,"OPEN");
  const read=async()=> (await client.runTransaction(async tx=>({
   parent:decodeFields((await tx.getDocument({documentPath:"brew_sessions/"+sessionId})).fields),
   gate:decodeFields((await tx.getDocument({documentPath:"brew_sessions/"+sessionId+"/host_session_gate/current"})).fields)
  }))).result;
  const initial=await read();assert.deepEqual(initial.parent.plan_snapshot,draft.plan_snapshot);assert.equal(initial.gate.status,"OPEN");
  assert.equal((await hostAuthority.createBrewSession(request)).replay,true);
  const core=createTimerCore({sessionId,authority:timerAuthority});
  const bridge=new RendererTimerRuntimeBridge();
  try{
   const reconciliation=await core.reconcile();assert.equal(reconciliation.status,"SERVER_CONFIRMED");
   assert.equal(bridge.connect({sessionId,timerCore:core,reconciliation}).connected,true);
   const started=await core.start("timer-start-mapped-demo");assert.equal(started.status,"CONFIRMED");
   assert.equal(bridge.projection.verification,"SERVER_CONFIRMED");assert.equal(bridge.projection.status,"RUNNING");
   const stopped=await core.stop("timer-stop-mapped-demo");assert.equal(stopped.status,"CONFIRMED");
   assert.equal(bridge.projection.status,"STOPPED");
   const final=await read();assert.deepEqual(final.parent.plan_snapshot,initial.parent.plan_snapshot);assert.equal(final.gate.status,"START_COMMITTED");
  }finally{core.dispose();bridge.dispose();}
});

test("cancelled mapped session stays immutable while a revised session starts independently", async () => {
  const {reviewManualPourSnapshot}=await import("../../tools/host-session-client/src/plan-snapshot-mapping-review.mjs");
  const {fixture}=await import("../host-session-client/plan-snapshot-review-fixture.mjs");
  const client=createClient();await ensureActor(client);
  const first="host-cancel-revision-old",next="host-cancel-revision-new";
  const {hostAuthority,timerAuthority}=createAuthorities(client,first,"cancel-revision-old");
  const original=reviewManualPourSnapshot(fixture()).candidateSessionDraft;
  const changed=fixture();changed.plan.analysis.waterTempC=94;
  const revised=reviewManualPourSnapshot(changed).candidateSessionDraft;
  const read=async(sessionId)=>(await client.runTransaction(async tx=>{
    const parent=await tx.getDocument({documentPath:"brew_sessions/"+sessionId});
    const gate=await tx.getDocument({documentPath:"brew_sessions/"+sessionId+"/host_session_gate/current"});
    const events=await tx.runQuery({parentDocumentPath:"brew_sessions/"+sessionId,collectionId:"timer_lifecycle_events",structuredQuery:{from:[{collectionId:"timer_lifecycle_events"}]}});
    return {parent:decodeFields(parent.fields),gate:decodeFields(gate.fields),eventCount:events.length};
  })).result;
  const firstRequest={sessionId:first,operationId:"create-revision-old",sessionDraft:original};
  await hostAuthority.createBrewSession(firstRequest);
  const cancel={sessionId:first,operationId:"cancel-revision-old",reason:"USER_CANCELLED"};
  await hostAuthority.cancelSession(cancel);
  const before=await read(first);
  assert.equal(before.gate.status,"CANCEL_COMMITTED");assert.equal(before.eventCount,0);
  assert.deepEqual(before.parent.plan_snapshot,original.plan_snapshot);
  await assert.rejects(timerAuthority.commitTransition({sessionId:first,command:"START",operationId:"start-revision-old",expectedSequence:0}));
  const nextRequest={sessionId:next,operationId:"create-revision-new",sessionDraft:revised};
  const created=await hostAuthority.createBrewSession(nextRequest);
  assert.equal(created.gateStatus,"OPEN");
  await timerAuthority.commitTransition({sessionId:next,command:"START",operationId:"start-revision-new",expectedSequence:0});
  const after=await read(next);
  assert.equal(after.gate.status,"START_COMMITTED");assert.equal(after.eventCount,1);
  assert.deepEqual(after.parent.plan_snapshot,revised.plan_snapshot);
  assert.notDeepEqual(after.parent.plan_snapshot,before.parent.plan_snapshot);
  assert.equal((await hostAuthority.cancelSession(cancel)).replay,true);
  assert.deepEqual(await read(first),before);
});

test("read-only Gate recovery observes the actual shared Firestore winner without modifying parent or Gate",async()=>{
 const client=createClient();await ensureActor(client);
 const read=createCommittedGateReader({client,projectId:PROJECT_ID,resolveOwnerActorInTransaction:identityResolver,validateDefinition:(name,r)=>name==="BrewSession"&&validateBrewSessionRecord(r).valid===true});
 const sessionId="host-cross-device-read",inputHash="a".repeat(64),{hostAuthority,timerAuthority}=createAuthorities(client,sessionId,"cancel-cross-device");
 await hostAuthority.createBrewSession({sessionId,operationId:"create-cross-device",sessionDraft:{brew_type:"single",device_id:DEVICE_ID,plan_snapshot:{parameters:{},pour_events:[],calculation_result_ref:{input_hash:inputHash}}}});
 assert.deepEqual(await read({verifiedUid:AUTH_UID,sessionId}),{sessionId,inputHash,gateStatus:"OPEN"});
 const outcomes=await Promise.allSettled([hostAuthority.cancelSession({sessionId,operationId:"cancel-cross-device"}),timerAuthority.commitTransition({sessionId,command:"START",operationId:"start-cross-device",expectedSequence:0})]);
 assert.equal(outcomes.filter(x=>x.status==="fulfilled").length,1);
 const state=()=>client.runTransaction(async tx=>({parent:await tx.getDocument({documentPath:"brew_sessions/"+sessionId}),gate:await tx.getDocument({documentPath:"brew_sessions/"+sessionId+"/host_session_gate/current"})}));
 const before=await state(),gateStatus=before.result.gate.fields.status.stringValue;
 assert.ok(["START_COMMITTED","CANCEL_COMMITTED"].includes(gateStatus));
 for(let i=0;i<2;i++)assert.deepEqual(await read({verifiedUid:AUTH_UID,sessionId}),{sessionId,inputHash,gateStatus});
 await assert.rejects(read({verifiedUid:"foreign-uid",sessionId}));
 assert.deepEqual((await state()).result,before.result);
});

test("confirmed cancellation defeats pending START and exposes empty authoritative lifecycle for safe recovery",async()=>{
 const client=createClient();await ensureActor(client);
 const sessionId="host-cancel-empty-lifecycle",inputHash="d".repeat(64),{hostAuthority,timerAuthority}=createAuthorities(client,sessionId,"cancel-empty-lifecycle");
 const read=createCommittedGateReader({client,projectId:PROJECT_ID,resolveOwnerActorInTransaction:identityResolver,validateDefinition:(name,r)=>name==="BrewSession"&&validateBrewSessionRecord(r).valid===true});
 await hostAuthority.createBrewSession({sessionId,operationId:"create-empty-lifecycle",sessionDraft:{brew_type:"single",device_id:DEVICE_ID,plan_snapshot:{parameters:{},pour_events:[],calculation_result_ref:{input_hash:inputHash}}}});
 await hostAuthority.cancelSession({sessionId,operationId:"cancel-empty-lifecycle"});
 const state=()=>client.runTransaction(async tx=>({parent:await tx.getDocument({documentPath:"brew_sessions/"+sessionId}),gate:await tx.getDocument({documentPath:"brew_sessions/"+sessionId+"/host_session_gate/current"}),head:await tx.getDocument({documentPath:"brew_sessions/"+sessionId+"/timer_lifecycle/current"})}));
 const before=await state();
 await assert.rejects(timerAuthority.commitTransition({sessionId,command:"START",operationId:"pending-start-empty",expectedSequence:0}));
 assert.deepEqual(await read({verifiedUid:AUTH_UID,sessionId}),{sessionId,inputHash,gateStatus:"CANCEL_COMMITTED"});
 const proof=await timerAuthority.readLifecycle({sessionId});
 assert.equal(proof.verification,"SERVER_CONFIRMED");assert.equal(proof.sessionId,sessionId);assert.equal(proof.authoritativeLastSequence,0);assert.deepEqual(proof.events,[]);
 assert.deepEqual((await state()).result,before.result);
});
