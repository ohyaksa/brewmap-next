import test from "node:test";
import assert from "node:assert/strict";
import {
  eventDuration,targetFor,buildPourTrail,buildRecipeGuidePath,buildGooseneckKettle,
  buildParabolicStream,beakerVolumeFraction,beakerLevelForVolume,buildServerLiquid
} from "../../public/brewmotion/pour-path.mjs";

function checkMesh(mesh){
  assert.ok(mesh.data instanceof Float32Array);
  assert.equal(mesh.data.length,mesh.vertexCount*10);
  assert.equal(mesh.strideFloats,10);
  for(const value of mesh.data)assert.ok(Number.isFinite(value));
}

test("legacy targetFor produces distinct bloom/heavy/standard/reverse pour paths",()=>{
  const types=["bloom","heavy","standard","reverse"];
  const points=types.map(type=>targetFor({type},0.7));
  for(const p of points)assert.equal(p.length,3);
  assert.notDeepEqual(points[0],points[2]);
  assert.notDeepEqual(points[1],points[3]);
});

test("eventDuration follows the selected minimum or maximum flow mode",()=>{
  const event={water:40,flowMin:3,flowMax:4};
  assert.equal(eventDuration(event,"max"),40/3);
  assert.equal(eventDuration(event,"min"),10);
});

test("pour trail and recipe guide path produce valid CPU meshes",()=>{
  const event={type:"bloom"};
  checkMesh(buildPourTrail({event,progress:0.85,waterRatio:0.3,agitation:3}));
  checkMesh(buildRecipeGuidePath(event));
  assert.equal(buildPourTrail({event,progress:0}).vertexCount,0);
});

test("gooseneck kettle and parabolic stream match legacy path construction",()=>{
  const spout=[0.1,2.0,0.05],impact=[-0.1,1.1,0.08];
  checkMesh(buildGooseneckKettle(spout,{isPouring:true,flowNorm:0.7}));
  const stream=buildParabolicStream(spout,impact,5,8,2.5);
  checkMesh(stream.mesh);
  assert.equal(stream.flowFactor,(6.5/6.5));
  assert.equal(stream.pointAt(0)[0],spout[0]);
});

test("server liquid level follows volume geometry and remains bounded",()=>{
  assert.ok(Math.abs(beakerVolumeFraction(0))<1e-9);
  assert.ok(Math.abs(beakerVolumeFraction(1)-1)<1e-9);
  const level=beakerLevelForVolume(400);
  assert.ok(level.y> -0.44 && level.y<0.34);
  assert.ok(level.radius>0.31&&level.radius<0.56);
  checkMesh(buildServerLiquid(400,12,true,0.4));
  assert.equal(buildServerLiquid(0).vertexCount,0);
});

test("kettle underside has an opaque downward-facing cap at the rim in resting and pouring poses",()=>{
 for(const isPouring of [false,true]){
  const spout=[0.1,2,0.05],flowNorm=.7,tilt=isPouring?.14+.06*flowNorm:.04;
  const center=[spout[0]+.68,spout[1]+.24+tilt*.2-.18-.015,spout[2]+.16];
  const m=buildGooseneckKettle(spout,{isPouring,flowNorm}),close=(a,b)=>Math.abs(a-b)<1e-5;
  let count=0;
  for(let i=0;i<m.data.length;i+=30){
   const tri=[i,i+10,i+20].map(k=>Array.from(m.data.slice(k,k+10)));
   if(!tri.every(v=>close(v[1],center[1])&&close(v[4],-1)&&close(v[9],1)))continue;
   assert.equal(tri.filter(v=>close(v[0],center[0])&&close(v[2],center[2])).length,1);
   for(const v of tri.filter(v=>!close(v[0],center[0])||!close(v[2],center[2])))assert.ok(close(Math.hypot(v[0]-center[0],v[2]-center[2]),.235));
   count++;
  }
  assert.equal(count,22);
 }
});
