import {runtimeOwnerVerification} from "../src/runtime-owner-verification.mjs";
import {deriveCandidateOwnerId} from "../src/identity-credential-policy-v2.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {createCalculationServerCandidate,isCalculationServerCandidate} from "../src/calculation-server-candidate.mjs";
import {createCalculationServerWorker} from "../src/calculation-server-worker.mjs";
import {createSchemaDefinitionValidator} from "../src/schema-validator.js";
import {readFileSync} from "node:fs";
import {createCalculationAdmissionWriter} from "../src/calculation-admission-writer.mjs";
import {createCalculationResultWriter} from "../src/calculation-result-writer.mjs";
import {fixture as planFixture} from "../../../tests/host-session-client/plan-snapshot-review-fixture.mjs";
const PROJECT="brewmap-next",prefix="projects/"+PROJECT+"/databases/(default)/documents/",owner="usr1_"+"A".repeat(43),actor="local_actor_test",uid="uid1";
const str=v=>({stringValue:v});
const doc=(path,fields)=>({name:prefix+path,fields});
const account=doc("user_accounts/"+owner,{owner_user_id:str(owner),canonical_user_id:str("testuser"),auth_uid:str(uid),actor_id:str(actor),account_lifecycle_status:str("ACTIVE")});
const documents=new Map([
 ["identity_crosswalks/"+uid,doc("identity_crosswalks/"+uid,{auth_uid:str(uid),owner_user_id:str(owner),provisioning_request_id:str("prv_00000000-0000-4000-8000-000000000001"),created_at:{timestampValue:"2026-12-04T00:00:00Z"}})],
 ["user_accounts/"+owner,account],["actors/"+actor,doc("actors/"+actor,{actor_id:str(actor),actor_type:str("person"),status:str("active")})],
 ["purchase_records/foreign",doc("purchase_records/foreign",{purchase_record_id:str("foreign"),purchaser_actor_id:str("someone_else")})]
]);
function fixture({candidateId=null,noActor=false}={}){
 let current=uid;const requests=[],db=new Map(documents);
 const ownerV2=candidateId===null?null:deriveCandidateOwnerId({loginId:candidateId,keyBytes:Buffer.alloc(32,17)});
 const activeAccount=ownerV2===null?(noActor?doc("user_accounts/"+owner,{...account.fields,actor_id:{nullValue:null}}):account):doc("user_accounts/"+ownerV2,{...account.fields,owner_user_id:str(ownerV2),canonical_user_id:str(candidateId),...(noActor?{actor_id:{nullValue:null}}:{})});
 if(noActor){db.delete("actors/"+actor);db.set("user_accounts/"+(ownerV2??owner),activeAccount);}
 if(ownerV2!==null){db.delete("user_accounts/"+owner);db.set("user_accounts/"+ownerV2,activeAccount);db.set("identity_crosswalks/"+uid,doc("identity_crosswalks/"+uid,{...documents.get("identity_crosswalks/"+uid).fields,owner_user_id:str(ownerV2)}));}
 const config={projectId:PROJECT,enabled:true,approval:{projectId:PROJECT,rootMappingReviewed:true,iamReviewed:true,rulesReviewed:true,recoveryReviewed:true},getAccessToken:async()=>"fake-server-token",verifyCurrentUid:async()=>current,validateItem:()=>true,fetchImpl:async(url,init)=>{
  const u=new URL(url),body=JSON.parse(init.body??"{}");requests.push({url,body,redirect:init.redirect});assert.equal(u.origin,"https://firestore.googleapis.com");assert.equal(init.redirect,"error");assert.equal(init.headers.authorization,"Bearer fake-server-token");
  let result;if(u.pathname.endsWith(":beginTransaction"))result={transaction:"t"};
  else if(u.pathname.endsWith(":batchGet"))result=body.documents.map(n=>db.has(n.slice(prefix.length))?{found:db.get(n.slice(prefix.length))}:{missing:n});
  else if(u.pathname.endsWith(":runQuery")){
   const q=body.structuredQuery;
   if(q?.from?.[0]?.collectionId==="brewiq_calculation_requests"){
    const field=q.where.fieldFilter.field.fieldPath,value=q.where.fieldFilter.value.stringValue;assert.ok(["owner_actor_id","owner_user_id"].includes(field));assert.equal(value,field==="owner_actor_id"?actor:ownerV2??owner);assert.equal(q.limit,21);
    result=[...db.entries()].filter(([k,d])=>k.startsWith("brewiq_calculation_requests/")&&d.fields[field]?.stringValue===value&&(!q.startAt||d.name>q.startAt.values[0].referenceValue)).sort(([,a],[,b])=>a.name<b.name?-1:1).slice(0,21).map(([,document])=>({document}));
   }else result=[{document:activeAccount}];
  }
  else if(u.pathname.endsWith(":commit")){for(const w of body.writes){assert.equal(db.has(w.update.name.slice(prefix.length)),false);db.set(w.update.name.slice(prefix.length),w.update);}result={writeResults:body.writes.map(()=>({}))};}
  else if(u.pathname.endsWith(":rollback"))result={};
  else throw Error("unexpected endpoint");
  return new Response(JSON.stringify(result),{status:200});
 }};
 return {config,requests,db,setUid:v=>{current=v;}};
}
test("server candidate requires explicit review, exact project and unforgeable port identity",()=>{
 const f=fixture();for(const extra of [{enabled:false},{projectId:"other"},{approval:{...f.config.approval,iamReviewed:false}}])assert.throws(()=>createCalculationServerCandidate({...f.config,...extra}),/CALC_SERVER_DISABLED/);
 const p=createCalculationServerCandidate(f.config);
 assert.equal(isCalculationServerCandidate(p.port,p.authenticatedIdentity,p.validateItem),true);
 assert.equal(isCalculationServerCandidate({...p.port},p.authenticatedIdentity,p.validateItem),false);
 assert.throws(()=>createCalculationAdmissionWriter({mode:"server_candidate",...p,port:{...p.port}}),/CALC_ADMISSION_DISABLED/);
 assert.doesNotThrow(()=>createCalculationAdmissionWriter({mode:"server_candidate",...p}));
 assert.doesNotThrow(()=>createCalculationResultWriter({mode:"server_candidate",...p,recommendationReview:()=>{},predictionReview:()=>{}}));
 assert.equal(f.requests.length,0);
});
test("server port requires owner proof and creates only permitted absent owned documents",async()=>{
 const f=fixture(),p=createCalculationServerCandidate(f.config);
 const result=await p.port.runTransaction(async tx=>{
  const owner=await p.authenticatedIdentity.resolveInTransaction(tx,uid);assert.equal(owner.actorId,actor);
  assert.equal(await tx.get("brewiq_calculation_requests","r1"),null);
  await tx.create("brewiq_calculation_requests","r1",{request_id:"r1",owner_actor_id:actor});return "ok";
 });assert.equal(result,"ok");
 const writes=f.requests.find(x=>x.url.endsWith(":commit")).body.writes;assert.equal(writes.length,1);assert.equal(writes[0].update.name,prefix+"brewiq_calculation_requests/r1");assert.deepEqual(writes[0].currentDocument,{exists:false});
});
test("foreign read, unauthorized create, UID change and read before verification never commit",async()=>{
 for(const action of ["foreign","collection","wrongOwner","changedUid","noProof"]){
  const f=fixture(),p=createCalculationServerCandidate(f.config);
  await assert.rejects(p.port.runTransaction(async tx=>{
   if(action==="noProof")return tx.get("brewiq_calculation_requests","r1");
   await p.authenticatedIdentity.resolveInTransaction(tx,uid);
   if(action==="foreign")return tx.get("purchase_records","foreign");
   if(action==="collection"){await tx.get("bean_masters","b1");return tx.create("bean_masters","b1",{bean_id:"b1",owner_actor_id:actor});}
   await tx.get("brewiq_calculation_requests","r1");await tx.create("brewiq_calculation_requests","r1",{request_id:"r1",owner_actor_id:action==="wrongOwner"?"foreign":actor});
   f.setUid("uid2");
  }),/CALC_SERVER_/);
  assert.equal(f.requests.some(x=>x.url.endsWith(":commit")),false);
 }
});

test("request-first writers use the guarded port; commit batches are atomic and replay does not write",async()=>{
 const f=fixture();
 const rc4=JSON.parse(readFileSync(new URL("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC4.json",import.meta.url),"utf8"));
 const defs={brewiq_calculation_requests:"BrewIQCalculationRequest",brewiq_calculation_input_snapshots:"BrewIQCalculationInputSnapshot",brewiq_calculation_runs:"BrewIQCalculationRun",recommendation_snapshots:"RecommendationSnapshot",prediction_snapshots:"PredictionSnapshot"};
 const validators=new Map();const validateItem=(c,r)=>{if(!validators.has(c))validators.set(c,createSchemaDefinitionValidator(rc4,defs[c]));return validators.get(c)(r).valid===true;};
 const p=createCalculationServerCandidate({...f.config,validateItem});
 const {confirmation,stageOrigin,plan,deviceId,selectedBeanId}=planFixture();
 f.db.set("bean_masters/"+selectedBeanId,doc("bean_masters/"+selectedBeanId,{bean_id:str(selectedBeanId),access_scope:str("catalog"),owner_actor_id:{nullValue:null}}));
 f.db.set("brewing_devices/"+deviceId,doc("brewing_devices/"+deviceId,{device_id:str(deviceId),status:str("active")}));
 const request={confirmation,stageOrigin,plan,deviceId,selection:{brewType:"single",totalDoseG:20,components:[{componentId:"c1",beanId:selectedBeanId,doseG:20,ratioBp:10000}]}};
 const options={mode:"server_candidate",...p,now:()=>new Date("2026-12-04T00:00:00Z")};
 const admission=createCalculationAdmissionWriter(options);
 let calls=0;const adapter=(kind,version,result)=>input=>{calls++;return {status:"REVIEW_ONLY",executionEligible:false,kind,engine_version:version,owner_actor_id:input.owner_actor_id,input_hash:input.input_hash,input_revision_no:input.input_revision_no,result};};
 const writer=createCalculationResultWriter({...options,recommendationReview:adapter("recommendation","BRI-0.1.0-review",{mode:"REVIEW_ONLY",rankingPolicy:"BRI-0.1.0-review",similarityPolicy:"SIM-0.1.0-review",scope:"PUBLIC_REFERENCE_ONLY",ranked:[]}),predictionReview:adapter("prediction","BM-POUR-RESEARCH-0.1.0",{scope:"MANUAL_DIRECT_D_RESEARCH",blendSpecificCorrectionApplied:false,estimate:null,temporal:null,trend:null})});
 const a=await admission.admit(request,{operationId:"first"});assert.equal(a.status,"COMMITTED_SERVER_CANDIDATE");
 assert.equal(calls,0);
 const result=await writer.execute(a.request.request_id);assert.equal(result.status,"COMMITTED_SERVER_CANDIDATE");assert.equal(result.calculationResultRef.input_hash,a.input.input_hash);assert.equal(result.prediction.prediction_status,"unavailable");assert.equal(result.executionEligible,false);
 assert.equal(calls,2);
 assert.equal((await writer.execute(a.request.request_id)).replay,true);
 assert.equal(calls,2);
 assert.deepEqual(f.requests.filter(x=>x.url.endsWith(":commit")).map(x=>x.body.writes.length),[2,3]);
});

test("calculation worker rejects disabled, revoked, malformed and oversized requests before creating a service",async()=>{
 let serviceCalls=0,authCalls=0,validSince="101";
 const handler=createCalculationServerWorker({validateDefinition:()=>true,recommendationReview:()=>{},predictionReview:()=>{},createAuth:()=>{authCalls++;return {verifyFirebaseIdToken:async()=>({uid,claims:{auth_time:100}}),getFirestoreAccessToken:async()=>"fake"};},fetchImpl:async()=>new Response(JSON.stringify({users:[{localId:uid,validSince}]})),createService:()=>{serviceCalls++;return {calculate:async(request,operation)=>{assert.equal(operation.operationId,"one");assert.equal(operation.previousRequestId,null);return {status:"COMMITTED_SERVER_CANDIDATE",executionEligible:false,admission:{request:{request_id:"r1"}},result:{calculationResultRef:{request_id:"r1"},prediction:{},recommendation:{}}};}};}});
 const origin="https://ohyaksa.github.io",env={BREWMAP_ALLOWED_ORIGIN:origin,FIREBASE_PROJECT_ID:PROJECT,BM_CALC_ENABLED:"true",BM_CALC_ROOT_MAPPING_REVIEWED:"true",BM_CALC_IAM_REVIEWED:"true",BM_CALC_RULES_REVIEWED:"true",BM_CALC_RECOVERY_REVIEWED:"true",FIRESTORE_SERVICE_ACCOUNT_EMAIL:"fake",FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY:"fake",FIREBASE_WEB_API_KEY:"fake"};
 const req=(body,otherOrigin=origin)=>new Request("https://worker.example/v1/brewiq/calculations",{method:"POST",headers:{origin:otherOrigin,authorization:"Bearer token","content-type":"application/json"},body:JSON.stringify(body)});
 const payload={request:{},operationId:"one",previousRequestId:null};
 assert.equal((await handler(req(payload),{...env,BM_CALC_ENABLED:"false"})).status,503);assert.equal(authCalls,0);
 assert.equal((await handler(req(payload,"https://foreign.example"),env)).status,403);
 assert.equal((await handler(req(payload),env)).status,401);
 validSince="100";
 assert.equal((await handler(req({...payload,owner_actor_id:"forged"}),env)).status,400);
 assert.equal((await handler(req({...payload,request:{large:"x".repeat(40000)}}),env)).status,413);
 assert.equal(serviceCalls,0);
 const ok=await handler(req(payload),env);assert.equal(ok.status,200);assert.equal((await ok.json()).executionEligible,false);assert.equal(serviceCalls,1);
});

test("runtime owner verification keeps v1 default and connects reviewed V2 to existing calculation transaction",async()=>{
 const env={FIREBASE_PROJECT_ID:PROJECT,BM_IDENTITY_V2_REVIEWED:"true",BM_OWNER_ID_HMAC_KEY:Buffer.alloc(32,17).toString("base64url")};
 assert.deepEqual(runtimeOwnerVerification({}),{});
 for(const changes of [{BM_OWNER_ID_HMAC_KEY:"invalid"},{FIREBASE_PROJECT_ID:"other"},{BM_IDENTITY_V2_REVIEWED:"yes"}])assert.throws(()=>runtimeOwnerVerification({...env,...changes}),/OWNER_VERIFICATION_NOT_CONFIGURED/);
 for(const [name,options,success] of [["한글",runtimeOwnerVerification(env),true],["ab",runtimeOwnerVerification(env),true],["한글",{},false],["한글",runtimeOwnerVerification({...env,BM_OWNER_ID_HMAC_KEY:Buffer.alloc(32,18).toString("base64url")}),false]]){
  const f=fixture({candidateId:name}),p=createCalculationServerCandidate({...f.config,...options});
  const run=()=>p.port.runTransaction(async tx=>{const verified=await p.authenticatedIdentity.resolveInTransaction(tx,uid);assert.equal(verified.actorId,actor);assert.equal(await tx.get("brewiq_calculation_requests","v2test"),null);await tx.create("brewiq_calculation_requests","v2test",{request_id:"v2test",owner_actor_id:actor});return "ok";});
  if(success){assert.equal(await run(),"ok");assert.equal(f.requests.filter(x=>x.url.endsWith(":commit")).length,1);}else{await assert.rejects(run());assert.equal(f.requests.some(x=>x.url.endsWith(":commit")),false);}
 }
});

test("read-only calculation candidate scopes history by owner and denies writes",async()=>{
 const f=fixture(),p=createCalculationServerCandidate({...f.config,readOnly:true});
 f.db.set("brewiq_calculation_requests/r1",doc("brewiq_calculation_requests/r1",{request_id:str("r1"),owner_actor_id:str(actor)}));
 f.db.set("brewiq_calculation_requests/r2",doc("brewiq_calculation_requests/r2",{request_id:str("r2"),owner_actor_id:str("foreign")}));
 const ids=await p.port.runTransaction(async tx=>{await p.authenticatedIdentity.resolveInTransaction(tx,uid);return tx.listRequestIds(null);});
 assert.deepEqual(ids,["r1"]);
 await assert.rejects(p.port.runTransaction(async tx=>{await p.authenticatedIdentity.resolveInTransaction(tx,uid);await tx.get("brewiq_calculation_requests","r3");return tx.create("brewiq_calculation_requests","r3",{request_id:"r3",owner_actor_id:actor});}),/CALC_HISTORY_WRITE_FORBIDDEN/);
 assert.equal(f.requests.some(x=>x.url.endsWith(":commit")),false);
});
test("history endpoint requires separate read approval, verified auth and exact GET cursor",async()=>{
 let services=0,validSince="100";
 const handler=createCalculationServerWorker({validateDefinition:()=>true,recommendationReview:()=>{},predictionReview:()=>{},createAuth:()=>({verifyFirebaseIdToken:async()=>({uid,claims:{auth_time:100}}),getFirestoreAccessToken:async()=>"fake"}),fetchImpl:async()=>new Response(JSON.stringify({users:[{localId:uid,validSince}]})),createService:config=>{services++;assert.equal(config.readOnly,true);return {history:async cursor=>({status:"VERIFIED_HISTORY",executionEligible:false,records:[],nextCursor:cursor})};}});
 const origin="https://ohyaksa.github.io",env={BREWMAP_ALLOWED_ORIGIN:origin,FIREBASE_PROJECT_ID:PROJECT,BM_CALC_ENABLED:"true",BM_CALC_ROOT_MAPPING_REVIEWED:"true",BM_CALC_IAM_REVIEWED:"true",BM_CALC_RULES_REVIEWED:"true",BM_CALC_RECOVERY_REVIEWED:"true",BM_CALC_HISTORY_ENABLED:"true",BM_CALC_HISTORY_REVIEWED:"true",FIRESTORE_SERVICE_ACCOUNT_EMAIL:"fake",FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY:"fake",FIREBASE_WEB_API_KEY:"fake"};
 const req=(suffix="",method="GET")=>new Request("https://worker.example/v1/brewiq/calculations/history"+suffix,{method,headers:{origin,authorization:"Bearer token"}});
 assert.equal((await handler(req(),{...env,BM_CALC_HISTORY_ENABLED:"false"})).status,503);
 assert.equal((await handler(req("?cursor=a&cursor=b"),env)).status,404);
 assert.equal((await handler(req("?owner=foreign"),env)).status,404);
 assert.equal((await handler(req("","POST"),env)).status,405);
 validSince="101";assert.equal((await handler(req(),env)).status,401);assert.equal(services,0);
 validSince="100";const ok=await handler(req("?cursor=r1"),env);assert.equal(ok.status,200);assert.equal((await ok.json()).nextCursor,"r1");assert.equal(services,1);
});

test("account-native server admission, result, revision and read-only history; no Actor lookup or forged owner",async()=>{
 const f=fixture({noActor:true});
 const rc4=JSON.parse(readFileSync(new URL("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC4.json",import.meta.url),"utf8"));
 const defs={brewiq_calculation_requests:"BrewIQCalculationRequest",brewiq_calculation_input_snapshots:"BrewIQCalculationInputSnapshot",brewiq_calculation_runs:"BrewIQCalculationRun",recommendation_snapshots:"RecommendationSnapshot",prediction_snapshots:"PredictionSnapshot"};
 const validators=new Map(),validateItem=(c,r)=>{if(!validators.has(c))validators.set(c,createSchemaDefinitionValidator(rc4,defs[c]));return validators.get(c)(r).valid===true;};
 const p=createCalculationServerCandidate({...f.config,accountNativeCalculations:true,validateItem});
 const {confirmation,stageOrigin,plan,deviceId,selectedBeanId}=planFixture();
 f.db.set("bean_masters/"+selectedBeanId,doc("bean_masters/"+selectedBeanId,{bean_id:str(selectedBeanId),access_scope:str("private"),owner_user_id:str(owner)}));
 f.db.set("purchase_records/native",doc("purchase_records/native",{purchase_record_id:str("native"),owner_user_id:str(owner),bean_id:str(selectedBeanId),coffee_lot_id:{nullValue:null}}));
 f.db.set("brewing_devices/"+deviceId,doc("brewing_devices/"+deviceId,{device_id:str(deviceId),status:str("active")}));
 const request={confirmation,stageOrigin,plan,deviceId,selection:{brewType:"single",totalDoseG:20,components:[{componentId:"c1",beanId:selectedBeanId,purchaseRecordId:"native",doseG:20,ratioBp:10000}]}};
 const options={mode:"server_candidate",...p,now:()=>new Date("2026-12-10T00:00:00Z")};
 const admission=createCalculationAdmissionWriter(options);
 let calls=0;const adapter=(kind,version,result)=>input=>{calls++;assert.equal(input.owner_user_id,owner);assert.equal(Object.hasOwn(input,"owner_actor_id"),false);return {status:"REVIEW_ONLY",executionEligible:false,kind,engine_version:version,owner_user_id:owner,input_hash:input.input_hash,input_revision_no:input.input_revision_no,result};};
 const engines={recommendationReview:adapter("recommendation","BRI-0.1.0-review",{mode:"REVIEW_ONLY",rankingPolicy:"BRI-0.1.0-review",similarityPolicy:"SIM-0.1.0-review",scope:"PUBLIC_REFERENCE_ONLY",ranked:[]}),predictionReview:adapter("prediction","BM-POUR-RESEARCH-0.1.0",{scope:"MANUAL_DIRECT_D_RESEARCH",blendSpecificCorrectionApplied:false,estimate:null,temporal:null,trend:null})};
 const writer=createCalculationResultWriter({...options,...engines});
 const a=await admission.admit(request,{operationId:"first"});
 assert.equal(a.request.owner_user_id,owner);assert.equal(a.input.normalized_input.verified_lineage.purchase_record_id,"native");
 const result=await writer.execute(a.request.request_id);
 for(const row of [a.request,a.input,result.run,result.prediction,result.recommendation]){assert.equal(row.owner_user_id,owner);assert.equal(Object.hasOwn(row,"owner_actor_id"),false);}
 assert.equal((await admission.admit(request,{operationId:"first"})).replay,true);
 assert.equal((await writer.execute(a.request.request_id)).replay,true);assert.equal(calls,2);
 assert.equal(Object.hasOwn(result.calculationResultRef,"owner_user_id"),false);
 const modified=structuredClone(request);modified.plan.analysis.waterTempC=94;
 const b=await admission.admit(modified,{operationId:"next",previousRequestId:a.request.request_id});assert.equal(b.input.input_revision_no,2);
 await assert.rejects(writer.execute(a.request.request_id),/CALC_RESULT_STALE_REVISION/);
 await writer.execute(b.request.request_id);
 const read=createCalculationServerCandidate({...f.config,accountNativeCalculations:true,readOnly:true,validateItem});
 const history=await createCalculationResultWriter({...options,...read,...engines}).history();
 assert.equal(history.records.length,2);assert.equal(calls,4);
 const foreign=structuredClone(request);foreign.selection.components[0].purchaseRecordId="foreign";
 await assert.rejects(admission.admit(foreign,{operationId:"foreign"}),/CALC_SERVER_OWNER_MISMATCH/);
 await assert.rejects(p.port.runTransaction(async tx=>{await p.authenticatedIdentity.resolveAccountRecordScopeInTransaction(tx,uid);await tx.get("brewiq_calculation_requests","forged");await tx.create("brewiq_calculation_requests","forged",{request_id:"forged",owner_actor_id:owner});}),/CALC_SERVER_CREATE_FORBIDDEN/);
 assert.equal(f.requests.some(x=>x.body.documents?.some(n=>n.includes("/actors/"))),false);
 assert.deepEqual(f.requests.filter(x=>x.url.endsWith(":commit")).map(x=>x.body.writes.length),[2,3,2,3]);
});
