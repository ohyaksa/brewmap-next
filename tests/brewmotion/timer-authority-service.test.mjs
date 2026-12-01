import test from "node:test";
import assert from "node:assert/strict";
import {
  canonicalTimerAuthorityRequest,
  createTimerAuthorityService,
  fingerprintTimerAuthorityRequest,
} from "../../tools/timer-authority/src/timer-authority-service.mjs";
import { createOpenHostSessionGate } from "../../tools/timer-authority/src/host-session-gate.mjs";

function clone(value) {
  return structuredClone(value);
}

function createMemoryPersistence({
  ownerId = "owner-1",
  ownerScopeId = "actor-owner-1",
  sessionId = "session-1",
  gateAvailable = true,
  failCommit = false,
} = {}) {
  let now = 1000;
  let record = {
    ownerId,
    ownerScopeId,
    sessionId,
    events: [],
    head: null,
    operations: new Map(),
    gate: createOpenHostSessionGate({ ownerScopeId, sessionId }),
  };

  function makeSnapshot(source) {
    return {
      sessionId,
      serverNowUtcMs: now,
      authoritativeLastSequence: source.events.length,
      events: clone(source.events),
      head: clone(source.head),
    };
  }

  const persistence = {
    async readConsistentLifecycle(scope) {
      if (scope.ownerId !== record.ownerId || scope.sessionId !== sessionId) {
        const error = new Error("SESSION_ACCESS_DENIED");
        error.code = "SESSION_ACCESS_DENIED";
        throw error;
      }
      return makeSnapshot(record);
    },

    async runLifecycleTransaction(scope, work) {
      if (scope.ownerId !== record.ownerId || scope.sessionId !== sessionId) {
        const error = new Error("SESSION_ACCESS_DENIED");
        error.code = "SESSION_ACCESS_DENIED";
        throw error;
      }
      const draft = clone(record);
      const tx = {
        async assertSessionOwner(request) {
          const authorized = request.ownerId === draft.ownerId && request.sessionId === draft.sessionId;
          return { authorized, ownerScopeId: authorized ? draft.ownerScopeId : null };
        },
        async readOperation(request) {
          return clone(draft.operations.get(request.operationId) ?? null);
        },
        async readConsistentLifecycle() {
          return makeSnapshot(draft);
        },
        async readHostSessionGate() {
          return gateAvailable ? clone(draft.gate) : null;
        },
        async commitLifecycleTransition({ event, head, operation, gateTransition }) {
          if (failCommit) throw new Error("simulated transaction failure");
          if (gateTransition?.nextGate) draft.gate = clone(gateTransition.nextGate);
          draft.events.push(clone(event));
          draft.head = clone(head);
          draft.operations.set(operation.operationId, clone(operation));
        },
      };
      const result = await work(tx);
      record = draft;
      return clone(result);
    },
  };

  return {
    persistence,
    setNow(value) { now = value; },
    corrupt(mutator) { mutator(record); },
    inspect() { return clone(record); },
  };
}

function makeService(memory, {
  ownerId = "owner-1",
  utc = 1000,
  eventIdPrefix = "event",
  utcProvider,
} = {}) {
  let eventCounter = 0;
  return createTimerAuthorityService({
    getAuthenticatedOwnerId: async () => ownerId,
    persistence: memory.persistence,
    readServerUtcMs: utcProvider ?? (async () => utc),
    createEventId: async () => eventIdPrefix + "-" + (++eventCounter),
  });
}

function command(service, type, operationId, expectedSequence) {
  return service.commitTransition({
    sessionId: "session-1",
    command: type,
    operationId,
    expectedSequence,
  });
}

function assertNoWrites(memory) {
  const state = memory.inspect();
  assert.equal(state.events.length, 0);
  assert.equal(state.head, null);
  assert.equal(state.operations.size, 0);
  assert.equal(state.gate.status, "OPEN");
}

test("canonical request and fingerprint use a versioned deterministic tuple", () => {
  const canonical = canonicalTimerAuthorityRequest({
    sessionId: "session-1",
    command: "START",
    expectedSequence: 0,
  });
  assert.equal(canonical, '["BrewMap.TimerAuthorityRequest",1,"session-1","START",0]');
  assert.match(fingerprintTimerAuthorityRequest(canonical), /^[a-f0-9]{64}$/);
});

test("readLifecycle returns a confirmed full history and authoritative watermark", async () => {
  const memory = createMemoryPersistence();
  const service = makeService(memory);
  const empty = await service.readLifecycle({ sessionId: "session-1" });
  assert.equal(empty.verification, "SERVER_CONFIRMED");
  assert.equal(empty.authoritativeLastSequence, 0);
  assert.deepEqual(empty.events, []);

  await command(service, "START", "op-start", 0);
  memory.setNow(2000);
  const current = await service.readLifecycle({ sessionId: "session-1" });
  assert.equal(current.authoritativeLastSequence, 1);
  assert.equal(current.events.length, 1);
  assert.equal(current.events[0].operationId, "op-start");
  assert.equal(current.serverNowUtcMs, 2000);
  assert.ok(Object.isFrozen(current.events));
});

test("START stages the existing shared gate and atomically commits Event, Head and Operation", async () => {
  const memory = createMemoryPersistence();
  const service = makeService(memory);
  const result = await command(service, "START", "op-start", 0);
  const saved = memory.inspect();
  assert.equal(result.verification, "SERVER_CONFIRMED");
  assert.equal(result.sequence, 1);
  assert.equal(saved.gate.status, "START_COMMITTED");
  assert.equal(saved.gate.winnerKind, "TIMER_START");
  assert.equal(saved.gate.winningOperationId, "op-start");
  assert.equal(saved.gate.ownerScopeId, "actor-owner-1");
  assert.equal(saved.events.length, 1);
  assert.equal(saved.head.status, "RUNNING");
  assert.equal(saved.head.lastSequence, 1);
  assert.equal(saved.operations.size, 1);
  assert.equal("expiresAt" in [...saved.operations.values()][0], false);
});

test("START fails closed without the existing Host gate or when it rejects", async () => {
  const absent = createMemoryPersistence({ gateAvailable: false });
  await assert.rejects(
    () => command(makeService(absent), "START", "op-start", 0),
    (error) => error.code === "HOST_SESSION_GATE_UNAVAILABLE",
  );
  assertNoWrites(absent);

  const rejected = createMemoryPersistence();
  rejected.corrupt((state) => {
    state.gate = {
      ...state.gate,
      status: "CANCEL_COMMITTED",
      winnerKind: "HOST_CANCEL",
      winningOperationId: "host-cancel-1",
      requestFingerprint: "a".repeat(64),
      committedAtMs: 900,
      result: { command: "HOST_CANCEL", operationId: "host-cancel-1" }
    };
  });
  await assert.rejects(
    () => command(makeService(rejected), "START", "op-start", 0),
    (error) => error.code === "HOST_CANCEL_WON",
  );
  assert.equal(rejected.inspect().events.length, 0);
  assert.equal(rejected.inspect().operations.size, 0);
});

test("PAUSE, RESUME and STOP use server UTC and preserve the existing Start gate", async () => {
  const memory = createMemoryPersistence();
  let now = 1000;
  const service = makeService(memory, { utcProvider: async () => now });
  await command(service, "START", "op-start", 0);
  now = 2500;
  memory.setNow(now);
  await command(service, "PAUSE", "op-pause", 1);
  now = 3000;
  memory.setNow(now);
  await command(service, "RESUME", "op-resume", 2);
  now = 4000;
  memory.setNow(now);
  await command(service, "STOP", "op-stop", 3);
  const saved = memory.inspect();
  assert.equal(saved.head.status, "STOPPED");
  assert.equal(saved.head.lastSequence, 4);
  assert.equal(saved.head.elapsedBeforeCurrentRunMs, 2500);
  assert.equal(saved.gate.status, "START_COMMITTED");
  assert.equal(saved.gate.winningOperationId, "op-start");
});

test("identical operation replay returns the original result before stale sequence checks", async () => {
  const memory = createMemoryPersistence();
  let now = 1000;
  const service = makeService(memory, { utcProvider: async () => now });
  const original = await command(service, "START", "stable-start", 0);
  now = 2000;
  memory.setNow(now);
  await command(service, "PAUSE", "later-pause", 1);
  const replay = await command(service, "START", "stable-start", 0);
  assert.deepEqual(replay, original);
  assert.equal(memory.inspect().events.length, 2);
});

test("operationId reuse with a different request is a conflict and creates no event", async () => {
  const memory = createMemoryPersistence();
  const service = makeService(memory);
  await command(service, "START", "one-id", 0);
  await assert.rejects(
    () => command(service, "PAUSE", "one-id", 99),
    (error) => error.code === "OPERATION_ID_CONFLICT",
  );
  assert.equal(memory.inspect().events.length, 1);
});

test("stale expectedSequence and foreign owner fail closed", async () => {
  const memory = createMemoryPersistence();
  const service = makeService(memory);
  await command(service, "START", "op-start", 0);
  await assert.rejects(
    () => command(service, "PAUSE", "op-stale", 0),
    (error) => error.code === "EXPECTED_SEQUENCE_CONFLICT",
  );
  const foreign = makeService(memory, { ownerId: "owner-2" });
  await assert.rejects(
    () => command(foreign, "PAUSE", "op-foreign", 1),
    (error) => error.code === "SESSION_ACCESS_DENIED",
  );
  assert.equal(memory.inspect().events.length, 1);
});

test("server time regression and unavailable server UTC do not write", async () => {
  const memory = createMemoryPersistence();
  await command(makeService(memory, { utc: 1000 }), "START", "op-start", 0);
  const regressed = makeService(memory, { utcProvider: async () => 999 });
  await assert.rejects(
    () => command(regressed, "PAUSE", "op-pause", 1),
    (error) => error.code === "SERVER_TIME_REGRESSION",
  );

  const second = createMemoryPersistence();
  const unavailable = makeService(second, { utcProvider: async () => { throw new Error("unavailable"); } });
  await assert.rejects(
    () => command(unavailable, "START", "op-start", 0),
    (error) => error.code === "TIMER_SERVER_TIME_UNAVAILABLE",
  );
  assertNoWrites(second);
});

test("history/watermark/Head mismatches are rejected on read", async () => {
  const memory = createMemoryPersistence();
  const service = makeService(memory);
  await command(service, "START", "op-start", 0);
  memory.corrupt((state) => { state.head.status = "PAUSED"; });
  await assert.rejects(
    () => service.readLifecycle({ sessionId: "session-1" }),
    (error) => error.code === "TIMER_AUTHORITY_READ_UNVERIFIED",
  );
});

test("failed transaction commit rolls back staged gate and Timer writes", async () => {
  const memory = createMemoryPersistence({ failCommit: true });
  await assert.rejects(
    () => command(makeService(memory), "START", "op-start", 0),
    /simulated transaction failure/,
  );
  assertNoWrites(memory);
});

test("invalid command and padded identifiers are rejected before transaction", async () => {
  const memory = createMemoryPersistence();
  const service = makeService(memory);
  await assert.rejects(
    () => command(service, "start", "op-start", 0),
    (error) => error.code === "TIMER_REQUEST_INVALID",
  );
  await assert.rejects(
    () => service.commitTransition({
      sessionId: " session-1",
      command: "START",
      operationId: "op-start",
      expectedSequence: 0,
    }),
    (error) => error.code === "TIMER_REQUEST_INVALID",
  );
  assertNoWrites(memory);
});
