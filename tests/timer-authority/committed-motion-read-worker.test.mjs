import {test} from "node:test";
import assert from "node:assert/strict";
import {createCommittedMotionPairReader,createCommittedGateReader} from "../../tools/timer-authority/src/committed-motion-pair-reader.mjs";
import {createCommittedMotionReadWorker} from "../../tools/timer-authority/src/committed-motion-read-worker.mjs";
import {createCommittedMotionHttpClient} from "../../public/brewmotion/committed-motion-http-client.mjs";
import {cancelFingerprint} from "../../tools/host-session-authority/src/host-session-authority.mjs";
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

function gateFixture(status="CANCEL_COMMITTED"){
 const f=fixture(),gatePath="brew_sessions/s1/host_session_gate/current";
 const g={extension_id:"BM-SDB-RAE",extension_version:"1.0.0",brew_session_id:"s1",owner_actor_id:"actor1",gate_revision:status==="OPEN"?0:1,status,winner_kind:null,winning_operation_id:null,request_fingerprint:null,committed_at_server_utc_ms:null,result:null};
 if(status==="CANCEL_COMMITTED"){const q={sessionId:"s1",operationId:"cancel_other_device",reason:"USER_CANCELLED"};Object.assign(g,{winner_kind:"HOST_CANCEL",winning_operation_id:q.operationId,request_fingerprint:cancelFingerprint(q),committed_at_server_utc_ms:100,result:{...q,status:"CANCELLED",committedAtMs:100}});}
 if(status==="START_COMMITTED")Object.assign(g,{winner_kind:"TIMER_START",winning_operation_id:"start1",request_fingerprint:"c".repeat(64),committed_at_server_utc_ms:100,result:{command:"START"}});
 let missing=false,wrongPath=false,writeCount=0,commit=null;
 const tx={async getDocument({documentPath}){f.reads.push(documentPath);const record=documentPath==="brew_sessions/s1"?f.s:documentPath===gatePath&&!missing?g:null;return record?{name:"projects/brewmap-next/databases/(default)/documents/"+(wrongPath&&documentPath===gatePath?"wrong":documentPath),fields:encode(record).mapValue.fields}:null;},stageWrite(){writeCount++;throw Error("unexpected write");}};
 f.options.client={async runTransaction(work){return {result:await work(tx),commit};}};
 f.options.resolveOwnerActorInTransaction=async({tx:actual,authUid})=>{assert.equal(actual,tx);assert.equal(authUid,"uid1");return f.owner;};
 return {...f,g,gatePath,writeCount:()=>writeCount,missing:()=>{missing=true;},wrongPath:()=>{wrongPath=true;},unexpectedCommit:()=>{commit={};}};
}
test("Gate reader returns minimal owner-only states in one transaction and never stages writes",async()=>{
 for(const status of ["OPEN","START_COMMITTED","CANCEL_COMMITTED"]){
  const f=gateFixture(status),read=createCommittedGateReader(f.options);
  assert.deepEqual(await read({verifiedUid:"uid1",sessionId:"s1"}),{sessionId:"s1",inputHash:"a".repeat(64),gateStatus:status});
  assert.deepEqual(f.reads,["brew_sessions/s1",f.gatePath]);assert.equal(f.writeCount(),0);
 }
});
test("Gate reader fails closed for owner mismatch, missing or malformed Gate and inconsistent cancellation proof",async()=>{
 const alterations=[f=>{f.owner.ownerActorId="foreign";},f=>{f.owner.actorStatusVerified=false;},f=>f.missing(),f=>f.wrongPath(),f=>{f.g.owner_actor_id="foreign";},f=>{f.g.winner_kind="TIMER_START";},f=>{f.g.result.operationId="other";},f=>{f.g.result.committedAtMs=101;},f=>{f.g.request_fingerprint="b".repeat(64);},f=>{f.s.plan_snapshot.calculation_result_ref.input_hash="invalid";},f=>f.unexpectedCommit()];
 for(const alter of alterations){const f=gateFixture();alter(f);await assert.rejects(createCommittedGateReader(f.options)({verifiedUid:"uid1",sessionId:"s1"}));assert.equal(f.writeCount(),0);}
 const foreign=gateFixture();foreign.owner.ownerActorId="foreign";await assert.rejects(createCommittedGateReader(foreign.options)({verifiedUid:"uid1",sessionId:"s1"}));assert.deepEqual(foreign.reads,["brew_sessions/s1"]);
});
test("Gate route disabled independently, forbids POST and rejects revoked authentication",async()=>{
 let authCalls=0,clientCalls=0;
 const handle=createCommittedMotionReadWorker({validateDefinition:()=>true,createAuth:()=>{authCalls++;return {verifyFirebaseIdToken:async()=>({uid:"uid1",claims:{auth_time:100}})};},createClient:()=>{clientCalls++;throw Error("unexpected");},fetchImpl:async()=>new Response(JSON.stringify({users:[{localId:"uid1",validSince:"101"}]}))});
 const req=(method="GET")=>new Request("https://worker.example/v1/brew-sessions/s1/gate",{method,headers:{authorization:"Bearer token",origin:"https://ohyaksa.github.io"}});
 const env={BREWMAP_ALLOWED_ORIGIN:"https://ohyaksa.github.io",FIREBASE_PROJECT_ID:"brewmap-next",BM_MOTION_READ_ENABLED:"true",BM_MOTION_ROOT_MAPPING_REVIEWED:"true",BM_MOTION_SERVER_REVIEWED:"true",FIRESTORE_SERVICE_ACCOUNT_EMAIL:"synthetic",FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY:"synthetic",FIREBASE_WEB_API_KEY:"synthetic"};
 assert.equal((await handle(req(),env)).status,503);assert.equal(authCalls,0);
 const enabled={...env,BM_GATE_READ_ENABLED:"true",BM_GATE_READ_REVIEWED:"true"};
 assert.equal((await handle(req("POST"),enabled)).status,405);assert.equal(authCalls,0);
 assert.equal((await handle(req(),enabled)).status,401);assert.equal(clientCalls,0);
});

test("account-owned committed Motion and Gate use account proof and reject mixed owner fields",async()=>{
 const owner="usr1_"+"A".repeat(43),proof={authUid:"uid1",ownerUserId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true,legacyRecordOwnerId:null,legacyRecordReferenceVerified:false};
 const enable=f=>{f.options.resolveOwnerActorInTransaction=async()=>{throw Error("ACTOR_LOOKUP_FORBIDDEN");};f.options.resolveAccountRecordScopeInTransaction=async()=>proof;for(const row of [f.s,f.p,f.g].filter(Boolean)){delete row.owner_actor_id;row.owner_user_id=owner;}};
 const f=fixture();enable(f);const read=createCommittedMotionPairReader(f.options);
 assert.equal((await read({verifiedUid:"uid1",sessionId:"s1"})).prediction.owner_user_id,owner);
 f.p.owner_actor_id="foreign";await assert.rejects(read({verifiedUid:"uid1",sessionId:"s1"}),/MOTION_READ_REFERENCE_INVALID/);
 const g=gateFixture("OPEN");enable(g);g.g.extension_version="1.1.0";const gate=createCommittedGateReader(g.options);
 assert.equal((await gate({verifiedUid:"uid1",sessionId:"s1"})).gateStatus,"OPEN");
 g.g.owner_user_id="usr1_"+"B".repeat(42)+"A";await assert.rejects(gate({verifiedUid:"uid1",sessionId:"s1"}));
 assert.equal(g.writeCount(),0);
});