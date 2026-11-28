import test from "node:test";
import assert from "node:assert/strict";
import { perspective, lookAt, multiplyMatrices, dynamicSceneCacheKey } from "../../public/brewmotion/static-scene-renderer.mjs";

test("perspective returns a finite 4x4 projection matrix",()=>{
  const matrix=perspective(40*Math.PI/180,16/9,0.1,30);
  assert.equal(matrix.length,16);
  for(const value of matrix) assert.ok(Number.isFinite(value));
  assert.ok(matrix[0]>0&&matrix[5]>0);
});

test("lookAt returns a finite view matrix for the legacy default camera",()=>{
  const matrix=lookAt([2,3,5],[0,0.88,0],[0,1,0]);
  assert.equal(matrix.length,16);
  for(const value of matrix) assert.ok(Number.isFinite(value));
});

test("matrix multiplication preserves identity and projection composition",()=>{
  const identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
  const p=perspective(0.7,1.6,0.1,30);
  assert.deepEqual(multiplyMatrices(identity,p),p);
  assert.equal(multiplyMatrices(p,identity).length,16);
  assert.throws(()=>multiplyMatrices([],identity),/4x4/);
});

test("dynamic scene cache key changes when manual pour trail changes",()=>{
  const base={enabled:true,isPouring:true,timeSec:12,waterRatio:0.2,impactPoint:[0.1,-0.1],manualTrailPoints:[[0,0],[0.1,0.1]]};
  const first=dynamicSceneCacheKey(base,"v60");
  const extended=dynamicSceneCacheKey({...base,manualTrailPoints:[[0,0],[0.1,0.1],[0.2,0.15]]},"v60");
  const otherDripper=dynamicSceneCacheKey(base,"kalita");
  const nextVisualFrame=dynamicSceneCacheKey(base,"v60",4);
  assert.notEqual(first,extended);
  assert.notEqual(first,otherDripper);
  assert.notEqual(first,nextVisualFrame,"visual animation frames must invalidate the dynamic scene cache");
});
