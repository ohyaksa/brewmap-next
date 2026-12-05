import test from "node:test";
import assert from "node:assert/strict";
import {buildCleverStaticAssets,buildCleverDynamicMeshes} from "../../public/brewmotion/clever-scene.mjs";
import {buildDynamicSceneMeshes} from "../../public/brewmotion/dynamic-scene.mjs";
test("Clever geometry is finite and distinct from pour-over, with explicit valve and fill",()=>{
 const s=buildCleverStaticAssets();for(const m of Object.values(s)){assert.ok(m.vertexCount>0);assert.ok(m.data.every(Number.isFinite));}
 const closed=buildCleverDynamicMeshes({cleverFillFraction:1,cleverValveOpen:false,isRunning:true,activeDrip:true,timeSec:60,extractedVolumeMl:0});
 assert.equal(closed.drips.vertexCount,0);assert.equal(closed.liquid.vertexCount,0);assert.ok(closed.slurry.vertexCount>0);
 const drain=buildDynamicSceneMeshes({dripperType:"clever",cleverFillFraction:.5,cleverValveOpen:true,isRunning:true,activeDrip:true,timeSec:150,extractedVolumeMl:120});
 assert.ok(drain.drips.vertexCount>0);assert.ok(drain.liquid.vertexCount>0);assert.notDeepEqual(closed.guides.data,drain.guides.data);
 const complete=buildCleverDynamicMeshes({cleverFillFraction:0,cleverValveOpen:true,isRunning:false,activeDrip:false,timeSec:180,extractedVolumeMl:300});
 assert.equal(complete.slurry.vertexCount,0);assert.equal(complete.drips.vertexCount,0);
 for(const group of Object.values(drain))if(typeof group==="object")assert.ok(group.data.every(Number.isFinite));
});
