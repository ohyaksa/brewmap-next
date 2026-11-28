import test from "node:test";
import assert from "node:assert/strict";
import {
  applyConfirmedTimerEvent,
  calculateAuthoritativeElapsedMs,
  createTimerCore,
  createTimerLifecycleState,
  createTimerRuntimeChannel,
} from "../../public/brewmotion/timer-core.mjs";

function event(sessionId, eventId, sequence, type, at) {
  return {
    sessionId,
    eventId,
    sequence,
    type,
    serverConfirmedAtMs: at,
    authority: "SERVER_CONFIRMED",
  };
}

function canonicalRequestFingerprint(request) {
  // The server-side lookup key contains operationId; the canonical payload does not.
  return JSON.stringify([
    "BrewMap.TimerAuthorityRequest",
    1,
    request.sessionId,
    request.command,
    request.expectedSequence,
  ]);
}

function createMemoryAuthority(sessionId = "s1") {
  const events = [];
  const operations = new Map();
  let now = 1000;
  let commitCalls = 0;

  const authority = {
    async readLifecycle(request) {
      assert.equal(request.sessionId, sessionId);
      return {
        sessionId,
        verification: "SERVER_CONFIRMED",
        serverNowUtcMs: now,
        events: [...events],
        authoritativeLastSequence: events.length,
      };
    },
    async commitTransition(request) {
      commitCalls += 1;
      assert.equal(request.sessionId, sessionId);
      const fingerprint = canonicalRequestFingerprint(request);
      const prior = operations.get(request.operationId);
      if (prior) {
        if (prior.fingerprint !== fingerprint) {
          const error = new Error("OPERATION_ID_CONFLICT");
          error.code = "OPERATION_ID_CONFLICT";
          throw error;
        }
        return prior.result;
      }
      if (request.expectedSequence !== events.length) {
        const error = new Error("EXPECTED_SEQUENCE_CONFLICT");
        error.code = "EXPECTED_SEQUENCE_CONFLICT";
        throw error;
      }

      const sequence = request.expectedSequence + 1;
      const committedEvent = {
        ...event(
          sessionId,
          `server-event-${sequence}`,
          sequence,
          request.command,
          now,
        ),
        operationId: request.operationId,
      };
      events.push(committedEvent);
      const result = {
        sessionId,
        command: request.command,
        operationId: request.operationId,
        expectedSequence: request.expectedSequence,
        sequence,
        verification: "SERVER_CONFIRMED",
        serverNowUtcMs: now,
        event: committedEvent,
      };
      operations.set(request.operationId, { fingerprint, result });
      return result;
    },
  };

  return {
    authority,
    events,
    operations,
    setNow(value) { now = value; },
    get commitCalls() { return commitCalls; },
  };
}

test("lifecycle computes running and paused intervals only from server-confirmed UTC", () => {
  let state = createTimerLifecycleState("s1");
  state = applyConfirmedTimerEvent(state, event("s1", "e1", 1, "START", 1000)).state;
  assert.deepEqual(calculateAuthoritativeElapsedMs(state, 61000), {
    status: "RUNNING",
    elapsedMs: 60000,
  });

  state = applyConfirmedTimerEvent(state, event("s1", "e2", 2, "PAUSE", 91000)).state;
  assert.deepEqual(calculateAuthoritativeElapsedMs(state, 500000), {
    status: "PAUSED",
    elapsedMs: 90000,
  });

  state = applyConfirmedTimerEvent(state, event("s1", "e3", 3, "RESUME", 200000)).state;
  assert.deepEqual(calculateAuthoritativeElapsedMs(state, 230000), {
    status: "RUNNING",
    elapsedMs: 120000,
  });

  state = applyConfirmedTimerEvent(state, event("s1", "e4", 4, "STOP", 260000)).state;
  assert.deepEqual(calculateAuthoritativeElapsedMs(state, 999000), {
    status: "STOPPED",
    elapsedMs: 150000,
  });
  assert.equal(Object.hasOwn(state, "events"), false);
  assert.equal(state.lastEvent.eventId, "e4");
});

test("unknown authority and non-server-confirmed events fail closed", () => {
  const unknown = createTimerLifecycleState("s1", "UNVERIFIED");
  assert.deepEqual(calculateAuthoritativeElapsedMs(unknown, 5000), {
    status: "UNVERIFIED",
    elapsedMs: null,
  });
  assert.throws(() => applyConfirmedTimerEvent(createTimerLifecycleState("s1"), {
    ...event("s1", "e1", 1, "START", 1000),
    authority: "CLIENT",
  }), /NOT_SERVER_CONFIRMED/);
});

test("the immediately repeated last event is idempotent; changed content conflicts", () => {
  const first = event("s1", "e1", 1, "START", 1000);
  const started = applyConfirmedTimerEvent(createTimerLifecycleState("s1"), first);
  assert.equal(applyConfirmedTimerEvent(started.state, first).duplicate, true);
  assert.throws(() => applyConfirmedTimerEvent(
    started.state,
    event("s1", "e1", 1, "START", 2000),
  ), /ID_CONFLICT/);
});

test("stale, out-of-order, cross-session and invalid transitions reject", () => {
  const started = applyConfirmedTimerEvent(
    createTimerLifecycleState("s1"),
    event("s1", "e1", 1, "START", 1000),
  ).state;

  assert.throws(() => applyConfirmedTimerEvent(
    started,
    event("s1", "e0", 1, "PAUSE", 2000),
  ), /STALE_OR_OUT_OF_ORDER/);
  assert.throws(() => applyConfirmedTimerEvent(
    started,
    event("s2", "e2", 2, "PAUSE", 2000),
  ), /SESSION_MISMATCH/);
  assert.throws(() => applyConfirmedTimerEvent(
    started,
    event("s1", "e2", 2, "RESUME", 2000),
  ), /RESUME_NOT_ALLOWED/);
});

test("all lifecycle transitions enforce monotonic server UTC, including RESUME and paused STOP", () => {
  const started = applyConfirmedTimerEvent(
    createTimerLifecycleState("s1"),
    event("s1", "e1", 1, "START", 1000),
  ).state;
  const paused = applyConfirmedTimerEvent(
    started,
    event("s1", "e2", 2, "PAUSE", 2000),
  ).state;

  assert.throws(() => applyConfirmedTimerEvent(
    paused,
    event("s1", "e3", 3, "RESUME", 1999),
  ), /TIME_REGRESSION/);
  assert.throws(() => applyConfirmedTimerEvent(
    paused,
    event("s1", "e3", 3, "STOP", 1999),
  ), /TIME_REGRESSION/);
  assert.throws(() => applyConfirmedTimerEvent(
    started,
    event("s1", "e2", 2, "STOP", 999),
  ), /TIME_REGRESSION/);

  // Equal server-confirmed millisecond timestamps are valid (non-decreasing).
  const sameTimeResume = applyConfirmedTimerEvent(
    paused,
    event("s1", "e3", 3, "RESUME", 2000),
  ).state;
  const sameTimeStop = applyConfirmedTimerEvent(
    sameTimeResume,
    event("s1", "e4", 4, "STOP", 2000),
  ).state;
  assert.equal(sameTimeStop.status, "STOPPED");
});

test("sequence must be contiguous; gaps are not accepted as a complete history", () => {
  assert.throws(() => applyConfirmedTimerEvent(
    createTimerLifecycleState("s1"),
    event("s1", "e2", 2, "START", 1000),
  ), /SEQUENCE_GAP/);

  const started = applyConfirmedTimerEvent(
    createTimerLifecycleState("s1"),
    event("s1", "e1", 1, "START", 1000),
  ).state;
  assert.throws(() => applyConfirmedTimerEvent(
    started,
    event("s1", "e3", 3, "PAUSE", 2000),
  ), /SEQUENCE_GAP/);
});

test("server time regression produces an unverified projection", () => {
  const state = applyConfirmedTimerEvent(
    createTimerLifecycleState("s1"),
    event("s1", "e1", 1, "START", 2000),
  ).state;
  assert.deepEqual(calculateAuthoritativeElapsedMs(state, 1000), {
    status: "UNVERIFIED",
    elapsedMs: null,
  });
});

test("runtime channel has independent tokens, immediate replay, unsubscribe and close", () => {
  const channel = createTimerRuntimeChannel("s1");
  const received = [];
  const unsubscribe = channel.subscribe((value) => received.push(value));
  channel.publish({ sessionId: "s1", status: "RUNNING", elapsedMs: 1000 });
  channel.publish({ sessionId: "s1", status: "RUNNING", elapsedMs: 2000 });
  assert.deepEqual(received.map((x) => x.runtimeToken), [1, 2]);
  assert.equal(channel.subscribe((value) => received.push(value)) !== null, true);
  assert.equal(unsubscribe(), true);
  assert.equal(unsubscribe(), false);
  assert.throws(() => channel.publish({ sessionId: "s2" }), /SESSION_MISMATCH/);
  assert.equal(channel.close(), true);
  assert.equal(channel.subscriberCount, 0);
  assert.equal(channel.publish({ sessionId: "s1" }), false);
});

test("Timer Core serializes commands and consumes only server-confirmed authority results", async () => {
  const memory = createMemoryAuthority();
  const core = createTimerCore({ sessionId: "s1", authority: memory.authority });
  const projections = [];
  core.subscribe((projection) => projections.push(projection));

  assert.equal((await core.reconcile()).status, "SERVER_CONFIRMED");
  assert.equal((await core.start("op-1")).status, "CONFIRMED");
  memory.setNow(61000);
  assert.equal((await core.pause("op-2")).status, "CONFIRMED");
  assert.equal(core.getState().status, "PAUSED");
  assert.equal(projections.at(-1).elapsedMs, 60000);
  assert.equal(projections.at(-1).runtimeToken > 0, true);

  memory.setNow(100000);
  assert.equal((await core.resume("op-3")).status, "CONFIRMED");
  memory.setNow(130000);
  assert.equal((await core.stop("op-4")).status, "CONFIRMED");
  assert.equal(core.getState().status, "STOPPED");
  assert.equal(memory.events.length, 4);

  assert.equal(core.dispose(), true);
  await assert.rejects(() => core.start("op-5"), /DISPOSED/);
});

test("failed readLifecycle exception marks Unverified and blocks all commands", async () => {
  let commitCalls = 0;
  const core = createTimerCore({
    sessionId: "s1",
    authority: {
      async readLifecycle() { throw new Error("read timeout"); },
      async commitTransition() { commitCalls += 1; },
    },
  });

  const result = await core.reconcile();
  assert.equal(result.status, "UNVERIFIED");
  assert.equal(core.getState().status, "UNVERIFIED");
  await assert.rejects(() => core.start("op-1"), /UNVERIFIED/);
  assert.equal(commitCalls, 0);
});

test("commit timeout with unknown outcome requires reconcile and same operationId retry", async () => {
  const events = [];
  const operations = new Map();
  let now = 1000;
  let commitCalls = 0;

  const authority = {
    async readLifecycle({ sessionId }) {
      return {
        sessionId,
        verification: "SERVER_CONFIRMED",
        serverNowUtcMs: now,
        events: [...events],
        authoritativeLastSequence: events.length,
      };
    },
    async commitTransition(request) {
      commitCalls += 1;
      const fingerprint = canonicalRequestFingerprint(request);
      const prior = operations.get(request.operationId);
      if (prior) {
        if (prior.fingerprint !== fingerprint) {
          const error = new Error("OPERATION_ID_CONFLICT");
          error.code = "OPERATION_ID_CONFLICT";
          throw error;
        }
        return prior.result;
      }

      const sequence = request.expectedSequence + 1;
      const committedEvent = {
        ...event(
          request.sessionId,
          `server-event-${sequence}`,
          sequence,
          request.command,
          now,
        ),
        operationId: request.operationId,
      };
      events.push(committedEvent);
      const response = {
        sessionId: request.sessionId,
        command: request.command,
        operationId: request.operationId,
        expectedSequence: request.expectedSequence,
        sequence,
        verification: "SERVER_CONFIRMED",
        serverNowUtcMs: now,
        event: committedEvent,
      };
      operations.set(request.operationId, { fingerprint, result: response });
      throw new Error("response lost after server commit");
    },
  };

  const core = createTimerCore({ sessionId: "s1", authority });
  assert.equal((await core.reconcile()).status, "SERVER_CONFIRMED");
  await assert.rejects(() => core.start("op-start"), /response lost/);
  assert.equal(core.getState().status, "UNVERIFIED");
  await assert.rejects(() => core.pause("different-operation"), /UNVERIFIED/);
  assert.equal(commitCalls, 1);

  assert.equal((await core.reconcile()).status, "SERVER_CONFIRMED");
  assert.equal(core.getState().status, "RUNNING");
  await assert.rejects(() => core.pause("op-start"), /OPERATION_ID_CONFLICT/);
  await assert.rejects(
    () => core.pause("different-operation"),
    /OPERATION_RESOLUTION_REQUIRED/,
  );

  // The same operationId returns the original committed result and is not
  // applied twice to the already reconciled lifecycle.
  const retry = await core.start("op-start");
  assert.equal(retry.status, "CONFIRMED");
  assert.equal(retry.duplicate, true);
  assert.equal(core.getState().lastSequence, 1);
  assert.equal(events.length, 1);
  assert.equal(commitCalls, 2);
});

test("commit timeout before server commit can be safely retried with the same operationId", async () => {
  const memory = createMemoryAuthority();
  let first = true;
  const authority = {
    readLifecycle: memory.authority.readLifecycle,
    async commitTransition(request) {
      if (first) {
        first = false;
        throw new Error("request did not reach server");
      }
      return memory.authority.commitTransition(request);
    },
  };
  const core = createTimerCore({ sessionId: "s1", authority });

  assert.equal((await core.reconcile()).status, "SERVER_CONFIRMED");
  await assert.rejects(() => core.start("stable-op"), /did not reach/);
  assert.equal(core.getState().status, "UNVERIFIED");
  assert.equal((await core.reconcile()).status, "SERVER_CONFIRMED");

  const result = await core.start("stable-op");
  assert.equal(result.status, "CONFIRMED");
  assert.equal(result.duplicate, false);
  assert.equal(core.getState().status, "RUNNING");
  assert.equal(memory.events.length, 1);
});

test("reconcile and command calls share one queue; command sees the reconciled sequence", async () => {
  const memory = createMemoryAuthority();
  let finishRead;
  let readStarted = false;
  const authority = {
    async readLifecycle(request) {
      readStarted = true;
      return new Promise((resolve) => {
        finishRead = () => resolve({
          sessionId: request.sessionId,
          verification: "SERVER_CONFIRMED",
          serverNowUtcMs: 1000,
          events: [],
          authoritativeLastSequence: 0,
        });
      });
    },
    commitTransition: memory.authority.commitTransition,
  };
  const core = createTimerCore({ sessionId: "s1", authority });

  const readPromise = core.reconcile();
  const startPromise = core.start("queued-start");
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(readStarted, true);
  assert.equal(memory.commitCalls, 0);

  finishRead();
  assert.equal((await readPromise).status, "SERVER_CONFIRMED");
  assert.equal((await startPromise).status, "CONFIRMED");
  assert.equal(core.getState().lastSequence, 1);
});

test("a late read response after dispose cannot mutate or publish state", async () => {
  let finishRead;
  const core = createTimerCore({
    sessionId: "s1",
    authority: {
      readLifecycle() {
        return new Promise((resolve) => { finishRead = resolve; });
      },
      async commitTransition() {
        throw new Error("must not run");
      },
    },
  });
  const projections = [];
  core.subscribe((value) => projections.push(value));

  const readPromise = core.reconcile();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(core.dispose(), true);
  finishRead({
    sessionId: "s1",
    verification: "SERVER_CONFIRMED",
    serverNowUtcMs: 1000,
    events: [],
          authoritativeLastSequence: 0,
  });

  await assert.rejects(() => readPromise, /DISPOSED/);
  assert.equal(projections.length, 0);
  assert.equal(core.getState().status, "UNVERIFIED");
});

test("Authority response must match Session, command, operationId and sequence", async () => {
  const memory = createMemoryAuthority();
  const badAuthority = {
    readLifecycle: memory.authority.readLifecycle,
    async commitTransition(request) {
      const result = await memory.authority.commitTransition(request);
      return { ...result, operationId: "wrong-operation-id" };
    },
  };
  const core = createTimerCore({ sessionId: "s1", authority: badAuthority });

  assert.equal((await core.reconcile()).status, "SERVER_CONFIRMED");
  await assert.rejects(() => core.start("correct-operation-id"), /RESPONSE_MISMATCH/);
  assert.equal(core.getState().status, "UNVERIFIED");
});

test("partial or duplicate lifecycle histories fail closed during recovery", async () => {
  const gapped = [
    event("s1", "e1", 1, "START", 1000),
    event("s1", "e3", 3, "PAUSE", 2000),
  ];
  const core = createTimerCore({
    sessionId: "s1",
    authority: {
      async readLifecycle() {
        return {
          sessionId: "s1",
          verification: "SERVER_CONFIRMED",
          serverNowUtcMs: 3000,
          events: gapped,
          authoritativeLastSequence: 3,
        };
      },
      async commitTransition() {
        throw new Error("must not run after invalid history");
      },
    },
  });

  assert.equal((await core.reconcile()).status, "UNVERIFIED");
  await assert.rejects(() => core.start("op-1"), /UNVERIFIED/);
});


test("concurrent reconcile requests are serialized so an older read cannot overwrite the later read", async () => {
  let readCount = 0;
  let finishFirst;
  let finishSecond;
  const authority = {
    readLifecycle({ sessionId }) {
      readCount += 1;
      if (readCount === 1) {
        return new Promise((resolve) => { finishFirst = resolve; });
      }
      if (readCount === 2) {
        return new Promise((resolve) => { finishSecond = resolve; });
      }
      throw new Error("unexpected third read");
    },
    async commitTransition() {
      throw new Error("must not run");
    },
  };
  const core = createTimerCore({ sessionId: "s1", authority });

  const first = core.reconcile();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(readCount, 1);

  const second = core.reconcile();
  await Promise.resolve();
  assert.equal(readCount, 1, "second read must wait behind the first");
  finishFirst({
    sessionId: "s1",
    verification: "SERVER_CONFIRMED",
    serverNowUtcMs: 1000,
    events: [],
          authoritativeLastSequence: 0,
  });
  assert.equal((await first).status, "SERVER_CONFIRMED");

  await Promise.resolve();
  await Promise.resolve();
  assert.equal(readCount, 2);
  finishSecond({
    sessionId: "s1",
    verification: "SERVER_CONFIRMED",
    serverNowUtcMs: 2000,
    events: [event("s1", "newer-start", 1, "START", 1500)],
    authoritativeLastSequence: 1,
  });
  assert.equal((await second).status, "SERVER_CONFIRMED");
  assert.equal(core.getState().status, "RUNNING");
  assert.equal(core.getState().lastSequence, 1);
});


test("a definitive expectedSequence rejection clears the ambiguous command after reconcile", async () => {
  const memory = createMemoryAuthority();
  const core = createTimerCore({ sessionId: "s1", authority: memory.authority });
  assert.equal((await core.reconcile()).status, "SERVER_CONFIRMED");

  // Simulate another authorized client committing after this Core's read.
  await memory.authority.commitTransition({
    sessionId: "s1",
    command: "START",
    operationId: "other-client-start",
    expectedSequence: 0,
  });

  await assert.rejects(
    () => core.start("stale-client-start"),
    (error) => error.code === "EXPECTED_SEQUENCE_CONFLICT",
  );
  assert.equal(core.getState().status, "UNVERIFIED");

  // A typed no-commit conflict is not an ambiguous commit. Reconcile the
  // authoritative state, then allow a deliberate new operationId.
  assert.equal((await core.reconcile()).status, "SERVER_CONFIRMED");
  assert.equal(core.getState().status, "RUNNING");
  memory.setNow(2000);
  assert.equal((await core.pause("fresh-pause-operation")).status, "CONFIRMED");
  assert.equal(core.getState().status, "PAUSED");
});


test("readLifecycle requires an authoritative watermark matching replayed history", async () => {
  const validEvent = event("s1", "e1", 1, "START", 1000);
  for (const result of [
    { sessionId: "s1", verification: "SERVER_CONFIRMED", serverNowUtcMs: 2000, events: [], authoritativeLastSequence: 1 },
    { sessionId: "s1", verification: "SERVER_CONFIRMED", serverNowUtcMs: 2000, events: [validEvent], authoritativeLastSequence: 0 },
    { sessionId: "s1", verification: "SERVER_CONFIRMED", serverNowUtcMs: 2000, events: [validEvent] },
  ]) {
    const core = createTimerCore({
      sessionId: "s1",
      authority: {
        async readLifecycle() { return result; },
        async commitTransition() { throw new Error("must not commit from unverified history"); },
      },
    });
    assert.equal((await core.reconcile()).status, "UNVERIFIED");
    assert.equal(core.getState().status, "UNVERIFIED");
    await assert.rejects(() => core.start("blocked-start"), /UNVERIFIED/);
  }
});

test("empty lifecycle history is IDLE only when authoritative watermark is zero", async () => {
  const core = createTimerCore({
    sessionId: "s1",
    authority: {
      async readLifecycle() {
        return {
          sessionId: "s1",
          verification: "SERVER_CONFIRMED",
          serverNowUtcMs: 1000,
          events: [],
          authoritativeLastSequence: 0,
        };
      },
      async commitTransition() { throw new Error("not needed"); },
    },
  });
  assert.equal((await core.reconcile()).status, "SERVER_CONFIRMED");
  assert.equal(core.getState().status, "IDLE");
  assert.equal(core.getState().lastSequence, 0);
});


test("server clock regression is a definitive no-commit and requires reconcile", async () => {
  const memory = createMemoryAuthority();
  let rejectFirst = true;
  const authority = {
    readLifecycle: memory.authority.readLifecycle,
    async commitTransition(request) {
      if (rejectFirst) {
        rejectFirst = false;
        const error = new Error("trusted server UTC regressed; transaction aborted");
        error.code = "SERVER_TIME_REGRESSION";
        throw error;
      }
      return memory.authority.commitTransition(request);
    },
  };
  const core = createTimerCore({ sessionId: "s1", authority });
  assert.equal((await core.reconcile()).status, "SERVER_CONFIRMED");
  await assert.rejects(
    () => core.start("clock-regressed-operation"),
    (error) => error.code === "SERVER_TIME_REGRESSION",
  );
  assert.equal(core.getState().status, "UNVERIFIED");
  assert.equal((await core.reconcile()).status, "SERVER_CONFIRMED");
  memory.setNow(2000);
  assert.equal((await core.start("new-operation-after-reconcile")).status, "CONFIRMED");
  assert.equal(memory.events.length, 1);
});


// The cases below extend the P0 contract suite without naming any Firestore
// path, collection, field, index, or persisted DTO.

test("recovery rejects a repeated event ID even when it is not adjacent", async () => {
  const history = [
    event("s1", "same-event", 1, "START", 1000),
    event("s1", "pause-event", 2, "PAUSE", 2000),
    event("s1", "same-event", 3, "RESUME", 3000),
  ];
  const core = createTimerCore({
    sessionId: "s1",
    authority: {
      async readLifecycle() {
        return {
          sessionId: "s1",
          verification: "SERVER_CONFIRMED",
          serverNowUtcMs: 4000,
          events: history,
          authoritativeLastSequence: 3,
        };
      },
      async commitTransition() { throw new Error("must not commit"); },
    },
  });

  const result = await core.reconcile();
  assert.equal(result.status, "UNVERIFIED");
  assert.match(result.error.message, /EVENT_ID_CONFLICT/);
  await assert.rejects(() => core.start("blocked"), /UNVERIFIED/);
});

test("recovery rejects malformed authoritative sequence watermarks", async () => {
  for (const watermark of [-1, 0.5, "0", Number.MAX_SAFE_INTEGER + 1, null]) {
    const core = createTimerCore({
      sessionId: "s1",
      authority: {
        async readLifecycle() {
          return {
            sessionId: "s1",
            verification: "SERVER_CONFIRMED",
            serverNowUtcMs: 1000,
            events: [],
            authoritativeLastSequence: watermark,
          };
        },
        async commitTransition() { throw new Error("must not commit"); },
      },
    });
    const result = await core.reconcile();
    assert.equal(result.status, "UNVERIFIED", `watermark ${String(watermark)} must fail closed`);
    assert.equal(core.getState().status, "UNVERIFIED");
  }
});

test("recovery rejects serverNowUtc earlier than the latest committed event", async () => {
  const core = createTimerCore({
    sessionId: "s1",
    authority: {
      async readLifecycle() {
        return {
          sessionId: "s1",
          verification: "SERVER_CONFIRMED",
          serverNowUtcMs: 1999,
          events: [event("s1", "start-event", 1, "START", 2000)],
          authoritativeLastSequence: 1,
        };
      },
      async commitTransition() { throw new Error("must not commit"); },
    },
  });

  const result = await core.reconcile();
  assert.equal(result.status, "UNVERIFIED");
  assert.match(result.error.message, /TIME_REGRESSION/);
});

test("server response with serverNowUtc before its event is rejected and retained as unresolved", async () => {
  const memory = createMemoryAuthority();
  const authority = {
    readLifecycle: memory.authority.readLifecycle,
    async commitTransition(request) {
      const committed = await memory.authority.commitTransition(request);
      return { ...committed, serverNowUtcMs: committed.event.serverConfirmedAtMs - 1 };
    },
  };
  const core = createTimerCore({ sessionId: "s1", authority });

  assert.equal((await core.reconcile()).status, "SERVER_CONFIRMED");
  await assert.rejects(
    () => core.start("bad-time-response"),
    /AUTHORITY_RESPONSE_MISMATCH/,
  );
  assert.equal(core.getState().status, "UNVERIFIED");
  assert.equal(memory.events.length, 1, "the mock simulates an authority contract violation after commit");
  await assert.rejects(() => core.pause("new-operation"), /UNVERIFIED/);
});

test("reusing a committed operationId with a different canonical request is rejected", async () => {
  const memory = createMemoryAuthority();
  const core = createTimerCore({ sessionId: "s1", authority: memory.authority });

  assert.equal((await core.reconcile()).status, "SERVER_CONFIRMED");
  assert.equal((await core.start("stable-operation")).status, "CONFIRMED");
  await assert.rejects(
    () => core.pause("stable-operation"),
    (error) => error.code === "OPERATION_ID_CONFLICT",
  );
  assert.equal(core.getState().status, "UNVERIFIED");
  assert.equal(memory.events.length, 1);

  assert.equal((await core.reconcile()).status, "SERVER_CONFIRMED");
  assert.equal((await core.pause("new-pause-operation")).status, "CONFIRMED");
  assert.equal(core.getState().status, "PAUSED");
  assert.equal(memory.events.length, 2);
});

test("lost response retry resolves the original operation after later lifecycle events", async () => {
  const memory = createMemoryAuthority();
  let loseFirstStartResponse = true;
  const authority = {
    readLifecycle: memory.authority.readLifecycle,
    async commitTransition(request) {
      const result = await memory.authority.commitTransition(request);
      if (request.operationId === "ambiguous-start" && loseFirstStartResponse) {
        loseFirstStartResponse = false;
        throw new Error("response lost after durable commit");
      }
      return result;
    },
  };
  const core = createTimerCore({ sessionId: "s1", authority });

  assert.equal((await core.reconcile()).status, "SERVER_CONFIRMED");
  await assert.rejects(() => core.start("ambiguous-start"), /response lost/);
  assert.equal(core.getState().status, "UNVERIFIED");

  memory.setNow(2000);
  await memory.authority.commitTransition({
    sessionId: "s1",
    command: "PAUSE",
    operationId: "other-client-pause",
    expectedSequence: 1,
  });
  assert.equal((await core.reconcile()).status, "SERVER_CONFIRMED");
  assert.equal(core.getState().status, "PAUSED");
  assert.equal(core.getState().lastSequence, 2);

  const retry = await core.start("ambiguous-start");
  assert.equal(retry.status, "CONFIRMED");
  assert.equal(retry.duplicate, true);
  assert.equal(core.getState().status, "PAUSED");
  assert.equal(core.getState().lastSequence, 2);
  assert.equal(memory.events.length, 2);
});

test("runtime projections are deeply immutable and do not expose mutable nested data", () => {
  const channel = createTimerRuntimeChannel("s1");
  let received = null;
  channel.subscribe((value) => { received = value; });
  channel.publish({
    sessionId: "s1",
    status: "RUNNING",
    elapsedMs: 1000,
    diagnostics: { source: { mode: "server" } },
  });

  assert.equal(Object.isFrozen(received), true);
  assert.equal(Object.isFrozen(received.diagnostics), true);
  assert.equal(Object.isFrozen(received.diagnostics.source), true);
  assert.throws(() => { received.diagnostics.source.mode = "client"; }, TypeError);
  assert.equal(received.diagnostics.source.mode, "server");
});

test("late commit response after dispose cannot mutate Timer Core or publish a new projection", async () => {
  let finishCommit;
  let commitStarted = false;
  const core = createTimerCore({
    sessionId: "s1",
    authority: {
      async readLifecycle() {
        return {
          sessionId: "s1",
          verification: "SERVER_CONFIRMED",
          serverNowUtcMs: 1000,
          events: [],
          authoritativeLastSequence: 0,
        };
      },
      commitTransition(request) {
        commitStarted = true;
        return new Promise((resolve) => {
          finishCommit = () => {
            const committedEvent = {
              ...event("s1", "late-start-event", 1, request.command, 1000),
              operationId: request.operationId,
            };
            resolve({
              sessionId: "s1",
              command: request.command,
              operationId: request.operationId,
              expectedSequence: request.expectedSequence,
              sequence: 1,
              verification: "SERVER_CONFIRMED",
              serverNowUtcMs: 1000,
              event: committedEvent,
            });
          };
        });
      },
    },
  });
  const projections = [];
  core.subscribe((value) => projections.push(value));
  await core.reconcile();
  const publishedBeforeCommit = projections.length;

  const pending = core.start("late-start");
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(commitStarted, true);
  assert.equal(core.dispose(), true);
  finishCommit();

  await assert.rejects(() => pending, /DISPOSED/);
  assert.equal(core.getState().status, "IDLE");
  assert.equal(core.getState().lastSequence, 0);
  assert.equal(projections.length, publishedBeforeCommit);
});

test("recovery rejects duplicate sequence numbers even when event IDs differ", async () => {
  const core = createTimerCore({
    sessionId: "s1",
    authority: {
      async readLifecycle() {
        return {
          sessionId: "s1",
          verification: "SERVER_CONFIRMED",
          serverNowUtcMs: 3000,
          events: [
            event("s1", "start-event", 1, "START", 1000),
            event("s1", "pause-event-with-duplicate-sequence", 1, "PAUSE", 2000),
          ],
          authoritativeLastSequence: 2,
        };
      },
      async commitTransition() { throw new Error("must not commit"); },
    },
  });

  const result = await core.reconcile();
  assert.equal(result.status, "UNVERIFIED");
  assert.match(result.error.message, /STALE_OR_OUT_OF_ORDER/);
  await assert.rejects(() => core.pause("blocked-pause"), /UNVERIFIED/);
});

test("recovery rejects an internally regressing event timeline even when serverNow is later", async () => {
  const core = createTimerCore({
    sessionId: "s1",
    authority: {
      async readLifecycle() {
        return {
          sessionId: "s1",
          verification: "SERVER_CONFIRMED",
          serverNowUtcMs: 3000,
          events: [
            event("s1", "start-event", 1, "START", 2000),
            event("s1", "pause-event", 2, "PAUSE", 1999),
          ],
          authoritativeLastSequence: 2,
        };
      },
      async commitTransition() { throw new Error("must not commit"); },
    },
  });

  const result = await core.reconcile();
  assert.equal(result.status, "UNVERIFIED");
  assert.match(result.error.message, /TIME_REGRESSION/);
  assert.equal(core.getState().status, "UNVERIFIED");
});

test("exact operation replay returns the original durable result; changed request conflicts before sequence checks", async () => {
  const memory = createMemoryAuthority();
  const request = Object.freeze({
    sessionId: "s1",
    command: "START",
    operationId: "stable-operation",
    expectedSequence: 0,
  });

  const original = await memory.authority.commitTransition(request);
  const replay = await memory.authority.commitTransition({ ...request });

  assert.deepEqual(replay, original);
  assert.equal(replay.sequence, 1);
  assert.equal(memory.events.length, 1, "exact replay must not append a second lifecycle event");
  assert.equal(memory.operations.size, 1);

  // The same operation identity with a different payload must conflict
  // before current-sequence validation; it must not be treated as a new command.
  await assert.rejects(
    () => memory.authority.commitTransition({
      ...request,
      command: "PAUSE",
      expectedSequence: 1,
    }),
    (error) => error.code === "OPERATION_ID_CONFLICT",
  );
  assert.equal(memory.events.length, 1);
  assert.equal(memory.operations.size, 1);
});

test("server time regression after an existing event is no-write; equal timestamp remains valid", async () => {
  const memory = createMemoryAuthority();
  let serverNow = 1000;
  const authority = {
    readLifecycle: memory.authority.readLifecycle,
    async commitTransition(request) {
      const latest = memory.events.at(-1);
      if (latest && serverNow < latest.serverConfirmedAtMs) {
        const error = new Error("SERVER_TIME_REGRESSION");
        error.code = "SERVER_TIME_REGRESSION";
        throw error;
      }
      return memory.authority.commitTransition(request);
    },
  };
  const setServerNow = (value) => {
    serverNow = value;
    memory.setNow(value);
  };
  const core = createTimerCore({ sessionId: "s1", authority });

  assert.equal((await core.reconcile()).status, "SERVER_CONFIRMED");
  setServerNow(2000);
  assert.equal((await core.start("first-start")).status, "CONFIRMED");
  assert.equal(memory.events.length, 1);

  setServerNow(1999);
  await assert.rejects(
    () => core.pause("regressed-pause"),
    (error) => error.code === "SERVER_TIME_REGRESSION",
  );
  assert.equal(core.getState().status, "UNVERIFIED");
  assert.equal(memory.events.length, 1, "time regression must not append a lifecycle event");
  assert.equal(memory.operations.size, 1, "time regression must not persist an operation outcome");

  // The read itself is still unverified until the trusted clock catches up.
  assert.equal((await core.reconcile()).status, "UNVERIFIED");
  setServerNow(2000);
  assert.equal((await core.reconcile()).status, "SERVER_CONFIRMED");

  // Non-decreasing, equal millisecond timestamps are explicitly accepted.
  assert.equal((await core.pause("pause-at-equal-time")).status, "CONFIRMED");
  assert.equal(memory.events.length, 2);
  assert.equal(memory.events[1].serverConfirmedAtMs, memory.events[0].serverConfirmedAtMs);
  assert.equal(core.getState().status, "PAUSED");
});

test("Timer Core publishes the exact IF-01 Runtime Projection from the server-confirmed read instant", async () => {
  const sessionId = "projection-session";
  const core = createTimerCore({
    sessionId,
    authority: {
      async readLifecycle(request) {
        assert.equal(request.sessionId, sessionId);
        return {
          sessionId,
          verification: "SERVER_CONFIRMED",
          serverNowUtcMs: 1500,
          events: [event(sessionId, "projection-start", 1, "START", 1000)],
          authoritativeLastSequence: 1,
        };
      },
      async commitTransition() {
        throw new Error("commit is not part of this projection test");
      },
    },
  });

  const projections = [];
  const unsubscribe = core.subscribe((projection) => projections.push(projection));
  assert.equal(projections.length, 0, "no unverified initial projection is published before reconciliation");

  const result = await core.reconcile();
  assert.equal(result.status, "SERVER_CONFIRMED");
  assert.equal(projections.length, 1);

  const projection = projections[0];
  assert.deepEqual(
    Object.keys(projection).sort(),
    [
      "sessionId",
      "status",
      "verification",
      "elapsedMs",
      "serverConfirmedAtMs",
      "lastSequence",
      "runtimeToken",
    ].sort(),
  );
  assert.equal(projection.sessionId, sessionId);
  assert.equal(projection.status, "RUNNING");
  assert.equal(projection.verification, "SERVER_CONFIRMED");
  assert.equal(projection.elapsedMs, 500);
  assert.equal(
    projection.serverConfirmedAtMs,
    1500,
    "the Projection timestamp is the server read/reference instant, not the START event timestamp",
  );
  assert.equal(projection.lastSequence, 1);
  assert.equal(projection.runtimeToken, 1);
  assert.equal(Object.isFrozen(projection), true);

  const replayed = [];
  const unsubscribeReplay = core.subscribe((value) => replayed.push(value));
  assert.equal(replayed.length, 1, "late subscribers receive the latest Projection");
  assert.equal(replayed[0], projection);
  assert.equal(unsubscribeReplay(), true);
  assert.equal(unsubscribe(), true);
  core.dispose();
});

test("a failed authority refresh replaces a prior confirmed Projection with UNVERIFIED immediately", async () => {
  const sessionId = "projection-fail-closed-session";
  let readCount = 0;
  const core = createTimerCore({
    sessionId,
    authority: {
      async readLifecycle() {
        readCount += 1;
        if (readCount === 1) {
          return {
            sessionId,
            verification: "SERVER_CONFIRMED",
            serverNowUtcMs: 2500,
            events: [event(sessionId, "projection-start", 1, "START", 1000)],
            authoritativeLastSequence: 1,
          };
        }
        throw new Error("authority unavailable");
      },
      async commitTransition() {
        throw new Error("commit is not part of this projection test");
      },
    },
  });

  const projections = [];
  const unsubscribe = core.subscribe((projection) => projections.push(projection));
  assert.equal((await core.reconcile()).status, "SERVER_CONFIRMED");
  assert.equal(projections[0].elapsedMs, 1500);

  const failed = await core.reconcile();
  assert.equal(failed.status, "UNVERIFIED");
  assert.equal(projections.length, 2);
  assert.deepEqual(
    {
      sessionId: projections[1].sessionId,
      status: projections[1].status,
      verification: projections[1].verification,
      elapsedMs: projections[1].elapsedMs,
      serverConfirmedAtMs: projections[1].serverConfirmedAtMs,
      lastSequence: projections[1].lastSequence,
      runtimeToken: projections[1].runtimeToken,
    },
    {
      sessionId,
      status: "UNVERIFIED",
      verification: "UNVERIFIED",
      elapsedMs: null,
      serverConfirmedAtMs: null,
      lastSequence: 1,
      runtimeToken: 2,
    },
  );
  assert.equal(core.getState().status, "UNVERIFIED");
  await assert.rejects(() => core.start("blocked-after-refresh-failure"), /UNVERIFIED/);

  unsubscribe();
  core.dispose();
});


test("confirmed commit Event must carry the exact Operation ID", async () => {
  const memory = createMemoryAuthority();
  const badAuthority = {
    readLifecycle: memory.authority.readLifecycle,
    async commitTransition(request) {
      const result = await memory.authority.commitTransition(request);
      return {
        ...result,
        event: { ...result.event, operationId: "different-operation" },
      };
    },
  };
  const core = createTimerCore({ sessionId: "s1", authority: badAuthority });
  await core.reconcile();
  await assert.rejects(
    () => core.start("expected-operation"),
    /RESPONSE_MISMATCH/
  );
  assert.equal(core.getState().status, "UNVERIFIED");
});

test("confirmed commit Event cannot omit its Operation ID", async () => {
  const memory = createMemoryAuthority();
  const badAuthority = {
    readLifecycle: memory.authority.readLifecycle,
    async commitTransition(request) {
      const result = await memory.authority.commitTransition(request);
      const { operationId: _ignored, ...eventWithoutOperation } = result.event;
      return { ...result, event: eventWithoutOperation };
    },
  };
  const core = createTimerCore({ sessionId: "s1", authority: badAuthority });
  await core.reconcile();
  await assert.rejects(
    () => core.start("expected-operation"),
    /RESPONSE_MISMATCH/
  );
  assert.equal(core.getState().status, "UNVERIFIED");
});
