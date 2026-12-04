import test from "node:test";
import assert from "node:assert/strict";
import { RendererTimerRuntimeBridge } from "../../public/brewmotion/timer-runtime-bridge.mjs";

function makeCore({ replay = null } = {}) {
  const listeners = new Set();
  let lastListener = null;
  const calls = { subscribe: 0, unsubscribe: 0, lifecycle: 0, reconcile: 0 };
  return {
    calls,
    subscribe(listener) {
      calls.subscribe += 1;
      lastListener = listener;
      listeners.add(listener);
      if (replay) listener(replay);
      let active = true;
      return () => {
        if (!active) return false;
        active = false;
        calls.unsubscribe += 1;
        listeners.delete(listener);
        return true;
      };
    },
    emit(value) { for (const listener of [...listeners]) listener(value); },
    listenerCount() { return listeners.size; },
    lastListener() { return lastListener; },
    command() { calls.lifecycle += 1; },
    reconcile() { calls.reconcile += 1; }
  };
}

function reconciliation(sessionId) {
  return { status: "SERVER_CONFIRMED", state: { sessionId, verification: "SERVER_CONFIRMED" } };
}

function projection(sessionId, runtimeToken, values = {}) {
  return {
    sessionId, status: "RUNNING", verification: "SERVER_CONFIRMED",
    elapsedMs: 12500, serverConfirmedAtMs: 1800000000000,
    lastSequence: 2, runtimeToken, ...values
  };
}

test("bridge consumes a synchronous read-only projection replay after Host reconciliation", () => {
  const accepted = [];
  const core = makeCore({ replay: projection("s-1", 1) });
  const bridge = new RendererTimerRuntimeBridge({ onProjection: value => accepted.push(value) });
  const result = bridge.connect({ sessionId: "s-1", timerCore: core, reconciliation: reconciliation("s-1") });
  assert.equal(result.connected, true);
  assert.equal(bridge.projection.elapsedMs, 12500);
  assert.equal(bridge.projection.runtimeToken, 1);
  assert.equal(accepted.length, 1);
  assert.equal(core.calls.lifecycle, 0);
  assert.equal(core.calls.reconcile, 0);
  bridge.dispose();
});

test("bridge refuses to subscribe until Host supplies a successful same-Session reconcile result", () => {
  const core = makeCore();
  const bridge = new RendererTimerRuntimeBridge();
  const result = bridge.connect({ sessionId: "s-1", timerCore: core, reconciliation: { status: "UNVERIFIED" } });
  assert.deepEqual(result, { connected: false, code: "RECONCILIATION_REQUIRED" });
  assert.equal(core.calls.subscribe, 0);
  assert.equal(bridge.projection, null);
});

test("bridge rejects a reconciliation result belonging to another Session", () => {
  const core = makeCore();
  const bridge = new RendererTimerRuntimeBridge();
  const result = bridge.connect({ sessionId: "s-1", timerCore: core, reconciliation: reconciliation("s-2") });
  assert.equal(result.code, "RECONCILIATION_REQUIRED");
  assert.equal(core.calls.subscribe, 0);
});

test("bridge accepts only increasing runtimeToken values and rejects duplicate or reordered updates", () => {
  const rejected = [];
  const core = makeCore();
  const bridge = new RendererTimerRuntimeBridge({ onReject: item => rejected.push(item.code) });
  bridge.connect({ sessionId: "s-1", timerCore: core, reconciliation: reconciliation("s-1") });
  core.emit(projection("s-1", 2));
  core.emit(projection("s-1", 2, { elapsedMs: 999 }));
  core.emit(projection("s-1", 1));
  core.emit(projection("s-1", 3, { elapsedMs: 13000 }));
  assert.equal(bridge.projection.runtimeToken, 3);
  assert.equal(bridge.projection.elapsedMs, 13000);
  assert.equal(rejected.filter(code => code === "STALE_OR_DUPLICATE_RUNTIME_TOKEN").length, 2);
  bridge.dispose();
});

test("UNVERIFIED projection immediately clears any previously displayed elapsed value", () => {
  const core = makeCore();
  const bridge = new RendererTimerRuntimeBridge();
  bridge.connect({ sessionId: "s-1", timerCore: core, reconciliation: reconciliation("s-1") });
  core.emit(projection("s-1", 1));
  core.emit(projection("s-1", 2, {
    status: "UNVERIFIED", verification: "UNVERIFIED",
    elapsedMs: null, serverConfirmedAtMs: null
  }));
  assert.equal(bridge.projection.status, "UNVERIFIED");
  assert.equal(bridge.projection.elapsedMs, null);
  assert.equal(bridge.projection.serverConfirmedAtMs, null);
  bridge.dispose();
});

test("bridge rejects malformed UNVERIFIED projections rather than retaining stale RUNNING state", () => {
  const core = makeCore();
  const bridge = new RendererTimerRuntimeBridge();
  bridge.connect({ sessionId: "s-1", timerCore: core, reconciliation: reconciliation("s-1") });
  core.emit(projection("s-1", 1));
  core.emit(projection("s-1", 2, { status: "UNVERIFIED", verification: "UNVERIFIED", elapsedMs: 0, serverConfirmedAtMs: null }));
  assert.equal(bridge.projection, null, "malformed same-Session projection must fail closed");
  bridge.dispose();
});

test("Session switch unsubscribes the old source and ignores its late callbacks", () => {
  const coreA = makeCore();
  const coreB = makeCore();
  const bridge = new RendererTimerRuntimeBridge();
  bridge.connect({ sessionId: "s-1", timerCore: coreA, reconciliation: reconciliation("s-1") });
  const staleCallback = coreA.lastListener();
  bridge.connect({ sessionId: "s-2", timerCore: coreB, reconciliation: reconciliation("s-2") });
  staleCallback(projection("s-1", 9));
  coreA.emit(projection("s-1", 10));
  coreB.emit(projection("s-2", 1));
  assert.equal(coreA.listenerCount(), 0);
  assert.equal(coreB.listenerCount(), 1);
  assert.equal(bridge.projection.sessionId, "s-2");
  bridge.dispose();
});

test("clearSession unsubscribes and prevents callbacks from changing the cleared projection", () => {
  const core = makeCore();
  const bridge = new RendererTimerRuntimeBridge();
  bridge.connect({ sessionId: "s-1", timerCore: core, reconciliation: reconciliation("s-1") });
  bridge.clearSession();
  core.emit(projection("s-1", 1));
  assert.equal(core.listenerCount(), 0);
  assert.equal(bridge.activeSessionId, null);
  assert.equal(bridge.projection, null);
});

test("dispose is idempotent and releases the active subscription", () => {
  const core = makeCore();
  const bridge = new RendererTimerRuntimeBridge();
  bridge.connect({ sessionId: "s-1", timerCore: core, reconciliation: reconciliation("s-1") });
  assert.equal(bridge.dispose(), true);
  assert.equal(bridge.dispose(), false);
  assert.equal(core.listenerCount(), 0);
  assert.throws(() => bridge.connect({ sessionId: "s-1", timerCore: core, reconciliation: reconciliation("s-1") }), /DISPOSED/);
});

test("wrong-Session projections are ignored and cannot replace the active Session projection", () => {
  const rejected = [];
  const core = makeCore();
  const bridge = new RendererTimerRuntimeBridge({ onReject: item => rejected.push(item.code) });
  bridge.connect({ sessionId: "s-1", timerCore: core, reconciliation: reconciliation("s-1") });
  core.emit(projection("s-2", 1));
  assert.equal(bridge.projection, null);
  assert.deepEqual(rejected, ["SESSION_MISMATCH"]);
  bridge.dispose();
});


test("bridge preserves all seven Timer Core Projection fields and server read-reference timestamp semantics",()=>{
  const core=makeCore();
  const bridge=new RendererTimerRuntimeBridge();
  bridge.connect({sessionId:"s-1",timerCore:core,reconciliation:reconciliation("s-1")});
  const source=projection("s-1",1);
  core.emit(source);
  const accepted=bridge.projection;
  assert.deepEqual(Object.keys(accepted),[
    "sessionId","status","verification","elapsedMs",
    "serverConfirmedAtMs","lastSequence","runtimeToken"
  ]);
  assert.equal(accepted.serverConfirmedAtMs,1800000000000,
    "serverConfirmedAtMs is the server read/reference instant, not START event time");
  assert.equal(accepted.elapsedMs,12500);
  assert.equal(source.serverConfirmedAtMs,1800000000000);
  assert.equal(Object.isFrozen(accepted),true);
  bridge.dispose();
});

test("reconcile failure on Session re-entry clears old projection and prevents new subscription",()=>{
  const coreA=makeCore();
  const coreB=makeCore();
  const bridge=new RendererTimerRuntimeBridge();
  bridge.connect({sessionId:"s-1",timerCore:coreA,reconciliation:reconciliation("s-1")});
  coreA.emit(projection("s-1",1));
  const result=bridge.connect({sessionId:"s-2",timerCore:coreB,reconciliation:{status:"UNVERIFIED",state:{sessionId:"s-2",verification:"UNVERIFIED"}}});
  assert.equal(result.connected,false);
  assert.equal(result.code,"RECONCILIATION_REQUIRED");
  assert.equal(coreA.listenerCount(),0);
  assert.equal(coreB.calls.subscribe,0);
  assert.equal(bridge.activeSessionId,null);
  assert.equal(bridge.projection,null);
});

test("Session switch detaches old subscription before subscribing to the new Timer Core",()=>{
  const order=[];
  const coreA=makeCore();
  const coreB=makeCore();
  const originalA=coreA.subscribe.bind(coreA);
  const originalB=coreB.subscribe.bind(coreB);
  coreA.subscribe=listener=>{
    const unsubscribe=originalA(listener);
    return ()=>{order.push("unsubscribe-old");return unsubscribe();};
  };
  coreB.subscribe=listener=>{
    order.push("subscribe-new");
    return originalB(listener);
  };
  const bridge=new RendererTimerRuntimeBridge();
  bridge.connect({sessionId:"s-1",timerCore:coreA,reconciliation:reconciliation("s-1")});
  bridge.connect({sessionId:"s-2",timerCore:coreB,reconciliation:reconciliation("s-2")});
  assert.deepEqual(order,["unsubscribe-old","subscribe-new"]);
  bridge.dispose();
});

test("runtimeToken advances independently without changing Host view_revision",()=>{
  const core=makeCore();
  const bridge=new RendererTimerRuntimeBridge();
  bridge.connect({sessionId:"s-1",timerCore:core,reconciliation:reconciliation("s-1")});
  const hostView={session_id:"s-1",view_revision:42};
  core.emit(projection("s-1",1));
  const firstToken=bridge.projection.runtimeToken;
  core.emit(projection("s-1",2,{elapsedMs:13000}));
  const secondToken=bridge.projection.runtimeToken;
  assert.equal(firstToken,1);
  assert.equal(secondToken,2);
  assert.equal(hostView.view_revision,42);
  bridge.dispose();
});


test("callbacks from an older generation are rejected even when the Session ID is reused",()=>{
  const coreA=makeCore();
  const coreB=makeCore();
  const bridge=new RendererTimerRuntimeBridge();
  bridge.connect({sessionId:"s-reentry",timerCore:coreA,reconciliation:reconciliation("s-reentry")});
  const oldGenerationCallback=coreA.lastListener();
  const oldGeneration=bridge.generation;
  bridge.connect({sessionId:"s-reentry",timerCore:coreB,reconciliation:reconciliation("s-reentry")});
  assert.ok(bridge.generation>oldGeneration);
  oldGenerationCallback(projection("s-reentry",99,{elapsedMs:99999}));
  assert.equal(bridge.projection,null,"old generation must not populate the new subscription");
  coreB.emit(projection("s-reentry",1,{elapsedMs:12000}));
  assert.equal(bridge.projection.elapsedMs,12000);
  bridge.dispose();
});

test("Session replacement publishes null before the next Session projection arrives", () => {
  const published = [];
  const coreA = makeCore();
  const coreB = makeCore();
  const bridge = new RendererTimerRuntimeBridge({ onProjection: value => published.push(value) });

  bridge.connect({ sessionId: "s-1", timerCore: coreA, reconciliation: reconciliation("s-1") });
  coreA.emit(projection("s-1", 1));
  assert.equal(published.at(-1).sessionId, "s-1");

  bridge.connect({ sessionId: "s-2", timerCore: coreB, reconciliation: reconciliation("s-2") });
  assert.equal(bridge.projection, null);
  assert.equal(published.at(-1), null, "observers must be told that the prior Session projection was cleared");

  coreB.emit(projection("s-2", 1));
  assert.equal(published.at(-1).sessionId, "s-2");
  bridge.dispose();
});

test("failed subscribe after synchronous replay clears the externally published projection", () => {
  const published = [];
  const bridge = new RendererTimerRuntimeBridge({ onProjection: value => published.push(value) });
  const invalidCore = {
    subscribe(listener) {
      listener(projection("s-fail", 1));
      return null;
    }
  };

  assert.throws(() => bridge.connect({
    sessionId: "s-fail",
    timerCore: invalidCore,
    reconciliation: reconciliation("s-fail")
  }), /unsubscribe function/);
  assert.equal(bridge.projection, null);
  assert.equal(published.at(-1), null, "subscription failure must revoke a synchronously replayed projection");
  bridge.dispose();
});
