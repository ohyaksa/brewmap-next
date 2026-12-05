import test from "node:test";
import assert from "node:assert/strict";
import {createOwnerLibrary,createOwnerLibraryWorker,mapPrivateBean} from "../src/owner-library-worker.mjs";
import {readFileSync} from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
const schema=JSON.parse(readFileSync(new URL("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC4.json",import.meta.url),"utf8"));
const ajv=new Ajv2020({strict:false,allErrors:true,multipleOfPrecision:8});addFormats(ajv);ajv.addSchema(schema);
const validateDefinition=(name,value)=>ajv.getSchema(schema.$id+(name==="Recipe"?"#/properties/collections/properties/recipes/items":name==="RecipeVersion"?"#/properties/collections/properties/recipe_versions/items":"#/$defs/"+name))?.(value)===true;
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

const recipeInput={name:"나의 드립",brewMethod:"Blue Bottle",doseG:"20",contactWaterG:"300",bypassWaterG:"",waterTempC:"93",brewTimeSeconds:"150",grinderSetting:"14",grinderScale:"Encore",equipmentNote:"메모"};
const publishedAt="2026-12-06T00:00:00.000Z";
function memoryLibrary(){
 const db=new Map(),batches=[];let actorProof=proof,serial=0;
 const client={async runTransaction(work){
  const writes=[];
  const tx={getDocument:async({documentPath})=>{assert.equal(writes.length,0);return structuredClone(db.get(documentPath)??null);},runQuery:async({collectionId,structuredQuery})=>{
   assert.equal(writes.length,0);const filter=structuredQuery.where.fieldFilter,field=filter.field.fieldPath;
   return [...db].filter(([k,v])=>k.startsWith(collectionId+"/")&&v.fields[field]?.stringValue===filter.value.stringValue).map(([,v])=>structuredClone(v));
  },stageWrite:w=>writes.push(w)};
  const result=await work(tx);
  for(const w of writes){const key=w.update.name.slice(root.length),old=db.get(key);if(w.currentDocument.exists===false)assert.equal(old,undefined);else assert.equal(w.currentDocument.updateTime,old?.updateTime);}
  for(const w of writes)db.set(w.update.name.slice(root.length),{...w.update,updateTime:"2026-12-06T00:00:"+String(++serial).padStart(2,"0")+"Z"});
  if(writes.length)batches.push(writes);return {result};
 }};
 return {db,batches,lib:createOwnerLibrary({client,uid,resolveOwner:async()=>actorProof,validateDefinition,now}),setActor:actor=>{actorProof={...proof,ownerActorId:actor};}};
}
test("purchase form round trips all reported fields, g/kg conversion and one atomic three-record commit",async()=>{
 const f=memoryLibrary(),bean=await f.lib.createBean({operationId:"bean1",input});
 const p={beanId:bean.id,coffeeLotId:null,date:"2026-12-05",quantity:.25,unit:"kg",seller:"테스트 판매처",product:"테스트 원두",amount:"12000",currency:"KRW",roastDate:"2026-12-01",bestBefore:"2027-01-01",memo:"원래 메모"};
 const result=await f.lib.createPurchase({operationId:"purchase1",input:p});
 assert.deepEqual(result.form,{...p,id:result.id});assert.equal(f.batches.at(-1).length,3);
 assert.equal(f.db.get("purchase_records/"+result.id).fields.purchased_weight_g.mapValue.fields.effective.mapValue.fields.value.integerValue,"250");
 assert.equal((await f.lib.list("purchases")).records[0].form.memo,p.memo);
 const n=f.batches.length;assert.equal((await f.lib.createPurchase({operationId:"purchase1",input:p})).replayed,true);
 await assert.rejects(f.lib.createPurchase({operationId:"purchase1",input:{...p,memo:"changed"}}),/LIBRARY_CONFLICT/);
 f.setActor("actor_b");await assert.rejects(f.lib.createPurchase({operationId:"purchase2",input:p}));assert.equal((await f.lib.list("purchases")).records.length,0);assert.equal(f.batches.length,n);
});
test("manual recipe versions are immutable, exact retry returns prior version, wrong owner cannot append",async()=>{
 const f=memoryLibrary();const a=await f.lib.saveRecipe({operationId:"r1",input:recipeInput,publishedAt});
 const first=structuredClone(f.db.get("recipe_versions/"+a.form.id));assert.equal(a.form.versionNo,1);
 const b=await f.lib.saveRecipe({operationId:"r2",parentId:a.id,input:{...recipeInput,doseG:"25"},publishedAt});
 assert.equal(b.form.versionNo,2);assert.deepEqual(f.db.get("recipe_versions/"+a.form.id),first);
 const n=f.batches.length;
 assert.equal((await f.lib.saveRecipe({operationId:"r1",input:recipeInput,publishedAt})).replayed,true);
 assert.equal((await f.lib.saveRecipe({operationId:"r2",parentId:a.id,input:{...recipeInput,doseG:"25"},publishedAt})).replayed,true);
 const result=await f.lib.list("recipes");assert.deepEqual(result.records[0].form.versions.map(v=>v.doseG),["20","25"]);
 assert.equal(f.db.get("recipe_versions/"+b.form.id).fields.readiness_status.stringValue,"needs_input");
 f.setActor("actor_b");await assert.rejects(f.lib.saveRecipe({operationId:"r3",parentId:a.id,input:recipeInput,publishedAt}),/LIBRARY_CONFLICT/);
 assert.equal(f.batches.length,n);
});
