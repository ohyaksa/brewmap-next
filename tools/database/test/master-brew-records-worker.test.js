import test from "node:test";
import assert from "node:assert/strict";
import {createMasterBrewRecordsWorker,listMasterBrewRecords} from "../src/master-brew-records-worker.mjs";
import {verifyMasterManagementPrincipal,createMasterAccountAccessWorker} from "../src/master-account-access-worker.mjs";
import {historicalContentHash,historicalRecordId} from "../src/historical-brew-import-rc2.mjs";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {createHash} from "node:crypto";
const origin="https://ohyaksa.github.io",root="projects/brewmap-next/databases/(default)/documents/",uid="test_master";
const ownerId="usr1_"+Buffer.alloc(32,4).toString("base64url"),actorId="actor_"+ownerId,email="synthetic@gmail.com",canonical="testuser",requestId="prv_12345678-1234-4123-8123-123456789abc",stamp="2026-12-09T00:00:00.000Z";
const intent={uid,email,ownerUserId:ownerId,canonicalUserId:canonical,requestId};
const env={FIREBASE_PROJECT_ID:"brewmap-next",BREWMAP_ALLOWED_ORIGIN:origin,BM_MASTER_READ_ENABLED:"true",BM_MASTER_ROLE_REVIEWED:"true",BM_MASTER_PRIVACY_REVIEWED:"true",BM_MASTER_READ_IAM_REVIEWED:"true",BM_MASTER_AUTH_UID:uid,BM_MASTER_READ_SERVICE_ACCOUNT_EMAIL:"test@example.invalid",BM_MASTER_READ_SERVICE_ACCOUNT_PRIVATE_KEY:"synthetic",FIREBASE_WEB_API_KEY:"synthetic",BM_ACCOUNT_ACTOR_READ_ENABLED:"true",BM_ACCOUNT_ACTOR_READ_IAM_REVIEWED:"true",BM_ACCOUNT_ACTOR_CONTRACT_REVIEWED:"true",BM_ACCOUNT_ACTOR_ENABLED:"false",BM_ACCOUNT_ACTOR_OPERATOR_INTENT:JSON.stringify(intent),FIRESTORE_SERVICE_ACCOUNT_EMAIL:"viewer@example.invalid",FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY:"synthetic"};
const req=(suffix="/brew-records?kind=actual",options={})=>new Request("https://example.invalid/v1/master"+suffix,{headers:{origin,authorization:"Bearer test.token"},...options});
function fixture({verifiedUid=uid,disabled=false,validSince="100",authTime=120,provider="google.com",bound=true,actorStatus="active",receiptStatus="COMPLETED",duplicate=false,accountStatus="ACTIVE"}={}){
 let read=0,authCalls=0,clientCalls=0,identityReads=0;
 const S=stringValue=>({stringValue}),T={timestampValue:stamp},N={nullValue:null};
 const cp="identity_crosswalks/"+uid,ap="user_accounts/"+ownerId,rp=ap+"/provisioning_requests/"+requestId,actorPath="actors/"+actorId;
 const common={auth_uid:S(uid),owner_user_id:S(ownerId)};
 const rows={
  [cp]:{name:root+cp,fields:{...common,provisioning_request_id:S(requestId),created_at:T}},
  [ap]:{name:root+ap,updateTime:stamp,fields:{...common,canonical_user_id:S(canonical),account_lifecycle_status:S(accountStatus),actor_id:bound?S(actorId):N,internal_alias:N,active_provisioning_request_id:N,provisioning_lease_owner_id:N,provisioning_lease_expires_at:N,created_at:T,updated_at:T}},
  [rp]:{name:root+rp,fields:{...common,canonical_user_id:S(canonical),request_id:S(requestId),provisioning_kind:S("EXISTING_GOOGLE"),status:S(receiptStatus),completed_at:T}},
  ...(bound?{[actorPath]:{name:root+actorPath,fields:{actor_id:S(actorId),actor_type:S("person"),status:S(actorStatus)}}}:{})
 };
 const deps={validateDefinition:()=>true,createAuth:()=>{authCalls++;return {verifyFirebaseIdToken:async()=>({uid:verifiedUid,claims:{sub:verifiedUid,email,email_verified:true,auth_time:authTime,firebase:{sign_in_provider:provider}}}),getFirestoreAccessToken:async()=>{throw Error("NO_NETWORK");}};},
 fetchImpl:async()=>Response.json({users:[{localId:verifiedUid,disabled,validSince,email,emailVerified:true,providerUserInfo:[{providerId:"google.com",email}]}]}),
 createClient:options=>{clientCalls++;return {recordsOnly:true,runTransaction:async work=>({result:await work({
  getDocument:async({documentPath})=>{identityReads++;assert.ok(!documentPath.startsWith("actors/"),"Actor access forbidden");return structuredClone(rows[documentPath]??null);},
  runQuery:async({collectionId,structuredQuery})=>{identityReads++;const f=structuredQuery.where.fieldFilter;const results=Object.entries(rows).filter(([path,d])=>path.startsWith(collectionId+"/")&&path.split("/").length===2&&d.fields[f.field.fieldPath]?.stringValue===f.value.stringValue).map(([,d])=>structuredClone(d));return duplicate&&f.field.fieldPath==="auth_uid"&&results.length?[...results,{...results[0],name:root+"user_accounts/other"}]:results;},
  stageWrite:()=>assert.fail("identity read must not write")
 }),commit:null})};},
 listRecords:async({client})=>{assert.equal(client.recordsOnly,true);read++;return {records:[],nextCursor:null};}};
 const worker=createMasterBrewRecordsWorker(deps);
 const management=(settings=env,now=()=>720000,sensitive=false)=>verifyMasterManagementPrincipal({env:settings,auth:deps.createAuth(),client:deps.createClient({maxAttempts:1}),token:"test.token",fetchImpl:deps.fetchImpl,now},{sensitive});
 const access=createMasterAccountAccessWorker(deps);
 return {worker,management,access,get read(){return read;},get authCalls(){return authCalls;},get clientCalls(){return clientCalls;},get identityReads(){return identityReads;}};
}
test("disabled master role, normal user, revoked or disabled master never access Firestore",async()=>{
 const f=fixture();assert.equal((await f.worker(req(),{...env,BM_MASTER_READ_ENABLED:"false"})).status,503);assert.equal(f.authCalls,0);
 for(const opts of [{verifiedUid:"ordinary"},{disabled:true},{authTime:99}]){const x=fixture(opts);assert.ok([401,403].includes((await x.worker(req(),env)).status));assert.equal(x.clientCalls,0);assert.equal(x.read,0);}
 assert.equal((await f.worker(req("/brew-records?kind=actual",{method:"DELETE"}),env)).status,405);
 assert.equal((await f.worker(req("/brew-records?kind=actual&owner=arbitrary"),env)).status,400);
 assert.equal(f.clientCalls,0);
});
test("only exact live Google master with completed account registration may read; no Actor dependency",async()=>{
 const f=fixture();assert.deepEqual(await (await f.worker(req("/access"),env)).json(),{status:"MASTER_VERIFIED"});assert.equal(f.read,0);assert.ok(f.identityReads>0);
 const response=await f.worker(req(),env);assert.equal(response.status,200);assert.deepEqual(await response.json(),{status:"MASTER_VERIFIED",records:[],nextCursor:null});assert.equal(f.read,1);
});
test("MASTER read needs active unique account and receipt, never an Actor link",async()=>{
 for(const options of [{receiptStatus:"PENDING"},{duplicate:true},{provider:"password"},{accountStatus:"SUSPENDED"}]){
  const f=fixture(options);const r=await f.worker(req(),env);assert.equal(r.status,403);assert.equal(f.read,0);
 }
 for(const options of [{bound:false},{actorStatus:"inactive"}]){const f=fixture(options);assert.equal((await f.worker(req(),{...env,BM_ACCOUNT_ACTOR_READ_ENABLED:"false"})).status,200);assert.equal(f.read,1);}
});
function encode(v){if(v===null)return {nullValue:null};if(typeof v==="string")return {stringValue:v};if(typeof v==="boolean")return {booleanValue:v};if(typeof v==="number")return {doubleValue:v};if(Array.isArray(v))return {arrayValue:{values:v.map(encode)}};return {mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]))}};}
const doc=(col,key,v)=>({name:root+col+"/"+key,fields:encode(v).mapValue.fields});
const hash=v=>createHash("sha256").update(canonicalJson(v),"utf8").digest("hex");
const metric={value:20,unit:"g",status:"measured"};
test("actual records resolve immutable owner-linked session and omit private fields",async()=>{
 const owner="local_test",sessionId="session_test",key="BM-MEAS-"+hash({owner,sessionId});
 const m={measurement_id:key,brew_session_id:sessionId,created_at:"2026-12-05T00:00:00.000Z",measurements:{dose:metric,tds:{value:null,unit:"%",status:"not_measured"}},measurement_protocol:{evaluation_id:null}};
 const s={brew_session_id:sessionId,owner_actor_id:owner,session_status:"committed",bean_id:"bean-test",device_id:"DEV-X",private_note:"never expose"};
 const client={runTransaction:async work=>({result:await work({runQuery:async q=>{assert.equal(q.collectionId,"extraction_measurements");assert.equal(q.structuredQuery.limit,11);return [doc("extraction_measurements",key,m)];},getDocument:async q=>{assert.equal(q.documentPath,"brew_sessions/"+sessionId);return doc("brew_sessions",sessionId,s);},stageWrite:()=>assert.fail("write")})})};
 const out=await listMasterBrewRecords({client,kind:"actual",validateDefinition:()=>true});
 assert.equal(out.records[0].userRef,owner);assert.equal(out.records[0].tds.value,null);assert.equal(out.records[0].dose.value,20);assert.equal(JSON.stringify(out).includes("never expose"),false);assert.equal(out.nextCursor,null);
 await assert.rejects(()=>listMasterBrewRecords({client,kind:"actual",validateDefinition:()=>false}));
});
test("historical page maintains provenance and pagination, excludes memo",async()=>{
 const owner="local_test",source="a".repeat(64),recorded_date="2026-12-05";
 const docs=Array.from({length:11},(_,i)=>{const c={source_record_key:"row-"+i,recorded_date,bean_label_raw:"coffee",dose:{value:20,unit:"g",value_origin:"reported_measured"},measurements:{},sensory:{},memo_raw:"private"};const key=historicalRecordId(owner,source,c.source_record_key);return doc("historical_brew_records",key,{historical_brew_id:key,owner_actor_id:owner,recorded_date,access_scope:"private",execution_eligible:false,source_document_sha256:source,record_content_sha256:historicalContentHash(c),content:c});});
 let query;
 const client={runTransaction:async work=>({result:await work({runQuery:async q=>{query=q;return docs;}})})};
 const first=await listMasterBrewRecords({client,kind:"historical",validateDefinition:()=>true});assert.equal(first.records.length,10);assert.ok(first.nextCursor);assert.equal(first.records[0].dose.status,"reported_measured");assert.equal(JSON.stringify(first).includes("memo_raw"),false);
 await listMasterBrewRecords({client,kind:"historical",cursor:first.nextCursor,validateDefinition:()=>true});assert.equal(query.structuredQuery.startAt.before,false);assert.equal(query.structuredQuery.startAt.values[1].referenceValue,docs[9].name);
});

test("MASTER record projection accepts v2 account-owned measurements and rejects mixed ownership",async()=>{
 const owner="usr2_"+Buffer.alloc(32,7).toString("base64url"),sessionId="native_session",key="BM-MEAS-"+hash({owner,sessionId}),eid="BM-EVAL-"+hash({owner,sessionId});
 const m={measurement_id:key,brew_session_id:sessionId,owner_user_id:owner,created_at:stamp,measurements:{dose:metric},measurement_protocol:{evaluation_id:eid}};
 const s={brew_session_id:sessionId,owner_user_id:owner,session_status:"committed",bean_id:"bean",device_id:"DEV"};
 const e={evaluation_id:eid,brew_session_id:sessionId,owner_user_id:owner,fields:{overall_rating:{value:4},memo:{value:"private"}}};
 const client={runTransaction:async work=>({result:await work({runQuery:async()=>[doc("extraction_measurements",key,m)],getDocument:async({documentPath})=>documentPath==="brew_sessions/"+sessionId?doc("brew_sessions",sessionId,s):doc("tasting_evaluations",eid,e)})})};
 const out=await listMasterBrewRecords({client,kind:"actual",validateDefinition:()=>true});assert.equal(out.records[0].userRef,owner);assert.equal(out.records[0].scores.overall_rating,4);assert.equal(JSON.stringify(out).includes("private"),false);
 e.evaluator_id="foreign";await assert.rejects(listMasterBrewRecords({client,kind:"actual",validateDefinition:()=>true}));
});

test("Google MASTER management server principal uses existing verified account, not client-supplied MFA or Actor",async()=>{
 const f=fixture({bound:false});const p=await f.management(env,()=>720000,true);assert.equal(p.uid,uid);assert.equal(p.authTime,120);assert.equal(p.masterRoleVerified,true);assert.equal(p.identityMappingVerified,true);assert.equal(Object.hasOwn(p,"mfaVerified"),false);
 await assert.rejects(f.management(env,()=>721000,true),/MASTER_MANAGEMENT_REAUTH_REQUIRED/);assert.equal((await f.management(env,()=>721000)).uid,uid);
 await assert.rejects(f.management({...env,BM_MASTER_ROLE_REVIEWED:"false"}),/MASTER_MANAGEMENT_ROLE_UNVERIFIED/);
 for(const opt of [{verifiedUid:"foreign"},{disabled:true},{validSince:"121"},{receiptStatus:"PENDING"},{duplicate:true},{accountStatus:"SUSPENDED"},{provider:"password"}])await assert.rejects(fixture(opt).management());
});

test("account access HTTP keeps proof strict and returns only a safe authenticated diagnostic stage",async()=>{
 const request=()=>new Request("https://example.invalid/v1/account/access",{headers:{origin,authorization:"Bearer test.token"}});
 const ok=await fixture({bound:false}).access(request(),env);assert.equal(ok.status,200);assert.deepEqual(await ok.json(),{status:"ACCOUNT_VERIFIED"});
 for(const [options,stage] of [[{receiptStatus:"PENDING"},"REGISTRATION_RECEIPT"],[{duplicate:true},"IDENTITY_UNIQUENESS"],[{accountStatus:"SUSPENDED"},"ACCOUNT_MAPPING"]]){
  const res=await fixture(options).access(request(),env);assert.equal(res.status,409);assert.deepEqual(await res.json(),{status:"ACCOUNT_UNVERIFIED",stage});
 }
 const denied=await fixture({verifiedUid:"foreign"}).access(request(),env);assert.ok([401,403].includes(denied.status));assert.deepEqual(await denied.json(),{status:"DENIED"});
});
