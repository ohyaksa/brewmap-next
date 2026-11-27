import test from "node:test";
import assert from "node:assert/strict";
import { buildStaticSceneAssets } from "../../public/brewmotion/static-scene.mjs";

function checkMesh(mesh) {
  assert.ok(mesh.vertexCount>0);
  assert.equal(mesh.strideFloats,10);
  assert.equal(mesh.data.length,mesh.vertexCount*10);
  for(const value of mesh.data) assert.ok(Number.isFinite(value));
}

test("static scene builds table and server geometry",()=>{
  const scene=buildStaticSceneAssets();
  checkMesh(scene.opaqueStatic);
  checkMesh(scene.serverGlass);
});

test("static scene provides three distinct dripper and filter models",()=>{
  const scene=buildStaticSceneAssets();
  for(const key of ["v60","blueBottle","kalita"]){
    checkMesh(scene.drippers[key]);
    checkMesh(scene.papers[key]);
  }
  assert.notEqual(scene.drippers.v60.vertexCount,scene.drippers.blueBottle.vertexCount);
  assert.notEqual(scene.drippers.blueBottle.vertexCount,scene.drippers.kalita.vertexCount);
});

test("static scene asset groups are immutable at the container level",()=>{
  const scene=buildStaticSceneAssets();
  assert.ok(Object.isFrozen(scene));
  assert.ok(Object.isFrozen(scene.drippers));
  assert.ok(Object.isFrozen(scene.papers));
});
