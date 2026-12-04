import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createAuthenticatedPlanLineageReview} from "../src/authenticated-plan-lineage-review.mjs";
import {createSchemaDefinitionValidator} from "../src/schema-validator.js";
import {createBrewSessionDraftMapper} from "../../timer-authority/src/brew-session-mapper.mjs";
import {fixture} from "../../../tests/host-session-client/plan-snapshot-review-fixture.mjs";
import {createCalculationInputReview,hashNormalizedInput} from "../src/calculation-input-review.mjs";
const schema=JSON.parse(readFileSync(new URL("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC3.json",import.meta.url),"utf8"));
const validateSession=createSchemaDefinitionValidator(schema,"BrewSession");
const validateBlend=createSchemaDefinitionValidator(schema,"SessionBlendSnapshot");
const owner="actor-a",device="DEV-BLUE-BOTTLE-DRIPPER";
const catalog={access_scope:"catalog",owner_actor_id:null};
const rows={"bean_masters/bean-a":{...catalog,bean_id:"bean-a"},"bean_masters/bean-b":{...catalog,bean_id:"bean-b"},"coffee_lots/lot-a":{access_scope:"private",owner_actor_id:owner,bean_id:"bean-a",coffee_lot_id:"lot-a"},"purchase_records/purchase-a":{purchase_record_id:"purchase-a",purchaser_actor_id:owner,bean_id:"bean-a",coffee_lot_id:"lot-a"},"purchase_records/purchase-b":{purchase_record_id:"purchase-b",purchaser_actor_id:owner,bean_id:"bean-b",coffee_lot_id:null},["brewing_devices/"+device]:{device_id:device,status:"pending_registration"}};
function make(actor=owner,db=rows){
 let txCount=0;const tx={async get(c,id){return db[c+"/"+id]??null;}};
 const port={async runTransaction(work){txCount++;return work(tx);}};
 const authenticatedIdentity={async verifiedUid(){assert.equal(txCount,0);return "synthetic-uid";},async resolveInTransaction(t,uid){assert.equal(t,tx);assert.equal(uid,"synthetic-uid");return {actorId:actor,bindingVerified:true,lifecycleStatus:"ACTIVE"};}};
 return createAuthenticatedPlanLineageReview({mode:"isolated_test",port,authenticatedIdentity});
}
function input(blend=false){
 const {confirmation,stageOrigin,plan,deviceId}=fixture();
 const components=[{componentId:"c1",beanId:"bean-a",purchaseRecordId:"purchase-a",ratioBp:blend?7500:10000,doseG:blend?15:20}];
 if(blend)components.push({componentId:"c2",beanId:"bean-b",purchaseRecordId:"purchase-b",ratioBp:2500,doseG:5});
 return {confirmation,stageOrigin,plan,deviceId,selection:{brewType:blend?"blend":"single",totalDoseG:20,components}};
}
function validate(r){const result=validateSession(createBrewSessionDraftMapper({now:()=>1800000000000})({sessionId:"synthetic-session",ownerActorId:owner,sessionDraft:r.candidateSessionDraft}));assert.equal(result.valid,true,JSON.stringify(result.errors));}
test("single review verifies purchase and lot without inventing their physical Host input mapping",async()=>{
 const r=await make().review(input());assert.equal(r.executionEligible,false);assert.equal(r.verifiedLineage.purchase_record_id,"purchase-a");assert.equal(r.verifiedLineage.coffee_lot_id,"lot-a");assert.equal(r.candidateSessionDraft.plan_snapshot.selected_bean_id,"bean-a");assert.ok(r.missing.includes("single_purchase_lot_physical_mapping"));assert.ok(r.missing.includes("device_activation"));assert.deepEqual(Object.keys(r.candidateSessionDraft).sort(),["brew_type","device_id","plan_snapshot"]);validate(r);
});
test("blend preserves verified components in canonical existing schema and rejects preview execution",async()=>{
 const r=await make().review(input(true));const snap=r.candidateSessionDraft.plan_snapshot;
 assert.equal(r.candidateSessionDraft.brew_type,"blend");assert.ok(!Object.hasOwn(snap,"selected_bean_id"));assert.equal(snap.blend_snapshot.components[0].coffee_lot_id,"lot-a");assert.equal(snap.blend_snapshot.components[1].coffee_lot_id,null);
 assert.equal(validateBlend(snap.blend_snapshot).valid,true);assert.equal(r.executionEligible,false);assert.ok(Object.isFrozen(snap.blend_snapshot.components[0]));validate(r);
});
test("rejects cross-owner purchase, dose mismatch, missing device, and non-isolated mode",async()=>{
 await assert.rejects(make("actor-b").review(input()),/BREW_PURCHASE_OWNER_OR_BEAN_MISMATCH/);
 const a=input(true);a.selection.totalDoseG=24;await assert.rejects(make().review(a),/PLAN_LINEAGE_DOSE_MISMATCH/);
 const db={...rows};delete db["brewing_devices/"+device];await assert.rejects(make(owner,db).review(input()),/PLAN_LINEAGE_DEVICE_NOT_FOUND/);
 assert.throws(()=>createAuthenticatedPlanLineageReview({mode:"production"}),/PLAN_LINEAGE_REVIEW_DISABLED/);
});

function calc(actor=owner,{wrong=false,observe=()=>{},db=rows}={}){
 const tx={async get(c,id){return db[c+"/"+id]??null;}};
 const port={async runTransaction(work){return work(tx);}};
 const authenticatedIdentity={async verifiedUid(){return "synthetic-uid";},async resolveInTransaction(t,uid){assert.equal(t,tx);assert.equal(uid,"synthetic-uid");return {actorId:actor,bindingVerified:true,lifecycleStatus:"ACTIVE"};}};
 function output(kind,snapshot){
  observe(snapshot);
  return {status:"REVIEW_ONLY",executionEligible:false,kind,engine_version:"fixture-only",owner_actor_id:snapshot.owner_actor_id,input_revision_no:snapshot.input_revision_no,input_hash:wrong&&kind==="prediction"?"0".repeat(64):snapshot.input_hash,result:{fixture:true}};
 }
 return createCalculationInputReview({mode:"isolated_test",port,authenticatedIdentity,recommendationReview:s=>output("recommendation",s),predictionReview:s=>output("prediction",s)});
}
test("both review adapters receive the identical frozen normalized input and matching SHA-256",async()=>{
 const seen=[];const r=await calc(owner,{observe:s=>seen.push(s)}).review(input(true),{inputRevisionNo:1});
 assert.equal(seen.length,2);assert.equal(seen[0],seen[1]);assert.ok(Object.isFrozen(r.input.normalized_input.pour_events[0].water));
 assert.match(r.input.input_hash,/^[a-f0-9]{64}$/);assert.equal(r.input.input_hash,hashNormalizedInput(r.input.normalized_input));
 assert.equal(r.recommendation.input_hash,r.prediction.input_hash);assert.equal(r.input.normalized_input.verified_lineage.blend_snapshot.components[0].purchase_record_id,"purchase-a");
 assert.equal(r.input.normalized_input.parameters.bypass_water.effective.value,null);assert.equal(r.executionEligible,false);
 assert.ok(!Object.hasOwn(r.input,"request_id"));assert.ok(!Object.hasOwn(r.input,"calculation_input_snapshot_id"));
});
test("hash ignores object key order but binds temperature, purchase lineage, unknown versus zero, and phase order",async()=>{
 const a=await calc().review(input(),{inputRevisionNo:1});
 const f=input();f.plan.analysis.waterTempC=94;
 const b=await calc().review(f,{inputRevisionNo:2});assert.notEqual(a.input.input_hash,b.input.input_hash);
 const c=input();c.plan.analysis.bypassWaterG=0;assert.notEqual(a.input.input_hash,(await calc().review(c,{inputRevisionNo:2})).input.input_hash);
 const d=input();delete d.selection.components[0].purchaseRecordId;assert.notEqual(a.input.input_hash,(await calc().review(d,{inputRevisionNo:2})).input.input_hash);
 const reversed=Object.fromEntries(Object.entries(a.input.normalized_input).reverse());assert.equal(hashNormalizedInput(reversed),a.input.input_hash);
 assert.notEqual(hashNormalizedInput({...reversed,pour_events:[...reversed.pour_events].reverse()}),a.input.input_hash);
 const same=await calc().review(input(),{inputRevisionNo:2});assert.equal(same.input.input_hash,a.input.input_hash);assert.equal(same.input.input_revision_no,2);
});
test("stale adapter result and unauthorized purchase are blocked before result publication",async()=>{
 await assert.rejects(calc(owner,{wrong:true}).review(input(),{inputRevisionNo:1}),/CALC_OUTPUT_INPUT_MISMATCH/);
 let calls=0;await assert.rejects(calc("actor-b",{observe:()=>calls++}).review(input(),{inputRevisionNo:1}),/BREW_PURCHASE_OWNER_OR_BEAN_MISMATCH/);assert.equal(calls,0);
 await assert.rejects(calc().review(input(),{inputRevisionNo:0}),/CALC_INPUT_REVISION_INVALID/);
 assert.throws(()=>createCalculationInputReview({mode:"production"}),/CALC_REVIEW_DISABLED/);
});
