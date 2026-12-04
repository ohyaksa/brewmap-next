import {test} from "node:test";
import assert from "node:assert/strict";
import {createCommittedMotionPairReader} from "../../tools/timer-authority/src/committed-motion-pair-reader.mjs";
import {createCommittedMotionReadWorker} from "../../tools/timer-authority/src/committed-motion-read-worker.mjs";
import {createCommittedMotionHttpClient} from "../../public/brewmotion/committed-motion-http-client.mjs";
const encode=x=>x===null?{nullValue:null}:typeof x==="string"?{stringValue:x}:typeof x==="boolean"?{booleanValue:x}:typeof x==="number"?{integerValue:String(x)}:{mapValue:{fields:Object.fromEntries(Object.entries(x).map(([k,v])=>[k,encode(v)]))}};
function fixture(){
 const ref={request_id:"r1",calculation_input_snapshot_id:"i1",input_revision_no:1,input_hash:"a".repeat(64),calculation_run_id:"u1",recommendation_snapshot_id:"a1",prediction_snapshot_id:"p1"};
 const s={brew_session_id:"s1",owner_actor_id:"actor1",session_status:"committed",plan_snapshot:{calculation_result_ref:ref}};
 const p={...ref,owner_actor_id:"actor1",prediction_status:"uncalibrated_research",predicted_outputs:{temporal_research:{executionEligible:false}}};
 const reads=[];let transactions=0;
 const tx={async getDocument({documentPath}){reads.push(documentPath);const record=documentPath==="brew_sessions/s1"?s:documentPath==="prediction_snapshots/p1"?p:null;return record?{name:"projects/brewmap-next/databases/(default)/documents/"+documentPath,fields:encode(record).mapValue.fields}:null;}};
 const owner={authUid:"uid1",ownerActorId:"actor1",lifecycleStatus:"ACTIVE",identityMappingVerified:true,actorOwnershipVerified:true,actorStatusVerified:true,oneToOneVerified:true};
 const options={projectId:"brewmap-next",client:{async runTransaction(work){transactions++;return {result:await work(tx),commit:null};}},resolveOwnerActorInTransaction:async({tx:actual,authUid})=>{assert.equal(actual,tx);assert.equal(authUid,"uid1");return owner;},validateDefinition:()=>true};
 return {options,reads,s,p,owner,transactions:()=>transactions};
}
test("read pair validates owner, exact physical IDs and same-transaction refs",async()=>{
 const f=fixture(),read=createCommittedMotionPairReader(f.options);
 const pair=await read({verifiedUid:"uid1",sessionId:"s1"});
 assert.deepEqual(pair,{verifiedUid:"uid1",session:f.s,prediction:f.p});
 assert.deepEqual(f.reads,["brew_sessions/s1","prediction_snapshots/p1"]);assert.equal(f.transactions(),1);
});
test("foreign or inactive owner, missing pair, mismatches and invalid schema are rejected",async()=>{
 for(const alter of [f=>{f.owner.ownerActorId="other";},f=>{f.owner.lifecycleStatus="INACTIVE";},f=>{f.p.input_hash="b".repeat(64);},f=>{f.p.recommendation_snapshot_id="wrong";},f=>{f.s.plan_snapshot.calculation_result_ref.prediction_snapshot_id="missing";},f=>{f.options.validateDefinition=()=>false;}]){
  const f=fixture();alter(f);await assert.rejects(createCommittedMotionPairReader(f.options)({verifiedUid:"uid1",sessionId:"s1"}),/MOTION_READ_/);
 }
 const f=fixture();f.owner.ownerActorId="other";await assert.rejects(createCommittedMotionPairReader(f.options)({verifiedUid:"uid1",sessionId:"s1"}));assert.deepEqual(f.reads,["brew_sessions/s1"]);
});
test("worker disabled by default; revoked token stops before Firestore",async()=>{
 let authCalls=0,clientCalls=0;
 const handle=createCommittedMotionReadWorker({validateDefinition:()=>true,createAuth:()=>{authCalls++;return {verifyFirebaseIdToken:async()=>({uid:"uid1",claims:{auth_time:100}})};},createClient:()=>{clientCalls++;throw Error("unexpected");},fetchImpl:async()=>new Response(JSON.stringify({users:[{localId:"uid1",validSince:"101"}]}))});
 const req=()=>new Request("https://worker.example/v1/brew-sessions/s1/motion",{headers:{authorization:"Bearer token",origin:"https://ohyaksa.github.io"}});
 const env={BREWMAP_ALLOWED_ORIGIN:"https://ohyaksa.github.io",FIREBASE_PROJECT_ID:"brewmap-next",BM_MOTION_READ_ENABLED:"true",BM_MOTION_ROOT_MAPPING_REVIEWED:"true",BM_MOTION_SERVER_REVIEWED:"true",FIRESTORE_SERVICE_ACCOUNT_EMAIL:"synthetic",FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY:"synthetic",FIREBASE_WEB_API_KEY:"synthetic"};
 assert.equal((await handle(req(),{BREWMAP_ALLOWED_ORIGIN:env.BREWMAP_ALLOWED_ORIGIN})).status,503);assert.equal(authCalls,0);
 assert.equal((await handle(req(),env)).status,401);assert.equal(clientCalls,0);
});
test("browser transport pins UID and uses only exact authenticated HTTPS routes",async()=>{
 const requests=[];let uid="uid1";
 const api=createCommittedMotionHttpClient({baseUrl:"https://worker.example",authUid:uid,getCurrentUid:()=>uid,getIdToken:async()=>"token",fetchImpl:async(url,init)=>{requests.push({url,init});const body=init.body?JSON.parse(init.body):null;return new Response(JSON.stringify(url.endsWith("/motion")?{status:"VERIFIED",verifiedUid:"uid1",session:{brew_session_id:"s1"}}:{sessionId:"s1",verification:"SERVER_CONFIRMED",...body}));}});
 await api.loadCommittedPair({sessionId:"s1"});await api.readLifecycle({sessionId:"s1"});await api.commitTransition({sessionId:"s1",command:"START",operationId:"op1",expectedSequence:0});
 assert.deepEqual(requests.map(x=>[x.url,x.init.method]),[["https://worker.example/v1/brew-sessions/s1/motion","GET"],["https://worker.example/v1/brew-sessions/s1/timer","GET"],["https://worker.example/v1/brew-sessions/s1/timer","POST"]]);
 assert.ok(requests.every(x=>x.init.headers.authorization==="Bearer token"&&x.init.redirect==="error"));
 uid="other";await assert.rejects(api.readLifecycle({sessionId:"s1"}),/SCOPE_CHANGED/);assert.equal(requests.length,3);
 assert.throws(()=>createCommittedMotionHttpClient({baseUrl:"http://worker.example"}),/BASE_INVALID/);
});
