import test from "node:test";
import assert from "node:assert/strict";
import {createOwnerLibrary,createOwnerLibraryWorker,mapPrivateBean} from "../src/owner-library-worker.mjs";
import {readFileSync} from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
const schema=JSON.parse(readFileSync(new URL("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC4.json",import.meta.url),"utf8"));
const ajv=new Ajv2020({strict:false,allErrors:true,multipleOfPrecision:8});addFormats(ajv);ajv.addSchema(schema);
const validateDefinition=(name,value)=>ajv.getSchema(schema.$id+"#/$defs/"+name)?.(value)===true;
const root="projects/brewmap-next/databases/(default)/documents/",owner="actor_a",uid="uid_a",now=()=>Date.parse("2026-12-06T00:00:00Z");
const proof={authUid:uid,ownerActorId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true,actorOwnershipVerified:true,actorStatusVerified:true,oneToOneVerified:true};
const input={name:"테스트 원두",country:"케냐",region:"",farm:"",producer:"",varieties:"SL28",process:"워시드",altitude:"1800~2000m"};
const encode=v=>v===null?{nullValue:null}:typeof v==="string"?{stringValue:v}:typeof v==="boolean"?{booleanValue:v}:typeof v==="number"?{doubleValue:v}:Array.isArray(v)?{arrayValue:{values:v.map(encode)}}:{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]))}};
const doc=(r)=>({name:root+"bean_masters/"+r.bean_id,fields:encode(r).mapValue.fields});
test("RC4 private bean map preserves reported text, separates owners, never changes IDs on replay",()=>{
 const r=mapPrivateBean({owner,operationId:"op1",input,createdAt:new Date(now()).toISOString()});
 assert.equal(validateDefinition("BeanMaster",r),true);
 assert.equal(r.owner_actor_id,owner);assert.equal(r.origin.altitude_m.source.raw_text,input.altitude);
 assert.notEqual(r.bean_id,mapPrivateBean({owner:"actor_b",operationId:"op1",input,createdAt:r.created_at}).bean_id);
 assert.throws(()=>mapPrivateBean({owner,operationId:"op1",input:{...input,owner_actor_id:"actor_b"},createdAt:r.created_at}));
});
function fixture({rows=[],existing=null,ownerProof=proof}={}){
 const writes=[],queries=[];
 const client={runTransaction:async work=>({result:await work({getDocument:async()=>existing,runQuery:async q=>{queries.push(q);return rows;},stageWrite:w=>writes.push(w)})})};
 const lib=createOwnerLibrary({client,uid,resolveOwner:async()=>ownerProof,validateDefinition,now});
 return {lib,writes,queries};
}
test("bean create uses exact create-only record; identical retry does not write; changed retry rejected",async()=>{
 const f=fixture(),a=await f.lib.createBean({operationId:"op1",input});
 assert.equal(a.replayed,false);assert.equal(f.writes.length,1);assert.deepEqual(f.writes[0].currentDocument,{exists:false});
 const r=mapPrivateBean({owner,operationId:"op1",input,createdAt:new Date(now()).toISOString()});
 const g=fixture({existing:doc(r)});assert.equal((await g.lib.createBean({operationId:"op1",input})).replayed,true);assert.equal(g.writes.length,0);
 await assert.rejects(g.lib.createBean({operationId:"op1",input:{...input,name:"changed"}}),/LIBRARY_CONFLICT/);
 const h=fixture({ownerProof:{...proof,oneToOneVerified:false}});await assert.rejects(h.lib.createBean({operationId:"op1",input}),/LIBRARY_OWNER_UNVERIFIED/);assert.equal(h.writes.length,0);
});
test("library list binds query to verified owner and rejects foreign data even if backend returns it",async()=>{
 const a=mapPrivateBean({owner,operationId:"op1",input,createdAt:new Date(now()).toISOString()});
 const f=fixture({rows:[doc(a)]});const result=await f.lib.list("beans");
 assert.equal(result.records[0].label,input.name);assert.equal(f.queries[0].structuredQuery.where.fieldFilter.value.stringValue,owner);assert.equal(f.writes.length,0);
 const foreign=mapPrivateBean({owner:"actor_b",operationId:"op1",input,createdAt:a.created_at});
 const g=fixture({rows:[doc(foreign)]});await assert.rejects(g.lib.list("beans"),/LIBRARY_OWNER_MISMATCH/);
});
test("disabled runtime never authenticates or reads; arbitrary owner is not a request input",async()=>{
 let authCalls=0,libCalls=0;
 const worker=createOwnerLibraryWorker({validateDefinition,createAuth:()=>{authCalls++;return {verifyFirebaseIdToken:async()=>({uid,claims:{auth_time:100}}),getFirestoreAccessToken:async()=>"synthetic"};},fetchImpl:async()=>Response.json({users:[{localId:uid,disabled:false,validSince:"99"}]}),createClient:()=>({runTransaction:async()=>{throw Error("unexpected transaction in route dispatch test");}}),createLibrary:()=>{libCalls++;return {list:async()=>({records:[],nextCursor:null})};}});
 const env={FIREBASE_PROJECT_ID:"brewmap-next",BREWMAP_ALLOWED_ORIGIN:"https://ohyaksa.github.io",BM_LIBRARY_ENABLED:"true",BM_LIBRARY_ROOT_MAPPING_REVIEWED:"true",BM_LIBRARY_IAM_REVIEWED:"true",BM_LIBRARY_RECOVERY_REVIEWED:"true",FIRESTORE_SERVICE_ACCOUNT_EMAIL:"test@example.invalid",FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY:"synthetic",FIREBASE_WEB_API_KEY:"synthetic"};
 const req=(suffix,opts={})=>new Request("https://example.invalid/v1/library"+suffix,{headers:{origin:env.BREWMAP_ALLOWED_ORIGIN,authorization:"Bearer test.token"},...opts});
 assert.equal((await worker(req("?kind=beans"),{...env,BM_LIBRARY_ENABLED:"false"})).status,503);assert.equal(authCalls,0);
 assert.equal((await worker(req("?kind=beans&owner=other"),env)).status,400);assert.equal(libCalls,0);
 assert.equal((await worker(req("/beans",{method:"POST"}),env)).status,503);assert.equal(libCalls,0);
 assert.equal((await worker(req("?kind=beans"),env)).status,200);assert.equal(libCalls,1);
});
