import test from "node:test";
import assert from "node:assert/strict";
import { composeRendererFrameState } from "../../public/brewmotion/static-scene-renderer.mjs";

test("Renderer frame state carries the read-only Timer Runtime Projection without mutating Host state",()=>{
  const source={sessionKey:"session-1",viewRevision:7,scene:{timeSec:12}};
  const projection=Object.freeze({
    sessionId:"session-1",status:"RUNNING",verification:"SERVER_CONFIRMED",
    elapsedMs:12000,serverConfirmedAtMs:1800000000000,lastSequence:2,runtimeToken:3
  });
  const composed=composeRendererFrameState(source,projection);
  assert.notEqual(composed,source);
  assert.equal(composed.sessionKey,source.sessionKey);
  assert.equal(composed.viewRevision,7);
  assert.equal(composed.timerRuntimeProjection,projection);
  assert.equal(source.timerRuntimeProjection,undefined);
});

test("Renderer frame state explicitly clears the Timer Projection when the bridge has no accepted Session",()=>{
  const composed=composeRendererFrameState({sessionKey:"session-1",viewRevision:7},null);
  assert.equal(composed.timerRuntimeProjection,null);
});

test("Renderer frame state preserves invalid source shape for RendererHost fail-closed validation",()=>{
  assert.equal(composeRendererFrameState(null,null),null);
  const invalid=[];
  assert.equal(composeRendererFrameState(invalid,null),invalid);
});


test("Renderer frame-state preserves snake-case Host view_revision independently of Timer runtimeToken",()=>{
  const hostView={session_id:"session-1",view_revision:73,scene:{timeSec:12}};
  const timerProjection=Object.freeze({
    sessionId:"session-1",status:"RUNNING",verification:"SERVER_CONFIRMED",
    elapsedMs:12000,serverConfirmedAtMs:1800000000000,lastSequence:2,runtimeToken:41
  });
  const composed=composeRendererFrameState(hostView,timerProjection);
  assert.equal(composed.view_revision,73);
  assert.equal(composed.timerRuntimeProjection.runtimeToken,41);
  assert.notEqual(composed.view_revision,composed.timerRuntimeProjection.runtimeToken);
  assert.equal(hostView.view_revision,73);
  assert.equal(hostView.timerRuntimeProjection,undefined);
});
