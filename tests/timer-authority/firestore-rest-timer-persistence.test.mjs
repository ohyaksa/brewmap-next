import test from "node:test";
import assert from "node:assert/strict";
import { createTimerAuthorityService } from "../../tools/timer-authority/src/timer-authority-service.mjs";
import { createFirestoreRestTimerPersistence } from "../../tools/timer-authority/src/firestore-rest-timer-persistence.mjs";
import {createFirestoreRestHostSessionPersistence} from "../../tools/timer-authority/src/firestore-rest-host-session-persistence.mjs";
import {createHostSessionAuthority} from "../../tools/host-session-authority/src/host-session-authority.mjs";
import {createBrewSessionDraftMapper} from "../../tools/timer-authority/src/brew-session-mapper.mjs";

function toValue(value) {
  if (value === null) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") return Number.isSafeInteger(value)
    ? { integerValue: String(value) }
    : { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(toValue) } };
  return { mapValue: { fields: toFields(value) } };
}
function toFields(value) {
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toValue(item)]));
}
function fromValue(value) {
  if ("stringValue" in value) return value.stringValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("booleanValue" in value) return value.booleanValue;
  if ("nullValue" in value) return null;
  if ("mapValue" in value) return fromFields(value.mapValue.fields || {});
  if ("arrayValue" in value) return (value.arrayValue.values || []).map(fromValue);
  throw new Error("UNSUPPORTED_TEST_VALUE");
}
function fromFields(fields) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, fromValue(value)]));
}

function createMemoryFirestoreRestClient() {
  const documents = new Map();
  let version = 0;
  let lastWriteCount = 0;

  async function runTransaction(work) {
    lastWriteCount = 0;
    const writes = [];
    let writesStarted = false;
    const tx = {
      async getDocument({ documentPath }) {
        if (writesStarted) throw new Error("FAKE_READ_AFTER_WRITE");
        const name = "projects/p/databases/(default)/documents/" + documentPath;
        return documents.get(name) || null;
      },
      async runQuery({ parentDocumentPath, collectionId }) {
        if (writesStarted) throw new Error("FAKE_READ_AFTER_WRITE");
        const parent = "projects/p/databases/(default)/documents/" + parentDocumentPath +
          "/" + collectionId + "/";
        return [...documents.values()]
          .filter((document) => document.name.startsWith(parent))
          .sort((left, right) =>
            Number(left.fields.sequence.integerValue) - Number(right.fields.sequence.integerValue));
      },
      stageWrite(write) {
        writesStarted = true;
        writes.push(write);
      },
    };

    const result = await work(tx);
    for (const write of writes) {
      const update = write.update;
      const prior = documents.get(update.name);
      if (write.currentDocument?.exists === false && prior) {
        const error = new Error("ALREADY_EXISTS");
        error.status = "ABORTED";
        throw error;
      }
      if (write.currentDocument?.updateTime && prior?.updateTime !== write.currentDocument.updateTime) {
        const error = new Error("UPDATE_TIME_CONFLICT");
        error.status = "ABORTED";
        throw error;
      }
      version += 1;
      documents.set(update.name, {
        name: update.name,
        fields: update.fields,
        updateTime: "2026-11-28T00:00:" + String(version).padStart(2, "0") + "Z",
      });
    }
    lastWriteCount = writes.length;
    return { result, commit: writes.length ? { commitTime: "2026-11-28T00:00:00Z" } : null, attempts: 1 };
  }

  return {
    client: { runTransaction },
    documents,
    get lastWriteCount() { return lastWriteCount; },
    seed(relativePath, fields) {
      version += 1;
      const name = "projects/p/databases/(default)/documents/" + relativePath;
      documents.set(name, {
        name,
        fields: toFields(fields),
        updateTime: "2026-11-28T00:00:" + String(version).padStart(2, "0") + "Z",
      });
    },
  };
}

function createFixture({
  oneToOneVerified = true,
  includeGate = true,
  hostCancelGateIntegrationVerified = true,
  actorStatus = "active",
} = {}) {
  const memory = createMemoryFirestoreRestClient();
  memory.seed("actors/actor-1", {
    actor_id: "actor-1",
    actor_type: "person",
    display_name: "Timer Test Actor",
    status: actorStatus,
    created_at: "2026-11-28T14:00:00.000Z",
  });
  memory.seed("brew_sessions/session-1", {
    brew_session_id: "session-1",
    owner_actor_id: "actor-1",
  });
  if (includeGate) {
  // Host/BrewSession initialization owns creation of the initial OPEN Gate.
    memory.seed("brew_sessions/session-1/host_session_gate/current", {
      extension_id: "BM-SDB-RAE",
      extension_version: "1.0.0",
      brew_session_id: "session-1",
      owner_actor_id: "actor-1",
      gate_revision: 0,
      status: "OPEN",
      winner_kind: null,
      winning_operation_id: null,
      request_fingerprint: null,
      committed_at_server_utc_ms: null,
      result: null,
    });
  
  }
  const persistence = createFirestoreRestTimerPersistence({
    client: memory.client,
    projectId: "p",
    databaseId: "(default)",
    getAuthenticatedUid: async () => "auth-1",
    resolveOwnerActorInTransaction: async ({ tx, authUid }) => {
      const actor = await tx.getDocument({ documentPath: "actors/actor-1" });
      const status = actor?.fields?.status;
      const actorStatusValue = status?.stringValue ?? status;
      return {
        authUid,
        ownerUserId: "user-1",
        ownerActorId: "actor-1",
        lifecycleStatus: "ACTIVE",
        identityMappingVerified: oneToOneVerified,
        actorOwnershipVerified: oneToOneVerified,
        actorStatusVerified: actorStatusValue === "active",
        oneToOneVerified,
      };
    },
    now: () => 1_800_000_000_000,
    // Synthetic unit fixture only; remote Host Cancel writer integration remains unverified.
    hostCancelGateIntegrationVerified,
  });
  let serverUtc = 1_800_000_000_000;
  let eventCounter = 0;
  const service = createTimerAuthorityService({
    getAuthenticatedOwnerId: () => persistence.resolveAuthenticatedOwnerId(),
    persistence,
    readServerUtcMs: async () => serverUtc,
    createEventId: async () => "event-" + (++eventCounter),
  });
  return {
    memory,
    persistence,
    service,
    setServerUtc(value) { serverUtc = value; },
  };
}

test("Timer START atomically stages shared Gate, Event, Head and Operation", async () => {
  const { memory, service } = createFixture();
  const result = await service.commitTransition({
    sessionId: "session-1",
    command: "START",
    operationId: "op-start-1",
    expectedSequence: 0,
  });

  assert.equal(result.verification, "SERVER_CONFIRMED");
  assert.equal(result.sequence, 1);
  assert.equal(memory.lastWriteCount, 4);
  assert.equal(memory.documents.has(
    "projects/p/databases/(default)/documents/brew_sessions/session-1/host_session_gate/current",
  ), true);
  assert.equal(memory.documents.has(
    "projects/p/databases/(default)/documents/brew_sessions/session-1/timer_lifecycle/current",
  ), true);
  assert.equal(memory.documents.has(
    "projects/p/databases/(default)/documents/brew_sessions/session-1/timer_lifecycle_events/s0000000000000001",
  ), true);
  assert.equal(memory.documents.has(
    "projects/p/databases/(default)/documents/brew_sessions/session-1/timer_operations/op1_b3Atc3RhcnQtMQ",
  ), true);
});

test("actual 03_4 Service drives START, PAUSE, RESUME and STOP through one REST transaction adapter", async () => {
  const { memory, service } = createFixture();
  const start = await service.commitTransition({
    sessionId: "session-1", command: "START", operationId: "op-start-sequence", expectedSequence: 0,
  });
  const pause = await service.commitTransition({
    sessionId: "session-1", command: "PAUSE", operationId: "op-pause-sequence", expectedSequence: 1,
  });
  const resume = await service.commitTransition({
    sessionId: "session-1", command: "RESUME", operationId: "op-resume-sequence", expectedSequence: 2,
  });
  const stop = await service.commitTransition({
    sessionId: "session-1", command: "STOP", operationId: "op-stop-sequence", expectedSequence: 3,
  });

  assert.deepEqual(
    [start.event.type, pause.event.type, resume.event.type, stop.event.type],
    ["START", "PAUSE", "RESUME", "STOP"],
  );
  assert.deepEqual(
    [start.sequence, pause.sequence, resume.sequence, stop.sequence],
    [1, 2, 3, 4],
  );
  assert.equal(memory.lastWriteCount, 3, "non-START lifecycle transitions do not rewrite the winning Gate");
  const gateDoc = memory.documents.get(
    "projects/p/databases/(default)/documents/brew_sessions/session-1/host_session_gate/current",
  );
  assert.equal(fromFields(gateDoc.fields).status, "START_COMMITTED");
  const lifecycle = await service.readLifecycle({ sessionId: "session-1" });
  assert.equal(lifecycle.authoritativeLastSequence, 4);
  assert.deepEqual(lifecycle.events.map((event) => event.type), ["START", "PAUSE", "RESUME", "STOP"]);
});

test("same Operation ID and same request returns exact original result before sequence comparison", async () => {
  const { memory, service } = createFixture();
  const first = await service.commitTransition({
    sessionId: "session-1",
    command: "START",
    operationId: "same-op",
    expectedSequence: 0,
  });
  const writesAfterFirst = memory.lastWriteCount;
  const replay = await service.commitTransition({
    sessionId: "session-1",
    command: "START",
    operationId: "same-op",
    expectedSequence: 0,
  });

  assert.deepEqual(replay, first);
  assert.equal(memory.lastWriteCount, 0);
  assert.equal(writesAfterFirst, 4);
  assert.equal(memory.documents.size, 4 + 2); // Actor + parent Session + Gate + Head + Event + Operation
});

test("same Operation ID with a different request is rejected without writes", async () => {
  const { memory, service } = createFixture();
  await service.commitTransition({
    sessionId: "session-1",
    command: "START",
    operationId: "same-op",
    expectedSequence: 0,
  });
  await assert.rejects(
    service.commitTransition({
      sessionId: "session-1",
      command: "PAUSE",
      operationId: "same-op",
      expectedSequence: 1,
    }),
    (error) => error.code === "OPERATION_ID_CONFLICT",
  );
  assert.equal(memory.lastWriteCount, 0);
});

test("non-unique Actor mapping fails closed before any Timer write", async () => {
  const { memory, service } = createFixture({ oneToOneVerified: false });
  await assert.rejects(
    service.commitTransition({
      sessionId: "session-1",
      command: "START",
      operationId: "blocked-op",
      expectedSequence: 0,
    }),
    (error) => error.code === "OWNER_ACTOR_MAPPING_UNVERIFIED",
  );
  assert.equal(memory.documents.size, 3); // Actor + parent Session + Gate
});

test("pre-start Host Cancel winner blocks Timer START with no Timer writes", async () => {
  const { memory, service } = createFixture();
  memory.seed("brew_sessions/session-1/host_session_gate/current", {
    extension_id: "BM-SDB-RAE",
    extension_version: "1.0.0",
    brew_session_id: "session-1",
    owner_actor_id: "actor-1",
    gate_revision: 1,
    status: "CANCEL_COMMITTED",
    winner_kind: "HOST_CANCEL",
    winning_operation_id: "host-cancel-1",
    request_fingerprint: "a".repeat(64),
    committed_at_server_utc_ms: 1_800_000_000_000,
    result: { command: "HOST_CANCEL", operationId: "host-cancel-1" },
  });

  await assert.rejects(
    service.commitTransition({
      sessionId: "session-1",
      command: "START",
      operationId: "blocked-start",
      expectedSequence: 0,
    }),
    (error) => error.code === "HOST_CANCEL_WON",
  );
  assert.equal(memory.lastWriteCount, 0);
  assert.equal(memory.documents.size, 3); // Actor + parent Session + Gate
});

test("BrewSession logical ID is the physical Firestore document ID", async () => {
  const { memory, service } = createFixture();
  const result = await service.commitTransition({
    sessionId: "session-1",
    command: "START",
    operationId: "op-direct-session-id",
    expectedSequence: 0,
  });

  assert.equal(result.verification, "SERVER_CONFIRMED");
  const documentRoot = "projects/p/databases/(default)/documents/";
  assert.ok(memory.documents.has(documentRoot + "brew_sessions/session-1/timer_lifecycle/current"));
  assert.ok(memory.documents.has(documentRoot + "brew_sessions/session-1/host_session_gate/current"));
});

test("missing, inactive, or unknown Actor status fails closed before Timer writes", async () => {
  for (const actorStatus of ["inactive", "ACTIVE", "unknown", null]) {
    const { memory, service } = createFixture({ actorStatus });
    await assert.rejects(
      service.commitTransition({
        sessionId: "session-1",
        command: "START",
        operationId: "op-invalid-actor-status",
        expectedSequence: 0,
      }),
      (error) => error.code === "ACTOR_STATUS_UNVERIFIED",
    );
    assert.equal(memory.lastWriteCount, 0);
  }
});

test("missing HostSessionGate fails closed instead of assuming OPEN", async () => {
  const { memory, service } = createFixture({ includeGate: false });
  await assert.rejects(
    service.commitTransition({
      sessionId: "session-1",
      command: "START",
      operationId: "missing-gate-start",
      expectedSequence: 0,
    }),
    (error) => error.code === "HOST_SESSION_GATE_UNAVAILABLE",
  );
  assert.equal(memory.lastWriteCount, 0);
  assert.equal(memory.documents.size, 2); // Actor + parent Session
});

test("Timer START remains blocked until Host Cancel writer integration is verified", async () => {
  const { memory, service } = createFixture({ hostCancelGateIntegrationVerified: false });
  await assert.rejects(
    service.commitTransition({
      sessionId: "session-1",
      command: "START",
      operationId: "unverified-host-writer-start",
      expectedSequence: 0,
    }),
    (error) => error.code === "HOST_CANCEL_GATE_WRITER_UNVERIFIED",
  );
  assert.equal(memory.lastWriteCount, 0);
  assert.equal(memory.documents.size, 3); // Actor + parent Session + Gate
});

test("account-native Host parent and Gate, Timer lifecycle, replay, cancellation and cross-owner access",async()=>{
 const memory=createMemoryFirestoreRestClient(),owner="usr1_"+"A".repeat(43),uid="account-uid",foreign="usr1_"+"B".repeat(42)+"A";
 let current=owner,status="ACTIVE",clock=1800000000000,seq=0;
 const resolveAccountRecordScopeInTransaction=async({authUid})=>({authUid,ownerUserId:current,lifecycleStatus:status,identityMappingVerified:true,legacyRecordOwnerId:null,legacyRecordReferenceVerified:false});
 const config={client:memory.client,projectId:"p",getAuthenticatedUid:async()=>uid,resolveAccountRecordScopeInTransaction,resolveOwnerActorInTransaction:async()=>{throw Error("ACTOR_LOOKUP_FORBIDDEN");}};
 const persistence=createFirestoreRestTimerPersistence({...config,now:()=>clock,hostCancelGateIntegrationVerified:true});
 const timer=createTimerAuthorityService({getAuthenticatedOwnerId:persistence.resolveAuthenticatedOwnerId,persistence,readServerUtcMs:()=>clock,createEventId:()=>String(++seq)});
 const hostPersistence=createFirestoreRestHostSessionPersistence({...config,mapBrewSessionDraft:createBrewSessionDraftMapper({now:()=>1800000000000}),validateBrewSessionRecord:r=>({valid:r.owner_user_id===owner}),getDeviceMasterDocumentPath:({deviceId})=>"brewing_devices/"+deviceId});
 const host=createHostSessionAuthority({persistence:hostPersistence,timerAuthority:timer,readServerUtcMs:()=>clock});
 memory.seed("brewing_devices/device",{device_id:"device",status:"active"});
 const draft={brew_type:"single",device_id:"device",plan_snapshot:{parameters:{},pour_events:[]}};
 const create={sessionId:"native",operationId:"create",sessionDraft:draft};
 const created=await host.createBrewSession(create);assert.equal(created.ownerUserId,owner);assert.equal(memory.lastWriteCount,2);
 assert.equal((await host.createBrewSession(create)).replay,true);assert.equal(memory.lastWriteCount,0);
 const start={sessionId:"native",command:"START",operationId:"start",expectedSequence:0};
 const started=await timer.commitTransition(start);assert.equal(memory.lastWriteCount,4);
 assert.deepEqual(await timer.commitTransition(start),started);assert.equal(memory.lastWriteCount,0);
 clock+=1000;await timer.commitTransition({sessionId:"native",command:"PAUSE",operationId:"pause",expectedSequence:1});
 clock+=1000;await timer.commitTransition({sessionId:"native",command:"RESUME",operationId:"resume",expectedSequence:2});
 clock+=2000;await timer.commitTransition({sessionId:"native",command:"STOP",operationId:"stop",expectedSequence:3});
 const stopped=await memory.client.runTransaction(tx=>persistence.readStoppedSessionInTransaction(tx,{ownerId:owner,sessionId:"native"}));assert.equal(stopped.result.terminal.elapsedMs,3000);assert.equal(stopped.result.ownerUserId,owner);
 for(const [name,document] of memory.documents)if(name.includes("/brew_sessions/native")){assert.equal(document.fields.owner_user_id.stringValue,owner);assert.equal(Object.hasOwn(document.fields,"owner_actor_id"),false);if(name.includes("/brew_sessions/native/"))assert.equal(document.fields.extension_version.stringValue,"1.1.0");}
 current=foreign;await assert.rejects(timer.readLifecycle({sessionId:"native"}),/SESSION_ACCESS_DENIED/);await assert.rejects(host.createBrewSession(create),/SESSION_ACCESS_DENIED/);current=owner;
 status="SUSPENDED";await assert.rejects(timer.readLifecycle({sessionId:"native"}),/ACCOUNT_RECORD_SCOPE_UNVERIFIED/);status="ACTIVE";
 await host.createBrewSession({...create,sessionId:"cancel-native"});await host.cancelSession({sessionId:"cancel-native",operationId:"cancel"});
 await assert.rejects(timer.commitTransition({...start,sessionId:"cancel-native"}));assert.equal(memory.lastWriteCount,0);
});
