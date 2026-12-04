import test from "node:test";
import assert from "node:assert/strict";
import {createCalculationServerCandidate,isCalculationServerCandidate} from "../src/calculation-server-candidate.mjs";
import {createCalculationAdmissionWriter} from "../src/calculation-admission-writer.mjs";
import {createCalculationResultWriter} from "../src/calculation-result-writer.mjs";
const PROJECT="brewmap-next",prefix="projects/"+PROJECT+"/databases/(default)/documents/",owner="usr1_"+"A".repeat(43),actor="local_actor_test",uid="uid1";
const str=v=>({stringValue:v});
const doc=(path,fields)=>({name:prefix+path,fields});
const account=doc("user_accounts/"+owner,{owner_user_id:str(owner),canonical_user_id:str("testuser"),auth_uid:str(uid),actor_id:str(actor),account_lifecycle_status:str("ACTIVE")});
const documents=new Map([
 ["identity_crosswalks/"+uid,doc("identity_crosswalks/"+uid,{auth_uid:str(uid),owner_user_id:str(owner),provisioning_request_id:str("prv_00000000-0000-4000-8000-000000000001"),created_at:{timestampValue:"2026-12-04T00:00:00Z"}})],
 ["user_accounts/"+owner,account],["actors/"+actor,doc("actors/"+actor,{actor_id:str(actor),actor_type:str("person"),status:str("active")})],
 ["purchase_records/foreign",doc("purchase_records/foreign",{purchase_record_id:str("foreign"),purchaser_actor_id:str("someone_else")})]
]);
function fixture(){
 let current=uid;const requests=[];
 const config={projectId:PROJECT,enabled:true,approval:{projectId:PROJECT,rootMappingReviewed:true,iamReviewed:true,rulesReviewed:true,recoveryReviewed:true},getAccessToken:async()=>"fake-server-token",verifyCurrentUid:async()=>current,validateItem:()=>true,fetchImpl:async(url,init)=>{
  const u=new URL(url),body=JSON.parse(init.body??"{}");requests.push({url,body,redirect:init.redirect});assert.equal(u.origin,"https://firestore.googleapis.com");assert.equal(init.redirect,"error");assert.equal(init.headers.authorization,"Bearer fake-server-token");
  let result;if(u.pathname.endsWith(":beginTransaction"))result={transaction:"t"};
  else if(u.pathname.endsWith(":batchGet"))result=body.documents.map(n=>documents.has(n.slice(prefix.length))?{found:documents.get(n.slice(prefix.length))}:{missing:n});
  else if(u.pathname.endsWith(":runQuery"))result=[{document:account}];
  else if(u.pathname.endsWith(":commit"))result={writeResults:body.writes.map(()=>({}))};
  else if(u.pathname.endsWith(":rollback"))result={};
  else throw Error("unexpected endpoint");
  return new Response(JSON.stringify(result),{status:200});
 }};
 return {config,requests,setUid:v=>{current=v;}};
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
