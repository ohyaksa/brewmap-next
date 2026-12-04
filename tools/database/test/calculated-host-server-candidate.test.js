import test from "node:test";
import assert from "node:assert/strict";
import {createServerCalculatedHostResolver,isServerCalculatedHostResolver} from "../src/calculated-host-session-resolver.mjs";
import {createFirestoreRestHostSessionPersistence} from "../../timer-authority/src/firestore-rest-host-session-persistence.mjs";
import {createCalculatedHostServerWorker} from "../../timer-authority/src/calculated-host-server-worker.mjs";
const approval={projectId:"brewmap-next",rootMappingReviewed:true,iamReviewed:true,rulesReviewed:true,recoveryReviewed:true,hostGateReviewed:true};
const config={projectId:"brewmap-next",enabled:true,approval,validateItem:()=>true};
test("server resolver remains disabled unless the root mapping and reviews are configured",()=>{
 for(const patch of [{enabled:false},{projectId:"demo-brewmap-next"},{approval:{...approval,hostGateReviewed:false}}])assert.throws(()=>createServerCalculatedHostResolver({...config,...patch}),/CALCULATED_HOST_SERVER_DISABLED/);
 const resolver=createServerCalculatedHostResolver(config);
 assert.equal(isServerCalculatedHostResolver(resolver),true);
 assert.equal(isServerCalculatedHostResolver(()=>{}),false);
 const opts={client:{runTransaction(){}},projectId:"brewmap-next",getAuthenticatedUid:async()=>"synthetic-uid",resolveOwnerActorInTransaction:async()=>{}};
 assert.throws(()=>createFirestoreRestHostSessionPersistence({...opts,resolveCalculatedSessionRecord:()=>{}}),/CALCULATED_HOST_ISOLATED_ONLY/);
 assert.doesNotThrow(()=>createFirestoreRestHostSessionPersistence({...opts,resolveCalculatedSessionRecord:resolver}));
 assert.throws(()=>createFirestoreRestHostSessionPersistence({...opts,databaseId:"alternate",resolveCalculatedSessionRecord:resolver}),/CALCULATED_HOST_ISOLATED_ONLY/);
});
test("root resolver rejects missing or foreign records and forged request fields before mapping",async()=>{
 const resolver=createServerCalculatedHostResolver(config),reads=[];
 const args={sessionId:"session1",ownerActorId:"actor1",sessionDraft:{calculation_request_id:"request1"},existingRecord:null};
 const missing={getDocument:async ({documentPath})=>{reads.push(documentPath);return null;}};
 await assert.rejects(resolver({...args,transaction:missing}),/CALCULATED_HOST_REQUEST_FORBIDDEN/);
 assert.deepEqual(reads,["brewiq_calculation_requests/request1"]);
 await assert.rejects(resolver({...args,transaction:missing,sessionDraft:{...args.sessionDraft,plan_snapshot:{}}}),/CALCULATED_HOST_INPUT_INVALID/);
 assert.equal(reads.length,1);
 const root="projects/brewmap-next/databases/(default)/documents/brewiq_calculation_requests/request1";
 const row={name:root,fields:{request_id:{stringValue:"request1"},owner_actor_id:{stringValue:"other"}}};
 await assert.rejects(resolver({...args,transaction:{getDocument:async()=>row}}),/CALCULATED_HOST_OWNER_MISMATCH/);
 await assert.rejects(resolver({...args,transaction:{getDocument:async()=>({...row,name:"wrong"})}}),/CALCULATED_HOST_DOCUMENT_MISMATCH/);
});
test("disabled Worker rejects all Host and Timer routes without contacting any service",async()=>{
 let calls=0;
 const handle=createCalculatedHostServerWorker({validateDefinition:()=>true,fetchImpl:async()=>{calls++;throw Error("unexpected transport");}});
 for(const [path,method] of [["/v1/brew-sessions","POST"],["/v1/brew-sessions/s1/timer","GET"],["/v1/brew-sessions/s1/timer","POST"],["/v1/brew-sessions/s1/cancel","POST"]]){
  const result=await handle(new Request("https://example.invalid"+path,{method}),{FIREBASE_PROJECT_ID:"brewmap-next"});
  assert.equal(result.status,503);
  assert.equal((await result.json()).error,"HOST_SERVER_DISABLED");
 }
 assert.equal(calls,0);
});

import {createCalculationAdmissionWriter} from "../src/calculation-admission-writer.mjs";
import {createCalculationResultWriter} from "../src/calculation-result-writer.mjs";
import {createSchemaDefinitionValidator} from "../src/schema-validator.js";
import {createHostSessionAuthority} from "../../host-session-authority/src/host-session-authority.mjs";
import {fixture as planFixture} from "../../../tests/host-session-client/plan-snapshot-review-fixture.mjs";
import {readFileSync} from "node:fs";
const prefix="projects/brewmap-next/databases/(default)/documents/";
function encode(x){
 if(x===null)return {nullValue:null};
 if(typeof x==="string")return {stringValue:x};
 if(typeof x==="boolean")return {booleanValue:x};
 if(typeof x==="number")return Number.isSafeInteger(x)?{integerValue:String(x)}:{doubleValue:x};
 if(Array.isArray(x))return {arrayValue:{values:x.map(encode)}};
 return {mapValue:{fields:Object.fromEntries(Object.entries(x).map(([k,v])=>[k,encode(v)]))}};
}
test("calculated server resolver creates Session and OPEN Gate atomically from schema-validated synthetic stored records",async()=>{
 const rc4=JSON.parse(readFileSync(new URL("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC4.json",import.meta.url),"utf8"));
 const defs={brew_sessions:"BrewSession",brewiq_calculation_requests:"BrewIQCalculationRequest",brewiq_calculation_input_snapshots:"BrewIQCalculationInputSnapshot",brewiq_calculation_runs:"BrewIQCalculationRun",recommendation_snapshots:"RecommendationSnapshot",prediction_snapshots:"PredictionSnapshot"};
 const validators=new Map(),validateItem=(c,r)=>{if(!validators.has(c))validators.set(c,createSchemaDefinitionValidator(rc4,defs[c]));return validators.get(c)(r).valid===true;};
 const {confirmation,stageOrigin,plan,deviceId,selectedBeanId}=planFixture();
 const actor="actor1",db=new Map([["bean_masters/"+selectedBeanId,{bean_id:selectedBeanId,access_scope:"catalog",owner_actor_id:null}],["brewing_devices/"+deviceId,{device_id:deviceId,status:"active"}]]);
 const port={async runTransaction(work){const pending=new Map(),out=await work({get:async(c,i)=>structuredClone(db.get(c+"/"+i)??null),create:async(c,i,r)=>{assert.equal(db.has(c+"/"+i),false);pending.set(c+"/"+i,structuredClone(r));}});for(const [k,v] of pending)db.set(k,v);return out;}};
 const opts={mode:"isolated_test",port,authenticatedIdentity:{verifiedUid:async()=>"fixture-user",resolveInTransaction:async()=>({actorId:actor,bindingVerified:true,lifecycleStatus:"ACTIVE"})},validateItem,now:()=>new Date("2026-12-04T00:00:00Z")};
 const request={confirmation,stageOrigin,plan,deviceId,selection:{brewType:"single",totalDoseG:20,components:[{componentId:"c1",beanId:selectedBeanId,ratioBp:10000,doseG:20}]}};
 const admitted=await createCalculationAdmissionWriter(opts).admit(request,{operationId:"first"});
 const wrap=(kind,version,result)=>input=>({status:"REVIEW_ONLY",executionEligible:false,kind,engine_version:version,owner_actor_id:input.owner_actor_id,input_hash:input.input_hash,input_revision_no:input.input_revision_no,result});
 const estimate={status:"UNCALIBRATED_ESTIMATE",executionEligible:false,modelId:"BM-POUR-RESEARCH-0.1.0",eyBasis:"FIXED_REFERENCE",eyPercent:20,bgcK:2,beverageBeforeBypassG:260,solidsG:4,tdsBeforeBypassPercent:400/260,beverageFinalG:null,tdsFinalPercent:null};
 const temporal={modelId:"BM-TEMPORAL-SCENARIO-0.3.0",executionEligible:false,method:"POUR_OVER",durationS:150,contactWaterG:300,points:[{seconds:0,cupMassG:0,targetWaterG:0,taste:null},{seconds:150,cupMassG:260,targetWaterG:300,taste:null,deltaCupG:260,cupFlowGPerS:260/150}]};
 const result=await createCalculationResultWriter({...opts,recommendationReview:wrap("recommendation","BRI-0.1.0-review",{mode:"REVIEW_ONLY",rankingPolicy:"BRI-0.1.0-review",similarityPolicy:"SIM-0.1.0-review",scope:"PUBLIC_REFERENCE_ONLY",ranked:[]}),predictionReview:wrap("prediction","BM-POUR-RESEARCH-0.1.0",{scope:"MANUAL_DIRECT_D_RESEARCH",blendSpecificCorrectionApplied:false,estimate,temporal,trend:[{seconds:0,trend:null},{seconds:150,trend:null}]})}).execute(admitted.request.request_id);
 assert.equal(result.prediction.prediction_status,"uncalibrated_research");
 const physical=new Map([...db].map(([path,row])=>[path,{name:prefix+path,fields:encode(row).mapValue.fields}]));
 const batches=[];
 const client={async runTransaction(work){const writes=[];const tx={async getDocument({documentPath}){assert.equal(writes.length,0);return physical.get(documentPath)??null;},stageWrite(w){writes.push(w);}};
  const out=await work(tx);if(writes.length){for(const w of writes){assert.deepEqual(w.currentDocument,{exists:false});assert.equal(physical.has(w.update.name.slice(prefix.length)),false);}for(const w of writes)physical.set(w.update.name.slice(prefix.length),w.update);batches.push(writes);}return {result:out,commit:writes.length?{}:null};}};
 const resolver=createServerCalculatedHostResolver({...config,validateItem,now:()=>Date.parse("2026-12-04T00:01:00Z")});
 let scopedActor=actor;
 const persistence=createFirestoreRestHostSessionPersistence({client,projectId:"brewmap-next",getAuthenticatedUid:async()=>"fixture-user",resolveOwnerActorInTransaction:async()=>({authUid:"fixture-user",ownerUserId:"fixture-owner",ownerActorId:scopedActor,lifecycleStatus:"ACTIVE",identityMappingVerified:true,actorOwnershipVerified:true,actorStatusVerified:true,oneToOneVerified:true}),mapBrewSessionDraft:()=>{throw Error("untrusted draft");},validateBrewSessionRecord:r=>({valid:validateItem("brew_sessions",r)}),getDeviceMasterDocumentPath:({deviceId})=>"brewing_devices/"+deviceId,resolveCalculatedSessionRecord:resolver});
 const host=createHostSessionAuthority({persistence,timerAuthority:{commitTransition:async()=>{throw Error("not used");}},readServerUtcMs:()=>1000});
 const payload={sessionId:"session1",operationId:"operation1",sessionDraft:{calculation_request_id:admitted.request.request_id}};
 const saved=await host.createBrewSession(payload);assert.equal(saved.gateStatus,"OPEN");assert.equal(saved.replay===true,false);
 assert.equal(batches.length,1);assert.equal(batches[0].length,2);
 assert.equal(physical.get("brew_sessions/session1").fields.plan_snapshot.mapValue.fields.calculation_result_ref.mapValue.fields.input_hash.stringValue,admitted.input.input_hash);
 assert.equal(physical.get("brew_sessions/session1/host_session_gate/current").fields.status.stringValue,"OPEN");
 assert.equal((await host.createBrewSession(payload)).replay,true);assert.equal(batches.length,1);
 scopedActor="other";await assert.rejects(host.createBrewSession({...payload,sessionId:"other-session"}),/CALCULATED_HOST_OWNER_MISMATCH/);assert.equal(batches.length,1);
});
