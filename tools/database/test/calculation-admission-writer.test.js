import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createSchemaDefinitionValidator} from "../src/schema-validator.js";
import {createCalculationAdmissionWriter} from "../src/calculation-admission-writer.mjs";
import {fixture} from "../../../tests/host-session-client/plan-snapshot-review-fixture.mjs";
const schema=JSON.parse(readFileSync(new URL("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC4.json",import.meta.url),"utf8"));
const old=JSON.parse(readFileSync(new URL("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC3.json",import.meta.url),"utf8"));
const R="brewiq_calculation_requests",I="brewiq_calculation_input_snapshots";
const validators={[R]:createSchemaDefinitionValidator(schema,"BrewIQCalculationRequest"),[I]:createSchemaDefinitionValidator(schema,"BrewIQCalculationInputSnapshot")};
const validate=(c,r)=>{const v=validators[c](r);assert.equal(v.valid,true,JSON.stringify(v.errors));return true;};
function make(){
 const db=new Map([["bean_masters/bean-a",{bean_id:"bean-a",access_scope:"catalog",owner_actor_id:null}],["brewing_devices/DEV-BLUE-BOTTLE-DRIPPER",{device_id:"DEV-BLUE-BOTTLE-DRIPPER",status:"pending_registration"}]]);
 let commits=0;
 const port={async runTransaction(work){const staged=new Map();const result=await work({get:async(c,id)=>db.get(c+"/"+id)??null,create:async(c,id,r)=>{const k=c+"/"+id;assert.ok(!db.has(k)&&!staged.has(k));staged.set(k,structuredClone(r));}});if(staged.size){commits++;for(const [k,v]of staged)db.set(k,v);}return result;}};
 const writer=owner=>createCalculationAdmissionWriter({mode:"isolated_test",port,authenticatedIdentity:{verifiedUid:async()=>owner,resolveInTransaction:async(_,uid)=>({actorId:uid,bindingVerified:true,lifecycleStatus:"ACTIVE"})},validateItem:validate,now:()=>new Date("2026-12-04T00:00:00Z")});
 return {writer,db,get commits(){return commits;}};
}
function input(){const {confirmation,stageOrigin,plan,deviceId}=fixture();return {confirmation,stageOrigin,plan,deviceId,selection:{brewType:"single",totalDoseG:20,components:[{componentId:"c1",beanId:"bean-a",ratioBp:10000,doseG:20}]}};}
test("RC4 preserves every RC3 collection and definition and adds exactly three existing definition bindings",()=>{
 assert.equal(Object.keys(old.properties.collections.properties).length,34);assert.equal(Object.keys(schema.properties.collections.properties).length,37);
 for(const [k,v] of Object.entries(old.properties.collections.properties))assert.deepEqual(schema.properties.collections.properties[k],v);
 assert.deepEqual(schema.$defs,old.$defs);assert.deepEqual(schema.properties.collections.required,old.properties.collections.required);
});
test("request and immutable input commit atomically and exact replay adds no writes",async()=>{
 const p=make(),w=p.writer("actor-a"),a=await w.admit(input(),{operationId:"first"});
 assert.equal(a.input.input_revision_no,1);assert.equal(a.request.admission_status,"committed");assert.equal(a.executionEligible,false);assert.equal(p.commits,1);
 assert.equal((await w.admit(input(),{operationId:"first"})).replay,true);assert.equal(p.commits,1);
 const b=input();b.plan.analysis.waterTempC=94;await assert.rejects(w.admit(b,{operationId:"first"}),/CALC_ADMISSION_REPLAY_CONFLICT/);assert.equal(p.commits,1);
 const revision=await w.admit(b,{operationId:"next",previousRequestId:a.request.request_id});assert.equal(revision.input.input_revision_no,2);assert.notEqual(revision.input.input_hash,a.input.input_hash);assert.equal(p.commits,2);
 await assert.rejects(w.admit(b,{operationId:"fork",previousRequestId:a.request.request_id}),/CALC_ADMISSION_REPLAY_CONFLICT/);assert.equal(p.commits,2);
 await assert.rejects(p.writer("actor-b").admit(b,{operationId:"steal",previousRequestId:a.request.request_id}),/CALC_ADMISSION_PREVIOUS_FORBIDDEN/);assert.equal(p.commits,2);
});
test("partial existing pair fails closed",async()=>{
 const p=make(),w=p.writer("actor-a"),a=await w.admit(input(),{operationId:"first"});p.db.delete(I+"/"+a.input.calculation_input_snapshot_id);
 await assert.rejects(w.admit(input(),{operationId:"first"}),/CALC_ADMISSION_PAIR_INVALID/);assert.equal(p.commits,1);
});
