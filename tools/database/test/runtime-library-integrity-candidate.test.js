import test from "node:test";
import assert from "node:assert/strict";
import {createRuntimeLibraryIntegrityCandidate,createRuntimeLibraryIntegrityRouterCandidate,createRuntimeReleaseCandidate,assertIntegrityRuntimeCommit} from "../src/runtime-library-integrity-candidate.mjs";
import {fixture as purchaseFixture,uid as purchaseUid} from "./purchase-correction-app-fixture.mjs";
import {fixture as beanFixture,uid as beanUid} from "./bean-edit-fixture.mjs";
const origin="https://ohyaksa.github.io",base="https://runtime.invalid/v1/library-integrity/",root="projects/brewmap-next/databases/(default)/documents/";
const env={BREWMAP_ALLOWED_ORIGIN:origin,FIREBASE_PROJECT_ID:"brewmap-next",FIRESTORE_SERVICE_ACCOUNT_EMAIL:"synthetic-only",FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY:"synthetic-only",FIREBASE_WEB_API_KEY:"synthetic-only",
 BM_LIBRARY_INTEGRITY_ROOT_REVIEWED:"true",BM_LIBRARY_INTEGRITY_IAM_REVIEWED:"true",BM_LIBRARY_INTEGRITY_RECOVERY_REVIEWED:"true",BM_LIBRARY_INTEGRITY_CUTOVER_REVIEWED:"true",BM_LIBRARY_INTEGRITY_EFFECTIVE_VIEW_REQUIRED:"true",
 BM_LIBRARY_INTEGRITY_CORRECTION_READ_ENABLED:"true",BM_LIBRARY_INTEGRITY_CORRECTION_WRITE_ENABLED:"true",BM_LIBRARY_INTEGRITY_BEAN_READ_ENABLED:"true",BM_LIBRARY_INTEGRITY_BEAN_WRITE_ENABLED:"true",
 BM_LIBRARY_PURCHASE_WRITE_ENABLED:"true",BM_LIBRARY_SELECTED_PURCHASE_WRITE_ENABLED:"true"};
function make(f,uid){
 let auth=0,network=0,clients=0,disabled=false;
 const dispatch=createRuntimeLibraryIntegrityCandidate({mode:"isolated_runtime_integrity_test",validateDefinition:f.validateDefinition,
  createAuth:()=>({verifyFirebaseIdToken:async token=>{auth++;assert.equal(token,"synthetic");return {uid,claims:{auth_time:7}};},getFirestoreAccessToken:()=>assert.fail("fixture only")}),
  fetchImpl:async(url,init)=>{network++;assert.equal(new URL(url).origin,"https://identitytoolkit.googleapis.com");assert.equal(init.redirect,"error");return Response.json({users:[{localId:uid,validSince:"7",disabled}]});},
  createClient:o=>{clients++;assert.equal(o.projectId,"brewmap-next");return f.client;},
  createBinding:()=>({resolveAccountOwnerInTransaction:f.scope,resolveLegacyRecordOwnerInTransaction:f.scope,resolveAccountRecordScopeInTransaction:f.scope}),now:()=>Date.parse("2026-12-15T00:00:00Z")});
 return {dispatch,counts:()=>[auth,network,clients],disable:()=>{disabled=true;}};
}
const req=(p,body={},method="POST",requestOrigin=origin)=>new Request(base+p,{method,headers:{origin:requestOrigin,authorization:"Bearer synthetic","content-type":"application/json"},...(method==="POST"?{body:JSON.stringify(body)}:{})});
test("unmounted runtime defaults closed before auth, preflight is scoped, revoked identity and old paths fail closed",async()=>{
 const f=purchaseFixture(),m=make(f,purchaseUid);
 assert.equal((await m.dispatch(req("correction/read-mixed"),{BREWMAP_ALLOWED_ORIGIN:origin})).status,503);
 assert.equal((await m.dispatch(req("correction/create-purchase"),{...env,BM_LIBRARY_INTEGRITY_CORRECTION_WRITE_ENABLED:"false"})).status,503);
 assert.equal((await m.dispatch(req("correction/create-purchase"),{...env,BM_LIBRARY_INTEGRITY_EFFECTIVE_VIEW_REQUIRED:"false"})).status,503);
 assert.equal((await m.dispatch(req("bean-edit/write"),{...env,BM_LIBRARY_INTEGRITY_BEAN_WRITE_ENABLED:"false"})).status,503);
 assert.equal((await m.dispatch(req("correction/read-mixed",{},"OPTIONS"),env)).status,204);
 assert.equal((await m.dispatch(req("correction/read-mixed",{},"POST","https://other.invalid"),env)).status,403);
 assert.deepEqual(m.counts(),[0,0,0]);
 let ordinary=0;const router=createRuntimeLibraryIntegrityRouterCandidate({integrity:m.dispatch,ordinaryLibrary:()=>{ordinary++;return new Response("ordinary");}});
 const old=new Request("https://runtime.invalid/v1/library?kind=purchases",{headers:{origin}});
 assert.equal((await router(old,{})).status,200);assert.equal((await router(old,env)).status,503);
 assert.equal((await router(old,{...env,BM_LIBRARY_INTEGRITY_CORRECTION_READ_ENABLED:"false",BM_LIBRARY_INTEGRITY_CORRECTION_WRITE_ENABLED:"false"})).status,503);
 assert.equal((await router(new Request("https://runtime.invalid/v1/library/purchases",{method:"POST",headers:{origin}}),env)).status,503);
 assert.equal(ordinary,1);
 m.disable();assert.equal((await m.dispatch(req("correction/read-mixed"),env)).status,401);assert.deepEqual(m.counts(),[1,1,0]);assert.equal(f.commits(),0);
});
test("runtime candidate reuses Firebase identity, scoped B create/readback/guard and existing bean editor through injected transports",async()=>{
 const f=purchaseFixture(),m=make(f,purchaseUid);
 const before=await m.dispatch(req("correction/read-mixed"),env);assert.equal(before.status,200);assert.equal((await before.json()).inventory.length,2);
 const creation=await m.dispatch(req("correction/create-purchase",{operationId:"runtime-new",input:{...f.input,product:"Runtime synthetic",quantity:125}}),env);
 assert.equal(creation.status,200);const receipt=await creation.json();
 const corrected=await m.dispatch(req("correction/write",{purchaseId:receipt.id,operationId:"runtime-fix",expectedRevision:0,changes:{quantity:250,unit:"g",amount:"18000",currency:"KRW"},reason:"Synthetic only",confirmed:true}),env);
 assert.equal(corrected.status,200);
 const result=await m.dispatch(req("correction/write",{purchaseId:f.purchaseId,operationId:"runtime-fix-existing",expectedRevision:0,changes:{quantity:300,unit:"g",amount:"24000",currency:"KRW"},reason:"Synthetic only",confirmed:true}),env);
 assert.equal(result.status,200);
 const list=await m.dispatch(req("correction/read-mixed"),env);assert.equal(list.status,200);
 const data=await list.json();assert.equal(data.projections.find(p=>p.purchase.id===f.purchaseId).purchase.pricePer100,8000);
 assert.equal(data.projections.find(p=>p.purchase.id===receipt.id).correction.revision,1);
 const b=beanFixture(),bm=make(b,beanUid);
 const read=await bm.dispatch(req("bean-edit/read",{beanId:b.bean.bean_id}),env);assert.equal(read.status,200);
 const snap=await read.json(),save=await bm.dispatch(req("bean-edit/write",{beanId:snap.id,expectedRevision:snap.revision,operationId:"runtime-bean-edit",changes:{region:"Synthetic region"},source:null}),env);
 assert.equal(save.status,200);assert.equal((await b.editor.read(snap.id)).region,"Synthetic region");
});
test("wire commit scope independently rejects wrong collection, raw purchase update, identity fields and read-route commit",()=>{
 const wire=(writes)=>JSON.stringify({transaction:"synthetic",writes});
 const create=(c,k,field)=>({update:{name:root+c+"/"+k,fields:{[field]:{stringValue:k}}},currentDocument:{exists:false}});
 const purchase=create("purchase_records","p","purchase_record_id"),vendor=create("vendors","v","vendor_id"),product=create("vendor_products","v","vendor_product_id"),head=create("isolated_correction_heads","h","id");
 assert.doesNotThrow(()=>assertIntegrityRuntimeCommit("create",wire([purchase,vendor,product,head])));
 assert.doesNotThrow(()=>assertIntegrityRuntimeCommit("selected",wire([purchase])));
 const roast=create("roast_batches","r","roast_batch_id");
 assert.doesNotThrow(()=>assertIntegrityRuntimeCommit("selected",wire([purchase,roast])));
 assert.throws(()=>assertIntegrityRuntimeCommit("selected",wire([roast])),/SCOPE/);
 assert.throws(()=>assertIntegrityRuntimeCommit("selected",wire([purchase,{...roast,currentDocument:{updateTime:"2026-12-15T00:00:00Z"}}])),/SCOPE/);
 assert.throws(()=>assertIntegrityRuntimeCommit("create",wire([purchase,vendor,product,create("user_accounts","h","id")])),/SCOPE/);
 assert.throws(()=>assertIntegrityRuntimeCommit("selected",wire([{...purchase,currentDocument:{updateTime:"2026-12-15T00:00:00Z"}}])),/SCOPE/);
 assert.throws(()=>assertIntegrityRuntimeCommit("read",wire([purchase])),/SCOPE/);
 const bean={update:{name:root+"bean_masters/b",fields:{canonical_name:{stringValue:"Synthetic"}}},updateMask:{fieldPaths:["canonical_name"]},currentDocument:{updateTime:"2026-12-15T00:00:00Z"}};
 assert.doesNotThrow(()=>assertIntegrityRuntimeCommit("beanWrite",wire([bean])));
 assert.throws(()=>assertIntegrityRuntimeCommit("beanWrite",wire([{...bean,update:{...bean.update,fields:{owner_user_id:{stringValue:"x"}}},updateMask:{fieldPaths:["owner_user_id"]}}])),/SCOPE/);
});

test("selected creation receipt validates exact selection while the mixed excluded row remains identical to the ordinary verified row",async()=>{
 const f=purchaseFixture(),m=make(f,purchaseUid);
 const options=await m.dispatch(req("correction/purchase-options",{beanId:f.beanId}),env);
 assert.equal(options.status,200);const opt=(await options.json()).products.find(x=>x.id===f.registeredProductId);
 const input={vendorProductId:opt.id,profileVersionId:opt.profileVersionId,packageCount:1,purchase:{...f.input,seller:opt.vendorName,product:opt.name,coffeeLotId:f.lotId,quantity:250}};
 const first=await m.dispatch(req("correction/create-selected",{operationId:"selected-proof",input}),env);
 assert.equal(first.status,200);const receipt=await first.json();
 assert.deepEqual(receipt.selection,{vendorProductId:input.vendorProductId,profileVersionId:input.profileVersionId,packageCount:1});
 const replay=await m.dispatch(req("correction/create-selected",{operationId:"selected-proof",input}),env);
 assert.deepEqual(await replay.json(),{...receipt,replayed:true});assert.equal(f.commits(),1);
 const mixed=await m.dispatch(req("correction/read-mixed"),env),data=await mixed.json();
 const {createOwnerLibrary}=await import("../src/owner-library-worker.mjs");
 const library=createOwnerLibrary({client:f.client,uid:purchaseUid,resolveOwner:()=>assert.fail("legacy auth"),resolveAccountOwner:f.scope,resolveLegacyRecordOwner:f.scope,resolveAccountRecordScope:f.scope,accountNativeLibrary:true,validateDefinition:f.validateDefinition});
 const raw=(await library.list("purchases")).records.find(p=>p.id===receipt.id);
 assert.deepEqual(data.purchases.find(p=>p.id===receipt.id),raw);
 assert.ok(!data.projections.some(p=>p.purchase.id===receipt.id));
});


test("unmounted complete Runtime delegates only unaffected routes and never falls back after disabling correction reads",async()=>{
 let calls=0;
 const dispatch=createRuntimeReleaseCandidate({mode:"isolated_runtime_integrity_test",ordinaryRuntime:()=>{calls++;return new Response("ordinary");},validateDefinition:()=>true,fetchImpl:()=>assert.fail("disabled candidate must not use network")});
 const r=path=>new Request("https://runtime.invalid"+path,{headers:{origin}});
 assert.equal(await (await dispatch(r("/v1/library?kind=recipes"),env)).text(),"ordinary");
 const off={...env,BM_LIBRARY_INTEGRITY_CORRECTION_READ_ENABLED:"false",BM_LIBRARY_INTEGRITY_CORRECTION_WRITE_ENABLED:"false"};
 for(const path of ["/v1/library?kind=purchases","/v1/library?kind=inventoryPurchases","/v1/library?kind=inventoryUsage","/v1/library/purchases","/v1/library/selected-purchases"])
  assert.equal((await dispatch(r(path),off)).status,503);
 assert.equal((await dispatch(req("correction/read-mixed"),off)).status,503);
 assert.equal(calls,1);
});


test("replacement purchase writes cannot bypass existing direct or selected capability gates",async()=>{
 const f=purchaseFixture(),m=make(f,purchaseUid);
 for(const [path,flag] of [["correction/create-purchase","BM_LIBRARY_PURCHASE_WRITE_ENABLED"],["correction/create-selected","BM_LIBRARY_SELECTED_PURCHASE_WRITE_ENABLED"]]){
  for(const value of [undefined,"false","TRUE"]){
   const response=await m.dispatch(req(path),{...env,[flag]:value});
   assert.equal(response.status,503);
   assert.deepEqual(await response.json(),{error:"INTEGRITY_DISABLED"});
  }
 }
 assert.deepEqual(m.counts(),[0,0,0]);assert.equal(f.commits(),0);
});
