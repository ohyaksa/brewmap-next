import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createSchemaDefinitionValidator} from "../src/schema-validator.js";
import {createActualResultWriter,normalizeActualResult,compareActualToPrediction} from "../src/actual-result-writer.mjs";
import {createActualResultWorker} from "../src/actual-result-worker.mjs";
import {createOwnerLibrary} from "../src/owner-library-worker.mjs";
import {createFirestoreRestTimerPersistence} from "../../timer-authority/src/firestore-rest-timer-persistence.mjs";
import {createTimerAuthorityService} from "../../timer-authority/src/timer-authority-service.mjs";
const prefix="projects/brewmap-next/databases/(default)/documents/",sid="session1",actor="actor1",uid="uid1",inputHash="a".repeat(64),path="brew_sessions/"+sid;
const ref={request_id:"r1",calculation_input_snapshot_id:"i1",input_revision_no:1,input_hash:inputHash,calculation_run_id:"u1",recommendation_snapshot_id:"a1",prediction_snapshot_id:"p1"};
const input={doseG:20,contactWaterG:300,bypassWaterG:20,beverageG:280,tdsPercent:1.4,scores:{acidity:3.7,sweetness:null,bitterness:3.7,body:4,balance:null,overall_rating:4},memo:"test"};
function encode(v){if(v===null)return {nullValue:null};if(typeof v==="string")return {stringValue:v};if(typeof v==="boolean")return {booleanValue:v};if(typeof v==="number")return Number.isSafeInteger(v)?{integerValue:String(v)}:{doubleValue:v};if(Array.isArray(v))return {arrayValue:{values:v.map(encode)}};return {mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]))}};}
const doc=(p,r)=>({name:prefix+p,fields:encode(r).mapValue.fields,updateTime:"2026-12-04T00:00:00Z"});
const metric=(metric_id,value,unit)=>({metric_id,metric_contract_version:"BM-UNCALIBRATED-METRICS-0.1.0",value,unit,value_state:value===null?"unavailable":"estimated",computation_outcome:value===null?"not_computed":"computed",validation_outcome:"uncalibrated_research",reason:null});
const prediction={...ref,created_at:"2026-12-04T00:00:00Z",owner_actor_id:actor,input_context:{},predicted_outputs:{metrics:[metric("estimated_ey",20,"%"),metric("estimated_tds_final",1.5,"%"),metric("estimated_cup_mass_final",null,"g")]},engine_version:"fixture",prediction_status:"uncalibrated_research"};
const rc4=JSON.parse(readFileSync(new URL("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC4.json",import.meta.url),"utf8"));
const validators=new Map();
function validateDefinition(n,r){if(!validators.has(n))validators.set(n,createSchemaDefinitionValidator(rc4,n));return validators.get(n)(r).valid===true;}
const accountId="usr1_"+"A".repeat(43),foreignId="usr1_"+"B".repeat(42)+"A";
function fixture({blend=false,native=false,legacyAccount=false}={}){
 const session={brew_session_id:sid,owner_actor_id:actor,brew_type:"single",device_id:"device1",plan_snapshot:{parameters:{},pour_events:[],calculation_result_ref:ref},execution_events:[],session_status:"committed",created_at:"2026-12-04T00:00:00Z"};
 if(blend){session.brew_type="blend";session.bean_id=null;session.purchase_record_id=null;session.coffee_lot_id=null;session.plan_snapshot.blend_snapshot={total_dose_g:20,components:[{component_id:"c1",bean_id:"bean-a",purchase_record_id:"purchase-a",coffee_lot_id:"lot-a",applied_ratio_bp:7500,planned_dose_g:15},{component_id:"c2",bean_id:"bean-b",purchase_record_id:"purchase-b",coffee_lot_id:null,applied_ratio_bp:2500,planned_dose_g:5}]};}
 const gate={extension_id:"BM-SDB-RAE",extension_version:"1.0.0",brew_session_id:sid,owner_actor_id:actor,gate_revision:0,status:"OPEN",winner_kind:null,winning_operation_id:null,request_fingerprint:null,committed_at_server_utc_ms:null,result:null};
 const predictionRecord=structuredClone(prediction);
 if(native){for(const row of [session,gate,predictionRecord]){delete row.owner_actor_id;row.owner_user_id=accountId;}gate.extension_version="1.1.0";}
 const db=new Map([[path,doc(path,session)],[path+"/host_session_gate/current",doc(path+"/host_session_gate/current",gate)],["prediction_snapshots/p1",doc("prediction_snapshots/p1",predictionRecord)]]),batches=[];
 let clock=1000,owner=native||legacyAccount?accountId:actor,serial=0,failNextCommit=false;
 const client={async runTransaction(work){const writes=[];const tx={async getDocument({documentPath}){assert.equal(writes.length,0);return structuredClone(db.get(documentPath)??null);},async runQuery({parentDocumentPath,collectionId}){assert.equal(writes.length,0);const base=parentDocumentPath+"/"+collectionId+"/";return [...db].filter(([k])=>k.startsWith(base)).map(([,v])=>structuredClone(v));},stageWrite(w){writes.push(w);}};
 const out=await work(tx);for(const w of writes){const p=w.update.name.slice(prefix.length),old=db.get(p);if(w.currentDocument.exists===false)assert.equal(old,undefined);else assert.equal(w.currentDocument.updateTime,old.updateTime);}
 if(writes.length&&failNextCommit){failNextCommit=false;throw Error("SIMULATED_ATOMIC_COMMIT_FAILURE");}
 for(const w of writes)db.set(w.update.name.slice(prefix.length),{...w.update,updateTime:"2026-12-04T00:00:"+String(++serial).padStart(2,"0")+"Z"});if(writes.length)batches.push(writes);return {result:out,commit:writes.length?{}:null};}};
 const common={client,projectId:"brewmap-next",getAuthenticatedUid:async()=>uid,resolveOwnerActorInTransaction:async()=>({authUid:uid,ownerUserId:"user1",ownerActorId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true,actorOwnershipVerified:true,actorStatusVerified:true,oneToOneVerified:true}),now:()=>clock};
 if(native||legacyAccount){common.resolveOwnerActorInTransaction=async()=>{throw Error("ACTOR_LOOKUP_FORBIDDEN");};common.resolveAccountRecordScopeInTransaction=async()=>({authUid:uid,ownerUserId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true,legacyRecordOwnerId:legacyAccount?actor:null,legacyRecordReferenceVerified:legacyAccount});}
 const persistence=createFirestoreRestTimerPersistence({...common,hostCancelGateIntegrationVerified:true});
 const timer=createTimerAuthorityService({persistence,getAuthenticatedOwnerId:persistence.resolveAuthenticatedOwnerId,readServerUtcMs:()=>clock,createEventId:()=> "event"+clock});
 const writer=createActualResultWriter({...common,enabled:true,approval:{projectId:"brewmap-next",rootMappingReviewed:true,iamReviewed:true,rulesReviewed:true,recoveryReviewed:true},validateDefinition});
 return {db,batches,timer,writer,setClock:v=>clock=v,setOwner:v=>owner=v,failNextCommit:()=>{failNextCommit=true;}};
}
test("actual input never accepts prediction or fabricated EY, comparison preserves unknown final mass",()=>{
 const a=normalizeActualResult(input);assert.equal(a.eyPercent,19.6);assert.equal(compareActualToPrediction(a,prediction)[2].difference,null);
 assert.throws(()=>normalizeActualResult({...input,eyPercent:99}),/RESULT_INPUT_INVALID/);
 assert.throws(()=>normalizeActualResult({...input,scores:{...input.scores,acidity:3.75}}),/RESULT_SENSORY_INVALID/);
 assert.equal(normalizeActualResult({...input,tdsPercent:null}).eyPercent,null);
});
test("real Timer authority and result writer share atomic stopped-session verification and immutable replay",async()=>{
 const f=fixture(),req={sessionId:sid,inputHash,input};
 const before=structuredClone(f.db.get(path)),predBefore=structuredClone(f.db.get("prediction_snapshots/p1"));
 await assert.rejects(f.writer.save(req),/RESULT_TIMER_NOT_STOPPED/);assert.equal(f.batches.length,0);
 await f.timer.commitTransition({sessionId:sid,command:"START",operationId:"start1",expectedSequence:0});
 await assert.rejects(f.writer.save(req),/RESULT_TIMER_NOT_STOPPED/);
 f.setClock(151000);await f.timer.commitTransition({sessionId:sid,command:"STOP",operationId:"stop1",expectedSequence:1});
 const result=await f.writer.save(req);assert.equal(result.status,"RESULT_COMMITTED");assert.equal(result.replay,false);assert.equal(f.batches.at(-1).length,2);
 assert.deepEqual(f.db.get(path),before);assert.deepEqual(f.db.get("prediction_snapshots/p1"),predBefore);
 const m=f.db.get("extraction_measurements/"+result.measurementId);assert.equal(m.fields.measurements.mapValue.fields.ey.mapValue.fields.value.doubleValue,19.6);
 const n=f.batches.length;assert.equal((await f.writer.save(req)).replay,true);assert.equal(f.batches.length,n);
 await assert.rejects(f.writer.save({...req,input:{...input,tdsPercent:1.5}}),/RESULT_EXISTING_CONFLICT/);
 f.setOwner("other");await assert.rejects(f.writer.save(req),/SESSION_ACCESS_DENIED/);assert.equal(f.batches.length,n);
});
test("result Worker disabled by default before outbound requests",async()=>{
 let calls=0;const handle=createActualResultWorker({validateDefinition,fetchImpl:async()=>{calls++;throw Error("unexpected");}});
 const res=await handle(new Request("https://runtime.example/v1/brew-sessions/session1/results",{method:"POST"}),{FIREBASE_PROJECT_ID:"brewmap-next"});
 assert.equal(res.status,503);assert.equal(calls,0);
});

test("saved actual result is readable from another device through the verified owner library without changing stored data",async()=>{
 const f=fixture();await f.timer.commitTransition({sessionId:sid,command:"START",operationId:"start1",expectedSequence:0});f.setClock(151000);
 await f.timer.commitTransition({sessionId:sid,command:"STOP",operationId:"stop1",expectedSequence:1});await f.writer.save({sessionId:sid,inputHash,input});
 const before=structuredClone(f.db);
 const client={runTransaction:async work=>({result:await work({runQuery:async ({collectionId,structuredQuery})=>{assert.equal(collectionId,"brew_sessions");assert.equal(structuredQuery.where.fieldFilter.value.stringValue,actor);return [f.db.get(path)];},getDocument:async({documentPath})=>f.db.get(documentPath)??null,stageWrite:()=>assert.fail("read route must not write")})})};
 const lib=createOwnerLibrary({client,uid,resolveOwner:async()=>{throw Error("ACTOR_LOOKUP_FORBIDDEN");},resolveLegacyRecordOwner:async()=>({authUid:uid,ownerUserId:"usr1_"+"A".repeat(43),legacyRecordOwnerId:actor,lifecycleStatus:"ACTIVE",identityMappingVerified:true,legacyRecordReferenceVerified:true}),validateDefinition});
 const read=await lib.list("results");assert.equal(read.records.length,1);assert.equal(read.records[0].metrics.ey.value,19.6);assert.equal(read.records[0].metrics.tds.value,1.4);assert.equal(read.records[0].scores.sweetness,null);assert.equal(read.records[0].scores.overall_rating,4);assert.equal(read.records[0].memo,input.memo);assert.deepEqual(f.db,before);
});

test("blend actual measurements preserve applied lineage, fail atomically and replay without changing prediction",async()=>{
 const f=fixture({blend:true}),req={sessionId:sid,inputHash,input};
 await f.timer.commitTransition({sessionId:sid,command:"START",operationId:"blend-start",expectedSequence:0});
 f.setClock(151000);await f.timer.commitTransition({sessionId:sid,command:"STOP",operationId:"blend-stop",expectedSequence:1});
 const before=structuredClone(f.db),count=f.batches.length;
 f.failNextCommit();
 await assert.rejects(f.writer.save(req),/SIMULATED_ATOMIC_COMMIT_FAILURE/);
 assert.deepEqual(f.db,before);assert.equal(f.batches.length,count);
 const result=await f.writer.save(req);
 assert.equal(result.status,"RESULT_COMMITTED");assert.equal(result.replay,false);assert.equal(f.batches.at(-1).length,2);
 assert.deepEqual(result.comparison.map(x=>[x.key,x.actual,x.predicted]),[["EY",19.6,20],["TDS",1.4,1.5],["BEVERAGE",280,null]]);
 for(const [k,v] of before)assert.deepEqual(f.db.get(k),v);
 const mp="extraction_measurements/"+result.measurementId,ep="tasting_evaluations/"+result.evaluationId;
 assert.ok(f.db.has(mp)&&f.db.has(ep));
 const after=structuredClone(f.db);
 assert.equal((await f.writer.save(req)).replay,true);assert.deepEqual(f.db,after);
 // Simulate existing partial records, which must not be silently repaired.
 f.db.delete(ep);const measurementOnly=structuredClone(f.db);
 await assert.rejects(f.writer.save(req),/RESULT_EXISTING_CONFLICT/);assert.deepEqual(f.db,measurementOnly);
 f.db.set(ep,after.get(ep));f.db.delete(mp);const evaluationOnly=structuredClone(f.db);
 await assert.rejects(f.writer.save(req),/RESULT_EXISTING_CONFLICT/);assert.deepEqual(f.db,evaluationOnly);
});
test("missing actual TDS and sensory input do not become predicted or zero measurements",async()=>{
 const f=fixture({blend:true});
 await f.timer.commitTransition({sessionId:sid,command:"START",operationId:"blend-start",expectedSequence:0});
 f.setClock(151000);await f.timer.commitTransition({sessionId:sid,command:"STOP",operationId:"blend-stop",expectedSequence:1});
 const actual={...input,tdsPercent:null,scores:Object.fromEntries(Object.keys(input.scores).map(k=>[k,null])),memo:""};
 const r=await f.writer.save({sessionId:sid,inputHash,input:actual});assert.equal(r.evaluationId,null);
 assert.equal(f.batches.at(-1).length,1);
 assert.equal(r.comparison.find(x=>x.key==="EY").actual,null);assert.equal(r.comparison.find(x=>x.key==="EY").difference,null);
 assert.equal(r.comparison.find(x=>x.key==="TDS").actual,null);assert.equal(r.comparison.find(x=>x.key==="TDS").predicted,1.5);
 const m=f.db.get("extraction_measurements/"+r.measurementId).fields.measurements.mapValue.fields;
 assert.equal(m.tds.mapValue.fields.status.stringValue,"not_measured");
 assert.equal(m.ey.mapValue.fields.status.stringValue,"not_measured");
 assert.ok(Object.hasOwn(m.tds.mapValue.fields.value,"nullValue"));
 assert.ok(Object.hasOwn(m.ey.mapValue.fields.value,"nullValue"));
});

test("stage observations preserve partial measurements, match committed plan and reject changed replay",async()=>{
 const f=fixture();const s=f.db.get(path);const v=(value,unit=null)=>({value,status:value===null?"not_applicable":"user_entered",unit,raw_text:null});
 s.fields.plan_snapshot.mapValue.fields.pour_events=encode([{event_id:"pour1",sequence:1,event_type:"POUR",label:"First pour",timing:{start_s:v(0,"s"),end_s:v(10,"s"),duration_s:v(10,"s"),target_reached_s:v(null),time_semantics:"duration"},water:{added_g:v(40,"g"),cumulative_g:v(40,"g")},motion:{status:"not_stated"},agitation:{type:v(null),duration_s:v(null),count:v(null)},trigger_condition:v(null),evidence_refs:[]}]);
 await f.timer.commitTransition({sessionId:sid,command:"START",operationId:"stage-start",expectedSequence:0});f.setClock(151000);await f.timer.commitTransition({sessionId:sid,command:"STOP",operationId:"stage-stop",expectedSequence:1});
 const rows=[{sequence:1,amountG:39.8,pourS:10,waitS:null}];const req={sessionId:sid,inputHash,input:{...input,stageObservations:rows}};
 assert.throws(()=>normalizeActualResult({...input,stageObservations:[{...rows[0],cumulativeG:39.8}]}),/RESULT_STAGE_INVALID/);
 await assert.rejects(f.writer.save({...req,input:{...input,stageObservations:[...rows,{...rows[0],sequence:2}]}}),/RESULT_STAGE_INVALID/);
 const r=await f.writer.save(req);assert.deepEqual(r.stageObservations,rows);const m=f.db.get("extraction_measurements/"+r.measurementId).fields.measurement_protocol.mapValue.fields.stage_observations.mapValue.fields;assert.equal(m.totalG.doubleValue,39.8);assert.ok(Object.hasOwn(m.totalS,"nullValue"));
 const after=structuredClone(f.db);assert.equal((await f.writer.save(req)).replay,true);await assert.rejects(f.writer.save({...req,input:{...input,stageObservations:[{...rows[0],amountG:40}]}}),/RESULT_EXISTING_CONFLICT/);assert.deepEqual(f.db,after);
});

test("account-owned actual result saves and replays with verified stopped session, legacy hash preserved and library read",async()=>{
 for(const mode of [{native:true},{legacyAccount:true}]){
  const f=fixture(mode),req={sessionId:sid,inputHash,input};
  const session=structuredClone(f.db.get(path)),pred=structuredClone(f.db.get("prediction_snapshots/p1"));
  await assert.rejects(f.writer.save(req),/RESULT_TIMER_NOT_STOPPED/);
  await f.timer.commitTransition({sessionId:sid,command:"START",operationId:"start",expectedSequence:0});f.setClock(151000);
  await f.timer.commitTransition({sessionId:sid,command:"STOP",operationId:"stop",expectedSequence:1});
  const result=await f.writer.save(req);assert.equal(f.batches.at(-1).length,2);
  const m=f.db.get("extraction_measurements/"+result.measurementId),e=f.db.get("tasting_evaluations/"+result.evaluationId);
  assert.equal(m.fields.owner_user_id.stringValue,accountId);assert.equal(e.fields.owner_user_id.stringValue,accountId);assert.equal(Object.hasOwn(e.fields,"evaluator_id"),false);
  assert.equal(m.fields.measurements.mapValue.fields.ey.mapValue.fields.value.doubleValue,19.6);
  const before=structuredClone(f.db);
  assert.equal((await f.writer.save(req)).replay,true);assert.deepEqual(f.db,before);
  assert.deepEqual(f.db.get(path),session);assert.deepEqual(f.db.get("prediction_snapshots/p1"),pred);
  const client={runTransaction:async work=>({result:await work({runQuery:async ({collectionId,structuredQuery})=>{assert.equal(collectionId,"brew_sessions");const field=structuredQuery.where.fieldFilter.field.fieldPath,value=structuredQuery.where.fieldFilter.value.stringValue;return [...f.db.values()].filter(d=>d.name===prefix+path&&d.fields[field]?.stringValue===value);},getDocument:async({documentPath})=>f.db.get(documentPath)??null,stageWrite:()=>assert.fail("read route must not write")})})};
  const account={authUid:uid,ownerUserId:accountId,lifecycleStatus:"ACTIVE",identityMappingVerified:true};
  const lib=createOwnerLibrary({client,uid,resolveAccountOwner:async()=>account,resolveLegacyRecordOwner:async()=>{if(mode.native)throw Error("LEGACY_RECORD_REFERENCE_UNAVAILABLE");return {...account,legacyRecordOwnerId:actor,legacyRecordReferenceVerified:true};},resolveOwner:async()=>{throw Error("ACTOR_LOOKUP_FORBIDDEN");},validateDefinition,accountNativeLibrary:true});
  const read=await lib.list("results");assert.equal(read.records.length,1);assert.equal(read.records[0].metrics.ey.value,19.6);assert.equal(read.records[0].scores.overall_rating,4);assert.equal(read.records[0].memo,input.memo);assert.deepEqual(f.db,before);
  f.setOwner(foreignId);if(mode.native)await assert.rejects(f.writer.save(req),/SESSION_ACCESS_DENIED/);
  assert.deepEqual(f.db,before);
 }
});