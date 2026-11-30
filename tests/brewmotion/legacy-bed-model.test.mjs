import test from "node:test";
import assert from "node:assert/strict";
import { buildLegacyBedScene, calculateThermalState, calculateBedSurfaceY } from "../../public/brewmotion/legacy-bed-model.mjs";

function checkMesh(mesh){
  assert.ok(mesh.data instanceof Float32Array);
  assert.equal(mesh.data.length,mesh.vertexCount*10);
  assert.equal(mesh.strideFloats,10);
  for(const v of mesh.data)assert.ok(Number.isFinite(v));
}

test("legacy bed model builds bed, guide rings and slurry groups",()=>{
  const result=buildLegacyBedScene({
    timeSec:45,waterRatio:0.38,agitation:4,dripperType:"v60",
    bedShape:{dome:0.8,crater:0.2,phase:"POUR"},
    slurryGrams:35,showGuides:true
  });
  checkMesh(result.bed);checkMesh(result.guides);checkMesh(result.slurry);
  assert.ok(result.bed.vertexCount>1000);
  assert.ok(result.guides.vertexCount>0);
  assert.ok(result.slurry.vertexCount>0);
});

test("legacy bed model creates cutaway walls and percolation/bubble particles",()=>{
  const result=buildLegacyBedScene({
    timeSec:25,waterRatio:0.45,agitation:5,dripperType:"kalita",
    bedShape:{dome:1,crater:0,phase:"POUR"},cutaway:true,isPouring:true,
    impactPoint:[0.08,0,0.05],impactStrength:0.8,slurryGrams:20
  });
  checkMesh(result.bed);checkMesh(result.cutawayParticles);
  assert.ok(result.cutawayParticles.vertexCount>0);
});

test("thermal model preserves dripper material and pour cooling differences",()=>{
  const v60=calculateThermalState({timeSec:30,currentWaterG:100,totalWaterG:300,brewTemperatureC:94,dropHeightCm:5,isPouring:true,dripperType:"v60"});
  const kalita=calculateThermalState({timeSec:30,currentWaterG:100,totalWaterG:300,brewTemperatureC:94,dropHeightCm:5,isPouring:true,dripperType:"kalita"});
  assert.ok(v60.kettleTemp>v60.streamTemp);
  assert.ok(v60.normSlurry>0&&v60.normSlurry<=1);
  assert.notEqual(v60.slurryTemp,kalita.slurryTemp);
});

test("bed surface responds to dome, crater and impact inputs",()=>{
  const flat=calculateBedSurfaceY({radius:0.1,angle:0,waterRatio:0.3,bedShape:{dome:0,crater:0}});
  const domed=calculateBedSurfaceY({radius:0.1,angle:0,waterRatio:0.3,bedShape:{dome:1,crater:0}});
  const impacted=calculateBedSurfaceY({radius:0.1,angle:0,waterRatio:0.3,bedShape:{dome:0,crater:0},impactPoint:[0,0,0],impactStrength:1,isPouring:true,agitation:5});
  assert.notEqual(flat,domed);
  assert.notEqual(flat,impacted);
});

test("legacy bed model clamps water ratios and supports all dripper families",()=>{
  for(const dripperType of ["v60","blueBottle","kalita"]){
    const result=buildLegacyBedScene({timeSec:0,waterRatio:3,dripperType,bedShape:{dome:0,crater:1},slurryGrams:0});
    checkMesh(result.bed);
  }
});
