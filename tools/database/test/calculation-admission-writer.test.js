import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createSchemaDefinitionValidator} from "../src/schema-validator.js";
import {createCalculationAdmissionWriter} from "../src/calculation-admission-writer.mjs";
import {verifiedGrinderConversion} from "../../host-session-client/src/verified-grinder-conversion.mjs";
import {recipeRecords} from "../src/owner-library-form-mapping.mjs";
import {historicalRecordId,historicalContentHash} from "../src/historical-brew-import-rc2.mjs";
import {historicalRecipeProof} from "../src/verified-history-recipe-source.mjs";
import {reverifyRecipeSource} from "../src/verified-recipe-source.mjs";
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
test("RC4 preserves every RC3 collection and definition except the explicitly approved account-owner additions",()=>{
 assert.equal(Object.keys(old.properties.collections.properties).length,34);assert.equal(Object.keys(schema.properties.collections.properties).length,37);
 const compatible=structuredClone(schema),ownerProperty={type:"string",pattern:"^usr[12]_[A-Za-z0-9_-]{43}$"};
 const allowed=[...["BeanMaster","Vendor","VendorProduct","PurchaseRecord","CoffeeLot","RoastBatch","VendorProductProfileVersion"].map(k=>compatible.$defs[k].properties),...["recipes","sources","source_evidence"].map(k=>compatible.properties.collections.properties[k].items.properties)];
 for(const properties of allowed){assert.deepEqual(properties.owner_user_id,ownerProperty);delete properties.owner_user_id;}
 for(const k of ["BrewIQCalculationRequest","BrewIQCalculationInputSnapshot","BrewIQCalculationRun","RecommendationSnapshot","PredictionSnapshot","BrewSession","HistoricalBrewRecord"]){const d=compatible.$defs[k],prior=old.$defs[k];assert.deepEqual(d.properties.owner_user_id,ownerProperty);delete d.properties.owner_user_id;
  if(prior.required.includes("owner_actor_id")){assert.deepEqual(d.oneOf,[{required:["owner_actor_id"],not:{required:["owner_user_id"]}},{required:["owner_user_id"],not:{required:["owner_actor_id"]}}]);assert.deepEqual(d.required,prior.required.filter(x=>x!=="owner_actor_id"));delete d.oneOf;d.required=[...prior.required];}else{assert.deepEqual(d.not,{required:["owner_actor_id","owner_user_id"]});delete d.not;}
 }
 const measurement=compatible.$defs.ExtractionMeasurement,evaluation=compatible.$defs.TastingEvaluation;
 assert.deepEqual(measurement.properties.owner_user_id,ownerProperty);delete measurement.properties.owner_user_id;
 assert.deepEqual(evaluation.properties.owner_user_id,ownerProperty);delete evaluation.properties.owner_user_id;
 assert.deepEqual(evaluation.oneOf,[{required:["evaluator_id"],not:{required:["owner_user_id"]}},{required:["owner_user_id"],not:{required:["evaluator_id"]}}]);delete evaluation.oneOf;
 assert.deepEqual(evaluation.required,old.$defs.TastingEvaluation.required.filter(x=>x!=="evaluator_id"));evaluation.required=[...old.$defs.TastingEvaluation.required];
 for(const [k,v] of Object.entries(old.properties.collections.properties))assert.deepEqual(compatible.properties.collections.properties[k],v);
 assert.deepEqual(compatible.$defs,old.$defs);assert.deepEqual(compatible.properties.collections.required,old.properties.collections.required);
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

test("saved and saved-recommendation origin is verified, hash bound and isolated from user-confirmed plan",async()=>{
 const p=make(),w=p.writer("actor-a");
 const {parent,version}=recipeRecords({owner:"actor-a",operationId:"saved",publishedAt:"2026-12-04T00:00:00Z",input:{name:"Saved",brewMethod:"Pour-over",doseG:"18",contactWaterG:"270",bypassWaterG:"",waterTempC:"92",brewTimeSeconds:"150",grinderSetting:"14",grinderScale:"D",equipmentNote:""}});
 p.db.set("recipes/"+parent.recipe_id,parent);p.db.set("recipe_versions/"+version.recipe_version_id,version);
 const q=input();q.confirmation="CONFIRMED_RECIPE_INPUT";q.plan.analysis.source={kind:"saved_recipe",recipeId:parent.recipe_id,recipeVersionId:version.recipe_version_id,versionNo:1,name:"Saved"};
 const a=await w.admit(q,{operationId:"saved-run"}),origin=a.input.normalized_input.verified_recipe_source;
 assert.equal(origin.original_dose_g,18);assert.equal(a.input.normalized_input.parameters.dose.effective.value,20);assert.equal(origin.recipe_version_id,version.recipe_version_id);
 assert.equal((await w.admit(q,{operationId:"saved-run"})).replay,true);
 const tx={get:async(c,i)=>p.db.get(c+"/"+i)??null};
 assert.deepEqual(await reverifyRecipeSource({tx,owner:"actor-a",stored:origin,deviceId:q.deviceId}),origin);
 await assert.rejects(p.writer("actor-b").admit(q,{operationId:"foreign"}),/RECIPE_SOURCE_FORBIDDEN/);
 const rec=structuredClone(q);rec.plan.analysis.source={kind:"recommendation_reference",reference:{candidateKind:"saved_recipe",candidateId:"saved:"+version.recipe_version_id,sourceRevision:parent.recipe_id+":"+version.recipe_version_id+":1",deviceFamily:"bluebottle",name:"Saved · v1",originalDoseG:18,originalWater:{value:270,unit:"g",basis:"saved_plan_reference"}}};
 const b=await w.admit(rec,{operationId:"recommended"});assert.equal(b.input.normalized_input.verified_recipe_source.ranking_status,"not_server_verified");assert.notEqual(b.input.input_hash,a.input.input_hash);
 const invalid=structuredClone(rec);invalid.plan.analysis.source.reference.originalDoseG=19;await assert.rejects(w.admit(invalid,{operationId:"forged"}),/RECIPE_SOURCE_REFERENCE_MISMATCH/);
 invalid.plan.analysis.source.reference.candidateKind="public_reference";await assert.rejects(w.admit(invalid,{operationId:"unverified"}),/RECIPE_SOURCE_RECOMMENDATION_UNSUPPORTED/);
 assert.equal(p.commits,2);
 const changed=structuredClone(version);changed.testing_status="changed";p.db.set("recipe_versions/"+version.recipe_version_id,changed);
 await assert.rejects(reverifyRecipeSource({tx,owner:"actor-a",stored:origin,deviceId:q.deviceId}),/RECIPE_SOURCE_CHANGED/);
 await assert.rejects(w.admit(q,{operationId:"saved-run"}),/CALC_ADMISSION_REPLAY_CONFLICT/);assert.equal(p.commits,2);
});

test("saved recipe execution retains confirmed native grinder and rejects tampered D or missing confirmation",async()=>{
 const p=make(),w=p.writer("actor-a");const {parent,version}=recipeRecords({owner:"actor-a",operationId:"grind-recipe",publishedAt:"2026-12-04T00:00:00Z",input:{name:"Saved grind",brewMethod:"Pour-over",doseG:"20",contactWaterG:"300",bypassWaterG:"",waterTempC:"93",brewTimeSeconds:"150",grinderSetting:"4.5",grinderScale:"feima_600n",equipmentNote:""}});
 p.db.set("recipes/"+parent.recipe_id,parent);p.db.set("recipe_versions/"+version.recipe_version_id,version);
 const q=input();q.confirmation="CONFIRMED_RECIPE_INPUT";q.plan.analysis.source={kind:"saved_recipe",recipeId:parent.recipe_id,recipeVersionId:version.recipe_version_id,versionNo:1,name:"Saved grind"};
 q.plan.analysis.grinderSetting="4.5";q.plan.grind=verifiedGrinderConversion("feima_600n","4.5");q.plan.standardDConfirmed=true;
 q.plan.rawInput={doseG:"20",contactWaterG:"300",bypassWaterG:"",waterTempC:"93",brewTimeSeconds:"150",grinderSetting:"4.5",stages:q.plan.stages.map(r=>({amountG:String(r.addedG),pourS:String(r.pourS),waitS:String(r.waitS)}))};
 const a=await w.admit(q,{operationId:"native"});assert.equal(a.input.normalized_input.parameters.grind.effective.value,16);assert.equal(a.input.source_input.provenance.grinder.native_setting,"4.5");assert.equal(a.input.source_input.provenance.grinder.standard_d,16);
 assert.equal((await w.admit(q,{operationId:"native"})).replay,true);
 const forged=structuredClone(q);forged.plan.grind.standardD=17;await assert.rejects(w.admit(forged,{operationId:"forged-native"}),/GRINDER_CONVERSION_MISMATCH/);
 const missing=structuredClone(q);delete missing.plan.standardDConfirmed;await assert.rejects(w.admit(missing,{operationId:"missing-native"}),/RECIPE_SOURCE_CONFIRMATION_REQUIRED/);assert.equal(p.commits,1);
});

test("verified public original reference is immutable and does not fabricate a saved recipe version",async()=>{
 const p=make(),w=p.writer("actor-a"),q=input();
 q.confirmation="CONFIRMED_RECIPE_INPUT";q.plan.analysis.source={kind:"recommendation_reference",reference:{candidateKind:"public_reference",candidateId:"original:bluebottle_official_single_origin",sourceRevision:"d9d68136ee45dbd315985ee56de6b30585cde075",deviceFamily:"bluebottle",name:"Blue Bottle 공식 푸어오버 — 싱글 오리진",originalDoseG:22,originalWater:{value:350,unit:"g",basis:"legacy_reference_water_not_verified_contact"}}};
 const a=await w.admit(q,{operationId:"public-origin"}),s=a.input.normalized_input.verified_recipe_source;
 assert.equal(s.kind,"recommended_public_original");assert.equal(s.original_reference_water_g,350);assert.equal(s.original_water_basis,"legacy_reference_water_not_verified_contact");assert.equal(a.input.normalized_input.parameters.water_total.effective.value,300);assert.equal(Object.hasOwn(s,"recipe_version_id"),false);
 assert.deepEqual(await reverifyRecipeSource({tx:{get:async()=>{throw Error("PUBLIC_SOURCE_MUST_NOT_READ_PRIVATE_RECIPE")}},owner:"actor-a",stored:s,deviceId:q.deviceId}),s);
 assert.equal((await w.admit(q,{operationId:"public-origin"})).replay,true);
 const bad=structuredClone(q);bad.plan.analysis.source.reference.sourceRevision="wrong";await assert.rejects(w.admit(bad,{operationId:"bad-rev"}),/RECIPE_SOURCE_REFERENCE_MISMATCH/);
 bad.plan.analysis.source.reference.candidateId="original:kalita_wave_official_manual";await assert.rejects(w.admit(bad,{operationId:"unreviewed"}),/RECIPE_SOURCE_RECOMMENDATION_UNSUPPORTED/);
 await assert.rejects(reverifyRecipeSource({tx:{},owner:"actor-a",stored:{...s,original_reference_water_g:351},deviceId:q.deviceId}),/RECIPE_SOURCE_CHANGED/);assert.equal(p.commits,1);
});

test("derived catalog reference recomputes the pinned profile and never invents measured or private recipe fields",async()=>{
 const p=make(),w=p.writer("actor-a"),q=input();q.confirmation="CONFIRMED_RECIPE_INPUT";
 q.plan.analysis.source={kind:"recommendation_reference",reference:{candidateKind:"public_reference",candidateId:"derived:geisha__bluebottle",sourceRevision:"d9d68136ee45dbd315985ee56de6b30585cde075:bluebottle_official_single_origin",deviceFamily:"bluebottle",name:"파나마 에스메랄다 게이샤 (워시드) × Blue Bottle Dripper",originalDoseG:22,originalWater:{value:352,unit:"g",basis:"derived_reference_calculated"}}};
 const a=await w.admit(q,{operationId:"derived-origin"}),s=a.input.normalized_input.verified_recipe_source;
 assert.equal(s.kind,"recommended_public_derived");assert.equal(s.original_reference_water_g,352);assert.equal(s.reference_scope,"calculated_starting_point_only");assert.equal(s.reference_profile_id,"geisha");assert.equal(a.input.normalized_input.parameters.water_total.effective.value,300);assert.equal(Object.hasOwn(s,"recipe_version_id"),false);
 assert.deepEqual(await reverifyRecipeSource({tx:{},owner:"actor-a",stored:s,deviceId:q.deviceId}),s);
 const forged=structuredClone(q);forged.plan.analysis.source.reference.originalWater.value=350;await assert.rejects(w.admit(forged,{operationId:"forged-derived"}),/RECIPE_SOURCE_REFERENCE_MISMATCH/);assert.equal(p.commits,1);
});

test("private historical source is owner and content bound, does not reuse old actuals or infer aliases",async()=>{
 const p=make(),w=p.writer("actor-a"),docHash="a".repeat(64);
 const content={source_record_key:"synthetic-history-1",recorded_date:"2026-01-01",bean_label_raw:"코케 허니 + 콜롬비아 슈프리모",device_label_raw:"Blue Bottle",dose:{value:20,unit:"g",value_origin:"recorded"},water:{value:300,unit:"g",value_origin:"reported_actual"},components_recorded:{koke_g:15,colombia_g:5}};
 const row={historical_brew_id:historicalRecordId("actor-a",docHash,content.source_record_key),owner_actor_id:"actor-a",access_scope:"private",record_origin:"historical_import",record_status:"historical",execution_eligible:false,linked_brew_session_id:null,hash_contract:"BM-HISTORICAL-CANONICAL-JSON-V1",recorded_date:content.recorded_date,source_document_sha256:docHash,record_content_sha256:historicalContentHash(content),content};
 p.db.set("historical_brew_records/"+row.historical_brew_id,row);
 const q=input();q.confirmation="CONFIRMED_RECIPE_INPUT";q.plan.analysis.source={kind:"recommendation_reference",reference:{candidateKind:"personal_history",candidateId:"history:"+row.historical_brew_id,sourceRevision:row.record_content_sha256,deviceFamily:"bluebottle",name:content.bean_label_raw,originalDoseG:20,originalWater:{value:300,unit:"g",basis:"reported_actual"},originalBeanScope:"exact",originalComponents:[{beanKey:"legacy:ethiopia_koke_honey",ratioBp:7500},{beanKey:"recorded:colombia_supremo",ratioBp:2500}]}};
 const a=await w.admit(q,{operationId:"history-source"}),s=a.input.normalized_input.verified_recipe_source;
 assert.equal(s.kind,"recommended_private_history");assert.equal(s.reference_scope,"recorded_label_reference_only");assert.equal(Object.hasOwn(s,"recipe_version_id"),false);assert.equal(Object.hasOwn(s,"measurements"),false);
 const tx={get:async(c,i)=>p.db.get(c+"/"+i)??null};assert.deepEqual(await reverifyRecipeSource({tx,owner:"actor-a",stored:s,deviceId:q.deviceId}),s);
 assert.equal((await w.admit(q,{operationId:"history-source"})).replay,true);
 await assert.rejects(p.writer("actor-b").admit(q,{operationId:"foreign"}),/RECIPE_HISTORY_SOURCE_FORBIDDEN/);
 const bad=structuredClone(q);bad.plan.analysis.source.reference.originalComponents[0].ratioBp=7000;await assert.rejects(w.admit(bad,{operationId:"forged-components"}),/RECIPE_SOURCE_REFERENCE_MISMATCH/);
 const changed=structuredClone(row);changed.content.water.value=301;p.db.set("historical_brew_records/"+row.historical_brew_id,changed);await assert.rejects(reverifyRecipeSource({tx,owner:"actor-a",stored:s,deviceId:q.deviceId}),/RECIPE_HISTORY_INTEGRITY_INVALID/);
 const alias=structuredClone(row);alias.content.bean_label_raw="코케/코체레";alias.record_content_sha256=historicalContentHash(alias.content);p.db.set("historical_brew_records/"+row.historical_brew_id,alias);await assert.rejects(w.admit(q,{operationId:"alias"}),/RECIPE_HISTORY_COMPOSITION_UNVERIFIED/);assert.equal(p.commits,1);
});

test("account-native historical recipe proof preserves original content namespace and rejects foreign or mixed ownership",async()=>{
 const owner="usr2_"+"A".repeat(43),legacy="actor-a",docHash="a".repeat(64),accountOwner={authUid:"synthetic-uid",ownerUserId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true,legacyRecordOwnerId:null,legacyRecordReferenceVerified:false};
 const content={source_record_key:"synthetic-history-native",recorded_date:"2026-01-01",bean_label_raw:"코케 허니 + 콜롬비아 슈프리모",device_label_raw:"Blue Bottle",dose:{value:20,unit:"g",value_origin:"recorded"},water:{value:300,unit:"g",value_origin:"reported_actual"},components_recorded:{koke_g:15,colombia_g:5}};
 const native={historical_brew_id:historicalRecordId(owner,docHash,content.source_record_key),owner_user_id:owner,access_scope:"private",record_origin:"historical_import",record_status:"historical",execution_eligible:false,linked_brew_session_id:null,hash_contract:"BM-HISTORICAL-CANONICAL-JSON-V1",recorded_date:content.recorded_date,source_document_sha256:docHash,record_content_sha256:historicalContentHash(content),content};
 const tx={get:async(c,id)=>c==="historical_brew_records"&&id===native.historical_brew_id?native:null};
 const args={tx,accountOwner,candidateId:"history:"+native.historical_brew_id,family:"bluebottle"};
 assert.equal((await historicalRecipeProof(args)).kind,"recommended_private_history");
 await assert.rejects(historicalRecipeProof({...args,accountOwner:{...accountOwner,ownerUserId:"usr2_"+"B".repeat(42)+"A"}}),/RECIPE_HISTORY_SOURCE_FORBIDDEN/);
 native.owner_actor_id=legacy;await assert.rejects(historicalRecipeProof(args),/RECIPE_HISTORY_SOURCE_FORBIDDEN/);delete native.owner_actor_id;
 const previous={...native,historical_brew_id:historicalRecordId(legacy,docHash,content.source_record_key),owner_actor_id:legacy};delete previous.owner_user_id;
 const oldArgs={...args,tx:{get:async()=>previous},candidateId:"history:"+previous.historical_brew_id};
 await assert.rejects(historicalRecipeProof(oldArgs),/RECIPE_HISTORY_SOURCE_FORBIDDEN/);
 assert.equal((await historicalRecipeProof({...oldArgs,accountOwner:{...accountOwner,legacyRecordOwnerId:legacy,legacyRecordReferenceVerified:true}})).historical_brew_id,previous.historical_brew_id);
});
