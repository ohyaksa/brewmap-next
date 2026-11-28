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
  return { sessionId, eventId, sequence, type, serverConfirmedAtMs: at, authority: "SERVER_CONFIRMED" };
}

test("lifecycle computes running and paused intervals only from server-confirmed UTC", () => {
  let state = createTimerLifecycleState("s1");
  state = applyConfirmedTimerEvent(state, event("s1", "e1", 1, "START", 1000)).state;
  assert.deepEqual(calculateAuthoritativeElapsedMs(state, 61000), { status: "RUNNING", elapsedMs: 60000 });
  state = applyConfirmedTimerEvent(state, event("s1", "e2", 2, "PAUSE", 91000)).state;
  assert.deepEqual(calculateAuthoritativeElapsedMs(state, 500000), { status: "PAUSED", elapsedMs: 90000 });
  state = applyConfirmedTimerEvent(state, event("s1", "e3", 3, "RESUME", 200000)).state;
  assert.deepEqual(calculateAuthoritativeElapsedMs(state, 230000), { status: "RUNNING", elapsedMs: 120000 });
  state = applyConfirmedTimerEvent(state, event("s1", "e4", 4, "STOP", 260000)).state;
  assert.deepEqual(calculateAuthoritativeElapsedMs(state, 999000), { status: "STOPPED", elapsedMs: 150000 });
});

test("unknown authority and non-server-confirmed events fail closed", () => {
  const unknown = createTimerLifecycleState("s1", "UNVERIFIED");
  assert.deepEqual(calculateAuthoritativeElapsedMs(unknown, 5000), { status: "UNVERIFIED", elapsedMs: null });
  assert.throws(() => applyConfirmedTimerEvent(createTimerLifecycleState("s1"), {
    ...event("s1", "e1", 1, "START", 1000), authority: "CLIENT"
  }), /NOT_SERVER_CONFIRMED/);
});

test("event retries are idempotent but ID reuse with changed content conflicts", () => {
  const state = createTimerLifecycleState("s1");
  const first = event("s1", "e1", 1, "START", 1000);
  const started = applyConfirmedTimerEvent(state, first);
  assert.equal(applyConfirmedTimerEvent(started.state, first).duplicate, true);
  assert.throws(() => applyConfirmedTimerEvent(started.state, event("s1", "e1", 1, "START", 2000)), /ID_CONFLICT/);
});

test("stale, out-of-order, cross-session and invalid transitions reject", () => {
  const state = applyConfirmedTimerEvent(createTimerLifecycleState("s1"), event("s1", "e1", 2, "START", 1000)).state;
  assert.throws(() => applyConfirmedTimerEvent(state, event("s1", "e0", 1, "PAUSE", 2000)), /STALE_OR_OUT_OF_ORDER/);
  assert.throws(() => applyConfirmedTimerEvent(state, event("s2", "e2", 3, "PAUSE", 2000)), /SESSION_MISMATCH/);
  assert.throws(() => applyConfirmedTimerEvent(state, event("s1", "e2", 3, "RESUME", 2000)), /RESUME_NOT_ALLOWED/);
});

test("server time regression produces unverified projection", () => {
  const state = applyConfirmedTimerEvent(createTimerLifecycleState("s1"), event("s1", "e1", 1, "START", 2000)).state;
  assert.deepEqual(calculateAuthoritativeElapsedMs(state, 1000), { status: "UNVERIFIED", elapsedMs: null });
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

test("Timer Core serializes commands and consumes only authority-confirmed events", async () => {
  const rows = [];
  let now = 1000;
  const authority = {
    async readLifecycle({ sessionId }) {
      return { verification: "SERVER_CONFIRMED", events: rows, serverNowUtcMs: now };
    },
    async commitTransition({ sessionId, command, operationId, expectedSequence }) {
      const sequence = expectedSequence + 1;
      const eventId = `server-event-${sequence}`;
      const at = now;
      rows.push(event(sessionId, eventId, sequence, command, at));
      return { verification: "SERVER_CONFIRMED", event: rows.at(-1), serverNowUtcMs: at };
    },
  };
  const core = createTimerCore({ sessionId: "s1", authority });
  const projections = [];
  core.subscribe((projection) => projections.push(projection));
  assert.equal((await core.reconcile()).status, "SERVER_CONFIRMED");
  assert.equal((await core.start("op-1")).status, "CONFIRMED");
  now = 61000;
  assert.equal((await core.pause("op-2")).status, "CONFIRMED");
  assert.equal(core.getState().status, "PAUSED");
  assert.equal(projections.at(-1).elapsedMs, 60000);
  assert.equal(projections.at(-1).runtimeToken > 0, true);
  assert.equal(core.dispose(), true);
  await assert.rejects(() => core.start("op-3"), /DISPOSED/);
});

test("failed authority read marks Timer Core Unverified and blocks commands", async () => {
  const core = createTimerCore({
    sessionId: "s1",
    authority: {
      async readLifecycle() { return { verification: "UNVERIFIED" }; },
      async commitTransition() { throw new Error("must not be called"); },
    },
  });
  assert.equal((await core.reconcile()).status, "UNVERIFIED");
  await assert.rejects(() => core.start("op-1"), /UNVERIFIED/);
});
