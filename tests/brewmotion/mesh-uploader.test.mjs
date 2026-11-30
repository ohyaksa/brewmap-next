import test from "node:test";
import assert from "node:assert/strict";
import { uploadMeshData, combineCpuMeshes, combineGpuMeshesOutputFirst, MeshOwner } from "../../public/brewmotion/mesh-uploader.mjs";

function mockGl({ failUpload = false, lost = false } = {}) {
  const calls=[];
  return {
    calls, ARRAY_BUFFER:1, STATIC_DRAW:2, NO_ERROR:0,
    isContextLost:()=>lost,
    getError:()=>0,
    createBuffer:()=>({id:calls.length+1}),
    bindBuffer:()=>calls.push("bind"),
    bufferData:()=>{calls.push("upload");if(failUpload)throw new Error("upload failed");},
    deleteBuffer:()=>calls.push("delete")
  };
}
const cpu=(n)=>({vertexCount:n,strideFloats:10,data:new Float32Array(n*10)});

test("uploadMeshData creates an owned GPU mesh and releases once",()=>{
  const gl=mockGl(), mesh=uploadMeshData(gl,cpu(3));
  assert.equal(mesh.vertexCount,3);assert.equal(mesh.strideBytes,40);assert.equal(mesh.byteLength,120);assert.equal(mesh.owned,true);
  assert.equal(mesh.release(),true);assert.equal(mesh.release(),false);
  assert.deepEqual(gl.calls,["bind","upload","delete"]);
});

test("uploadMeshData rejects incompatible vertex layout",()=>{
  const gl=mockGl();
  assert.throws(()=>uploadMeshData(gl,{vertexCount:2,strideFloats:10,data:new Float32Array(10)}),/contract/);
});

test("combineCpuMeshes concatenates source arrays without mutation",()=>{
  const a=cpu(3),b=cpu(6),combined=combineCpuMeshes([a,b]);
  assert.equal(combined.vertexCount,9);assert.equal(combined.data.length,90);
  assert.equal(a.data.length,30);assert.equal(b.data.length,60);
});

test("GPU combine preserves sources if output upload fails",()=>{
  const gl=mockGl({failUpload:true}),released=[];
  const sources=[{...cpu(3),owned:true,release:()=>released.push("a")}];
  assert.throws(()=>combineGpuMeshesOutputFirst(gl,sources),/upload failed/);
  assert.deepEqual(released,[]);
});

test("GPU combine releases only owned sources after output upload succeeds",()=>{
  const gl=mockGl(),released=[];
  const sources=[
    {...cpu(3),owned:true,release:()=>released.push("owned")},
    {...cpu(3),owned:false,release:()=>released.push("borrowed")}
  ];
  const output=combineGpuMeshesOutputFirst(gl,sources);
  assert.equal(output.vertexCount,6);assert.deepEqual(gl.calls,["bind","upload"]);
  assert.deepEqual(released,["owned"]);
  output.release();assert.deepEqual(gl.calls,["bind","upload","delete"]);
});

test("MeshOwner disposes owned meshes once and rejects additions after disposal",()=>{
  const calls=[],owner=new MeshOwner();
  const mesh={owned:true,release:()=>calls.push("release")};
  owner.own(mesh);assert.equal(owner.size,1);
  assert.deepEqual(owner.dispose(),[]);assert.deepEqual(calls,["release"]);
  assert.deepEqual(owner.dispose(),[]);
  assert.throws(()=>owner.own(mesh),/disposed/);
});
