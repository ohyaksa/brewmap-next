// One additional ownership path in the existing real Auth/Firestore Emulator
// run. Reuses catalog, device and actual BrewIQ bundle. Never targets production.
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createOwnerLibrary} from "../src/owner-library-worker.mjs";
import {createCalculationAdmissionWriter} from "../src/calculation-admission-writer.mjs";
import {createCalculationResultWriter} from "../src/calculation-result-writer.mjs";
import {createIsolatedCalculatedHostResolver} from "../src/calculated-host-session-resolver.mjs";
import {createFirestoreRestHostSessionPersistence} from "../../timer-authority/src/firestore-rest-host-session-persistence.mjs";
import {createFirestoreRestTimerPersistence} from "../../timer-authority/src/firestore-rest-timer-persistence.mjs";
import {createHostSessionAuthority} from "../../host-session-authority/src/host-session-authority.mjs";
import {createTimerAuthorityService} from "../../timer-authority/src/timer-authority-service.mjs";
import {createCommittedMotionPairReader,createCommittedGateReader} from "../../timer-authority/src/committed-motion-pair-reader.mjs";
import {createIsolatedActualResultWriter} from "../src/actual-result-writer.mjs";
import {createBackupPackage,verifyBackupPackage,restoreBackupDryRun} from "../src/backup-package.js";
import {createTimerCore} from "../../../public/brewmotion/timer-core.mjs";
import {RendererTimerRuntimeBridge} from "../../../public/brewmotion/timer-runtime-bridge.mjs";
const projectId="demo-brewmap-next",root="projects/"+projectId+"/databases/(default)/documents/",libraryRoot="projects/brewmap-next/databases/(default)/documents/";
const runtimeCollections=new Set(["brew_sessions","extraction_measurements","tasting_evaluations"]);
const libraryCollections=new Set(["bean_masters","coffee_lots","vendors","vendor_products","vendor_product_profile_versions","sources","source_evidence","roast_batches","purchase_records","recipes","recipe_versions"]);
const childCollections=["host_session_gate","timer_lifecycle","timer_lifecycle_events","timer_operations"];
const allowed=new Set([...runtimeCollections,...libraryCollections,"identity_crosswalks","user_accounts","brewing_devices","brewiq_calculation_requests","brewiq_calculation_input_snapshots","brewiq_calculation_runs","recommendation_snapshots","prediction_snapshots"]);
const segment=/^[-A-Za-z0-9_]{1,200}$/;
function checkPath(path){
 const [c,i,child,k,...rest]=path.split("/");
 assert.ok(allowed.has(c)&&segment.test(i??"")&&!rest.length&&(child===undefined&&k===undefined||c==="brew_sessions"&&childCollections.includes(child)&&segment.test(k??"")));
 return path;
}
export async function exerciseAccountNativeJourney({port,context,identity,account,foreign,request,engines,validateDefinition,validateItem,sessionValidator}){
 assert.equal(process.env.GCLOUD_PROJECT,projectId);
 assert.match(process.env.FIRESTORE_EMULATOR_HOST,/^(127\.0\.0\.1|localhost):\d+$/);
 assert.equal(account.actor,null);
 const client=context.client,auth=identity(account.idToken),other=identity(foreign.idToken);
 const source=path=>{checkPath(path);const [c,i]=path.split("/");return runtimeCollections.has(c)?path:context.documentPath(c,i);};
 const recoveryRoot="native_recovery_runs/"+randomUUID(),destination=path=>recoveryRoot+"/"+checkPath(path);
 const restoredPaths=new Set();
 const nowStamp="2026-12-04T00:00:00Z";let clock=Date.parse(nowStamp);
 // A logical Firestore view for real library and read-only recovery consumers.
 // Document names are checked before projection; no external target is accepted.
 function logicalClient(physical,logicalRoot,{readOnly=false,track=null}={}){
  return {runTransaction:work=>client.runTransaction(tx=>work({
   async getDocument({documentPath}){const p=physical(documentPath),d=await tx.getDocument({documentPath:p});if(d===null)return null;assert.equal(d.name,root+p);return {...d,name:logicalRoot+documentPath};},
   async runQuery({collectionId,parentDocumentPath,structuredQuery}){
    assert.ok((parentDocumentPath?childCollections.includes(collectionId):allowed.has(collectionId)));
    const parent=parentDocumentPath?physical(parentDocumentPath):physical(collectionId+"/fixture").split("/").slice(0,-2).join("/");
    const q=structuredQuery?structuredClone(structuredQuery):undefined;
    for(const v of q?.startAt?.values??[])if(v.referenceValue){assert.ok(v.referenceValue.startsWith(logicalRoot));v.referenceValue=root+physical(v.referenceValue.slice(logicalRoot.length));}
    const docs=await tx.runQuery({collectionId,...(parent?{parentDocumentPath:parent}:{}),...(q?{structuredQuery:q}:{})});
    return docs.map(d=>{const logical=(parentDocumentPath?parentDocumentPath+"/":"")+collectionId+"/"+d.name.split("/").at(-1);assert.equal(d.name,root+physical(logical));return {...d,name:logicalRoot+logical};});
   },
   stageWrite(w){assert.equal(readOnly,false);assert.ok(w.update?.name.startsWith(logicalRoot));const relative=w.update.name.slice(logicalRoot.length),p=physical(relative);track?.add(p);tx.stageWrite({...w,update:{...w.update,name:root+p}});}
  }))};
 }
 const proof=(who,tx,uid)=>who.resolveAccountRecordScopeInTransaction({identityTransaction:tx},uid);
 const lib=(who,uid,physical=source,readOnly=false)=>{
  const db=logicalClient(physical,libraryRoot,{readOnly});
  // Only identity document names are projected to the demo logical root.
  const scope=({tx,authUid})=>proof(who,{getDocument:async q=>{assert.ok(/^(identity_crosswalks|user_accounts)\//.test(q.documentPath));const d=await tx.getDocument(q);return d?{...d,name:root+q.documentPath}:null;},runQuery:async q=>{const rows=await tx.runQuery(q);return rows.map(d=>({...d,name:root+d.name.slice(libraryRoot.length)}));}},authUid);
  return createOwnerLibrary({client:db,uid,accountNativeLibrary:true,resolveOwner:()=>{throw Error("ACTOR_LOOKUP_FORBIDDEN");},resolveAccountRecordScope:scope,validateDefinition,now:()=>clock});
 };
 const nativeLib=lib(auth,account.localId);
 const actorForbidden=(who,tx,uid)=>proof(who,tx,uid);
 const nativeScope=who=>({tx,authUid})=>who.resolveAccountRecordScopeInTransaction(context.readTransaction(tx),authUid);
 const defs={mode:"isolated_test",port,authenticatedIdentity:auth,validateItem,now:()=>new Date(clock)};
 const admit=createCalculationAdmissionWriter(defs),writer=createCalculationResultWriter({...defs,recommendationReview:engines.recommendCommonInput,predictionReview:engines.predictCommonInput});
 const sid="account-native-"+randomUUID(),sessionPath="brew_sessions/"+sid;
 const resolver=createIsolatedCalculatedHostResolver({mode:"isolated_test",context,validateItem,now:()=>clock,accountNativeSessions:true});
 const common={client,projectId,getAuthenticatedUid:auth.verifiedUid,resolveAccountRecordScopeInTransaction:nativeScope(auth)};
 const timerPersistence=createFirestoreRestTimerPersistence({...common,now:()=>clock,hostCancelGateIntegrationVerified:true});
 const timer=createTimerAuthorityService({getAuthenticatedOwnerId:timerPersistence.resolveAuthenticatedOwnerId,persistence:timerPersistence,readServerUtcMs:()=>clock,createEventId:()=>randomUUID()});
 const hostPersistence=createFirestoreRestHostSessionPersistence({...common,mapBrewSessionDraft:()=>{throw Error("UNVERIFIED_DRAFT");},validateBrewSessionRecord:sessionValidator,getDeviceMasterDocumentPath:({deviceId})=>context.documentPath("brewing_devices",deviceId),resolveCalculatedSessionRecord:resolver});
 const host=createHostSessionAuthority({persistence:hostPersistence,timerAuthority:timer,readServerUtcMs:()=>clock});
 const motionClient=logicalClient(source,root,{readOnly:true});
 const readConfig=who=>({client:motionClient,projectId,resolveAccountRecordScopeInTransaction:({tx,authUid})=>actorForbidden(who,tx,authUid),validateDefinition});
 const resultWriter=createIsolatedActualResultWriter({mode:"isolated_test",context,projectId,getAuthenticatedUid:auth.verifiedUid,resolveAccountRecordScopeInTransaction:nativeScope(auth),validateDefinition,now:()=>clock});
 let measurementPath=null,evaluationPath=null;
 async function remove(path){const r=await fetch("http://"+process.env.FIRESTORE_EMULATOR_HOST+"/v1/"+root+path,{method:"DELETE",headers:{authorization:"Bearer owner"},redirect:"error"});assert.ok(r.ok||r.status===404);}
 try{
  const bean=await nativeLib.createBean({operationId:"native-journey-bean",input:{name:"Native journey bean",country:"Kenya",region:"",farm:"",producer:"",varieties:"SL28",process:"washed",altitude:"1800~2000m"}});
  const lot=await nativeLib.createLot({operationId:"native-journey-lot",input:{beanId:bean.id,code:"NATIVE-2026",harvestYear:"2026",harvestPeriod:"",producerLotRef:"",processingLotRef:"",process:"washed"}});
  const product=await nativeLib.createProduct({operationId:"native-journey-product",input:{beanId:bean.id,vendorId:null,vendorName:"Synthetic seller",productName:"Synthetic native product",sku:"NATIVE",packageWeightG:250,roastLevel:"medium",originGrade:"AA",cuppingNotes:"Citrus"}});
  const purchaseInput={vendorProductId:product.id,profileVersionId:product.profileVersionId,packageCount:1,purchase:{beanId:bean.id,coffeeLotId:lot.id,date:"2026-12-04",quantity:250,unit:"g",seller:"Synthetic seller",product:"Synthetic native product",amount:"",currency:"KRW",roastDate:"2026-12-01",bestBefore:"",memo:""},roast:{mode:"new",roasterName:"Synthetic seller",roastLevel:"medium",batchCode:"NATIVE-R1"}};
  const purchase=await nativeLib.createSelectedPurchase({operationId:"native-journey-purchase",input:purchaseInput});
  const recipe=await nativeLib.saveRecipe({operationId:"native-journey-recipe",input:{name:"Native journey recipe",brewMethod:"Pour-over",doseG:"20",contactWaterG:"300",bypassWaterG:"",waterTempC:"93",brewTimeSeconds:"150",grinderSetting:"14",grinderScale:"D",equipmentNote:""},publishedAt:nowStamp});
  const calculationRequest={...structuredClone(request),confirmation:"CONFIRMED_RECIPE_INPUT",selection:{brewType:"single",totalDoseG:20,components:[{componentId:"native",beanId:bean.id,purchaseRecordId:purchase.id,ratioBp:10000,doseG:20}]},plan:{...structuredClone(request.plan),analysis:{...structuredClone(request.plan.analysis),source:{kind:"saved_recipe",recipeId:recipe.id,recipeVersionId:recipe.form.id,versionNo:1,name:recipe.form.name}}}};
  const admitted=await admit.admit(calculationRequest,{operationId:"native-journey-calc"});
  const computed=await writer.execute(admitted.request.request_id);
  assert.equal(computed.prediction.owner_user_id,account.owner);assert.equal(Object.hasOwn(computed.prediction,"owner_actor_id"),false);
  assert.equal(computed.prediction.prediction_status,"uncalibrated_research");
  assert.equal((await host.createBrewSession({sessionId:sid,operationId:"native-host",sessionDraft:{calculation_request_id:admitted.request.request_id}})).gateStatus,"OPEN");
  const query={verifiedUid:account.localId,sessionId:sid},readPair=createCommittedMotionPairReader(readConfig(auth)),readGate=createCommittedGateReader(readConfig(auth));
  const pair=await readPair(query);assert.equal(pair.session.owner_user_id,account.owner);assert.equal(pair.session.purchase_record_id,purchase.id);assert.equal(pair.session.coffee_lot_id,lot.id);assert.equal(pair.session.recipe_version_id,recipe.form.id);
  assert.equal((await readGate(query)).gateStatus,"OPEN");await assert.rejects(createCommittedMotionPairReader(readConfig(other))({verifiedUid:foreign.localId,sessionId:sid}));
  const core=createTimerCore({sessionId:sid,authority:timer}),bridge=new RendererTimerRuntimeBridge();
  try{
   assert.equal(bridge.connect({sessionId:sid,timerCore:core,reconciliation:await core.reconcile()}).connected,true);
   assert.equal((await core.start("native-start")).status,"CONFIRMED");
   assert.equal(engines.projectConfirmedRendererFrame(pair.session,pair.prediction,bridge.projection).isRunning,true);
   clock+=20000;assert.equal((await core.pause("native-pause")).status,"CONFIRMED");
   clock+=10000;assert.equal((await core.resume("native-resume")).status,"CONFIRMED");clock+=15000;
   assert.equal((await core.stop("native-stop")).status,"CONFIRMED");assert.equal(bridge.projection.elapsedMs,35000);
   assert.equal(engines.projectConfirmedRendererFrame(pair.session,pair.prediction,bridge.projection).isRunning,false);
  }finally{bridge.dispose();core.dispose();}
  const actual={sessionId:sid,inputHash:admitted.input.input_hash,input:{doseG:20,contactWaterG:300,bypassWaterG:0,beverageG:280,tdsPercent:1.4,scores:{acidity:3.7,sweetness:null,bitterness:3.7,body:4,balance:null,overall_rating:4},memo:"synthetic recovery test"}};
  const committed=await resultWriter.save(actual);measurementPath="extraction_measurements/"+committed.measurementId;evaluationPath="tasting_evaluations/"+committed.evaluationId;
  assert.equal(committed.comparison.find(x=>x.key==="EY").actual,19.6);
  const results=await nativeLib.list("results"),usage=await nativeLib.list("inventoryUsage");
  assert.equal(results.records[0].metrics.ey.value,19.6);assert.equal(usage.records[0].doseG,20);
  assert.equal((await resultWriter.save(actual)).replay,true);
  // Exact physical fields and logical IDs, including all Timer children.
  // Restore only to a new isolated namespace. Never reissue an identity.
  const references=(await nativeLib.list("products")).records.find(x=>x.id===product.id);
  const snapshot=(await client.runTransaction(async tx=>{
   const rows=[];
   const add=async path=>{const d=await tx.getDocument({documentPath:source(path)});assert.equal(d?.name,root+source(path));rows.push({relativePath:path,fields:d.fields});};
   // All source-owned business records are selected by explicit verified IDs.
   const purchaseRecord=await context.readTransaction(tx).get("purchase_records",purchase.id);
   for(const path of ["identity_crosswalks/"+account.localId,"user_accounts/"+account.owner,"bean_masters/"+bean.id,"coffee_lots/"+lot.id,"vendors/"+references.vendorId,"vendor_products/"+product.id,"vendor_product_profile_versions/"+product.profileVersionId,"roast_batches/"+purchaseRecord.roast_batch_id,"purchase_records/"+purchase.id,"recipes/"+recipe.id,"recipe_versions/"+recipe.form.id,"brewing_devices/"+request.deviceId,"brewiq_calculation_requests/"+admitted.request.request_id,"brewiq_calculation_input_snapshots/"+admitted.input.calculation_input_snapshot_id,"brewiq_calculation_runs/"+computed.run.calculation_run_id,"recommendation_snapshots/"+computed.recommendation.recommendation_snapshot_id,"prediction_snapshots/"+computed.prediction.prediction_snapshot_id,sessionPath,measurementPath,evaluationPath])await add(path);
   for(const collectionId of childCollections){const docs=await tx.runQuery({parentDocumentPath:sessionPath,collectionId});assert.ok(docs.length>0);for(const d of docs){const path=sessionPath+"/"+collectionId+"/"+d.name.split("/").at(-1);assert.equal(d.name,root+path);rows.push({relativePath:path,fields:d.fields});}}
   return rows;
  })).result;
  const backup=createBackupPackage({recordsByCollection:{account_journey:snapshot},schemaVersion:"RC4-account-RAE-1.1.0-test-only",createdAt:nowStamp});
  const decoded=JSON.parse(JSON.stringify(backup));assert.equal(verifyBackupPackage(decoded).valid,true);
  const dry=restoreBackupDryRun({backupPackage:decoded,validateRecord:({record})=>{const original=snapshot.find(r=>r.relativePath===record.relativePath);assert.deepEqual(record,original);return [];}});
  assert.equal(dry.rejectedRecordCount,0);assert.equal(dry.writeCount,0);
  const restore=()=>client.runTransaction(async tx=>{
   const pending=[];for(const row of decoded.payload.records_by_collection.account_journey){const path=destination(row.relativePath);assert.equal(await tx.getDocument({documentPath:path}),null);pending.push({path,fields:row.fields});}
   for(const row of pending){restoredPaths.add(row.path);tx.stageWrite({update:{name:root+row.path,fields:row.fields},currentDocument:{exists:false}});}
  });
  await restore();await assert.rejects(restore());
  await client.runTransaction(async tx=>{for(const row of snapshot){const [before,after]=await Promise.all([tx.getDocument({documentPath:source(row.relativePath)}),tx.getDocument({documentPath:destination(row.relativePath)})]);assert.deepEqual(before.fields,row.fields);assert.deepEqual(after.fields,row.fields);}});
  const restored=logicalClient(destination,root,{readOnly:true}),restoredProof=({tx,authUid})=>proof(auth,tx,authUid);
  const restoredRead={client:restored,projectId,resolveAccountRecordScopeInTransaction:restoredProof,validateDefinition};
  assert.deepEqual(await createCommittedMotionPairReader(restoredRead)(query),pair);
  assert.equal((await createCommittedGateReader(restoredRead)(query)).gateStatus,"START_COMMITTED");
  const rp=createFirestoreRestTimerPersistence({client:restored,projectId,getAuthenticatedUid:auth.verifiedUid,resolveAccountRecordScopeInTransaction:restoredProof,now:()=>clock,hostCancelGateIntegrationVerified:true});
  const rt=createTimerAuthorityService({getAuthenticatedOwnerId:rp.resolveAuthenticatedOwnerId,persistence:rp,readServerUtcMs:()=>clock,createEventId:()=>{throw Error("RECOVERY_READ_ONLY");}});
  const restoredCore=createTimerCore({sessionId:sid,authority:rt});try{assert.equal((await restoredCore.reconcile()).status,"SERVER_CONFIRMED");}finally{restoredCore.dispose();}
  const restoredLib=lib(auth,account.localId,destination,true);
  assert.deepEqual(await restoredLib.list("results"),results);assert.deepEqual(await restoredLib.list("inventoryUsage"),usage);
  console.log("ACCOUNT_NATIVE_COMPLETE_JOURNEY real_auth=PASS no_actor=PASS detailed_purchase=PASS recipe=PASS real_engine=PASS host=PASS timer=PASS renderer_projection=PASS actual_result=PASS foreign=BLOCKED exact_backup=PASS isolated_restore=PASS existing_target=BLOCKED");
 }finally{
  for(const path of restoredPaths)await remove(path);
  const children=(await client.runTransaction(async tx=>{const out=[];for(const collectionId of childCollections)out.push(...await tx.runQuery({parentDocumentPath:sessionPath,collectionId}));return out;})).result;
  for(const d of children){assert.ok(d.name.startsWith(root+sessionPath+"/"));await remove(d.name.slice(root.length));}
  for(const path of [measurementPath,evaluationPath,sessionPath].filter(Boolean))await remove(path);
 }
}
