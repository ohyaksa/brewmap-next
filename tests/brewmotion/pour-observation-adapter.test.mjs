import test from "node:test";
import assert from "node:assert/strict";
import { RendererPourObservationAdapter } from "../../public/brewmotion/pour-observation-adapter.mjs";

function makeAdapter({ sessionId = "session-1", maxSamples = 512 } = {}) {
  const sent = [];
  const adapter = new RendererPourObservationAdapter({
    getSessionId: () => sessionId,
    createObservationId: () => "obs-1",
    onObservation: value => sent.push(value),
    maxSamples
  });
  return { adapter, sent, setSession: value => { sessionId = value; } };
}

test("collector creates a transient observation with local sample sequence and no execution facts", () => {
  const { adapter, sent } = makeAdapter();
  assert.equal(adapter.begin({ pointerId: 4, pointerType: "touch", bedX: 0.1, bedZ: -0.2, clientObservedAtMs: 10 }).accepted, true);
  adapter.update({ pointerId: 4, bedX: 0.2, bedZ: -0.1, clientObservedAtMs: 20 });
  const result = adapter.end({ pointerId: 4, reason: "pointerup", clientObservedAtMs: 30 });
  assert.equal(result.accepted, true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].sessionId, "session-1");
  assert.equal(sent[0].observationId, "obs-1");
  assert.equal(sent[0].inputKind, "touch");
  assert.deepEqual(sent[0].samples.map(x => x.sampleSequence), [1, 2]);
  assert.equal(sent[0].endReason, "pointerup");
  assert.equal("event_id" in sent[0], false);
  assert.equal("sequence" in sent[0], false);
  assert.equal("actual_added_water_g" in sent[0], false);
  assert.equal("status" in sent[0], false);
});

test("collector does not create an observation without an active committed Session", () => {
  const sent = [];
  const adapter = new RendererPourObservationAdapter({
    getSessionId: () => null,
    createObservationId: () => "obs",
    onObservation: value => sent.push(value)
  });
  assert.equal(adapter.begin({ pointerId: 1, bedX: 0, bedZ: 0 }).code, "NO_ACTIVE_COMMITTED_SESSION");
  assert.equal(sent.length, 0);
});

test("collector rejects duplicate starts and samples from another pointer", () => {
  const { adapter } = makeAdapter();
  adapter.begin({ pointerId: 1, bedX: 0, bedZ: 0 });
  assert.equal(adapter.begin({ pointerId: 2, bedX: 0, bedZ: 0 }).code, "GESTURE_ALREADY_ACTIVE");
  assert.equal(adapter.update({ pointerId: 2, bedX: 1, bedZ: 1 }).code, "POINTER_ID_MISMATCH");
  adapter.cancel();
});

test("collector discards a gesture when Session changes before completion", () => {
  const { adapter, sent, setSession } = makeAdapter();
  adapter.begin({ pointerId: 1, bedX: 0, bedZ: 0 });
  setSession("session-2");
  const result = adapter.end({ pointerId: 1, reason: "pointerup" });
  assert.equal(result.code, "SESSION_CHANGED_DURING_GESTURE");
  assert.equal(sent.length, 0);
});

test("collector discards observations when sample limit is exceeded", () => {
  const { adapter, sent } = makeAdapter({ maxSamples: 2 });
  adapter.begin({ pointerId: 1, bedX: 0, bedZ: 0 });
  adapter.update({ pointerId: 1, bedX: 1, bedZ: 1 });
  assert.equal(adapter.update({ pointerId: 1, bedX: 2, bedZ: 2 }).code, "SAMPLE_LIMIT_EXCEEDED");
  assert.equal(adapter.end({ pointerId: 1, reason: "pointerup" }).code, "SAMPLE_LIMIT_EXCEEDED");
  assert.equal(sent.length, 0);
});

test("collector retains unknown client timestamps as null instead of guessing", () => {
  const { adapter, sent } = makeAdapter();
  adapter.begin({ pointerId: 1, bedX: 0, bedZ: 0, clientObservedAtMs: NaN });
  adapter.end({ pointerId: 1, reason: "pointercancel", clientObservedAtMs: undefined });
  assert.equal(sent[0].startedAtClientMs, null);
  assert.equal(sent[0].samples[0].clientObservedAtMs, null);
  assert.equal(sent[0].endedAtClientMs, null);
});
