import test from "node:test";
import assert from "node:assert/strict";
import {createMasterBrewRecordsWorker,listMasterBrewRecords} from "../src/master-brew-records-worker.mjs";
import {historicalContentHash,historicalRecordId} from "../src/historical-brew-import-rc2.mjs";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {createHash} from "node:crypto";
const origin="https://ohyaksa.github.io",root="projects/brewmap-next/databases/(default)/documents/",uid="test_master";
const env={FIREBASE_PROJECT_ID:"brewmap-next",BREWMAP_ALLOWED_ORIGIN:origin,BM_MASTER_READ_ENABLED:"true",BM_MASTER_ROLE_REVIEWED:"true",BM_MASTER_PRIVACY_REVIEWED:"true",BM_MASTER_READ_IAM_REVIEWED:"true",BM_MASTER_AUTH_UID:uid,BM_MASTER_READ_SERVICE_ACCOUNT_EMAIL:"test@example.invalid",BM_MASTER_READ_SERVICE_ACCOUNT_PRIVATE_KEY:"synthetic",FIREBASE_WEB_API_KEY:"synthetic"};
const req=(suffix="/brew-records?kind=actual",options={})=>new Request("https://example.invalid/v1/master"+suffix,{headers:{origin,authorization:"Bearer test.token"},...options});
function fixture({verifiedUid=uid,disabled=false,validSince="100",authTime=120}={}){
 let read=0,authCalls=0,clientCalls=0;
 const worker=createMasterBrewRecordsWorker({validateDefinition:()=>true,createAuth:()=>{authCalls++;return {verifyFirebaseIdToken:async()=>({uid:verifiedUid,claims:{auth_time:authTime}}),getFirestoreAccessToken:async()=>"synthetic"};},fetchImpl:async()=>Response.json({users:[{localId:verifiedUid,disabled,validSince}]}),createClient:()=>{clientCalls++;return {};},listRecords:async()=>{read++;return {records:[],nextCursor:null};}});
 return {worker,get read(){return read;},get authCalls(){return authCalls;},get clientCalls(){return clientCalls;}};
}
test("disabled master role, normal user, revoked or disabled master never access Firestore",async()=>{
 const f=fixture();assert.equal((await f.worker(req(),{...env,BM_MASTER_READ_ENABLED:"false"})).status,503);assert.equal(f.authCalls,0);
 for(const opts of [{verifiedUid:"ordinary"},{disabled:true},{authTime:99}]){const x=fixture(opts);assert.ok([401,403].includes((await x.worker(req(),env)).status));assert.equal(x.clientCalls,0);assert.equal(x.read,0);}
 assert.equal((await f.worker(req("/brew-records?kind=actual",{method:"DELETE"}),env)).status,405);
 assert.equal((await f.worker(req("/brew-records?kind=actual&owner=arbitrary"),env)).status,400);
 assert.equal(f.clientCalls,0);
});
test("only exact live master may read, access check is not a data query",async()=>{
 const f=fixture();assert.deepEqual(await (await f.worker(req("/access"),env)).json(),{status:"MASTER_VERIFIED"});assert.equal(f.read,0);
 const response=await f.worker(req(),env);assert.equal(response.status,200);assert.deepEqual(await response.json(),{status:"MASTER_VERIFIED",records:[],nextCursor:null});assert.equal(f.read,1);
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
