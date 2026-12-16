// Test-only rehearsal: native Firestore values and paths preserved through the
// existing JSON backup package. No production target or credentials accepted.
import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID,createHash} from "node:crypto";
import {createIsolatedAnchoredPurchaseCreator} from "../src/purchase-correction-genesis-candidate.mjs";
import {createIsolatedCutoverTransaction,cutoverProvenanceId} from "../src/purchase-correction-cutover-transaction-candidate.mjs";
import {createIsolatedBPurchaseCorrectionRuntime} from "../src/purchase-correction-b-runtime-candidate.mjs";
import {createIsolatedBeanEditor} from "../src/bean-edit-candidate.mjs";
import {collectIsolatedPersonalLibrary,reviewIsolatedPersonalLibrary} from "../src/purchase-correction-personal-library-candidate.mjs";
import {createIsolatedLibraryCustody,reviewIsolatedLibraryCustody} from "../src/purchase-correction-library-custody-candidate.mjs";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {readFileSync} from "node:fs";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {createFirestoreRestTransactionClient} from "../src/firestore-rest-transaction-client.mjs";
import {createOwnerLibrary} from "../src/owner-library-worker.mjs";
import {readCorrectionAudits} from "../src/purchase-correction-audit-candidate.mjs";
import {correctionAnchorId,verifyCorrectionAnchor} from "../src/purchase-correction-integrity-candidate.mjs";
import {createIsolatedCorrectionFirestorePort,createIsolatedCorrectionEndpoint} from "../src/purchase-correction-server-candidate.mjs";
import {createIsolatedMixedCorrectionReader} from "../src/purchase-correction-mixed-read-candidate.mjs";
import {createUserAccountActorBindingAdapter} from "../src/user-account-actor-binding.mjs";
import {deriveCandidateOwnerId} from "../src/identity-credential-policy-v2.mjs";
import {createBackupPackage,verifyBackupPackage,writeBackupPackageFile,readBackupPackageFile,restoreBackupDryRun} from "../src/backup-package.js";
const PROJECT="demo-brewmap-next",ROOT="projects/"+PROJECT+"/databases/(default)/documents/",LOGICAL="projects/brewmap-next/databases/(default)/documents/";
const allowed=["actors","identity_crosswalks","user_accounts","bean_masters","coffee_lots","vendors","vendor_products","vendor_product_profile_versions","sources","source_evidence","roast_batches","purchase_records","recipes","recipe_versions","audit_events","brew_sessions","extraction_measurements","isolated_correction_heads"];
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const need=x=>assert.ok(x);
const schema=JSON.parse(readFileSync(new URL("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC4.json",import.meta.url),"utf8"));
const ajv=new Ajv2020({strict:false,allErrors:true,multipleOfPrecision:8});addFormats(ajv);ajv.addSchema(schema);
const validate=(name,value)=>ajv.getSchema(schema.$id+(name==="Source"?"#/properties/collections/properties/sources/items":name==="SourceEvidence"?"#/properties/collections/properties/source_evidence/items":name==="Recipe"?"#/properties/collections/properties/recipes/items":name==="RecipeVersion"?"#/properties/collections/properties/recipe_versions/items":"#/$defs/"+name))?.(value)===true;
function origin(name){const url=new URL("http://"+process.env[name]);need(url.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(url.hostname)&&url.port&&url.pathname==="/"&&!url.search&&!url.hash&&!url.username&&!url.password);return url.origin;}
const S=stringValue=>({stringValue});
const key=Uint8Array.from({length:32},(_,i)=>i);
const date="2026-12-06T00:00:00.000Z";
const recipe={name:"Synthetic recipe",brewMethod:"Pour-over",doseG:"20",contactWaterG:"300",bypassWaterG:"",waterTempC:"93",brewTimeSeconds:"150",grinderSetting:"14",grinderScale:"Encore",equipmentNote:"Synthetic only"};
const bean={name:"Synthetic bean",country:"Kenya",region:"",farm:"",producer:"",varieties:"SL28",process:"washed",altitude:"1800~2000m"};
async function libraryFixture(cutoverOnly){
 const firestore=origin("FIRESTORE_EMULATOR_HOST"),auth=origin("FIREBASE_AUTH_EMULATOR_HOST"),accounts=[];
 const api=firestore+"/v1/"+ROOT;
 const names=["library_test_"+randomUUID(),"library_test_"+randomUUID(),"library_cutover_test_"+randomUUID()];
 const cutoverNamespace=names[2];
 const allowedIn=(n,c)=>allowed.includes(c)||c==="isolated_correction_cutovers";
 const parent=n=>"library_emulator_runs/"+n;
 const paths=new Set();
 const client=createFirestoreRestTransactionClient({projectId:PROJECT,apiRoot:firestore+"/v1",getAccessToken:async()=>"owner",maxAttempts:3,fetchImpl:(url,init)=>{
  const u=new URL(url);need(u.origin===firestore&&u.pathname.startsWith("/v1/projects/"+PROJECT+"/databases/(default)/documents"));
  return fetch(url,{...init,redirect:"error"});
 }});
 function path(n,p){need(names.includes(n));const [c,i,...extra]=p.split("/");need(!extra.length&&allowedIn(n,c)&&id(i));return parent(n)+"/"+p;}
 async function authRequest(action,body){const r=await fetch(auth+"/identitytoolkit.googleapis.com/v1/accounts:"+action+"?key=demo-api-key",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),redirect:"error"});need(r.ok);return r.json();}
 async function signup(n,canonical,actor){
  const a=await authRequest("signUp",{email:randomUUID()+"@brewmap.local",password:"Synthetic-only-123!",returnSecureToken:true});accounts.push(a.idToken);
  const uid=a.localId,owner=deriveCandidateOwnerId({loginId:canonical,keyBytes:key});
  for(const [p,fields] of [
   ["identity_crosswalks/"+uid,{auth_uid:S(uid),owner_user_id:S(owner),provisioning_request_id:S("prv_"+randomUUID()),created_at:{timestampValue:date}}],
   ["user_accounts/"+owner,{owner_user_id:S(owner),canonical_user_id:S(canonical),auth_uid:S(uid),account_lifecycle_status:S("ACTIVE"),actor_id:actor===null?{nullValue:null}:S(actor)}],
   ...(actor===null?[]:[["actors/"+actor,{actor_id:S(actor),actor_type:S("person"),display_name:S("Synthetic"),status:S("active"),created_at:S(date)}]])
  ]){
   const physical=path(n,p);paths.add(physical);
   const r=await fetch(api+physical,{method:"PATCH",headers:{authorization:"Bearer owner","content-type":"application/json"},body:JSON.stringify({fields}),redirect:"error"});need(r.ok);
  }
  return {...a,uid,owner,actor};
 }
 // Test seam translates only explicit paths to the isolated emulator namespace.
 // No production endpoint is contacted; the library implementation itself is unchanged.
 function port(n,attempts=1){
  const prefix=ROOT+parent(n)+"/";
  const logical=d=>{if(d===null)return null;need(d.name.startsWith(prefix));const p=d.name.slice(prefix.length);path(n,p);return {...d,name:LOGICAL+p};};
  return {runTransaction:work=>client.runTransaction(tx=>work({
   getDocument:async({documentPath})=>logical(await tx.getDocument({documentPath:path(n,documentPath)})),
   runQuery:async({collectionId,structuredQuery})=>{
    need(allowedIn(n,collectionId)&&structuredQuery?.from?.length===1&&structuredQuery.from[0].collectionId===collectionId);
    const q=structuredClone(structuredQuery);
    for(const v of q.startAt?.values??[])if(v.referenceValue){need(v.referenceValue.startsWith(LOGICAL));v.referenceValue=ROOT+path(n,v.referenceValue.slice(LOGICAL.length));}
    return (await tx.runQuery({parentDocumentPath:parent(n),collectionId,structuredQuery:q})).map(logical);
   },
   stageWrite:w=>{need(w.update.name.startsWith(LOGICAL));const p=path(n,w.update.name.slice(LOGICAL.length));paths.add(p);tx.stageWrite({...w,update:{...w.update,name:ROOT+p}});}
  }),{attempts})};
 }
 async function ownerBinding(n,a,attempts=1){
  const lookup=await authRequest("lookup",{idToken:a.idToken});need(lookup.users?.length===1&&lookup.users[0].localId===a.uid);
  const transactionClient=port(n,attempts),binding=createUserAccountActorBindingAdapter({transactionClient,writeMode:"disabled",verifyCandidateV2Identity:({canonicalUserId,ownerUserId})=>deriveCandidateOwnerId({loginId:canonicalUserId,keyBytes:key})===ownerUserId,locators:{userAccountsByActorIdQuery:({actorId})=>({collectionId:"user_accounts",structuredQuery:{from:[{collectionId:"user_accounts"}],where:{fieldFilter:{field:{fieldPath:"actor_id"},op:"EQUAL",value:S(actorId)}}}})},mappers:{
   userAccountFromDocument:d=>({ownerUserId:d.fields.owner_user_id.stringValue,canonicalUserId:d.fields.canonical_user_id.stringValue,authUid:d.fields.auth_uid.stringValue,actorId:d.fields.actor_id?.stringValue??null,lifecycleStatus:d.fields.account_lifecycle_status.stringValue}),
   actorMasterFromDocument:d=>({actorId:d.fields.actor_id.stringValue,actorType:d.fields.actor_type.stringValue,status:d.fields.status.stringValue}),mapActorBindingUpdate:()=>{throw Error("NO_IDENTITY_WRITES");}
  }});
  return {transactionClient,binding};
 }
 async function library(n,a,accountNativeLibrary=false){
  const {transactionClient,binding}=await ownerBinding(n,a);
  return createOwnerLibrary({client:transactionClient,uid:a.uid,resolveOwner:accountNativeLibrary?()=>{throw Error("ACTOR_LOOKUP_FORBIDDEN");}:args=>binding.resolveOwnerActorInTransaction(args),resolveAccountOwner:args=>binding.resolveAccountOwnerInTransaction(args),resolveLegacyRecordOwner:args=>binding.resolveLegacyRecordOwnerInTransaction(args),resolveAccountRecordScope:args=>binding.resolveAccountRecordScopeInTransaction(args),accountNativeLibrary,validateDefinition:validate,now:()=>Date.parse(date)});
 }
 // The reusable candidate is now exercised through an authenticated HTTP-shaped
 // boundary using actual Auth Emulator lookup and the existing scoped transport.
 async function correction(n,a,failHeadCas=false,useBComposition=false){
  const {transactionClient:baseClient,binding}=await ownerBinding(n,a,3);
  const transactionClient=failHeadCas?{runTransaction:work=>baseClient.runTransaction(tx=>work({...tx,stageWrite:w=>tx.stageWrite(w.update.name.includes("/isolated_correction_heads/")?{...w,currentDocument:{updateTime:"2000-01-01T00:00:00.000Z"}}:w)}))}:baseClient;
  const openPort=uid=>({...createIsolatedCorrectionFirestorePort({mode:"isolated_anchor_test",client:transactionClient,uid,resolveAccountOwner:args=>binding.resolveAccountOwnerInTransaction(args),validateDefinition:validate}),readMixed:createIsolatedMixedCorrectionReader({mode:"isolated_anchor_test",client:transactionClient,uid,resolveAccountOwner:args=>binding.resolveAccountOwnerInTransaction(args),resolveLegacyRecordOwner:args=>binding.resolveLegacyRecordOwnerInTransaction(args),resolveAccountRecordScope:args=>binding.resolveAccountRecordScopeInTransaction(args),validateDefinition:validate,now:()=>date})});
  const authenticate=async token=>{const lookup=await authRequest("lookup",{idToken:token});need(lookup.users?.length===1);return lookup.users[0].localId;};
  const endpoint=useBComposition?createIsolatedBPurchaseCorrectionRuntime({mode:"isolated_b_runtime_test",readEnabled:true,writeEnabled:true,authenticate,
   client:transactionClient,resolveAccountOwner:args=>binding.resolveAccountOwnerInTransaction(args),
   resolveLegacyRecordOwner:args=>binding.resolveLegacyRecordOwnerInTransaction(args),
   resolveAccountRecordScope:args=>binding.resolveAccountRecordScopeInTransaction(args),validateDefinition:validate,now:()=>date}).dispatch:createIsolatedCorrectionEndpoint({mode:"isolated_anchor_test",enabled:true,authenticate,openPort,validateDefinition:validate,now:()=>date});
  const send=async(action,body,token=a.idToken)=>endpoint(new Request("https://isolated.invalid/isolated/correction/"+action,{method:"POST",headers:{"content-type":"application/json",...(token?{authorization:"Bearer "+token}:{})},body:JSON.stringify(body)}));
  const invoke=async(action,body)=>{const response=await send(action,body),result=await response.json();if(!response.ok)throw Error(result.error);return result;};
  return {correct:request=>invoke("write",request),readProjection:purchaseId=>invoke("read",{purchaseId}),listNative:()=>invoke("list-native",{}),readMixed:()=>invoke("read-mixed",{}),send,provisionFixture:purchaseId=>openPort(a.uid).runTransaction(async tx=>{
   const ctx=await tx.readVerifiedPurchase(purchaseId),history=await tx.readCompleteCorrectionHistory(ctx);
   const view=readCorrectionAudits(ctx,history.rows).view;
   assert.equal(view.revision,0);
   assert.equal(await tx.readAnchor(correctionAnchorId(a.owner,purchaseId)),null);
   return tx.createInitialAnchor({mode:"isolated_verified_baseline",ownerUserId:a.owner,purchaseId,revision:0,originalHash:view.originalHash});
  }),review:purchaseId=>openPort(a.uid).runTransaction(async tx=>{const ctx=await tx.readVerifiedPurchase(purchaseId),history=await tx.readCompleteCorrectionHistory(ctx);return verifyCorrectionAnchor(ctx,history,await tx.readAnchor(correctionAnchorId(ctx.verifiedOwnerUserId,purchaseId))).view;})};
 }
 async function snapshot(n){
  return (await client.runTransaction(async tx=>{
   const rows={};
   for(const c of allowed){const docs=await tx.runQuery({parentDocumentPath:parent(n),collectionId:c});rows[c]=docs.map(d=>{
    const prefix=ROOT+parent(n)+"/";need(d.name.startsWith(prefix));const relativePath=d.name.slice(prefix.length);path(n,relativePath);
    return {relativePath,fields:d.fields};
   }).sort((a,b)=>a.relativePath.localeCompare(b.relativePath));}
   return rows;
  })).result;
 }
 const scratch=await mkdtemp(join(tmpdir(),"bm-library-recovery-"));
 try{
  if(cutoverOnly){
   // First-introduction baseline rehearsal in a separate, disposable namespace.
   // The test metadata and receipt are synthetic private fixtures only.
   const cutoverInput={coffeeLotId:null,date:"2026-12-05",quantity:.25,unit:"kg",seller:"Synthetic vendor",product:"Synthetic coffee",amount:"12000",currency:"KRW",roastDate:"",bestBefore:"",memo:""};
   const cutoverAccount=await signup(cutoverNamespace,"전환시험",null);
   const cutoverLibrary=await library(cutoverNamespace,cutoverAccount,true);
   const cb=await cutoverLibrary.createBean({operationId:"cutover-bean",input:bean});
   const cutoverPurchase=await cutoverLibrary.createPurchase({operationId:"cutover-purchase",input:{...cutoverInput,beanId:cb.id}});
   const {transactionClient:cutoverClient,binding:cutoverBinding}=await ownerBinding(cutoverNamespace,cutoverAccount);
   const scope=args=>cutoverBinding.resolveAccountRecordScopeInTransaction(args);
   const beanEditor=createIsolatedBeanEditor({mode:"isolated_bean_edit_test",enabled:true,client:cutoverClient,uid:cutoverAccount.uid,resolveAccountRecordScope:scope,validateDefinition:validate,now:()=>date});
   const beanBefore=await beanEditor.read(cb.id);
   await beanEditor.edit({beanId:cb.id,expectedRevision:beanBefore.revision,operationId:"bean-edit",changes:{region:"Synthetic amended region"},source:{url:"https://example.invalid/bean",capturedText:"Synthetic evidence"}});
   assert.equal((await beanEditor.read(cb.id)).region,"Synthetic amended region");
   assert.equal((await cutoverLibrary.list("purchases")).records[0].form.beanId,cb.id);
   const receiptStore=new Map();
   const cutover=createIsolatedCutoverTransaction({mode:"isolated_cutover_transaction_test",initializationScope:"purchase_only_synthetic_rehearsal",client:cutoverClient,uid:cutoverAccount.uid,
    resolveAccountRecordScope:scope,validateDefinition:validate,now:()=>date,
    readVerifiedDeployment:async()=>({projectId:"brewmap-next",databaseId:"(default)",mainSha:"a".repeat(40),runtimeVersion:"550d8912-d241-45a6-94ae-aed19f5af6be",correctionRoutesDisabled:true}),
    loadIndependentReceipt:async({ownerUserId,manifestId})=>{assert.equal(ownerUserId,cutoverAccount.owner);return receiptStore.get(manifestId);},
    authorizeInitialization:async()=>true});
   const original=await cutoverClient.runTransaction(tx=>tx.getDocument({documentPath:"purchase_records/"+cutoverPurchase.id}));
   const capture=await cutover.capture({manifestId:"cutover-emulator"});
   receiptStore.set(capture.receipt.manifestId,capture.receipt);
   const cutoverArgs={bytes:capture.bytes,manifestId:capture.receipt.manifestId};
   assert.equal((await cutover.review(cutoverArgs)).writeCount,0);
   assert.equal((await cutover.initialize(cutoverArgs)).writeCount,2);
   await assert.rejects(cutover.initialize(cutoverArgs),/ALREADY_INITIALIZED/);
   const provenance=await cutoverClient.runTransaction(tx=>tx.getDocument({documentPath:"isolated_correction_cutovers/"+cutoverProvenanceId(cutoverAccount.owner)}));
   assert.equal(provenance.result.fields.historicalAbsence.stringValue,"NOT_ESTABLISHED");
   const corrected=await correction(cutoverNamespace,cutoverAccount,false,true);
   const baseline=await corrected.readProjection(cutoverPurchase.id);
   assert.equal(baseline.correction.revision,0);
   await corrected.correct({purchaseId:cutoverPurchase.id,operationId:"price-cutover",expectedRevision:0,changes:{quantity:cutoverInput.quantity,unit:cutoverInput.unit,amount:"11000",currency:"KRW"},reason:"Synthetic correction",confirmed:true});
   const after=await corrected.readMixed();
   assert.equal(after.projections.find(p=>p.purchase.id===cutoverPurchase.id).purchase.price,11000);
   assert.deepEqual((await cutoverClient.runTransaction(tx=>tx.getDocument({documentPath:"purchase_records/"+cutoverPurchase.id}))).result,original.result);
   const personalCutover=await collectIsolatedPersonalLibrary({mode:"isolated_personal_library_test",client:cutoverClient,uid:cutoverAccount.uid,
    resolveAccountRecordScope:scope,validateDefinition:validate,createdAt:date,backupId:"cutover-backup"});
   const verifiedCutover=reviewIsolatedPersonalLibrary({mode:"isolated_personal_library_test",bytes:personalCutover.bytes,
    trustedReceipt:personalCutover.receipt,expectedOwner:cutoverAccount.owner,validateDefinition:validate});
   assert.equal(verifiedCutover.backup.payload.records_by_collection.isolated_correction_cutovers.length,1);
   assert.equal(verifiedCutover.backup.payload.records_by_collection.isolated_correction_heads.length,1);
   assert.equal(verifiedCutover.backup.payload.records_by_collection.audit_events.length,1);
   console.log("CUTOVER_TRANSACTION_EMULATOR account_auth=PASS independent_receipt=PASS baseline_create_only=PASS duplicate_init=BLOCKED historical_absence=NOT_ESTABLISHED B_readback=PASS original_immutable=PASS bean_edit_linkage=PASS provenance_backup=PASS");
   return;
  }
  const [source,target]=names;
  const a=await signup(source,"연구용","actor_a"),b=await signup(source,"다른계정","actor_b");
  const first=await library(source,a),other=await library(source,b);
  const saved=await first.createBean({operationId:"b1",input:bean});
  const completeBean={...bean,name:"Complete reported bean",region:"Nyeri",farm:"Synthetic farm"};
  const complete=await first.createBean({operationId:"complete1",input:completeBean});
  const duplicateBean=await first.createBean({operationId:"complete2",input:completeBean});assert.equal(duplicateBean.duplicateCandidate,true);assert.equal(duplicateBean.id,complete.id);
  const input={beanId:saved.id,coffeeLotId:null,date:"2026-12-05",quantity:.25,unit:"kg",seller:"Synthetic vendor",product:"Synthetic coffee",amount:"12000",currency:"KRW",roastDate:"2026-12-01",bestBefore:"2027-01-01",memo:"Preserve raw input"};
  const p=await first.createPurchase({operationId:"p1",input});
  const r=await first.saveRecipe({operationId:"r1",input:recipe,publishedAt:date});
  const v2=await first.saveRecipe({operationId:"r2",parentId:r.id,input:{...recipe,doseG:"25"},publishedAt:date});
  assert.equal(v2.form.versionNo,2);assert.equal((await first.createPurchase({operationId:"p1",input})).replayed,true);
  assert.deepEqual((await first.list("purchases")).records[0].form,p.form);
  const registered=await first.createProduct({operationId:"product1",input:{beanId:saved.id,vendorId:null,vendorName:"Pre-registered vendor",productName:"Synthetic AA",sku:"PRE-AA",packageWeightG:200,roastLevel:"medium",originGrade:"AA",cuppingNotes:"Citrus",details:{cuppingScore:"85/100",acidity:"4/5"},source:{url:"https://example.invalid/product",capturedText:"Synthetic excerpt"}}});
  assert.equal((await first.list("purchases")).records.length,1);
  const product=(await first.list("products")).records.find(x=>x.id===registered.id);assert.ok(product);assert.equal(product.profileVersionId,registered.profileVersionId);
  const selectedInput={vendorProductId:registered.id,profileVersionId:registered.profileVersionId,packageCount:2,purchase:{...input,quantity:400,unit:"g",seller:product.vendorName,product:product.label}};
  const selectedPurchase=await first.createSelectedPurchase({operationId:"selected-p1",input:selectedInput});
  const selectedAgain=await first.createSelectedPurchase({operationId:"selected-p2",input:selectedInput});assert.notEqual(selectedPurchase.id,selectedAgain.id);
  assert.equal((await first.createSelectedPurchase({operationId:"selected-p1",input:selectedInput})).replayed,true);
  assert.equal((await first.list("products")).records.length,2);
  assert.equal((await first.list("vendors")).records.length,2);
  assert.equal((await first.list("purchases")).records.length,3);
  const lotInput={beanId:saved.id,code:"LOT-2026-1",harvestYear:"2026",harvestPeriod:"Oct-Dec",producerLotRef:"",processingLotRef:"",process:"washed"};
  const lot=await first.createLot({operationId:"lot-one",input:lotInput});assert.equal(lot.duplicateCandidate,false);
  assert.equal((await first.createLot({operationId:"lot-two",input:lotInput})).duplicateCandidate,true);
  const profileInput={productId:registered.id,expectedProfileId:registered.profileVersionId,cuppingNotes:"Updated citrus",details:{acidity:"3/5"}};
  const appended=await first.appendProductProfile({operationId:"profile-two",input:profileInput});assert.equal(appended.version,2);
  assert.equal((await first.appendProductProfile({operationId:"profile-two",input:profileInput})).replayed,true);
  const registeredVendor=(await first.list("vendors")).records.find(v=>v.label==="Pre-registered vendor");assert.ok(registeredVendor);
  const duplicate=await first.createProduct({operationId:"duplicate-product",input:{beanId:saved.id,vendorId:registeredVendor.id,vendorName:registeredVendor.label,productName:"Synthetic AA",sku:"PRE-AA",packageWeightG:200,roastLevel:"medium",originGrade:"AA",cuppingNotes:"Different notes"}});assert.equal(duplicate.duplicateCandidate,true);
  // Concurrent independent operations: transaction query or commit contention must prevent duplicate exact LOT candidates.
  const concurrentLot={...lotInput,code:"LOT-CONCURRENT"};
  const operations=["concurrent-lot-a","concurrent-lot-b"];
  const raced=await Promise.allSettled(operations.map(operationId=>first.createLot({operationId,input:concurrentLot})));
  const resolved=[];
  for(let i=0;i<raced.length;i++){const result=raced[i];if(result.status==="fulfilled")resolved.push(result.value);else{assert.equal(result.reason?.code,"FIRESTORE_TRANSACTION_ABORTED");resolved.push(await first.createLot({operationId:operations[i],input:concurrentLot}));}}
  assert.equal(new Set(resolved.map(x=>x.id)).size,1);assert.equal(resolved.filter(x=>x.duplicateCandidate).length,1);
  const concurrentLots=(await first.list("lots")).records.filter(x=>x.code==="LOT-CONCURRENT");assert.equal(concurrentLots.length,1);
  const roastInput={...selectedInput,profileVersionId:appended.profileVersionId,purchase:{...selectedInput.purchase,coffeeLotId:lot.id},roast:{mode:"new",roasterName:"Actual roaster",roastLevel:"medium",batchCode:"RB-1"}};
  const roastPurchase=await first.createSelectedPurchase({operationId:"roast-p1",input:roastInput});
  const roast=(await first.list("roasts")).records[0];assert.ok(roast);assert.equal(roast.lotId,lot.id);
  assert.equal((await first.createSelectedPurchase({operationId:"roast-p1",input:roastInput})).replayed,true);
  const reused=await first.createSelectedPurchase({operationId:"roast-p2",input:{...roastInput,roast:{mode:"existing",id:roast.id}}});assert.notEqual(reused.id,roastPurchase.id);
  assert.equal((await first.list("roasts")).records.length,1);assert.equal((await other.list("roasts")).records.length,0);
  assert.equal((await first.list("inventoryPurchases")).records.length,5);assert.equal((await other.list("inventoryPurchases")).records.length,0);
  await assert.rejects(other.createSelectedPurchase({operationId:"selected-foreign",input:selectedInput}));
  assert.deepEqual((await first.list("recipes")).records[0].form.versions.map(v=>v.doseG),["20","25"]);
  assert.equal((await other.list("beans")).records.length,0);
  await assert.rejects(other.createPurchase({operationId:"foreign",input}));
  await assert.rejects(other.saveRecipe({operationId:"foreign",parentId:r.id,input:recipe,publishedAt:date}));
  // Catalog documents are synthetic, scoped to the same isolated Emulator namespace.
  const catBean={bean_id:"cat-bean",canonical_name:"Synthetic catalog bean",verification_status:"source_confirmed",source_evidence_refs:[],created_at:date,access_scope:"catalog",owner_actor_id:null};
  const catVendor={vendor_id:"cat-vendor",vendor_name:"Synthetic catalog vendor",status:"active",created_at:date,access_scope:"catalog",owner_actor_id:null};
  const catProduct={vendor_product_id:"cat-product",vendor_id:catVendor.vendor_id,product_name:"Synthetic catalog product",bean_id:catBean.bean_id,coffee_lot_id:null,product_status:"active",created_at:date,access_scope:"catalog",owner_actor_id:null};
  const catProfile={vendor_product_profile_version_id:"cat-profile",vendor_product_id:catProduct.vendor_product_id,version:1,profile_status:"published",created_at:date,source_evidence_refs:[],access_scope:"catalog",owner_actor_id:null};
  const encode=v=>v===null?{nullValue:null}:typeof v==="string"?S(v):typeof v==="number"?{integerValue:String(v)}:Array.isArray(v)?{arrayValue:{values:v.map(encode)}}:{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]))}};
  await port(source).runTransaction(async tx=>{
   const entries=[["bean_masters",catBean.bean_id,catBean,"BeanMaster"],["vendors",catVendor.vendor_id,catVendor,"Vendor"],["vendor_products",catProduct.vendor_product_id,catProduct,"VendorProduct"],["vendor_product_profile_versions",catProfile.vendor_product_profile_version_id,catProfile,"VendorProductProfileVersion"]];
   for(const [c,id,r,def] of entries){need(validate(def,r));need(await tx.getDocument({documentPath:c+"/"+id})===null);}
   for(const [c,id,r] of entries)tx.stageWrite({update:{name:LOGICAL+c+"/"+id,fields:encode(r).mapValue.fields},currentDocument:{exists:false}});
  });
  assert.equal((await other.list("catalogBeans")).records[0].id,catBean.bean_id);
  const cp=(await first.list("catalogProducts")).records[0];assert.equal(cp.profileVersionId,catProfile.vendor_product_profile_version_id);
  const catalogInput={vendorProductId:catProduct.vendor_product_id,profileVersionId:catProfile.vendor_product_profile_version_id,packageCount:null,purchase:{...input,beanId:catBean.bean_id,seller:catVendor.vendor_name,product:catProduct.product_name}};
  const catalogPurchase=await first.createSelectedPurchase({operationId:"catalog-purchase",input:catalogInput});
  assert.equal((await other.list("purchases")).records.length,0);
  assert.equal((await first.list("catalogProducts")).records[0].id,catProduct.vendor_product_id);
  // A distinct account has no Actor record. Both old and new namespaces
  // must survive the SAME backup and create-only restore rehearsal.
  const native=await signup(source,"새연구계정",null),nativeLib=await library(source,native,true);
  const nb=await nativeLib.createBean({operationId:"native-bean",input:{...bean,name:"Native account bean"}});
  const nl=await nativeLib.createLot({operationId:"native-lot",input:{beanId:nb.id,code:"NATIVE-LOT",harvestYear:"2026",harvestPeriod:"",producerLotRef:"",processingLotRef:"",process:"washed"}});
  const np=await nativeLib.createProduct({operationId:"native-product",input:{beanId:nb.id,vendorId:null,vendorName:"Native vendor",productName:"Native product",sku:"N-1",packageWeightG:250,roastLevel:"medium",originGrade:"AA",cuppingNotes:"Citrus",source:{url:"https://example.invalid/native",capturedText:"Synthetic evidence"}}});
  const pv=await nativeLib.appendProductProfile({operationId:"native-profile",input:{productId:np.id,expectedProfileId:np.profileVersionId,cuppingNotes:"Berry",details:{}}});
  const ni={vendorProductId:np.id,profileVersionId:pv.profileVersionId,packageCount:1,purchase:{...input,beanId:nb.id,coffeeLotId:nl.id,seller:"Native vendor",product:"Native product"},roast:{mode:"new",roasterName:"Native vendor",roastLevel:"medium",batchCode:"N-ROAST"}};
  const npr=await nativeLib.createSelectedPurchase({operationId:"native-selected",input:ni});
  const nr=await nativeLib.saveRecipe({operationId:"native-recipe",input:{...recipe,name:"Native account recipe"},publishedAt:date});
  const nativeExpected={beans:await nativeLib.list("beans"),lots:await nativeLib.list("lots"),products:await nativeLib.list("products"),purchases:await nativeLib.list("purchases"),roasts:await nativeLib.list("roasts"),recipes:await nativeLib.list("recipes")};
  assert.equal(nativeExpected.products.records[0].profileVersionId,pv.profileVersionId);assert.equal(nativeExpected.purchases.records[0].id,npr.id);assert.equal(nativeExpected.recipes.records[0].id,nr.id);
  await assert.rejects(nativeLib.createPurchase({operationId:"foreign-legacy",input}));
  // Real account-native correction, in the same isolated namespace. No Actor.
  const directRequest={operationId:"native-direct-correction",input:{...input,beanId:nb.id,seller:"Correction vendor",product:"Correction product"}};
  const genesisCreator=async(n,user,fail=false)=>{
   const {transactionClient:base,binding}=await ownerBinding(n,user,3);
   const client=fail?{runTransaction:work=>base.runTransaction(tx=>work({...tx,stageWrite:w=>tx.stageWrite(w.update.name.includes("/isolated_correction_heads/")?{...w,currentDocument:{exists:true}}:w)}))}:base;
   return createIsolatedAnchoredPurchaseCreator({mode:"isolated_purchase_genesis_test",client,uid:user.uid,resolveAccountRecordScope:args=>binding.resolveAccountRecordScopeInTransaction(args),validateDefinition:validate,now:()=>Date.parse(date)});
  };
  const creator=await genesisCreator(source,native);
  const beforeGenesis=await snapshot(source);
  await assert.rejects((await genesisCreator(source,native,true)).createPurchase(directRequest));
  assert.deepEqual(await snapshot(source),beforeGenesis);
  const direct=await creator.createPurchase(directRequest);
  assert.equal(direct.replayed,false);
  assert.equal((await creator.createPurchase(directRequest)).replayed,true);
  // Creating a direct purchase also creates its private product and vendor.
  // Preserve prior product expectations, then capture the expanded list for exact restore.
  const expandedProducts=await nativeLib.list("products");
  assert.equal(expandedProducts.records.length,nativeExpected.products.records.length+1);
  for(const prior of nativeExpected.products.records)assert.deepEqual(expandedProducts.records.find(x=>x.id===prior.id),prior);
  const addedProduct=expandedProducts.records.find(x=>!nativeExpected.products.records.some(prior=>prior.id===x.id));
  assert.equal(addedProduct.label,"Correction product");assert.equal(addedProduct.vendorName,"Correction vendor");assert.equal(addedProduct.beanId,nb.id);
  nativeExpected.products=expandedProducts;
  nativeExpected.purchases=await nativeLib.list("purchases");
  assert.ok(nativeExpected.purchases.records.some(x=>x.id===direct.id));
  const edit=await correction(source,native);
  const genesis=await edit.readProjection(direct.id);assert.equal(genesis.correction.revision,0);
  await assert.rejects(edit.provisionFixture(direct.id));
  // Schema-valid synthetic historical session/measurement records, not a
  // full timer/result-writer execution. Deliberately distinguish a planned
  // 20g dose from the measured dry dose of 30g.
  const usageId="synthetic-measured-usage";
  const usageMeasurementId="BM-MEAS-"+createHash("sha256").update(canonicalJson({owner:native.owner,sessionId:usageId}),"utf8").digest("hex");
  const sessionRecord={brew_session_id:usageId,owner_user_id:native.owner,brew_type:"single",bean_id:nb.id,purchase_record_id:direct.id,device_id:"synthetic-device",plan_snapshot:{parameters:{dose:{value:20,unit:"g"}},pour_events:[]},execution_events:[],session_status:"committed",created_at:date};
  const measurementRecord={measurement_id:usageMeasurementId,brew_session_id:usageId,owner_user_id:native.owner,measurements:{dose:{value:30,unit:"g",status:"measured",method:"scale",basis:"actual_dry_dose"}},created_at:date};
  assert.equal(validate("BrewSession",sessionRecord),true);
  assert.equal(validate("ExtractionMeasurement",measurementRecord),true);
  // Reuse the existing fixture encoder; these fixture numbers are integers.
  await port(source).runTransaction(async tx=>{
   const records=[["brew_sessions/"+usageId,sessionRecord],["extraction_measurements/"+usageMeasurementId,measurementRecord]];
   for(const [path] of records)assert.equal(await tx.getDocument({documentPath:path}),null);
   for(const [path,record] of records)tx.stageWrite({update:{name:LOGICAL+path,fields:encode(record).mapValue.fields},currentDocument:{exists:false}});
  });
  const recordedUsage=[{id:usageId,beanId:nb.id,purchaseId:direct.id,doseG:30}];
  const beforeCorrection=await snapshot(source);
  const request={purchaseId:direct.id,operationId:"price-edit-a",expectedRevision:0,changes:{quantity:.25,unit:"kg",amount:"11000",currency:"KRW"},reason:"Synthetic price correction",confirmed:true};
  const competing={...request,operationId:"price-edit-b",changes:{...request.changes,amount:"10000"}};
  assert.equal((await edit.send("read",{purchaseId:direct.id},"")).status,401);
  assert.equal((await edit.send("read",{purchaseId:direct.id},"invalid-token")).status,401);
  assert.equal((await edit.send("write",{...request,ownerUserId:native.owner})).status,400);
  assert.equal((await (await correction(source,b)).send("read",{purchaseId:direct.id})).status,403);
  const disabled=createIsolatedCorrectionEndpoint({mode:"isolated_test",authenticate:()=>{throw Error("must not authenticate");}});
  assert.equal((await disabled(new Request("https://isolated.invalid/isolated/correction/read",{method:"POST"}))).status,503);
  // Inject a stale head CAS precondition into the actual two-write commit.
  const fault=await correction(source,native,true);
  await assert.rejects(fault.correct(request));
  assert.deepEqual(await snapshot(source),beforeCorrection);
  const race=await Promise.allSettled([edit.correct(request),edit.correct(competing)]);
  assert.equal(race.filter(x=>x.status==="fulfilled").length,1,JSON.stringify(race.map(x=>x.status==="fulfilled"?{status:x.status}:{status:x.status,code:x.reason?.message})));
  const winner=race[0].status==="fulfilled"?request:competing,loser=winner===request?competing:request;
  await assert.rejects(edit.correct(loser),/REVISION_CONFLICT/);
  assert.equal((await edit.correct(winner)).replayed,true);
  await assert.rejects(edit.correct({...winner,operationId:"decrease",expectedRevision:1,changes:{...winner.changes,quantity:.1}}),/USAGE_UNVERIFIED/);
  await assert.rejects((await correction(source,b)).correct({...winner,operationId:"foreign",expectedRevision:1}));
  const effective=await edit.review(direct.id);
  assert.equal(effective.revision,1);assert.equal(effective.price,Number(winner.changes.amount));assert.equal(effective.weightG,250);
  const projection=await edit.readProjection(direct.id);
  assert.equal(projection.purchase.form.id,direct.id);
  assert.equal(projection.purchase.price,effective.price);
  assert.equal(projection.purchase.pricePer100,effective.price*100/250);
  assert.equal(projection.inventory.weightG,250);
  assert.equal(projection.correction.originalForm.amount,input.amount);
  assert.equal(projection.correction.revision,1);
  assert.equal(projection.correction.latest.reason,winner.reason);
  const increase={...winner,operationId:"weight-increase",expectedRevision:1,changes:{...winner.changes,quantity:.5}};
  await edit.correct(increase);
  const increased=await edit.readProjection(direct.id);
  assert.equal(increased.purchase.form.quantity,.5);
  assert.equal(increased.purchase.weightG,500);
  assert.equal(increased.inventory.weightG,500);
  assert.equal(increased.purchase.pricePer100,effective.price*100/500);
  assert.equal(increased.correction.originalForm.quantity,.25);
  assert.equal(increased.correction.revision,2);
  const nativeList=await edit.listNative();
  assert.equal(nativeList.scope,"account-native-only");assert.equal(nativeList.complete,true);
  assert.deepEqual(nativeList.projections,[increased]);
  assert.deepEqual(nativeList.unsupportedIds,[npr.id]);
  const foreignList=await (await correction(source,b)).listNative();
  assert.equal(foreignList.projections.some(p=>p.purchase.id===direct.id),false);
  const mixed=await edit.readMixed();
  assert.equal(mixed.complete,true);assert.equal(mixed.scope,"verified-account-record-scope");
  assert.equal(mixed.purchases.length,2);assert.equal(mixed.inventory.length,2);
  assert.deepEqual(mixed.purchases.find(x=>x.id===npr.id),nativeExpected.purchases.records.find(x=>x.id===npr.id));
  assert.equal(mixed.purchases.find(x=>x.id===direct.id).form.quantity,.5);
  assert.equal(mixed.inventory.find(x=>x.id===direct.id).weightG,500);
  assert.equal(mixed.inventory.find(x=>x.id===npr.id).weightG,250);
  assert.equal(mixed.inventory.reduce((sum,x)=>sum+x.weightG,0),750);
  assert.deepEqual(mixed.usage,recordedUsage);
  assert.equal(mixed.inventory.reduce((sum,x)=>sum+x.weightG,0)-mixed.usage.reduce((sum,x)=>sum+x.doseG,0),720);
  assert.deepEqual((await (await correction(source,b)).readMixed()).usage,[]);
  const legacyMixed=await (await correction(source,a)).readMixed();
  assert.equal(legacyMixed.purchases.length,(await first.list("purchases")).records.length);
  assert.deepEqual(legacyMixed.inventory,(await first.list("inventoryPurchases")).records);
  assert.deepEqual(legacyMixed.projections,[]);
  const finalEffective=await edit.review(direct.id);
  assert.equal((await creator.createPurchase(directRequest)).replayed,true);
  const afterCorrection=await snapshot(source);
  for(const c of allowed.filter(c=>c!=="audit_events"&&c!=="isolated_correction_heads"))assert.deepEqual(afterCorrection[c],beforeCorrection[c]);
  assert.equal(beforeCorrection.audit_events.length,0);assert.equal(afterCorrection.audit_events.length,2);
  assert.equal(afterCorrection.isolated_correction_heads.length,1);assert.equal(afterCorrection.isolated_correction_heads[0].fields.revision.integerValue,"2");
  const rows=await snapshot(source),backup=createBackupPackage({recordsByCollection:rows,schemaVersion:"RC4-native-test-only",createdAt:date});
  assert.equal(rows.actors.length,2);assert.equal(rows.user_accounts.find(x=>x.relativePath==="user_accounts/"+native.owner).fields.actor_id.nullValue,null);
  for(const [col,id] of [["bean_masters",nb.id],["coffee_lots",nl.id],["vendor_products",np.id],["purchase_records",npr.id],["recipes",nr.id]])assert.equal(rows[col].find(x=>x.relativePath===col+"/"+id).fields.owner_user_id.stringValue,native.owner);
  const filePath=join(scratch,"synthetic-library.json");await writeBackupPackageFile({backupPackage:backup,filePath});
  const loaded=(await readBackupPackageFile({filePath})).backupPackage;assert.equal(verifyBackupPackage(loaded).valid,true);
  // Bind the entire existing synthetic namespace backup to independent
  // receipt and the correction checkpoint reconstructed from its own rows.
  // Personal library collector uses the actual verified account scope and
  // bounded owner-filtered queries, never exports the namespace or auth rows.
  const collectPersonal=async(n,user)=>{
   const {transactionClient,binding}=await ownerBinding(n,user);
   return collectIsolatedPersonalLibrary({mode:"isolated_personal_library_test",client:transactionClient,uid:user.uid,resolveAccountRecordScope:args=>binding.resolveAccountRecordScopeInTransaction(args),validateDefinition:validate,createdAt:date,backupId:"synthetic-personal"});
  };
  const personal=await collectPersonal(source,native);
  const reviewedPersonal=reviewIsolatedPersonalLibrary({mode:"isolated_personal_library_test",bytes:personal.bytes,trustedReceipt:personal.receipt,expectedOwner:native.owner,validateDefinition:validate});
  const personalRows=reviewedPersonal.backup.payload.records_by_collection;
  assert.equal(reviewedPersonal.writeCount,0);assert.equal(reviewedPersonal.correctionCount,1);
  assert.deepEqual(personalRows.purchase_records.map(r=>r.relativePath).sort(),["purchase_records/"+direct.id,"purchase_records/"+npr.id].sort());
  assert.equal(personalRows.recipe_versions.length,1);assert.equal(personalRows.extraction_measurements.length,1);
  for(const c of ["actors","identity_crosswalks","user_accounts"])assert.equal(Object.hasOwn(personalRows,c),false);
  const legacyPersonal=await collectPersonal(source,a);
  const {transactionClient:legacyRead,binding:legacyBinding}=await ownerBinding(source,a);
  const verifiedLegacy=(await legacyRead.runTransaction(tx=>legacyBinding.resolveAccountRecordScopeInTransaction({tx,authUid:a.uid}))).result;
  const legacyReviewArgs={mode:"isolated_personal_library_test",bytes:legacyPersonal.bytes,trustedReceipt:legacyPersonal.receipt,expectedOwner:a.owner,validateDefinition:validate};
  assert.throws(()=>reviewIsolatedPersonalLibrary(legacyReviewArgs),/FOREIGN_RECORD/);
  const legacyPersonalReview=reviewIsolatedPersonalLibrary({...legacyReviewArgs,verifiedScope:verifiedLegacy,authenticatedUid:a.uid});
  const legacyRows=legacyPersonalReview.backup.payload.records_by_collection;
  assert.equal(legacyPersonalReview.correctionCount,0);
  assert.equal(legacyRows.purchase_records.length,6);
  assert.ok(legacyRows.purchase_records.some(x=>x.relativePath==="purchase_records/"+catalogPurchase.id));
  for(const [c,k] of [["bean_masters",catBean.bean_id],["vendors",catVendor.vendor_id],["vendor_products",catProduct.vendor_product_id],["vendor_product_profile_versions",catProfile.vendor_product_profile_version_id]])assert.ok(legacyRows[c].some(x=>x.relativePath===c+"/"+k));
  assert.ok(!legacyRows.bean_masters.some(x=>x.relativePath==="bean_masters/"+nb.id));
  assert.ok(!Object.hasOwn(legacyRows,"actors"));
  assert.throws(()=>reviewIsolatedPersonalLibrary({mode:"isolated_personal_library_test",bytes:personal.bytes,trustedReceipt:personal.receipt,expectedOwner:b.owner,validateDefinition:validate}));
  const custody=createIsolatedLibraryCustody({mode:"isolated_library_custody_test",backup:loaded,expectedOwner:native.owner,complete:true});
  const custodyReview=reviewIsolatedLibraryCustody({mode:"isolated_library_custody_test",bytes:custody.bytes,trustedReceipt:custody.receipt,expectedOwner:native.owner});
  assert.equal(custodyReview.writeCount,0);assert.equal(custodyReview.correctionCount,1);
  assert.deepEqual(custodyReview.backup,loaded);
  assert.throws(()=>reviewIsolatedLibraryCustody({mode:"isolated_library_custody_test",bytes:custody.bytes,trustedReceipt:custody.receipt,expectedOwner:b.owner}));
  const missingHead=createBackupPackage({recordsByCollection:{...rows,isolated_correction_heads:[]},schemaVersion:"RC4-native-test-only",createdAt:date});
  assert.throws(()=>createIsolatedLibraryCustody({mode:"isolated_library_custody_test",backup:missingHead,expectedOwner:native.owner,complete:true}),/HEAD_MISSING/);
  assert.throws(()=>reviewIsolatedLibraryCustody({mode:"isolated_library_custody_test",bytes:Buffer.from(JSON.stringify({...JSON.parse(custody.bytes.toString("utf8")),backup:missingHead})),trustedReceipt:custody.receipt,expectedOwner:native.owner}),/FILE_CHANGED/);
  const report=restoreBackupDryRun({backupPackage:custodyReview.backup,validateRecord:({collection,record})=>{
   const row=rows[collection]?.find(x=>x.relativePath===record.relativePath);
   try{assert.deepEqual(row,record);return [];}catch{return [{code:"TEST_SNAPSHOT_MISMATCH"}];}
  }});assert.equal(report.rejectedRecordCount,0);assert.equal(report.writeCount,0);
  const restore=()=>client.runTransaction(async tx=>{
   const pending=[];
   for(const [c,rs] of Object.entries(custodyReview.backup.payload.records_by_collection))for(const row of rs){
    need(row.relativePath.startsWith(c+"/"));const p=path(target,row.relativePath),old=await tx.getDocument({documentPath:p});need(old===null);pending.push({p,fields:row.fields});
   }
   for(const {p,fields} of pending){paths.add(p);tx.stageWrite({update:{name:ROOT+p,fields},currentDocument:{exists:false}});}
  });
  await restore();assert.deepEqual(await snapshot(target),rows);
  assert.deepEqual(await snapshot(source),rows);await assert.rejects(restore());
  // Reuse the same actual Auth Emulator user and verify restored ownership and form content.
  const recovered=await library(target,a);
  assert.deepEqual((await recovered.list("recipes")).records[0].form.versions.map(v=>v.doseG),["20","25"]);
  const recoveredPurchases=(await recovered.list("purchases")).records;
  assert.equal(recoveredPurchases.length,6);
  assert.deepEqual(recoveredPurchases.find(x=>x.id===p.id).form,p.form);
  assert.deepEqual(recoveredPurchases.find(x=>x.id===selectedPurchase.id).form,selectedPurchase.form);
  assert.deepEqual(recoveredPurchases.find(x=>x.id===catalogPurchase.id).form,catalogPurchase.form);
  assert.equal((await recovered.list("catalogProducts")).records[0].profileVersionId,catProfile.vendor_product_profile_version_id);
  assert.equal((await recovered.list("products")).records.find(x=>x.id===registered.id).profileVersionId,appended.profileVersionId);
  assert.deepEqual(recoveredPurchases.find(x=>x.id===roastPurchase.id).form,roastPurchase.form);
  assert.equal((await recovered.list("roasts")).records[0].id,roast.id);
  assert.ok((await recovered.list("lots")).records.some(x=>x.id===lot.id));
  assert.equal((await recovered.createSelectedPurchase({operationId:"roast-p1",input:roastInput})).replayed,true);
  assert.equal((await recovered.createSelectedPurchase({operationId:"selected-p1",input:selectedInput})).replayed,true);
  const recoveredNative=await library(target,native,true);
  for(const [kind,expected] of Object.entries(nativeExpected))assert.deepEqual(await recoveredNative.list(kind),expected);
  assert.equal((await recoveredNative.createSelectedPurchase({operationId:"native-selected",input:ni})).replayed,true);
  assert.deepEqual(await snapshot(target),rows);
  const restoredEdit=await correction(target,native);
  assert.deepEqual(await restoredEdit.review(direct.id),finalEffective);
  assert.deepEqual(await restoredEdit.readProjection(direct.id),increased);
  assert.deepEqual(await restoredEdit.listNative(),nativeList);
  assert.deepEqual(await restoredEdit.readMixed(),mixed);
  const restoredPersonal=await collectPersonal(target,native);assert.deepEqual(restoredPersonal.bytes,personal.bytes);assert.deepEqual(restoredPersonal.receipt,personal.receipt);
  const restoredLegacyPersonal=await collectPersonal(target,a);assert.deepEqual(restoredLegacyPersonal.bytes,legacyPersonal.bytes);
  assert.equal((await restoredEdit.correct(winner)).replayed,true);
  assert.deepEqual(await snapshot(target),rows);
  // Remove the measured child in the disposable restore; the committed
  // session remains, but its planned 20g cannot stand in for actual usage.
  const removedMeasurement=await fetch(api+path(target,"extraction_measurements/"+usageMeasurementId),{method:"DELETE",headers:{authorization:"Bearer owner"},redirect:"error"});need(removedMeasurement.ok);
  const unmeasured=await restoredEdit.readMixed();
  assert.deepEqual(unmeasured.usage,[{...recordedUsage[0],doseG:null}]);
  // Corrupt only the disposable restored namespace after the exact restore proof.
  const tail=rows.audit_events.find(x=>x.fields.correction_revision.integerValue==="2");need(tail);
  const removed=await fetch(api+path(target,tail.relativePath),{method:"DELETE",headers:{authorization:"Bearer owner"},redirect:"error"});need(removed.ok);
  for(const [action,body] of [["read",{purchaseId:direct.id}],["list-native",{}],["read-mixed",{}],["write",winner]])assert.equal((await restoredEdit.send(action,body)).status,403);
  const removedHead=await fetch(api+path(target,rows.isolated_correction_heads[0].relativePath),{method:"DELETE",headers:{authorization:"Bearer owner"},redirect:"error"});need(removedHead.ok);
  assert.equal((await restoredEdit.send("read",{purchaseId:direct.id})).status,403);
  const damaged=await snapshot(target);
  await assert.rejects((await genesisCreator(target,native)).createPurchase(directRequest),/CORRECTION_ANCHOR_MISSING/);
  assert.deepEqual(await snapshot(target),damaged);
  assert.deepEqual(await snapshot(source),rows);
  console.log("PURCHASE_CORRECTION_EMULATOR actual_auth=PASS account_native=PASS original_immutable=PASS atomic_purchase_genesis=PASS genesis_rollback=PASS missing_head_replay_blocked=PASS concurrent_revision=PASS exact_replay=PASS cross_owner=BLOCKED weight_decrease=BLOCKED audit_head_atomic=PASS head_cas_rollback=PASS tail_missing_blocked=PASS head_missing_blocked=PASS effective_projection=PASS authenticated_endpoint=PASS native_scoped_list=PASS mixed_read=PASS library_custody=PASS personal_native_library=PASS personal_legacy_catalog=PASS measured_usage=PASS unmeasured_no_planned_fallback=PASS disabled_endpoint=PASS scoped_backup_restore=PASS");
  assert.equal((await (await library(target,b)).list("purchases")).records.length,0);
  console.log("ACCOUNT_NATIVE_LIBRARY_RECOVERY no_actor=PASS exact_backup=PASS restore=PASS owner_isolation=PASS replay=PASS");
  console.log("LIBRARY_RECOVERY actual_auth=PASS firestore=PASS owner_isolation=PASS purchase_roundtrip=PASS pre_registration=PASS selected_master_reuse=PASS profile_recovery=PASS catalog_read_and_purchase=PASS lot_registration=PASS duplicate_candidate=PASS complete_bean_candidate=PASS concurrent_lot_candidate=PASS roast_batch_reuse=PASS profile_append=PASS inventory_owner_read=PASS immutable_versions=PASS native_backup=PASS fresh_restore=PASS existing_target=BLOCKED");

 }finally{
  for(const p of paths){const res=await fetch(api+p,{method:"DELETE",headers:{authorization:"Bearer owner"},redirect:"error"});need(res.ok||res.status===404);}
  for(const token of accounts)await authRequest("delete",{idToken:token}).catch(()=>{});
  await rm(scratch,{recursive:true,force:true});
 }
}

test("isolated cutover and private bean edit against real Auth and Firestore Emulator",{timeout:120000},()=>libraryFixture(true));
test("real Emulator owner library roundtrip, scoped native backup and create-only recovery",{timeout:120000},()=>libraryFixture(false));
