import test from "node:test";
import assert from "node:assert/strict";
import { buildDynamicSceneMeshes } from "../../public/brewmotion/dynamic-scene.mjs";

function checkMesh(mesh) {
  assert.ok(mesh.data instanceof Float32Array);
  assert.equal(mesh.strideFloats,10);
  assert.equal(mesh.data.length,mesh.vertexCount*10);
  for(const value of mesh.data) assert.ok(Number.isFinite(value));
}

test("dynamic scene builds bed and kettle from host frame projection",()=>{
  const groups=buildDynamicSceneMeshes({timeSec:20,visualTimeSec:21,waterRatio:0.35,extractedRatio:0.1});
  for(const key of ["bed","slurry","kettle","steam"]) checkMesh(groups[key]);
  assert.ok(groups.bed.vertexCount>0&&groups.kettle.vertexCount>0);
});

test("pouring projection adds stream, droplets and impact ripples",()=>{
  const dry=buildDynamicSceneMeshes({timeSec:10,waterRatio:0.2,isPouring:false});
  const pouring=buildDynamicSceneMeshes({timeSec:10,visualTimeSec:12,waterRatio:0.2,isPouring:true,impactPoint:[0.1,-0.08],flowRate:7,dropHeightCm:5});
  assert.equal(dry.stream.vertexCount,0);
  assert.ok(pouring.stream.vertexCount>0);
  assert.ok(pouring.drops.vertexCount>0);
  assert.ok(pouring.impact.vertexCount>0);
});

test("extracted ratio controls server liquid and drip geometry",()=>{
  const empty=buildDynamicSceneMeshes({timeSec:0,waterRatio:0,extractedRatio:0});
  const filled=buildDynamicSceneMeshes({timeSec:45,visualTimeSec:46,waterRatio:0.6,extractedRatio:0.7});
  assert.equal(empty.liquid.vertexCount,0);
  assert.ok(filled.liquid.vertexCount>0);
  assert.ok(filled.drips.vertexCount>=0);
});

test("dynamic scene clamps invalid physical ranges and remains finite",()=>{
  const groups=buildDynamicSceneMeshes({timeSec:NaN,visualTimeSec:Infinity,waterRatio:50,extractedRatio:-2,agitation:99,flowRate:500,dropHeightCm:-5,impactPoint:[99,-99]});
  for(const mesh of Object.values(groups)) checkMesh(mesh);
});

test("dynamic scene rejects invalid top-level frame state",()=>{
  assert.throws(()=>buildDynamicSceneMeshes(null),/frame-state object/);
  assert.throws(()=>buildDynamicSceneMeshes([]),/frame-state object/);
});
