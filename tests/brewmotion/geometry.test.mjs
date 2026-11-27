import test from "node:test";
import assert from "node:assert/strict";
import {
  trianglesToMeshData, makeGuideTube, makeCylinder, makeSphere, makeFrustumY,
  makeDisk, makeRingY, makeTorus, makeBox
} from "../../public/brewmotion/geometry.mjs";

const color=[0.2,0.4,0.6,1];
function assertMesh(mesh) {
  assert.ok(mesh.data instanceof Float32Array);
  assert.equal(mesh.data.length, mesh.vertexCount*10);
  assert.equal(mesh.strideFloats,10);
  for(const value of mesh.data) assert.ok(Number.isFinite(value));
}

test("trianglesToMeshData creates position-normal-color vertex layout",()=>{
  const mesh=trianglesToMeshData([[[0,0,0],[1,0,0],[0,1,0],color]]);
  assertMesh(mesh); assert.equal(mesh.vertexCount,3);
  assert.deepEqual([...mesh.data.slice(3,6)],[0,0,1]);
  assert.ok([...mesh.data.slice(6,10)].every((value,index)=>Math.abs(value-color[index])<1e-6));
});

test("guide tube and cylinder generate finite triangle meshes",()=>{
  const tube=makeGuideTube([0,0,0],[0,1,0],0.1,0.05,color,8);
  const cylinder=makeCylinder([0,0,0],[0,1,0],0.1,0.1,color,12);
  assertMesh(tube); assertMesh(cylinder);
  assert.equal(tube.vertexCount,8*6);
  assert.equal(cylinder.vertexCount,12*6);
});

test("sphere creates a finite mesh with expected bounded coordinates",()=>{
  const mesh=makeSphere([1,2,3],2,color,8,12);
  assertMesh(mesh);
  assert.ok(mesh.vertexCount>0);
  const xs=[];
  for(let i=0;i<mesh.data.length;i+=10) xs.push(mesh.data[i]);
  assert.ok(Math.min(...xs)>=-1.001 && Math.max(...xs)<=3.001);
});

test("frustum, disk, ring and torus create non-empty meshes",()=>{
  for(const mesh of [
    makeFrustumY(2,0,1,0.3,color,16),
    makeDisk(0,1,color,16),
    makeRingY(0,0.2,1,color,16),
    makeTorus([0,0,0],1,0.1,color,16,6)
  ]) { assertMesh(mesh); assert.ok(mesh.vertexCount>0); }
});

test("box mesh contains 12 triangles",()=>{
  const mesh=makeBox(0,0,0,2,4,6,color);
  assertMesh(mesh); assert.equal(mesh.vertexCount,36);
});

test("geometry builders reject invalid dimensions and non-finite input",()=>{
  assert.throws(()=>makeSphere([0,0,0],0,color),/radius/);
  assert.throws(()=>makeFrustumY(0,1,1,0.2,color),/yTop/);
  assert.throws(()=>makeRingY(0,1,1,color),/innerRadius/);
  assert.throws(()=>makeBox(0,0,0,-1,1,1,color),/width/);
  assert.throws(()=>trianglesToMeshData([[[0,0,0],[1,0,0],[0,Infinity,0],color]]),/finite/);
});
