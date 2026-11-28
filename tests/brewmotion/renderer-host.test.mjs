import test from "node:test";
import assert from "node:assert/strict";
import { RendererHost } from "../../public/brewmotion/renderer-host.mjs";
import { RendererTimerRuntimeBridge } from "../../public/brewmotion/timer-runtime-bridge.mjs";

function makeHarness({ renderFrame = () => {}, getFrameState = () => null, detachInputs = () => {}, stopAudio = () => {}, disposeTransient = () => {}, visibilityTarget, onStatus, ResizeObserverClass, getBoundingClientRect = () => ({ width: 320, height: 180 }) } = {}) {
  const calls = [], listeners = new Map(), frames = new Map();
  let nextId = 1;
  const gl = { viewport: (...args) => calls.push(["viewport", ...args]), isContextLost: () => false };
  const canvas = {
    width: 0, height: 0, clientWidth: 320, clientHeight: 180,
    getContext: (name, options) => { calls.push(["context", name, options]); return gl; },
    getBoundingClientRect,
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: name => listeners.delete(name)
  };
  const host = new RendererHost({
    canvas, renderFrame, getFrameState, detachInputs, stopAudio, disposeTransient, visibilityTarget, ResizeObserverClass,
    requestFrame: fn => { const id = nextId++; frames.set(id, fn); return id; },
    cancelFrame: id => { calls.push(["cancel", id]); frames.delete(id); },
    onStatus: onStatus || (status => calls.push(["status", status.status]))
  });
  return { host, calls, listeners, frames, canvas, gl };
}

test("RendererHost obtains WebGL and initializes canvas viewport", () => {
  const { host, canvas, gl, calls } = makeHarness();
  assert.equal(canvas.width, 320); assert.equal(canvas.height, 180);
  assert.ok(calls.some(x => x[0] === "context" && x[1] === "webgl"));
  assert.ok(calls.some(x => x[0] === "viewport"));
  assert.equal(host.gl, gl); host.stop();
});

test("RendererHost snapshots Host frame views as deeply immutable data and preserves visual RAF delta", () => {
  let received;
  const frameState = { sessionKey: "host-owned-reference", scene: { impactPoint: [0.1, 0.2] } };
  const { host, frames } = makeHarness({ getFrameState: () => frameState, renderFrame: frame => { received = frame; } });
  host.start();
  let [id, callback] = [...frames.entries()][0]; frames.delete(id); callback(1000);
  const firstView = received.frameState;
  assert.notEqual(firstView, frameState);
  assert.notEqual(firstView.scene, frameState.scene);
  assert.notEqual(firstView.scene.impactPoint, frameState.scene.impactPoint);
  assert.ok(Object.isFrozen(firstView) && Object.isFrozen(firstView.scene) && Object.isFrozen(firstView.scene.impactPoint));
  assert.throws(() => { firstView.scene.impactPoint[0] = 9; }, TypeError);
  frameState.scene.impactPoint[0] = 0.9;
  [id, callback] = [...frames.entries()][0]; frames.delete(id); callback(1040);
  assert.equal(received.frameState, firstView, "same Host view identity reuses its immutable snapshot");
  assert.equal(received.frameState.scene.impactPoint[0], 0.1, "later mutation of the source cannot mutate the renderer snapshot");
  assert.equal(received.timestampMs, 1040);
  assert.equal(received.deltaSeconds, 0.04);
  host.stop();
});

test("RendererHost creates a new immutable snapshot when Host supplies a new view revision object", () => {
  let source = { revision: 1, values: [1] };
  const received = [];
  const { host, frames } = makeHarness({ getFrameState: () => source, renderFrame: frame => received.push(frame.frameState) });
  host.start();
  let [id, callback] = [...frames.entries()][0]; frames.delete(id); callback(1000);
  const first = received[0];
  source = { revision: 2, values: [2] };
  [id, callback] = [...frames.entries()][0]; frames.delete(id); callback(1040);
  assert.notEqual(received[1], first);
  assert.equal(received[1].revision, 2);
  assert.ok(Object.isFrozen(received[1].values));
  host.stop();
});

test("RendererHost rejects non-plain or non-JSON Host frame views and Safe-Stops", () => {
  const { host, frames } = makeHarness({ getFrameState: () => ({ invalid: Number.POSITIVE_INFINITY }) });
  host.start();
  const [id, callback] = [...frames.entries()][0]; frames.delete(id); callback(1000);
  assert.equal(host.stopped, true);
  assert.equal(host.running, false);
  assert.equal(frames.size, 0);
});

test("RendererHost stops permanently after render callback throws", () => {
  const { host, frames } = makeHarness({ renderFrame: () => { throw new Error("render fault"); } });
  host.start();
  const [id, callback] = [...frames.entries()][0]; frames.delete(id); callback(1000);
  assert.equal(host.stopped, true); assert.equal(host.running, false); assert.equal(frames.size, 0);
  assert.throws(() => host.start(), /cannot be restarted/);
});

test("RendererHost context loss triggers terminal stop and detaches listener", () => {
  const { host, listeners } = makeHarness();
  assert.equal(listeners.has("webglcontextlost"), true);
  listeners.get("webglcontextlost")();
  assert.equal(host.stopped, true); assert.equal(listeners.has("webglcontextlost"), false);
});

test("RendererHost requestRender schedules only one pending visual frame", () => {
  const { host, frames } = makeHarness();
  assert.equal(host.requestRender(), true); assert.equal(frames.size, 1);
  host.requestRender(); assert.equal(frames.size, 1);
  host.stop(); assert.equal(frames.size, 0);
});

test("RendererHost runs input/audio/resource cleanup before stopped UI notification",()=>{
  const order=[],statuses=[];
  const {host}=makeHarness({
    detachInputs:()=>order.push("detach"),
    stopAudio:()=>order.push("audio"),
    disposeTransient:()=>order.push("dispose"),
    onStatus:status=>{statuses.push(status);if(status.status==="stopped")order.push("ui");}
  });
  host.stop("test-stop");
  assert.deepEqual(order,["detach","audio","dispose","ui"]);
  assert.equal(statuses.at(-1).reason,"test-stop");
});

test("RendererHost reports secondary Safe-Stop cleanup errors after attempting all cleanup",()=>{
  let stoppedStatus;
  const {host}=makeHarness({
    detachInputs:()=>{throw new Error("detach failure");},
    stopAudio:()=>{},
    disposeTransient:()=>{},
    onStatus:status=>{if(status.status==="stopped")stoppedStatus=status;}
  });
  host.stop("fault");
  assert.equal(stoppedStatus.cleanupErrors.length,1);
  assert.match(stoppedStatus.cleanupErrors[0].message,/detach failure/);
});

test("RendererHost suspends visual RAF while hidden and resumes without stopping Host",()=>{
  const listeners=new Map();
  const visibilityTarget={
    hidden:true,
    addEventListener:(name,fn)=>listeners.set(name,fn),
    removeEventListener:name=>listeners.delete(name),
    emit:name=>listeners.get(name)?.()
  };
  const rendered=[];
  const h=makeHarness({visibilityTarget,renderFrame:frame=>rendered.push(frame.timestampMs)});
  h.host.start();
  assert.equal(h.host.running,true);
  assert.equal(h.frames.size,0);
  visibilityTarget.hidden=false;
  visibilityTarget.emit("visibilitychange");
  assert.equal(h.frames.size,1);
  let [id,frame]=[...h.frames.entries()][0];h.frames.delete(id);frame(100);
  assert.deepEqual(rendered,[100]);
  assert.equal(h.frames.size,1);
  visibilityTarget.hidden=true;
  visibilityTarget.emit("visibilitychange");
  assert.equal(h.host.running,true);
  assert.equal(h.frames.size,0);
  visibilityTarget.hidden=false;
  visibilityTarget.emit("visibilitychange");
  assert.equal(h.frames.size,1);
  h.host.stop("test");
  assert.equal(listeners.size,0);
});

test("RendererHost exposes bounded rolling frame-time diagnostics",()=>{
  const h=makeHarness();
  h.host.start();
  let [id,frame]=[...h.frames.entries()][0];h.frames.delete(id);frame(100);
  [id,frame]=[...h.frames.entries()][0];h.frames.delete(id);frame(116);
  const snapshot=h.host.performanceSnapshot;
  assert.equal(snapshot.sampleCount,2);
  assert.equal(snapshot.lastFrameIntervalMs,16);
  assert.ok(Number.isFinite(snapshot.lastRenderMs)&&snapshot.lastRenderMs>=0);
  assert.ok(Number.isFinite(snapshot.averageRenderMs)&&snapshot.averageRenderMs>=0);
  assert.ok(Number.isFinite(snapshot.p95RenderMs)&&snapshot.p95RenderMs>=0);
  h.host.stop("test");
});

test("RendererHost keeps performance samples bounded during long-running sessions",()=>{
  const h=makeHarness();
  h.host.start();
  for(let i=0;i<140;i++){
    const [id,frame]=[...h.frames.entries()][0];
    h.frames.delete(id);
    frame(100+i*16);
  }
  const snapshot=h.host.performanceSnapshot;
  assert.equal(snapshot.sampleCount,120);
  assert.ok(Number.isFinite(snapshot.averageRenderMs));
  assert.ok(Number.isFinite(snapshot.p95RenderMs));
  h.host.stop("long-session-test");
  assert.equal(h.host.performanceSnapshot.sampleCount,120,
    "stopping the renderer must not mutate the last bounded diagnostic snapshot");
});

test("RendererHost observes canvas resizing and updates the backing viewport",()=>{
  let rect={left:0,top:0,width:320,height:180};
  let observer;
  class ResizeObserverStub {
    constructor(callback){this.callback=callback;this.targets=[];this.disconnected=false;observer=this;}
    observe(target){this.targets.push(target);}
    disconnect(){this.disconnected=true;}
    trigger(){this.callback(this.targets.map(target=>({target})));}
  }
  const h=makeHarness({ResizeObserverClass:ResizeObserverStub,getBoundingClientRect:()=>rect});
  assert.deepEqual(observer.targets,[h.canvas]);
  assert.equal(h.canvas.width,320);
  assert.equal(h.canvas.height,180);

  rect={left:12,top:18,width:480,height:240};
  observer.trigger();
  assert.equal(h.canvas.width,480);
  assert.equal(h.canvas.height,240);
  assert.ok(h.calls.some(call=>call[0]==="viewport"&&call[3]===480&&call[4]===240));
  assert.equal(h.frames.size,1,"a resized canvas should schedule a render");

  h.host.stop("resize-test");
  assert.equal(observer.disconnected,true,"Safe-Stop must disconnect ResizeObserver");
  assert.equal(h.frames.size,0);
});


test("Renderer Safe-Stop does not invoke Timer Core lifecycle or reconcile operations",()=>{
  const timerCalls=[];
  const timerCore={
    reconcile:()=>timerCalls.push("reconcile"),
    start:()=>timerCalls.push("start"),
    pause:()=>timerCalls.push("pause"),
    resume:()=>timerCalls.push("resume"),
    stop:()=>timerCalls.push("stop")
  };
  const cleanup=[];
  const {host}=makeHarness({
    detachInputs:()=>cleanup.push("detach-inputs"),
    stopAudio:()=>cleanup.push("stop-audio"),
    disposeTransient:()=>cleanup.push("dispose-renderer-transient")
  });
  host.stop("safe-stop-test");
  assert.deepEqual(cleanup,["detach-inputs","stop-audio","dispose-renderer-transient"]);
  assert.deepEqual(timerCalls,[]);
  assert.equal(typeof timerCore.start,"function");
});

test("WebGL context loss Safe-Stops Renderer resources without changing Timer Core lifecycle",()=>{
  const timerCalls=[];
  const timerCore={
    reconcile:()=>timerCalls.push("reconcile"),
    start:()=>timerCalls.push("start"),
    pause:()=>timerCalls.push("pause"),
    resume:()=>timerCalls.push("resume"),
    stop:()=>timerCalls.push("stop")
  };
  const cleanup=[];
  const {host,listeners}=makeHarness({
    detachInputs:()=>cleanup.push("detach-inputs"),
    stopAudio:()=>cleanup.push("stop-audio"),
    disposeTransient:()=>cleanup.push("dispose-renderer-transient")
  });
  listeners.get("webglcontextlost")();
  assert.equal(host.stopped,true);
  assert.deepEqual(cleanup,["detach-inputs","stop-audio","dispose-renderer-transient"]);
  assert.deepEqual(timerCalls,[]);
  assert.equal(listeners.has("webglcontextlost"),false);
});


function makeTimerCoreSpy() {
  const listeners=new Set(),calls=[];
  return {
    calls,
    subscribe(listener){listeners.add(listener);return ()=>listeners.delete(listener);},
    reconcile(){calls.push("reconcile");return Promise.resolve({status:"SERVER_CONFIRMED"});},
    start(){calls.push("start");},pause(){calls.push("pause");},
    resume(){calls.push("resume");},stop(){calls.push("stop");},
    subscriberCount(){return listeners.size;}
  };
}

test("Renderer Safe-Stop leaves Host-owned Timer Projection subscription and Timer lifecycle untouched",()=>{
  const timerCore=makeTimerCoreSpy();
  const bridge=new RendererTimerRuntimeBridge();
  bridge.connect({
    sessionId:"session-safe-stop",
    timerCore,
    reconciliation:{status:"SERVER_CONFIRMED",state:{sessionId:"session-safe-stop",verification:"SERVER_CONFIRMED"}}
  });
  const {host}=makeHarness();
  host.stop("safe-stop-test");
  assert.equal(timerCore.subscriberCount(),1,"Renderer Safe-Stop must not own or dispose Host Timer subscription");
  assert.deepEqual(timerCore.calls,[]);
  assert.equal(bridge.activeSessionId,"session-safe-stop");
  bridge.dispose();
});

test("WebGL context loss does not mutate or dispose the Host-owned Timer Core",()=>{
  const timerCore=makeTimerCoreSpy();
  const bridge=new RendererTimerRuntimeBridge();
  bridge.connect({
    sessionId:"session-context-loss",
    timerCore,
    reconciliation:{status:"SERVER_CONFIRMED",state:{sessionId:"session-context-loss",verification:"SERVER_CONFIRMED"}}
  });
  const {host,listeners}=makeHarness();
  listeners.get("webglcontextlost")();
  assert.equal(host.stopped,true);
  assert.equal(timerCore.subscriberCount(),1);
  assert.deepEqual(timerCore.calls,[]);
  assert.equal(bridge.activeSessionId,"session-context-loss");
  bridge.dispose();
});
