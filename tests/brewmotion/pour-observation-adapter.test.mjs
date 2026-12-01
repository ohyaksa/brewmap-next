import test from "node:test";
import assert from "node:assert/strict";
import { RendererPourObservationAdapter } from "../../public/brewmotion/pour-observation-adapter.mjs";

function makeAdapter({
  sessionId = "session-1",
  maxSamples = 512,
  onObservation = null,
  createObservationId = null
} = {}) {
  const sent = [];
  let generatedObservationId = 0;
  const idFactory = createObservationId ?? (() => "obs-" + (++generatedObservationId));
  const adapter = new RendererPourObservationAdapter({
    getSessionId: () => sessionId,
    createObservationId: idFactory,
    onObservation: onObservation ?? (value => { sent.push(value); }),
    maxSamples
  });
  return { adapter, sent, setSession: value => { sessionId = value; } };
}

function begin(adapter, pointerId = 1) {
  return adapter.begin({
    pointerId, pointerType: "touch", bedX: 0.1, bedZ: -0.2,
    clientObservedAtMs: 10
  });
}

test("collector creates a transient observation and reports synchronous Host callback completion separately", async () => {
  const { adapter, sent } = makeAdapter();
  assert.equal(begin(adapter, 4).accepted, true);
  adapter.update({ pointerId: 4, bedX: 0.2, bedZ: -0.1, clientObservedAtMs: 20 });
  const result = adapter.end({ pointerId: 4, reason: "pointerup", clientObservedAtMs: 30 });
  assert.equal(result.observationCreated, true);
  assert.equal(result.deliveryStatus, "DELIVERED");
  assert.equal((await result.delivery).status, "DELIVERED");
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
  const adapter = new RendererPourObservationAdapter({
    getSessionId: () => null,
    createObservationId: () => "obs",
    onObservation: () => {}
  });
  assert.equal(begin(adapter).accepted, false);
  assert.equal(adapter.end({ pointerId: 1 }).observationCreated, false);
});

test("collector rejects duplicate starts and samples from another pointer", () => {
  const { adapter } = makeAdapter();
  begin(adapter, 1);
  assert.equal(begin(adapter, 2).code, "GESTURE_ALREADY_ACTIVE");
  assert.equal(adapter.update({ pointerId: 2, bedX: 1, bedZ: 1 }).code, "POINTER_ID_MISMATCH");
  adapter.cancel();
});

test("collector discards a gesture when Session changes before completion", () => {
  const { adapter, sent, setSession } = makeAdapter();
  begin(adapter);
  setSession("session-2");
  const result = adapter.end({ pointerId: 1, reason: "pointerup" });
  assert.equal(result.observationCreated, false);
  assert.equal(result.code, "SESSION_CHANGED_DURING_GESTURE");
  assert.equal(sent.length, 0);
});

test("collector discards observations when sample limit is exceeded", () => {
  const { adapter, sent } = makeAdapter({ maxSamples: 2 });
  begin(adapter);
  adapter.update({ pointerId: 1, bedX: 1, bedZ: 1 });
  assert.equal(adapter.update({ pointerId: 1, bedX: 2, bedZ: 2 }).code, "SAMPLE_LIMIT_EXCEEDED");
  assert.equal(adapter.end({ pointerId: 1, reason: "pointerup" }).code, "SAMPLE_LIMIT_EXCEEDED");
  assert.equal(sent.length, 0);
});

test("collector retains unknown client timestamps as null instead of guessing", async () => {
  const { adapter, sent } = makeAdapter();
  adapter.begin({ pointerId: 1, bedX: 0, bedZ: 0, clientObservedAtMs: NaN });
  const result = adapter.end({ pointerId: 1, reason: "pointercancel", clientObservedAtMs: undefined });
  assert.equal(sent[0].startedAtClientMs, null);
  assert.equal(sent[0].samples[0].clientObservedAtMs, null);
  assert.equal(sent[0].endedAtClientMs, null);
  assert.equal((await result.delivery).status, "DELIVERED");
});

test("synchronous Host callback throw is a delivery failure, not an Observation creation failure", async () => {
  const { adapter } = makeAdapter({ onObservation: () => { throw new Error("host offline"); } });
  begin(adapter);
  const result = adapter.end({ pointerId: 1, reason: "pointerup" });
  assert.equal(result.observationCreated, true);
  assert.equal(result.deliveryStatus, "FAILED");
  const delivery = await result.delivery;
  assert.equal(delivery.status, "FAILED");
  assert.equal(delivery.code, "HOST_CALLBACK_THROW");
  assert.match(delivery.error.message, /host offline/);
  assert.equal(adapter.active, false);
});

test("Promise resolve is reported as Host delivery completion only after resolution", async () => {
  let resolveHost;
  const { adapter } = makeAdapter({
    onObservation: () => new Promise(resolve => { resolveHost = resolve; })
  });
  begin(adapter);
  const result = adapter.end({ pointerId: 1, reason: "pointerup" });
  assert.equal(result.observationCreated, true);
  assert.equal(result.deliveryStatus, "PENDING");
  resolveHost({ receipt: "host-received" });
  const delivery = await result.delivery;
  assert.equal(delivery.status, "DELIVERED");
  assert.deepEqual(delivery.hostResult, { receipt: "host-received" });
});

test("Promise rejection is reported as delivery failure and never as success", async () => {
  const { adapter } = makeAdapter({
    onObservation: () => Promise.reject(new Error("host rejected"))
  });
  begin(adapter);
  const result = adapter.end({ pointerId: 1, reason: "pointerup" });
  assert.equal(result.observationCreated, true);
  assert.equal(result.deliveryStatus, "PENDING");
  const delivery = await result.delivery;
  assert.equal(delivery.status, "FAILED");
  assert.equal(delivery.code, "HOST_CALLBACK_REJECTED");
  assert.match(delivery.error.message, /host rejected/);
});

test("missing Host callback is not silently treated as delivered", async () => {
  const adapter = new RendererPourObservationAdapter({
    getSessionId: () => "session-1",
    createObservationId: () => "obs-1"
  });
  begin(adapter);
  const result = adapter.end({ pointerId: 1, reason: "pointerup" });
  assert.equal(result.observationCreated, true);
  assert.equal(result.deliveryStatus, "FAILED");
  assert.equal((await result.delivery).code, "HOST_DELIVERY_NOT_CONFIGURED");
});

test("pointercancel and controller disposal remain candidate observations with distinct end reasons", async () => {
  const seen = [];
  const { adapter } = makeAdapter({ onObservation: value => seen.push(value) });
  begin(adapter, 11);
  const cancelled = adapter.end({ pointerId: 11, reason: "pointercancel" });
  begin(adapter, 12);
  const disposed = adapter.end({ pointerId: 12, reason: "controller-disposed" });
  await Promise.all([cancelled.delivery, disposed.delivery]);
  assert.deepEqual(seen.map(x => x.endReason), ["pointercancel", "controller-disposed"]);
});

test("failed delivery does not leave the observation gesture active or block the next practice gesture", async () => {
  let calls = 0;
  const { adapter } = makeAdapter({
    onObservation: () => {
      calls += 1;
      if (calls === 1) throw new Error("temporary host error");
      return { acceptedForProcessing: true };
    }
  });
  begin(adapter, 21);
  const failed = adapter.end({ pointerId: 21, reason: "pointerup" });
  assert.equal(adapter.active, false);
  assert.equal((await failed.delivery).status, "FAILED");
  assert.equal(begin(adapter, 22).accepted, true);
  const next = adapter.end({ pointerId: 22, reason: "pointerup" });
  assert.equal((await next.delivery).status, "DELIVERED");
  assert.equal(calls, 2);
});

test("cancel returns explicit Observation and delivery outcomes", async () => {
  const { adapter } = makeAdapter({ onObservation: () => Promise.resolve("ok") });
  begin(adapter, 31);
  const result = adapter.cancel("renderer-cancel");
  assert.equal(result.observationCreated, true);
  assert.equal(result.observation.endReason, "renderer-cancel");
  assert.equal((await result.delivery).status, "DELIVERED");
});

test("stateful then getter is read once and cannot escape the delivery failure boundary", async () => {
  let thenReads = 0;
  const thenable = {};
  Object.defineProperty(thenable, "then", {
    get() {
      thenReads += 1;
      if (thenReads > 1) throw new Error("then getter read twice");
      return resolve => resolve({ receipt: "single-read" });
    }
  });

  const { adapter } = makeAdapter({ onObservation: () => thenable });
  begin(adapter, 61);
  const result = adapter.end({ pointerId: 61, reason: "pointerup" });
  assert.equal(result.observationCreated, true);
  assert.equal(result.deliveryStatus, "PENDING");
  const delivery = await result.delivery;
  assert.equal(delivery.status, "DELIVERED");
  assert.deepEqual(delivery.hostResult, { receipt: "single-read" });
  assert.equal(thenReads, 1);
});

test("throwing then method becomes an explicit asynchronous delivery failure", async () => {
  const thenable = {
    then() {
      throw new Error("then method failed");
    }
  };
  const { adapter } = makeAdapter({ onObservation: () => thenable });
  begin(adapter, 62);
  const result = adapter.end({ pointerId: 62, reason: "pointerup" });
  assert.equal(result.observationCreated, true);
  assert.equal(result.deliveryStatus, "PENDING");
  const delivery = await result.delivery;
  assert.equal(delivery.status, "FAILED");
  assert.equal(delivery.code, "HOST_CALLBACK_REJECTED");
  assert.match(delivery.error.message, /then method failed/);
  assert.equal(adapter.active, false);
});

test("DELIVERED records callback completion and preserves a negative Host result without claiming approval", async () => {
  const { adapter } = makeAdapter({ onObservation: () => false });
  begin(adapter, 63);
  const result = adapter.end({ pointerId: 63, reason: "pointerup" });
  assert.equal(result.observationCreated, true);
  assert.equal(result.deliveryStatus, "DELIVERED");
  const delivery = await result.delivery;
  assert.equal(delivery.status, "DELIVERED");
  assert.equal(delivery.hostResult, false);
  assert.equal("approved" in delivery, false);
  assert.equal("confirmed" in delivery, false);
});

test("collector rejects a repeated Observation ID within the same Session", async () => {
  const { adapter } = makeAdapter({
    createObservationId: () => "obs-reused"
  });
  assert.equal(begin(adapter, 71).accepted, true);
  const first = adapter.end({ pointerId: 71, reason: "pointerup", clientObservedAtMs: 11 });
  assert.equal((await first.delivery).status, "DELIVERED");

  const secondStart = begin(adapter, 72);
  assert.deepEqual(secondStart, { accepted: false, code: "OBSERVATION_ID_DUPLICATE" });
  assert.equal(adapter.active, false);
});

test("Observation ID reuse is isolated by Session and does not cross Session boundaries", () => {
  const { adapter, setSession } = makeAdapter({
    createObservationId: () => "obs-per-session"
  });
  assert.equal(begin(adapter, 73).accepted, true);
  adapter.end({ pointerId: 73, reason: "pointerup", clientObservedAtMs: 11 });

  setSession("session-2");
  assert.equal(begin(adapter, 74).accepted, true);
  assert.equal(adapter.active, true);
  adapter.cancel();
});

test("duplicate pointer samples are suppressed and local sampleSequence remains contiguous", async () => {
  const { adapter, sent } = makeAdapter();
  assert.equal(begin(adapter, 75).accepted, true);
  const duplicate = adapter.update({
    pointerId: 75, bedX: 0.1, bedZ: -0.2, clientObservedAtMs: 10
  });
  assert.deepEqual(duplicate, { accepted: false, code: "DUPLICATE_SAMPLE" });

  assert.equal(adapter.update({
    pointerId: 75, bedX: 0.2, bedZ: -0.1, clientObservedAtMs: 12
  }).sampleSequence, 2);
  const outOfOrder = adapter.update({
    pointerId: 75, bedX: 0.3, bedZ: 0, clientObservedAtMs: 11
  });
  assert.deepEqual(outOfOrder, { accepted: false, code: "CLIENT_TIMESTAMP_REGRESSION" });

  const result = adapter.end({ pointerId: 75, reason: "pointerup", clientObservedAtMs: 13 });
  assert.equal((await result.delivery).status, "DELIVERED");
  assert.deepEqual(sent[0].samples.map(sample => sample.sampleSequence), [1, 2]);
  assert.deepEqual(sent[0].samples.map(sample => sample.clientObservedAtMs), [10, 12]);
});

test("collector rejects an end timestamp earlier than the final accepted sample", () => {
  let calls = 0;
  const { adapter } = makeAdapter({ onObservation: () => { calls += 1; } });
  assert.equal(begin(adapter, 76).accepted, true);
  assert.equal(adapter.update({
    pointerId: 76, bedX: 0.2, bedZ: -0.1, clientObservedAtMs: 20
  }).accepted, true);

  const result = adapter.end({ pointerId: 76, reason: "pointerup", clientObservedAtMs: 19 });
  assert.equal(result.observationCreated, false);
  assert.equal(result.code, "CLIENT_TIMESTAMP_REGRESSION");
  assert.equal(calls, 0);
  assert.equal(adapter.active, false);
});

test("dispose drops an active Observation and makes all later callbacks inert", () => {
  let calls = 0;
  const { adapter } = makeAdapter({ onObservation: () => { calls += 1; } });
  assert.equal(begin(adapter, 77).accepted, true);
  assert.equal(adapter.dispose(), true);
  assert.equal(adapter.dispose(), false);
  assert.equal(adapter.disposed, true);
  assert.equal(adapter.active, false);
  assert.deepEqual(adapter.update({
    pointerId: 77, bedX: 0.2, bedZ: -0.1, clientObservedAtMs: 12
  }), { accepted: false, code: "ADAPTER_DISPOSED" });
  assert.deepEqual(adapter.begin({
    pointerId: 78, bedX: 0.1, bedZ: -0.2, clientObservedAtMs: 13
  }), { accepted: false, code: "ADAPTER_DISPOSED" });
  assert.equal(adapter.end({ pointerId: 77 }).code, "ADAPTER_DISPOSED");
  assert.equal(adapter.cancel().code, "ADAPTER_DISPOSED");
  assert.equal(calls, 0);
});
