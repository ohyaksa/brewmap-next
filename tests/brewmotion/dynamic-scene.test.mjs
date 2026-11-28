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
  const pouring=buildDynamicSceneMeshes({timeSec:10,visualTimeSec:12,waterRatio:0.2,isPouring:true,impactPoint:[0.1,-0.08],flowRate:7,flowMin:5,flowMax:8,dropHeightCm:5,pourEvent:{type:"bloom"},pourProgress:0.85});
  assert.equal(dry.stream.vertexCount,0);
  assert.ok(pouring.stream.vertexCount>0);
  assert.ok(pouring.drops.vertexCount>0);
  assert.ok(pouring.impact.vertexCount>0);
  assert.ok(pouring.pourTrail.vertexCount>0);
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
  for(const mesh of Object.values(groups)) if(mesh&&typeof mesh==="object"&&"data" in mesh) checkMesh(mesh);
  assert.ok(Number.isFinite(groups.thermalNorm));
});

test("dynamic scene rejects invalid top-level frame state",()=>{
  assert.throws(()=>buildDynamicSceneMeshes(null),/frame-state object/);
  assert.throws(()=>buildDynamicSceneMeshes([]),/frame-state object/);
});

test("dynamic scene uses legacy bed/crust and cutaway percolation geometry",()=>{
  const groups=buildDynamicSceneMeshes({
    timeSec:30,visualTimeSec:31,waterRatio:0.42,extractedRatio:0.1,
    isPouring:true,cutaway:true,dripperType:"kalita",
    bedShape:{dome:1,crater:0,phase:"POUR"},slurryGrams:32,
    currentWaterG:126,totalWaterG:300,brewTemperatureC:94,showGuides:true
  });
  assert.ok(groups.bed.vertexCount>1000);
  assert.ok(groups.cutawayParticles.vertexCount>0);
  assert.ok(groups.guides.vertexCount>0);
  assert.ok(groups.slurry.vertexCount>0);
  assert.ok(groups.thermalNorm>0&&groups.thermalNorm<=1);
});

test("manual pour trail remains visible after pointer release and outside recipe event",()=>{
  const trail=[[0,0],[0.08,0.04],[0.16,0.02]];
  const groups=buildDynamicSceneMeshes({
    timeSec:18,waterRatio:0.22,isPouring:false,pourEvent:null,
    manualTrailPoints:trail,agitation:3,bedShape:{dome:0.45,crater:0.4,phase:"DRAIN"}
  });
  assert.ok(groups.pourTrail.vertexCount>0);
  checkMesh(groups.pourTrail);
});

test("manual pour trail geometry is omitted until at least two points exist",()=>{
  const groups=buildDynamicSceneMeshes({timeSec:1,isPouring:false,manualTrailPoints:[[0,0]]});
  assert.equal(groups.pourTrail.vertexCount,0);
});


test("animated visual time changes pour and drainage geometry without changing brew time",()=>{
  const base={timeSec:24,waterRatio:0.4,extractedRatio:0.6,extractedVolumeMl:190,isPouring:true,
    impactPoint:[0.08,-0.04],flowRate:7,flowMin:5,flowMax:8,dropHeightCm:5,
    pourEvent:{type:"bloom"},pourProgress:0.8,dripperType:"kalita"};
  const frameA=buildDynamicSceneMeshes({...base,visualTimeSec:1.2});
  const frameB=buildDynamicSceneMeshes({...base,visualTimeSec:1.8});
  assert.notDeepEqual(frameA.drops.data,frameB.drops.data,"falling droplets must animate");
  assert.notDeepEqual(frameA.drips.data,frameB.drips.data,"server drainage must animate");
  checkMesh(frameA.drops);checkMesh(frameB.drops);
  checkMesh(frameA.drips);checkMesh(frameB.drips);
});

test("slurry surface stays below the paper rim for high water and slurry loads",()=>{
  for(const dripperType of ["v60","blueBottle","kalita"]){
    const groups=buildDynamicSceneMeshes({
      timeSec:12,waterRatio:1.15,extractedRatio:0.8,slurryGrams:180,
      currentWaterG:345,totalWaterG:300,dripperType
    });
    checkMesh(groups.slurry);
    const ys=[];
    for(let i=1;i<groups.slurry.data.length;i+=10) ys.push(groups.slurry.data[i]);
    assert.ok(ys.length>0);
    assert.ok(Math.max(...ys)<1.18,"slurry must remain visibly below the paper rim");
  }
});

test("server liquid includes a contained liquid body and bottom cap",()=>{
  const groups=buildDynamicSceneMeshes({
    timeSec:20,waterRatio:0.7,extractedRatio:0.75,extractedVolumeMl:420,
    activeDrip:false
  });
  checkMesh(groups.liquid);
  assert.ok(groups.liquid.vertexCount>500,"server liquid should include body and surface geometry");
});

test("small positive extraction volumes create a shallow server pool without invalid frustum height",()=>{
  for(const volumeMl of [1.01,1.2,1.6,3,5,8]){
    const groups=buildDynamicSceneMeshes({
      timeSec:9,waterRatio:0.02,extractedRatio:volumeMl/240,
      extractedVolumeMl:volumeMl,activeDrip:true
    });
    checkMesh(groups.liquid);
    assert.ok(groups.liquid.vertexCount>0,`server liquid should remain visible at ${volumeMl} mL`);
  }
  const empty=buildDynamicSceneMeshes({timeSec:9,extractedRatio:0.001,extractedVolumeMl:1});
  assert.equal(empty.liquid.vertexCount,0);
});
