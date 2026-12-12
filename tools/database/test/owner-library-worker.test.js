import test from "node:test";
import assert from "node:assert/strict";
import {createOwnerLibrary,createOwnerLibraryWorker,mapPrivateBean,assertFirstLibraryCommitScope} from "../src/owner-library-worker.mjs";
import {purchaseRecords,recipeRecords} from "../src/owner-library-form-mapping.mjs";
import {readFileSync} from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
const schema=JSON.parse(readFileSync(new URL("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC4.json",import.meta.url),"utf8"));
const ajv=new Ajv2020({strict:false,allErrors:true,multipleOfPrecision:8});addFormats(ajv);ajv.addSchema(schema);
const validateDefinition=(name,value)=>ajv.getSchema(schema.$id+(name==="Source"?"#/properties/collections/properties/sources/items":name==="SourceEvidence"?"#/properties/collections/properties/source_evidence/items":name==="Recipe"?"#/properties/collections/properties/recipes/items":name==="RecipeVersion"?"#/properties/collections/properties/recipe_versions/items":"#/$defs/"+name))?.(value)===true;
const root="projects/brewmap-next/databases/(default)/documents/",owner="actor_a",uid="uid_a",now=()=>Date.parse("2026-12-06T00:00:00Z");
const proof={authUid:uid,ownerActorId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true,actorOwnershipVerified:true,actorStatusVerified:true,oneToOneVerified:true};
const accountProof={authUid:uid,ownerUserId:"usr1_"+"A".repeat(43),lifecycleStatus:"ACTIVE",identityMappingVerified:true};
const legacyProof=actor=>({...accountProof,legacyRecordOwnerId:actor,legacyRecordReferenceVerified:true});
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
 const lib=createOwnerLibrary({client,uid,resolveOwner:async()=>ownerProof,resolveLegacyRecordOwner:async()=>legacyProof(owner),validateDefinition,now});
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
 const db=new Map(),batches=[];let actorProof=proof,account=accountProof,legacy=legacyProof(owner),actorCalls=0,serial=0;
 const client={async runTransaction(work){
  const writes=[];
  const tx={getDocument:async({documentPath})=>{assert.equal(writes.length,0);return structuredClone(db.get(documentPath)??null);},runQuery:async({collectionId,structuredQuery})=>{
   assert.equal(writes.length,0);const filters=structuredQuery.where.compositeFilter?.filters.map(f=>f.fieldFilter)??[structuredQuery.where.fieldFilter];
   return [...db].filter(([k,v])=>k.startsWith(collectionId+"/")&&filters.every(f=>v.fields[f.field.fieldPath]?.stringValue===f.value.stringValue)).map(([,v])=>structuredClone(v));
  },stageWrite:w=>writes.push(w)};
  const result=await work(tx);
  for(const w of writes){const key=w.update.name.slice(root.length),old=db.get(key);if(w.currentDocument.exists===false)assert.equal(old,undefined);else assert.equal(w.currentDocument.updateTime,old?.updateTime);}
  for(const w of writes)db.set(w.update.name.slice(root.length),{...w.update,updateTime:"2026-12-06T00:00:"+String(++serial).padStart(2,"0")+"Z"});
  if(writes.length)batches.push(writes);return {result};
 }};
 return {db,batches,lib:createOwnerLibrary({client,uid,resolveOwner:async()=>{actorCalls++;if(!actorProof)throw Error("ACTOR_LOOKUP_FORBIDDEN");return actorProof;},resolveAccountOwner:async()=>account,resolveLegacyRecordOwner:async()=>legacy,validateDefinition,now}),setActor:actor=>{actorProof=actor===null?null:{...proof,ownerActorId:actor};legacy=actor===null?null:legacyProof(actor);},disableActorProof:()=>{actorProof=null;},setLegacy:p=>{legacy=p;},setAccount:p=>{account=p;},actorCalls:()=>actorCalls};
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

test("pre-register product without purchase; selected purchase reuses all masters, preserves profile and exact retry",async()=>{
 const f=memoryLibrary(),bean=await f.lib.createBean({operationId:"bean",input});
 const reg={beanId:bean.id,vendorId:null,vendorName:"판매자",productName:"케냐 AA",sku:"SKU1",packageWeightG:200,roastLevel:"중배전",originGrade:"AA",cuppingNotes:"시트러스"};
 const pr=await f.lib.createProduct({operationId:"reg",input:reg});
 assert.equal(f.batches.at(-1).length,3);assert.equal([...f.db.keys()].filter(k=>k.startsWith("purchase_records/")).length,0);
 const products=await f.lib.list("products");const item=products.records[0];assert.equal(item.id,pr.id);assert.equal(item.profileVersionId,pr.profileVersionId);assert.equal(item.packageWeightG,200);assert.equal(item.originGrade,"AA");
 const n=f.batches.length;assert.equal((await f.lib.createProduct({operationId:"reg",input:reg})).replayed,true);assert.equal(f.batches.length,n);
 await assert.rejects(f.lib.createProduct({operationId:"reg",input:{...reg,productName:"changed"}}),/LIBRARY_CONFLICT/);
 const p={beanId:bean.id,coffeeLotId:null,date:"2026-12-06",quantity:400,unit:"g",seller:"판매자",product:"케냐 AA",amount:"20000",currency:"KRW",roastDate:"",bestBefore:"",memo:"selected"};
 const selected={vendorProductId:pr.id,profileVersionId:pr.profileVersionId,packageCount:2,purchase:p};
 const a=await f.lib.createSelectedPurchase({operationId:"p1",input:selected});assert.equal(f.batches.at(-1).length,1);
 assert.deepEqual(a.form,{...p,id:a.id});assert.equal(f.db.get("purchase_records/"+a.id).fields.vendor_product_id.stringValue,pr.id);
 assert.equal(f.db.get("purchase_records/"+a.id).fields.vendor_product_profile_version_id.stringValue,pr.profileVersionId);
 assert.equal(f.db.get("purchase_records/"+a.id).fields.quantity.mapValue.fields.effective.mapValue.fields.value.integerValue,"2");
 const b=await f.lib.createSelectedPurchase({operationId:"p2",input:selected});assert.notEqual(b.id,a.id);assert.equal(f.batches.at(-1).length,1);
 assert.equal([...f.db.keys()].filter(k=>k.startsWith("vendor_products/")).length,1);assert.equal([...f.db.keys()].filter(k=>k.startsWith("vendors/")).length,1);
 const done=f.batches.length;assert.equal((await f.lib.createSelectedPurchase({operationId:"p1",input:selected})).replayed,true);assert.equal(f.batches.length,done);
 await assert.rejects(f.lib.createSelectedPurchase({operationId:"p1",input:{...selected,purchase:{...p,memo:"changed"}}}),/LIBRARY_CONFLICT/);
 await assert.rejects(f.lib.createSelectedPurchase({operationId:"p3",input:{...selected,packageCount:1}}));
 await assert.rejects(f.lib.createSelectedPurchase({operationId:"p4",input:{...selected,profileVersionId:null}}));
 assert.equal((await f.lib.list("purchases")).records.length,2);
 f.setActor("actor_b");await assert.rejects(f.lib.createSelectedPurchase({operationId:"p5",input:selected}));assert.equal(f.batches.length,done);
});
test("second product can explicitly reuse a verified existing private vendor without changing original masters",async()=>{
 const f=memoryLibrary(),bean=await f.lib.createBean({operationId:"bean",input});
 const reg={beanId:bean.id,vendorId:null,vendorName:"판매자",productName:"G1",sku:"",packageWeightG:null,roastLevel:"",originGrade:"G1",cuppingNotes:""};
 const first=await f.lib.createProduct({operationId:"a",input:reg});const vendor=(await f.lib.list("vendors")).records[0];
 const second=await f.lib.createProduct({operationId:"b",input:{...reg,vendorId:vendor.id,productName:"G2",originGrade:"G2"}});
 assert.notEqual(first.id,second.id);assert.equal(f.batches.at(-1).length,2);assert.equal((await f.lib.list("vendors")).records.length,1);
});

test("catalog list exposes only catalog records and latest published profile; purchase never changes catalog",async()=>{
 const f=memoryLibrary(),createdAt=new Date(now()).toISOString();
 const b={...mapPrivateBean({owner,operationId:"catalog-bean",input,createdAt}),bean_id:"catalog-bean",access_scope:"catalog",owner_actor_id:null};
 const v={vendor_id:"catalog-vendor",vendor_name:"Catalog vendor",status:"active",created_at:createdAt,access_scope:"catalog",owner_actor_id:null};
 const p={vendor_product_id:"catalog-product",vendor_id:v.vendor_id,product_name:"Catalog product",bean_id:b.bean_id,coffee_lot_id:null,product_status:"active",created_at:createdAt,access_scope:"catalog",owner_actor_id:null};
 const profile=(id,version,status,scope="catalog",actor=null)=>({vendor_product_profile_version_id:id,vendor_product_id:p.vendor_product_id,version,profile_status:status,created_at:createdAt,source_evidence_refs:[],access_scope:scope,owner_actor_id:actor});
 for(const [col,id,row] of [["bean_masters",b.bean_id,b],["vendors",v.vendor_id,v],["vendor_products",p.vendor_product_id,p],["vendor_product_profile_versions","pub1",profile("pub1",1,"published")],["vendor_product_profile_versions","pub2",profile("pub2",2,"published")],["vendor_product_profile_versions","draft3",profile("draft3",3,"pending_review")],["vendor_product_profile_versions","foreign",profile("foreign",4,"published","private","actor_b")]])f.db.set(col+"/"+id,{name:root+col+"/"+id,fields:encode(row).mapValue.fields});
 assert.equal((await f.lib.list("beans")).records.length,0);
 const beforeActorCalls=f.actorCalls();f.setActor(null);
 assert.equal((await f.lib.list("catalogBeans")).records[0].id,b.bean_id);
 const result=(await f.lib.list("catalogProducts")).records[0];assert.equal(result.profileVersionId,"pub2");assert.equal(result.accessScope,"catalog");
 assert.equal(f.actorCalls(),beforeActorCalls);assert.equal(f.batches.length,0);
 for(const bad of [null,{...accountProof,lifecycleStatus:"DISABLED"},{...accountProof,authUid:"foreign"},{...accountProof,identityMappingVerified:false},{...accountProof,ownerUserId:null}]){
  f.setAccount(bad);await assert.rejects(f.lib.list("catalogBeans"),/LIBRARY_ACCOUNT_UNVERIFIED/);await assert.rejects(f.lib.list("catalogProducts"),/LIBRARY_ACCOUNT_UNVERIFIED/);
 }
 f.setAccount(accountProof);assert.equal(f.actorCalls(),beforeActorCalls);
 await assert.rejects(f.lib.list("beans"),/LIBRARY_LEGACY_REFERENCE_UNVERIFIED/);
 f.setActor(owner);
 const prior=structuredClone([...f.db.entries()]);
 const purchase={beanId:b.bean_id,coffeeLotId:null,date:"2026-12-06",quantity:200,unit:"g",seller:v.vendor_name,product:p.product_name,amount:"",currency:"KRW",roastDate:"",bestBefore:"",memo:""};
 const inputV2={vendorProductId:p.vendor_product_id,profileVersionId:"pub2",packageCount:null,purchase};
 await f.lib.createSelectedPurchase({operationId:"catalog-purchase",input:inputV2});
 assert.equal(f.batches.at(-1).length,1);
 for(const [key,row] of prior)assert.deepEqual(f.db.get(key),row);
 await assert.rejects(f.lib.createSelectedPurchase({operationId:"foreign-profile",input:{...inputV2,profileVersionId:"foreign"}}));
 await assert.rejects(f.lib.createSelectedPurchase({operationId:"no-profile",input:{...inputV2,profileVersionId:null}}));
 assert.equal(f.batches.length,1);
 // Catalog corrections and withdrawals must not erase historical purchases or break exact replay.
 const vendorDoc=f.db.get("vendors/"+v.vendor_id),productDoc=f.db.get("vendor_products/"+p.vendor_product_id),profileDoc=f.db.get("vendor_product_profile_versions/pub2");
 vendorDoc.fields.vendor_name.stringValue="Corrected vendor";productDoc.fields.product_name.stringValue="Corrected product";profileDoc.fields.profile_status.stringValue="withdrawn";
 const historical=(await f.lib.list("purchases")).records[0];assert.equal(historical.form.seller,v.vendor_name);assert.equal(historical.form.product,p.product_name);
 assert.equal((await f.lib.createSelectedPurchase({operationId:"catalog-purchase",input:inputV2})).replayed,true);assert.equal(f.batches.length,1);
});

test("extended reported bean and product profile map to RC4, preserve source excerpt and reject changed retry",async()=>{
 const f=memoryLibrary(),bean=await f.lib.createBean({operationId:"extended-bean",input:{...input,subregion:"Nyeri",cooperative:"Example co-op",mill:"Example mill",species:"Arabica"}});
 const b=f.db.get("bean_masters/"+bean.id);assert.equal(b.fields.origin.mapValue.fields.subregion.mapValue.fields.source.mapValue.fields.value.stringValue,"Nyeri");
 assert.equal(b.fields.species.mapValue.fields.effective.mapValue.fields.value.stringValue,"Arabica");
 const reg={beanId:bean.id,vendorId:null,vendorName:"Example vendor",productName:"Example coffee",sku:"X",packageWeightG:200,roastLevel:"medium",originGrade:"AA",cuppingNotes:"Citrus",details:{productNameEn:"Example coffee",cuppingScore:"85/100",acidity:"4/5",sweetness:"3/5",qualityGrade:"premium",description:"Reported description"},source:{url:"https://example.invalid/product",capturedText:"Seller reported citrus and AA"}};
 const p=await f.lib.createProduct({operationId:"extended-product",input:reg});
 const profile=f.db.get("vendor_product_profile_versions/"+p.profileVersionId).fields;
 assert.equal(profile.vendor_cupping_score.mapValue.fields.source.mapValue.fields.raw_text.stringValue,"85/100");
 assert.equal(profile.vendor_sensory_scores.mapValue.fields.acidity.mapValue.fields.effective.mapValue.fields.value.stringValue,"4/5");
 assert.equal(f.batches.at(-1).length,5);assert.equal((await f.lib.list("purchases")).records.length,0);
 const evidence=[...f.db].find(([k])=>k.startsWith("source_evidence/"))[1].fields;assert.equal(evidence.captured_text.stringValue,reg.source.capturedText);assert.equal(evidence.verification_status.stringValue,"user_reported_unverified");
 const n=f.batches.length;assert.equal((await f.lib.createProduct({operationId:"extended-product",input:reg})).replayed,true);
 await assert.rejects(f.lib.createProduct({operationId:"extended-product",input:{...reg,source:{...reg.source,capturedText:"changed"}}}),/LIBRARY_CONFLICT/);
 await assert.rejects(f.lib.createProduct({operationId:"bad-url",input:{...reg,source:{url:"file:///private",capturedText:"x"}}}));
 assert.equal(f.batches.length,n);
});

test("private profile append is immutable, version-pinned, conflict-safe and owner-scoped",async()=>{
 const f=memoryLibrary(),bean=await f.lib.createBean({operationId:"profile-bean",input});
 const reg={beanId:bean.id,vendorId:null,vendorName:"V",productName:"AA",sku:"",packageWeightG:200,roastLevel:"medium",originGrade:"AA",cuppingNotes:"Old notes",details:{acidity:"3/5",sweetness:"2/5"}};
 const product=await f.lib.createProduct({operationId:"profile-product",input:reg});
 const p1=structuredClone(f.db.get("vendor_product_profile_versions/"+product.profileVersionId));
 const purchase={beanId:bean.id,coffeeLotId:null,date:"2026-12-06",quantity:200,unit:"g",seller:"V",product:"AA",amount:"",currency:"KRW",roastDate:"",bestBefore:"",memo:""};
 const prior=await f.lib.createSelectedPurchase({operationId:"profile-before",input:{vendorProductId:product.id,profileVersionId:product.profileVersionId,packageCount:1,purchase}});
 const append={productId:product.id,expectedProfileId:product.profileVersionId,cuppingNotes:"New notes",details:{acidity:"4/5"}};
 const next=await f.lib.appendProductProfile({operationId:"profile-append",input:append});
 assert.equal(next.version,2);assert.equal(f.batches.at(-1).length,1);
 assert.deepEqual(f.db.get("vendor_product_profile_versions/"+product.profileVersionId),p1);
 const v2=f.db.get("vendor_product_profile_versions/"+next.profileVersionId).fields;
 assert.equal(v2.vendor_sensory_scores.mapValue.fields.sweetness.mapValue.fields.effective.mapValue.fields.value.stringValue,"2/5");
 assert.equal((await f.lib.list("products")).records[0].profileVersionId,next.profileVersionId);
 assert.equal(f.db.get("purchase_records/"+prior.id).fields.vendor_product_profile_version_id.stringValue,product.profileVersionId);
 const n=f.batches.length;
 assert.equal((await f.lib.appendProductProfile({operationId:"profile-append",input:append})).replayed,true);
 await assert.rejects(f.lib.appendProductProfile({operationId:"profile-stale",input:{...append,cuppingNotes:"Different"}}),/LIBRARY_CONFLICT/);
 await assert.rejects(f.lib.appendProductProfile({operationId:"profile-grade",input:{...append,details:{originGrade:"AB"}}}));
 f.setActor("actor_b");await assert.rejects(f.lib.appendProductProfile({operationId:"foreign",input:append}));assert.equal(f.batches.length,n);
});

test("LOT requires actual identifier, scopes owner, avoids duplicate candidate writes and keeps purchase linkage",async()=>{
 const f=memoryLibrary(),b=await f.lib.createBean({operationId:"lot-bean",input});
 const lot={beanId:b.id,code:"LOT-1",harvestYear:"2026",harvestPeriod:"Oct-Dec",producerLotRef:"",processingLotRef:"",process:"washed"};
 await assert.rejects(f.lib.createLot({operationId:"no-id",input:{...lot,code:""}}));
 const first=await f.lib.createLot({operationId:"lot-1",input:lot});assert.equal(first.duplicateCandidate,false);
 assert.equal((await f.lib.list("lots")).records[0].harvestYear.value,2026);
 const n=f.batches.length;
 assert.equal((await f.lib.createLot({operationId:"lot-1",input:lot})).replayed,true);
 await assert.rejects(f.lib.createLot({operationId:"lot-1",input:{...lot,process:"honey"}}),/LIBRARY_CONFLICT/);
 const dup=await f.lib.createLot({operationId:"lot-2",input:lot});assert.equal(dup.duplicateCandidate,true);assert.equal(dup.id,first.id);assert.equal(f.batches.length,n);
 const second=await f.lib.createLot({operationId:"lot-3",input:{...lot,harvestYear:"2025"}});assert.notEqual(second.id,first.id);
 f.setActor("actor_b");await assert.rejects(f.lib.createLot({operationId:"foreign",input:lot}));
});
test("exact fully specified SKU variant returns duplicate candidate without automatic merge or new writes",async()=>{
 const f=memoryLibrary(),b=await f.lib.createBean({operationId:"sku-bean",input});
 const reg={beanId:b.id,vendorId:null,vendorName:"V",productName:"AA",sku:"SKU-1",packageWeightG:200,roastLevel:"medium",originGrade:"AA",cuppingNotes:"Notes"};
 const first=await f.lib.createProduct({operationId:"sku-1",input:reg}),vendor=(await f.lib.list("vendors")).records[0];
 const n=f.batches.length,dup=await f.lib.createProduct({operationId:"sku-2",input:{...reg,vendorId:vendor.id}});
 assert.equal(dup.duplicateCandidate,true);assert.equal(dup.id,first.id);assert.equal(f.batches.length,n);
 const variant=await f.lib.createProduct({operationId:"sku-3",input:{...reg,vendorId:vendor.id,packageWeightG:500}});
 assert.notEqual(variant.id,first.id);assert.equal(f.batches.length,n+1);
});

test("roast batch write is atomic with purchase, explicit owner/lot/product/date linkage and no inferred batch",async()=>{
 const f=memoryLibrary(),b=await f.lib.createBean({operationId:"roast-bean",input});
 const reg={beanId:b.id,vendorId:null,vendorName:"V",productName:"AA",sku:"",packageWeightG:200,roastLevel:"medium",originGrade:"AA",cuppingNotes:""};
 const p=await f.lib.createProduct({operationId:"roast-product",input:reg});
 const purchase={beanId:b.id,coffeeLotId:null,date:"2026-12-06",quantity:200,unit:"g",seller:"V",product:"AA",amount:"",currency:"KRW",roastDate:"2026-12-01",bestBefore:"",memo:""};
 const base={vendorProductId:p.id,profileVersionId:p.profileVersionId,packageCount:1,purchase};
 const noBatch=await f.lib.createSelectedPurchase({operationId:"raw-date",input:base});assert.equal(f.batches.at(-1).length,1);
 assert.equal(f.db.get("purchase_records/"+noBatch.id).fields.roast_batch_id.nullValue,null);
 const withBatch={...base,roast:{mode:"new",roasterName:"Actual roaster",roastLevel:"medium",batchCode:"RB-1"}};
 const first=await f.lib.createSelectedPurchase({operationId:"new-roast",input:withBatch});assert.equal(f.batches.at(-1).length,2);
 const roastId=f.db.get("purchase_records/"+first.id).fields.roast_batch_id.stringValue;
 assert.equal((await f.lib.list("roasts")).records[0].id,roastId);
 const n=f.batches.length;assert.equal((await f.lib.createSelectedPurchase({operationId:"new-roast",input:withBatch})).replayed,true);assert.equal(f.batches.length,n);
 await assert.rejects(f.lib.createSelectedPurchase({operationId:"new-roast",input:{...withBatch,roast:{...withBatch.roast,batchCode:"different"}}}),/LIBRARY_CONFLICT/);
 const reused=await f.lib.createSelectedPurchase({operationId:"reuse-roast",input:{...base,roast:{mode:"existing",id:roastId}}});assert.equal(f.batches.at(-1).length,1);
 assert.equal(f.db.get("purchase_records/"+reused.id).fields.roast_batch_id.stringValue,roastId);
 const before=f.batches.length;
 await assert.rejects(f.lib.createSelectedPurchase({operationId:"wrong-date",input:{...base,purchase:{...purchase,roastDate:"2026-12-02"},roast:{mode:"existing",id:roastId}}}));
 await assert.rejects(f.lib.createSelectedPurchase({operationId:"no-level",input:{...withBatch,roast:{...withBatch.roast,roastLevel:""}}}));
 assert.equal((await f.lib.list("purchases")).records.length,3);
 f.setActor("actor_b");assert.equal((await f.lib.list("roasts")).records.length,0);await assert.rejects(f.lib.createSelectedPurchase({operationId:"foreign-roast",input:{...base,roast:{mode:"existing",id:roastId}}}));assert.equal(f.batches.length,before);
});

test("inventory purchase list includes all owned records, including form-independent record, but no foreign records",async()=>{
 const f=memoryLibrary(),b=await f.lib.createBean({operationId:"inventory-bean",input});
 const purchase={beanId:b.id,coffeeLotId:null,date:"2026-12-06",quantity:0.25,unit:"kg",seller:"V",product:"AA",amount:"",currency:"KRW",roastDate:"",bestBefore:"",memo:""};
 const saved=await f.lib.createPurchase({operationId:"inventory-purchase",input:purchase});
 const row=f.db.get("purchase_records/"+saved.id);delete row.fields.user_reported_form;delete row.fields.request_hash;
 assert.deepEqual((await f.lib.list("inventoryPurchases")).records,[{id:saved.id,beanId:b.id,status:"user_recorded_review",weightG:250}]);
 f.setActor("actor_b");assert.deepEqual((await f.lib.list("inventoryPurchases")).records,[]);
});

test("complete identical reported BeanMaster candidates never auto-merge or write twice",async()=>{
 const f=memoryLibrary(),full={...input,region:"Nyeri",farm:"Farm 1"};
 const first=await f.lib.createBean({operationId:"full1",input:full});
 const n=f.batches.length;
 assert.equal((await f.lib.createBean({operationId:"full1",input:full})).replayed,true);
 const dup=await f.lib.createBean({operationId:"full2",input:full});assert.equal(dup.duplicateCandidate,true);assert.equal(dup.id,first.id);assert.equal(f.batches.length,n);
 const other=await f.lib.createBean({operationId:"full3",input:{...full,process:"honey"}});assert.notEqual(other.id,first.id);
 const partial={...full,region:"미확인"};
 const a=await f.lib.createBean({operationId:"partial1",input:partial}),b=await f.lib.createBean({operationId:"partial2",input:partial});assert.notEqual(a.id,b.id);
 f.setActor("actor_b");const foreign=await f.lib.createBean({operationId:"full4",input:full});assert.notEqual(foreign.id,first.id);assert.equal((await f.lib.list("beans")).records.length,1);
});

test("profile read preserves source status and private evidence without exposing foreign evidence",async()=>{
 const f=memoryLibrary(),b=await f.lib.createBean({operationId:"profile-read-bean",input});
 const reg={beanId:b.id,vendorId:null,vendorName:"V",productName:"AA",sku:"",packageWeightG:200,roastLevel:"medium",originGrade:"AA",cuppingNotes:"Citrus",details:{cuppingScore:"85/100",acidity:"4/5"},source:{url:"https://example.invalid/product",capturedText:"Reported seller text"}};
 const p=await f.lib.createProduct({operationId:"profile-read-product",input:reg});
 const view=(await f.lib.list("products")).records[0];
 assert.equal(view.profileStatus,"pending_review");assert.equal(view.profileDetails.acidity.value,"4/5");assert.equal(view.profileDetails.acidity.sourceStatus,"user_entered");
 assert.equal(view.evidenceCount,1);assert.equal(view.evidence[0].excerpt,reg.source.capturedText);assert.equal(view.evidence[0].verificationStatus,"user_reported_unverified");
 const profile=f.db.get("vendor_product_profile_versions/"+p.profileVersionId);const evidenceId=profile.fields.source_evidence_refs.arrayValue.values[0].stringValue;
 f.db.get("source_evidence/"+evidenceId).fields.owner_actor_id.stringValue="actor_b";
 const restricted=(await f.lib.list("products")).records[0];assert.equal(restricted.evidenceCount,1);assert.deepEqual(restricted.evidence,[]);
 await assert.rejects(f.lib.createLot({operationId:"unknown-lot",input:{beanId:b.id,code:"미확인",harvestYear:"",harvestPeriod:"",producerLotRef:"",processingLotRef:"",process:""}}));
});

test("existing private beans, purchases and recipes remain readable without an Actor proof; writes stay gated",async()=>{
 const f=memoryLibrary();
 const bean=await f.lib.createBean({operationId:"legacy-bean",input});
 const purchase={beanId:bean.id,coffeeLotId:null,date:"2026-12-05",quantity:200,unit:"g",seller:"seller",product:"coffee",amount:"",currency:"KRW",roastDate:"",bestBefore:"",memo:"personal"};
 const p=await f.lib.createPurchase({operationId:"legacy-purchase",input:purchase});
 const recipe=await f.lib.saveRecipe({operationId:"legacy-recipe",input:recipeInput,publishedAt});
 const snapshot=structuredClone([...f.db]),batchCount=f.batches.length,actorCalls=f.actorCalls();
 f.disableActorProof();
 assert.equal((await f.lib.list("beans")).records[0].id,bean.id);
 assert.equal((await f.lib.list("purchases")).records[0].id,p.id);
 assert.equal((await f.lib.list("recipes")).records[0].id,recipe.id);
 assert.equal(f.actorCalls(),actorCalls);
 for(const bad of [null,{...legacyProof(owner),authUid:"foreign"},{...legacyProof(owner),lifecycleStatus:"DISABLED"},{...legacyProof(owner),legacyRecordReferenceVerified:false}]){
  f.setLegacy(bad);await assert.rejects(f.lib.list("beans"),/LIBRARY_LEGACY_REFERENCE_UNVERIFIED/);
 }
 f.setLegacy(legacyProof("actor_b"));
 assert.equal((await f.lib.list("beans")).records.length,0);
 await assert.rejects(f.lib.createBean({operationId:"new-bean",input}),/ACTOR_LOOKUP_FORBIDDEN/);
 assert.deepEqual([...f.db],snapshot);assert.equal(f.batches.length,batchCount);
});

test("account-native bean candidate creates and reads without Actor; legacy replay and foreign isolation preserved",async()=>{
 const db=new Map(),writes=[],accountId=accountProof.ownerUserId,otherId="usr1_"+"B".repeat(42)+"A";
 let account=accountProof,legacy=null;
 const lib=createOwnerLibrary({client:{async runTransaction(work){
  const pending=[];const tx={getDocument:async({documentPath})=>db.get(documentPath)??null,runQuery:async({collectionId,structuredQuery:q})=>{
   const filters=q.where.compositeFilter?.filters.map(f=>f.fieldFilter)??[q.where.fieldFilter];
   return [...db.values()].filter(d=>d.name.startsWith(root+collectionId+"/")&&filters.every(f=>d.fields[f.field.fieldPath]?.stringValue===f.value.stringValue)&&(!q.startAt||d.name>q.startAt.values[0].referenceValue)).sort((a,b)=>a.name<b.name?-1:1).slice(0,q.limit);
  },stageWrite:w=>pending.push(w)};
  const result=await work(tx);
  for(const w of pending){const path=w.update.name.slice(root.length),old=db.get(path);if(w.currentDocument.exists===false)assert.equal(old,undefined);else assert.equal(w.currentDocument.updateTime,old?.updateTime);}
  for(const w of pending){const path=w.update.name.slice(root.length);db.set(path,{...w.update,updateTime:"2026-12-06T00:00:"+String(writes.length%60).padStart(2,"0")+"Z"});writes.push(w);}
  return {result};
 }},uid,resolveOwner:async()=>{throw Error("ACTOR_LOOKUP_FORBIDDEN");},resolveAccountOwner:async()=>account,resolveLegacyRecordOwner:async()=>{if(legacy===null)throw Error("LEGACY_RECORD_REFERENCE_UNAVAILABLE");return {...account,legacyRecordReferenceVerified:true,legacyRecordOwnerId:legacy};},validateDefinition,now,accountNativeLibrary:true});
 const a=await lib.createBean({operationId:"native-bean",input});
 const stored=db.get("bean_masters/"+a.id).fields;
 assert.equal(stored.owner_user_id.stringValue,accountId);assert.equal(Object.hasOwn(stored,"owner_actor_id"),false);
 assert.equal((await lib.createBean({operationId:"native-bean",input})).replayed,true);
 await assert.rejects(lib.createBean({operationId:"native-bean",input:{...input,name:"changed"}}),/LIBRARY_CONFLICT/);
 assert.equal(writes.length,1);
 assert.deepEqual((await lib.list("beans")).records.map(r=>r.id),[a.id]);
 account={...accountProof,ownerUserId:otherId};
 assert.equal((await lib.list("beans")).records.length,0);
 account={...accountProof,lifecycleStatus:"DISABLED"};
 await assert.rejects(lib.createBean({operationId:"blocked",input}),/LIBRARY_ACCOUNT_UNVERIFIED/);
 account=accountProof;legacy=owner;
 const old=mapPrivateBean({owner,operationId:"legacy-bean",input,createdAt:new Date(now()).toISOString()});
 db.set("bean_masters/"+old.bean_id,doc(old));
 const before=structuredClone(db);
 assert.equal((await lib.createBean({operationId:"legacy-bean",input})).id,old.bean_id);
 assert.deepEqual(new Set((await lib.list("beans")).records.map(r=>r.id)),new Set([a.id,old.bean_id]));
 assert.deepEqual(db,before);assert.equal(writes.length,1);
 // Same account reads new and retained old purchase/recipe namespaces.
 const purchase={beanId:a.id,coffeeLotId:null,date:"2026-12-05",quantity:0.25,unit:"kg",seller:"seller",product:"coffee",amount:"12000",currency:"KRW",roastDate:"",bestBefore:"",memo:"personal"};
 const p=await lib.createPurchase({operationId:"native-purchase",input:purchase});
 assert.equal(writes.length,4);assert.deepEqual(p.form,{...purchase,id:p.id});
 const storedPurchase=db.get("purchase_records/"+p.id).fields;
 assert.equal(storedPurchase.owner_user_id.stringValue,accountId);assert.equal(Object.hasOwn(storedPurchase,"purchaser_actor_id"),false);
 assert.equal((await lib.createPurchase({operationId:"native-purchase",input:purchase})).replayed,true);assert.equal(writes.length,4);
 await assert.rejects(lib.createPurchase({operationId:"native-purchase",input:{...purchase,quantity:0.5}}),/LIBRARY_CONFLICT/);
 const oldPurchase={...purchase,beanId:old.bean_id};
 const prior=purchaseRecords({owner,operationId:"prior-purchase",input:oldPurchase,createdAt:new Date(now()).toISOString()});
 for(const [col,key,r] of [["vendors",prior.vendor.vendor_id,prior.vendor],["vendor_products",prior.product.vendor_product_id,prior.product],["purchase_records",prior.purchase.purchase_record_id,prior.purchase]])db.set(col+"/"+key,{name:root+col+"/"+key,fields:encode(r).mapValue.fields});
 const beforeReplay=structuredClone(db);
 assert.equal((await lib.createPurchase({operationId:"prior-purchase",input:oldPurchase})).id,prior.purchase.purchase_record_id);
 assert.deepEqual(db,beforeReplay);
 assert.deepEqual(new Set((await lib.list("purchases")).records.map(r=>r.id)),new Set([p.id,prior.purchase.purchase_record_id]));
 assert.equal((await lib.list("inventoryPurchases")).records.reduce((sum,r)=>sum+r.weightG,0),500);
 assert.equal((await lib.list("vendors")).records.length,2);
 const recipe=await lib.saveRecipe({operationId:"native-recipe",input:recipeInput,publishedAt});
 assert.equal(db.get("recipes/"+recipe.id).fields.owner_user_id.stringValue,accountId);
 const next=await lib.saveRecipe({operationId:"native-edit",input:{...recipeInput,doseG:"25"},publishedAt,parentId:recipe.id});
 assert.equal(next.form.versionNo,2);
 const count=writes.length;
 assert.equal((await lib.saveRecipe({operationId:"native-edit",input:{...recipeInput,doseG:"25"},publishedAt,parentId:recipe.id})).replayed,true);
 assert.equal(writes.length,count);
 const previous=recipeRecords({owner,operationId:"prior-recipe",input:recipeInput,publishedAt});
 for(const [col,key,r] of [["recipes",previous.parent.recipe_id,previous.parent],["recipe_versions",previous.version.recipe_version_id,previous.version]])db.set(col+"/"+key,{name:root+col+"/"+key,fields:encode(r).mapValue.fields,updateTime:"2026-12-06T00:00:00Z"});
 const beforeRecipe=structuredClone(db);
 assert.equal((await lib.saveRecipe({operationId:"prior-recipe",input:recipeInput,publishedAt})).id,previous.parent.recipe_id);
 assert.deepEqual(db,beforeRecipe);
 assert.equal((await lib.list("recipes")).records.length,2);
 account={...accountProof,ownerUserId:otherId};legacy=null;
 assert.equal((await lib.list("purchases")).records.length,0);assert.equal((await lib.list("recipes")).records.length,0);
 await assert.rejects(lib.createPurchase({operationId:"foreign-purchase",input:purchase}));
 await assert.rejects(lib.saveRecipe({operationId:"foreign-recipe",input:recipeInput,publishedAt,parentId:recipe.id}),/LIBRARY_CONFLICT/);
 assert.equal(writes.length,count);
 account=accountProof;legacy=owner;
 const lot=await lib.createLot({operationId:"native-lot",input:{beanId:a.id,code:"L2026",harvestYear:"2026",harvestPeriod:"",producerLotRef:"",processingLotRef:"",process:"honey"}});
 const reg={beanId:a.id,vendorId:null,vendorName:"V",productName:"AA",sku:"AA1",packageWeightG:250,roastLevel:"medium",originGrade:"AA",cuppingNotes:"Citrus",details:{cuppingScore:"85/100"},source:{url:"https://example.invalid/product",capturedText:"Reported seller text"}};
 const product=await lib.createProduct({operationId:"native-product",input:reg});
 const view=(await lib.list("products")).records.find(r=>r.id===product.id);assert.equal(view.evidence[0].excerpt,reg.source.capturedText);
 const profile=await lib.appendProductProfile({operationId:"native-profile",input:{productId:product.id,expectedProfileId:product.profileVersionId,cuppingNotes:"Berry",details:{}}});
 assert.equal(profile.version,2);
 const selected={vendorProductId:product.id,profileVersionId:profile.profileVersionId,packageCount:1,purchase:{...purchase,coffeeLotId:lot.id,seller:"V",product:"AA",roastDate:"2026-12-04"},roast:{mode:"new",roasterName:"V",roastLevel:"medium",batchCode:"R1"}};
 const result=await lib.createSelectedPurchase({operationId:"selected-native",input:selected});
 assert.equal((await lib.createSelectedPurchase({operationId:"selected-native",input:selected})).replayed,true);
 assert.equal((await lib.list("lots")).records[0].id,lot.id);assert.equal((await lib.list("roasts")).records.length,1);
 assert.equal((await lib.list("purchases")).records.find(r=>r.id===result.id).form.roastDate,"2026-12-04");
 for(const [col,id] of [["coffee_lots",lot.id],["vendor_products",product.id],["vendor_product_profile_versions",profile.profileVersionId],["purchase_records",result.id]]){const f=db.get(col+"/"+id).fields;assert.equal(f.owner_user_id.stringValue,accountId);assert.equal(Object.hasOwn(f,"owner_actor_id"),false);}
 account={...accountProof,ownerUserId:otherId};legacy=null;assert.equal((await lib.list("products")).records.length,0);await assert.rejects(lib.createSelectedPurchase({operationId:"foreign-selected",input:selected}));
});

 test("first Library commit guard accepts only exact route-specific create batches and versioned recipe parent updates",()=>{
 const w=(col,key,field,pre={exists:false})=>({update:{name:root+col+"/"+key,fields:{[field]:{stringValue:key}}},currentDocument:pre});
 const body=writes=>JSON.stringify({transaction:"synthetic",writes});
 const bean=w("bean_masters","b","bean_id"),vendor=w("vendors","v","vendor_id"),product=w("vendor_products","p","vendor_product_id"),purchase=w("purchase_records","p","purchase_record_id"),recipe=w("recipes","r","recipe_id"),version=w("recipe_versions","v","recipe_version_id");
 assert.doesNotThrow(()=>assertFirstLibraryCommitScope("bean",body([bean])));
 assert.doesNotThrow(()=>assertFirstLibraryCommitScope("purchase",body([vendor,product,purchase])));
 assert.doesNotThrow(()=>assertFirstLibraryCommitScope("recipe",body([recipe,version])));
 assert.doesNotThrow(()=>assertFirstLibraryCommitScope("recipe",body([{...recipe,currentDocument:{updateTime:"2026-12-06T00:00:00Z"}},version])));
 for(const [kind,writes] of [
  ["bean",[{delete:bean.update.name}]],
  ["bean",[w("user_accounts","a","owner_user_id")]],
  ["bean",[{...bean,currentDocument:{exists:true}}]],
  ["bean",[{...bean,currentDocument:{updateTime:"2026-12-06T00:00:00Z"}}]],
  ["bean",[{...bean,update:{...bean.update,name:bean.update.name+"/child/x"}}]],
  ["bean",[{...bean,update:{...bean.update,fields:{bean_id:{stringValue:"different"}}}}]],
  ["bean",[{...bean,updateTransforms:[]}]],
  ["purchase",[vendor,vendor,purchase]],["purchase",[vendor,purchase]],
  ["recipe",[recipe,{...version,currentDocument:{updateTime:"2026-12-06T00:00:00Z"}}]],
  ["recipe",[recipe,{...version,currentDocument:{exists:true}}]],
  ["recipe",[recipe,{...version,update:{...version.update,name:root+"identity_crosswalks/v"}}]]
 ])assert.throws(()=>assertFirstLibraryCommitScope(kind,body(writes)),/LIBRARY_COMMIT_SCOPE/);
 assert.throws(()=>assertFirstLibraryCommitScope("bean",JSON.stringify({transaction:"synthetic",writes:[bean],extra:true})),/LIBRARY_COMMIT_SCOPE/);
});
