import {createCommitProbe} from "./commit-probe.mjs";
import {exerciseAccountNativeJourney} from "./account-native-brew-recovery.mjs";
import {createIsolatedBrewHttpPort,testRuntimeOrigin} from "./isolated-brew-http-port.mjs";
import {createCalculatedBrewStart} from "../../host-session-client/src/calculated-brew-start.mjs";
import {recipeRecords,purchaseRecords} from "../src/owner-library-form-mapping.mjs";
import {createHostSessionHttpClient} from "../../host-session-client/src/host-session-http-client.mjs";
import {createCommittedMotionHttpClient} from "../../../public/brewmotion/committed-motion-http-client.mjs";
import {createCommittedMotionPairReader,createCommittedGateReader} from "../../timer-authority/src/committed-motion-pair-reader.mjs";
import {createIsolatedMixedCorrectionReader} from "../src/purchase-correction-mixed-read-candidate.mjs";
import {createOwnerLibrary} from "../src/owner-library-worker.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {catalogBackupHash} from "../src/unified-catalog-backup-rc3.mjs";
import {randomUUID,createHash} from "node:crypto";
import {createCatalogFirestoreEmulatorPort} from "../src/catalog-firestore-emulator-port.mjs";
import {createUnifiedCatalogStagingWriter} from "../src/unified-catalog-staging-writer.mjs";
import {createCatalogReviewWriter} from "../src/catalog-review-writer-rc3.mjs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {mapUnifiedCatalogRc3} from "../src/unified-catalog-rc3.mjs";
import {mapVendorCatalogRc3,CATALOG_REVIEW_ID_FIELDS as IDS} from "../src/vendor-catalog-rc3.mjs";
const load=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),"utf8"));
const dir="../../../src/features/recipes/";
const input={preferred:load(dir+"preferredVendorBeans.json"),additional:load(dir+"additionalVendorBeans.json"),fixture:load("../fixtures/legacy-catalog-d9d6813.json"),crosswalk:load("../fixtures/rc1-catalog-reference-crosswalk.json"),referenceIndex:load("../fixtures/bm-sdb-v1.1.2-reference-index.json"),cleverReference:load(dir+"cleverReferenceCatalog.json"),cleverDerived:load(dir+"cleverDerivedCatalog.json"),cleverG2:load(dir+"cleverG2DerivedCatalog.json"),cleverAdditional:load(dir+"cleverAdditionalDerivedCatalog.json"),createdAt:"2026-12-04T00:00:00Z"};
const schema=load("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC3.json");
const ajv=new Ajv2020({strict:false,allErrors:true,multipleOfPrecision:8});addFormats(ajv);ajv.addSchema(schema);
const validators=new Map();
function validate(col,r){if(!validators.has(col))validators.set(col,ajv.compile({$ref:schema.$id+"#/properties/collections/properties/"+col+"/items"}));const v=validators.get(col);assert.ok(v(r),col+":"+JSON.stringify(v.errors));return true;}


import {mapEquipmentRc3,EQUIPMENT_ID_FIELDS} from "../src/equipment-catalog-rc3.mjs";
import {createEquipmentReviewWriter} from "../src/equipment-review-writer.mjs";
input.conversionSpec=load(dir+"grinderConversionSpec.json");
const expected=mapUnifiedCatalogRc3(input,validate),eq=mapEquipmentRc3(input,validate);
const fields={vendor_product_profile_versions:"vendor_product_profile_version_id",brewiq_calculation_requests:"request_id",brewiq_calculation_input_snapshots:"calculation_input_snapshot_id",brewiq_calculation_runs:"calculation_run_id",recommendation_snapshots:"recommendation_snapshot_id",prediction_snapshots:"prediction_snapshot_id",...IDS,...EQUIPMENT_ID_FIELDS,staging_receipts:"receipt_id",actors:"actor_id",purchase_records:"purchase_record_id",coffee_lots:"coffee_lot_id",roast_batches:"roast_batch_id",identity_crosswalks:"auth_uid",user_accounts:"owner_user_id"};
function make(){
 assert.ok(process.env.FIRESTORE_EMULATOR_HOST);
 const probe=createCommitProbe();
 const port=createCatalogFirestoreEmulatorPort({enabled:true,projectId:"demo-brewmap-next",emulatorOrigin:"http://"+process.env.FIRESTORE_EMULATOR_HOST,runId:"equip_"+randomUUID(),stagedReview:true,equipmentReview:true,purchaseReview:true,identityReview:true,calculationReview:true,accountLibraryReview:true,fetchImpl:probe.fetch});
 return {port,probe,get commits(){return probe.commits;}};
}
const eqWriter=p=>createEquipmentReviewWriter({mode:"isolated_test",port:p.port,input,validateItem:validate});
const catalog=p=>createUnifiedCatalogStagingWriter({mode:"isolated_test",port:p.port,input,validateItem:validate,equipmentReview:true});
async function seed(p){for(const [col,rs] of [["sources",[...input.referenceIndex.sources,...input.cleverReference.sources]],["source_evidence",[...input.referenceIndex.source_evidence,...input.cleverReference.source_evidence]]])for(const r of rs)await p.port.seedFixture(col,r[fields[col]],r);}
async function cleanup(p){const rows=await p.port.listCollections();for(const [c,rs] of Object.entries(rows))for(const r of rs)await p.port.removeFixture(c,r[fields[c]]);}
function pick(actual,expected){return Object.fromEntries(Object.entries(expected).map(([c,rs])=>[c,rs.map(r=>actual[c].find(x=>x[fields[c]]===r[fields[c]])??null)]));}

import {createPurchaseReviewWriter} from "../src/purchase-review-writer.mjs";
import {createPurchaseAuthenticatedIdentity} from "../src/purchase-authenticated-identity.mjs";
import {deriveCandidateOwnerId} from "../src/identity-credential-policy-v2.mjs";
import {createAuthenticatedPurchaseBrewReview} from "../src/purchase-brew-lineage.mjs";
import {createAuthenticatedPlanLineageReview} from "../src/authenticated-plan-lineage-review.mjs";
import {createCalculationInputReview} from "../src/calculation-input-review.mjs";
import {createCalculationAdmissionWriter} from "../src/calculation-admission-writer.mjs";
import {createCalculationResultWriter} from "../src/calculation-result-writer.mjs";
import {createActualResultWriter,createIsolatedActualResultWriter} from "../src/actual-result-writer.mjs";
import {createIsolatedCalculatedHostResolver} from "../src/calculated-host-session-resolver.mjs";
import {createFirestoreRestHostSessionPersistence} from "../../timer-authority/src/firestore-rest-host-session-persistence.mjs";
import {createHostSessionAuthority} from "../../host-session-authority/src/host-session-authority.mjs";
import {createFirestoreRestTimerPersistence} from "../../timer-authority/src/firestore-rest-timer-persistence.mjs";
import {createTimerAuthorityService} from "../../timer-authority/src/timer-authority-service.mjs";
import {createTimerCore} from "../../../public/brewmotion/timer-core.mjs";
import {RendererTimerRuntimeBridge} from "../../../public/brewmotion/timer-runtime-bridge.mjs";
import {attachCommittedMotionRuntime} from "../../../public/brewmotion/committed-motion-runtime.mjs";
import {createConfirmedRendererConnection} from "../../../public/brewmotion/confirmed-renderer-connection.mjs";
import {makeHarness} from "../../../tests/brewmotion/renderer-test-harness.mjs";
import {pathToFileURL} from "node:url";
import {createSchemaDefinitionValidator} from "../src/schema-validator.js";
import {fixture as planFixture} from "../../../tests/host-session-client/plan-snapshot-review-fixture.mjs";
import {createBrewSessionDraftMapper} from "../../timer-authority/src/brew-session-mapper.mjs";
test("integrated Emulator: actual Auth token, UID/Actor same transaction, 911 catalog, purchases and single/blend lineage",{timeout:300000},async()=>{
 const p=make(),authOrigin="http://"+process.env.FIREBASE_AUTH_EMULATOR_HOST,accounts=[];
 const candidateV2KeyBytes=Uint8Array.from({length:32},(_,i)=>i);
 async function authUser(i){
  const r=await fetch(authOrigin+"/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:randomUUID()+"@brewmap.local",password:"Demo-only-123!",returnSecureToken:true})});
  assert.ok(r.ok);const a=await r.json();accounts.push(a);const canonical=i===1?"커피사용자":i===3?"신규추출회원":"testuser2",owner=i!==2?deriveCandidateOwnerId({loginId:canonical,keyBytes:candidateV2KeyBytes}):"usr1_"+"B".repeat(42)+"A",actor=i===3?null:"local_test_actor_"+i;
  await p.port.seedFixture("identity_crosswalks",a.localId,{auth_uid:a.localId,owner_user_id:owner,provisioning_request_id:"prv_00000000-0000-4000-8000-00000000000"+i,created_at:"2026-12-04T00:00:00Z"});
  await p.port.seedFixture("user_accounts",owner,{owner_user_id:owner,canonical_user_id:canonical,auth_uid:a.localId,account_lifecycle_status:"ACTIVE",actor_id:actor});
  if(actor!==null)await p.port.seedFixture("actors",actor,{actor_id:actor,actor_type:"person",display_name:"Synthetic auth actor",status:"active",created_at:"2026-12-04T00:00:00Z"});
  return {...a,owner,actor};
 }
 const identity=(token,key=candidateV2KeyBytes,accountNative=false)=>createPurchaseAuthenticatedIdentity({mode:"isolated_test",projectId:"demo-brewmap-next",authEmulatorOrigin:authOrigin,getIdToken:async()=>token,port:p.port,accountNative,...(key===null?{}:{candidateV2KeyBytes:key})});
 const purchase=(token)=>createPurchaseReviewWriter({mode:"isolated_test",port:p.port,authenticatedIdentity:identity(token),validateItem:validate,now:()=>new Date("2026-12-04T00:00:00Z")});
 const brew=token=>createAuthenticatedPurchaseBrewReview({mode:"isolated_test",port:p.port,authenticatedIdentity:identity(token)});
 try{
  const a=await authUser(1),b=await authUser(2);await seed(p);
  assert.match(a.owner,/^usr2_/);assert.match(b.owner,/^usr1_/);
  const proof=(auth)=>p.port.runTransaction(async tx=>auth.resolveHostIdentityInTransaction(tx,await auth.verifiedUid()));
  const beforeProof=p.probe.attempts;
  const korean=await proof(identity(a.idToken));assert.equal(korean.ownerUserId,a.owner);assert.equal(korean.ownerActorId,a.actor);
  assert.equal((await proof(identity(b.idToken,null))).ownerUserId,b.owner);
  await assert.rejects(proof(identity(a.idToken,null)),/IDENTITY_CROSSWALK_OWNER_USER_ID_FORMAT_INVALID/);
  await assert.rejects(proof(identity(a.idToken,new Uint8Array(32).fill(9))),/USER_ACCOUNT_V2_IDENTITY_UNVERIFIED/);
  assert.equal(p.probe.attempts,beforeProof);
  console.log("KO_IDENTITY actual_auth=PASS v2_hmac=PASS v1=PASS missing_v2_verifier=BLOCKED wrong_key=BLOCKED");
  assert.equal((await eqWriter(p).writeIsolatedTest()).createdCount,31);
  assert.equal((await catalog(p).stage()).createdCount,880);assert.equal(p.commits,6);
  const items=expected.collections.vendor_products.filter(r=>r.bean_id!==null),one=items[0],two=items[1];
  const wa=purchase(a.idToken),wb=purchase(b.idToken);
  const first=await wa.save({requestId:"auth-one",vendorProductId:one.vendor_product_id,newLot:{lotCode:"TEST-A"},weightG:200});
  const second=await wa.save({requestId:"auth-two",vendorProductId:two.vendor_product_id,weightG:200});
  const third=await wb.save({requestId:"auth-one",vendorProductId:one.vendor_product_id});
  assert.equal(p.commits,9);const beforeRejected=p.probe.attempts;assert.notEqual(first.purchaseRecordId,third.purchaseRecordId);
  const pr=await wa.get(first.purchaseRecordId);assert.equal(pr.purchaser_actor_id,a.actor);assert.equal(await wb.get(first.purchaseRecordId),null);
  const single={brewType:"single",totalDoseG:20,components:[{componentId:"c1",beanId:one.bean_id,purchaseRecordId:first.purchaseRecordId,ratioBp:10000,doseG:20}]};
  const s=await brew(a.idToken).review(single);assert.equal(s.purchase_record_id,first.purchaseRecordId);assert.equal(s.coffee_lot_id,pr.coffee_lot_id);assert.equal(s.executionEligible,false);
  const blend={brewType:"blend",totalDoseG:24,components:[{...single.components[0],ratioBp:7500,doseG:18},{componentId:"c2",beanId:two.bean_id,purchaseRecordId:second.purchaseRecordId,ratioBp:2500,doseG:6}]};
  const bl=await brew(a.idToken).review(blend);assert.equal(bl.blend_snapshot.components.length,2);assert.equal(bl.blend_snapshot.components[1].coffee_lot_id,null);
  const planReview=token=>createAuthenticatedPlanLineageReview({mode:"isolated_test",port:p.port,authenticatedIdentity:identity(token)});
  const {confirmation,stageOrigin,plan,deviceId}=planFixture();
  const request={confirmation,stageOrigin,plan,deviceId,selection:single};
  const sr=await planReview(a.idToken).review(request);
  assert.equal(sr.verifiedLineage.purchase_record_id,first.purchaseRecordId);
  assert.equal(sr.candidateSessionDraft.plan_snapshot.selected_bean_id,one.bean_id);
  assert.ok(sr.missing.includes("single_purchase_lot_physical_mapping"));
  const twentyBlend={...blend,totalDoseG:20,components:blend.components.map((c,i)=>({...c,doseG:i===0?15:5}))};
  const br=await planReview(a.idToken).review({...request,selection:twentyBlend});
  assert.equal(br.candidateSessionDraft.plan_snapshot.blend_snapshot.components[0].purchase_record_id,first.purchaseRecordId);
  assert.equal(br.candidateSessionDraft.plan_snapshot.blend_snapshot.components[1].purchase_record_id,second.purchaseRecordId);
  assert.equal(br.executionEligible,false);
  for(const review of [sr,br])validate("brew_sessions",createBrewSessionDraftMapper({now:()=>1800000000000})({sessionId:"synthetic-plan-review",ownerActorId:a.actor,sessionDraft:review.candidateSessionDraft}));
  await assert.rejects(planReview(b.idToken).review(request),/BREW_PURCHASE_OWNER_OR_BEAN_MISMATCH/);
  await assert.rejects(planReview(a.idToken).review({...request,selection:blend}),/PLAN_LINEAGE_DOSE_MISMATCH/);
  assert.equal(p.probe.attempts,beforeRejected);
  console.log("PLAN_LINEAGE_REVIEW single=PASS blend=PASS actual_auth=PASS schema=PASS cross_owner=BLOCKED dose_mismatch=BLOCKED writes=0");
  const received=[];
  const calcAdapter=kind=>snapshot=>{received.push(snapshot);return {status:"REVIEW_ONLY",executionEligible:false,kind,engine_version:"emulator-fixture-only",owner_actor_id:snapshot.owner_actor_id,input_hash:snapshot.input_hash,input_revision_no:snapshot.input_revision_no,result:{fixture:true}};};
  const calcReview=token=>createCalculationInputReview({mode:"isolated_test",port:p.port,authenticatedIdentity:identity(token),recommendationReview:calcAdapter("recommendation"),predictionReview:calcAdapter("prediction")});
  const cr=await calcReview(a.idToken).review({...request,selection:twentyBlend},{inputRevisionNo:1});
  assert.equal(received[0],received[1]);assert.equal(cr.recommendation.input_hash,cr.prediction.input_hash);assert.match(cr.input.input_hash,/^[a-f0-9]{64}$/);
  assert.equal(cr.input.normalized_input.verified_lineage.blend_snapshot.components[1].purchase_record_id,second.purchaseRecordId);
  const changed=structuredClone(request);changed.plan.analysis.waterTempC=94;
  const before=await calcReview(a.idToken).review(request,{inputRevisionNo:1});
  const after=await calcReview(a.idToken).review(changed,{inputRevisionNo:2});assert.notEqual(before.input.input_hash,after.input.input_hash);
  await assert.rejects(calcReview(b.idToken).review(request,{inputRevisionNo:1}),/BREW_PURCHASE_OWNER_OR_BEAN_MISMATCH/);
  assert.equal(p.probe.attempts,beforeRejected);
  console.log("CALC_INPUT_REVIEW common_hash=PASS immutable_input=PASS revision_change=PASS actual_auth=PASS fixture_adapters=PASS writes=0");

  await assert.rejects(brew(b.idToken).review(single),/BREW_PURCHASE_OWNER_OR_BEAN_MISMATCH/);
  await assert.rejects(brew(a.idToken).review({...single,components:[{...single.components[0],beanId:two.bean_id}]}),/BREW_PURCHASE_OWNER_OR_BEAN_MISMATCH/);
  await assert.rejects(purchase("invalid-token").save({requestId:"invalid",vendorProductId:one.vendor_product_id}),/PURCHASE_AUTH_TOKEN_REJECTED/);
  const saved=await p.port.listCollections(),acct=saved.user_accounts.find(x=>x.owner_user_id===a.owner);
  await p.port.seedFixture("user_accounts",a.owner,{...acct,account_lifecycle_status:"SUSPENDED"});
  await assert.rejects(wa.save({requestId:"inactive",vendorProductId:one.vendor_product_id}),/USER_ACCOUNT_NOT_ACTIVE/);
  await p.port.seedFixture("user_accounts",a.owner,acct);
  // Verify the existing one-to-one check still runs through the logical adapter.
  const other=saved.user_accounts.find(x=>x.owner_user_id===b.owner);
  await p.port.seedFixture("user_accounts",b.owner,{...other,actor_id:a.actor});
  await assert.rejects(wa.save({requestId:"duplicate-binding",vendorProductId:one.vendor_product_id}),/USER_ACCOUNT_ACTOR_BINDING_NOT_UNIQUE/);
  await p.port.seedFixture("user_accounts",b.owner,other);
  assert.equal(p.commits,9);assert.equal(p.probe.attempts,beforeRejected);
  const final=await p.port.listCollections();assert.deepEqual(pick(final,expected.collections),expected.collections);assert.deepEqual(pick(final,eq.collections),eq.collections);
  assert.equal(final.purchase_records.length,3);assert.equal(final.coffee_lots.length,1);assert.equal((await catalog(p).inspect()).status,"COMPLETE_REVIEW_ONLY");
  console.log("AUTH_PURCHASE_INTEGRATION catalog=880 equipment=31 purchase=3 lot=1 single=PASS blend=PASS cross_owner=BLOCKED inactive=BLOCKED invalid_token=BLOCKED rejected_commit=0");
  const rc4=load("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC4.json"),crq="brewiq_calculation_requests",cin="brewiq_calculation_input_snapshots";
  const cv={[crq]:createSchemaDefinitionValidator(rc4,"BrewIQCalculationRequest"),[cin]:createSchemaDefinitionValidator(rc4,"BrewIQCalculationInputSnapshot")};
  const admission=token=>createCalculationAdmissionWriter({mode:"isolated_test",port:p.port,authenticatedIdentity:identity(token),validateItem:(c,r)=>cv[c](r).valid,now:()=>new Date("2026-12-04T00:00:00Z")});
  const commitsBefore=p.commits;
  const admitted=await admission(a.idToken).admit(request,{operationId:"calculation-first"});
  assert.equal(admitted.input.input_revision_no,1);assert.equal(p.commits,commitsBefore+1);
  assert.equal((await admission(a.idToken).admit(request,{operationId:"calculation-first"})).replay,true);assert.equal(p.commits,commitsBefore+1);
  const revisionRequest=structuredClone(request);revisionRequest.plan.analysis.waterTempC=94;
  const rev=await admission(a.idToken).admit(revisionRequest,{operationId:"calculation-next",previousRequestId:admitted.request.request_id});
  assert.equal(rev.input.input_revision_no,2);assert.notEqual(rev.input.input_hash,admitted.input.input_hash);
  await assert.rejects(admission(b.idToken).admit(revisionRequest,{operationId:"foreign",previousRequestId:admitted.request.request_id}),/CALC_ADMISSION_PREVIOUS_FORBIDDEN/);
  assert.equal(p.commits,commitsBefore+2);
  const calcRows=await p.port.listCollections();assert.equal(calcRows[crq].length,2);assert.equal(calcRows[cin].length,2);assert.equal(calcRows.brewiq_calculation_runs.length,0);
  console.log("CALC_ADMISSION request_input_atomic=PASS replay=PASS revision=PASS cross_owner=BLOCKED commits=2");
  // Storage fixture only: real engine execution tested in the app integration.
  const defs={...cv,brewiq_calculation_runs:createSchemaDefinitionValidator(rc4,"BrewIQCalculationRun"),recommendation_snapshots:createSchemaDefinitionValidator(rc4,"RecommendationSnapshot"),prediction_snapshots:createSchemaDefinitionValidator(rc4,"PredictionSnapshot")};
  let calls=0;
  const adapter=(kind,version,result)=>s=>{calls++;return {status:"REVIEW_ONLY",executionEligible:false,kind,engine_version:version,owner_actor_id:s.owner_actor_id,input_revision_no:s.input_revision_no,input_hash:s.input_hash,result};};
  const resultWriter=token=>createCalculationResultWriter({mode:"isolated_test",port:p.port,authenticatedIdentity:identity(token),validateItem:(c,r)=>defs[c](r).valid,now:()=>new Date("2026-12-04T00:00:00Z"),recommendationReview:adapter("recommendation","BRI-0.1.0-review",{mode:"REVIEW_ONLY",rankingPolicy:"BRI-0.1.0-review",similarityPolicy:"SIM-0.1.0-review",scope:"PUBLIC_REFERENCE_ONLY",ranked:[]}),predictionReview:adapter("prediction","BM-POUR-RESEARCH-0.1.0",{scope:"MANUAL_DIRECT_D_RESEARCH",blendSpecificCorrectionApplied:false,estimate:null,temporal:null,trend:null})});
  await assert.rejects(resultWriter(a.idToken).execute(admitted.request.request_id),/CALC_RESULT_STALE_REVISION/);
  await assert.rejects(resultWriter(b.idToken).execute(rev.request.request_id),/CALC_RESULT_REQUEST_FORBIDDEN/);
  assert.equal(calls,0);
  const calculated=await resultWriter(a.idToken).execute(rev.request.request_id);
  assert.equal(calculated.run.execution_status,"completed");assert.equal(calculated.calculationResultRef.input_hash,rev.input.input_hash);assert.equal(calculated.prediction.prediction_status,"unavailable");
  assert.equal(calculated.prediction.predicted_outputs.metrics.length,5);assert.equal(p.commits,commitsBefore+3);assert.equal(calls,2);
  assert.equal((await resultWriter(a.idToken).execute(rev.request.request_id)).replay,true);assert.equal(calls,2);assert.equal(p.commits,commitsBefore+3);
  const persisted=await p.port.listCollections();assert.equal(persisted.brewiq_calculation_runs.length,1);assert.equal(persisted.recommendation_snapshots.length,1);assert.equal(persisted.prediction_snapshots.length,1);
  console.log("CALC_RESULT run_recommendation_prediction_atomic=PASS replay=PASS stale_revision=BLOCKED cross_owner=BLOCKED fixture_adapters=PASS commits=1");
  if(process.env.BM_REQUIRE_ACTUAL_ENGINE==="1")assert.ok(process.env.BM_ACTUAL_ENGINE_BUNDLE,"actual engine bundle required");
  if(process.env.BM_ACTUAL_ENGINE_BUNDLE){
   const engines=await import(pathToFileURL(process.env.BM_ACTUAL_ENGINE_BUNDLE).href);
   const actual=token=>createCalculationResultWriter({mode:"isolated_test",port:p.port,authenticatedIdentity:identity(token),validateItem:(c,r)=>defs[c](r).valid,now:()=>new Date("2026-12-04T00:00:00Z"),recommendationReview:engines.recommendCommonInput,predictionReview:engines.predictCommonInput});
   // Fixture activation only, after baseline catalog integrity was verified.
   const dev=calcRows.brewing_devices.find(d=>d.device_id===deviceId);assert.ok(dev);
   await p.port.seedFixture("brewing_devices",deviceId,{...dev,status:"active"});
   const active=await admission(a.idToken).admit(request,{operationId:"actual-engine-first"});
   const computed=await actual(a.idToken).execute(active.request.request_id);
   assert.equal(computed.prediction.prediction_status,"uncalibrated_research");
   const expected=engines.predictCommonInput({status:"INPUT_REVIEW_ONLY",executionEligible:false,...active.input}).result.estimate;
   const metrics=computed.prediction.predicted_outputs.metrics;
   assert.equal(metrics.find(m=>m.metric_id==="estimated_ey").value,expected.eyPercent);
   assert.ok(computed.prediction.predicted_outputs.temporal_research.points.length>1);
   assert.equal(computed.recommendation.input_hash,computed.prediction.input_hash);
   assert.equal((await actual(a.idToken).execute(active.request.request_id)).replay,true);
   const ctx=p.port.isolatedHostContext,sessionValidator=createSchemaDefinitionValidator(rc4,"BrewSession");
   const v=(c,r)=>c==="brew_sessions"?sessionValidator(r).valid:defs[c](r).valid;
   const resolver=createIsolatedCalculatedHostResolver({mode:"isolated_test",context:ctx,validateItem:v,now:()=>Date.parse("2026-12-04T00:01:00Z")});
   let clock=Date.parse("2026-12-04T00:01:00Z");
   function hostFor(token,resolveCalculated=resolver){
    const auth=identity(token);
    const persistence=createFirestoreRestHostSessionPersistence({client:ctx.client,projectId:"demo-brewmap-next",getAuthenticatedUid:auth.verifiedUid,resolveOwnerActorInTransaction:({tx,authUid})=>auth.resolveHostIdentityInTransaction(ctx.readTransaction(tx),authUid),mapBrewSessionDraft:createBrewSessionDraftMapper(),validateBrewSessionRecord:sessionValidator,getDeviceMasterDocumentPath:({deviceId})=>ctx.documentPath("brewing_devices",deviceId),resolveCalculatedSessionRecord:resolveCalculated});
    const timerPersistence=createFirestoreRestTimerPersistence({client:ctx.client,projectId:"demo-brewmap-next",getAuthenticatedUid:auth.verifiedUid,resolveOwnerActorInTransaction:({tx,authUid})=>auth.resolveHostIdentityInTransaction(ctx.readTransaction(tx),authUid),now:()=>clock,hostCancelGateIntegrationVerified:true});
    const timerAuthority=createTimerAuthorityService({getAuthenticatedOwnerId:timerPersistence.resolveAuthenticatedOwnerId,persistence:timerPersistence,readServerUtcMs:()=>clock,createEventId:()=>randomUUID()});
    return {host:createHostSessionAuthority({persistence,timerAuthority,readServerUtcMs:()=>clock}),timerAuthority};
   }
   const sessionId="calc-host-"+randomUUID(),hostRequest={sessionId,operationId:"host-calculated",sessionDraft:{calculation_request_id:active.request.request_id}};
   const root="http://"+process.env.FIRESTORE_EMULATOR_HOST+"/v1/projects/demo-brewmap-next/databases/(default)/documents/brew_sessions/"+sessionId;
   const hostRead=()=>ctx.client.runTransaction(async tx=>({session:await tx.getDocument({documentPath:"brew_sessions/"+sessionId}),gate:await tx.getDocument({documentPath:"brew_sessions/"+sessionId+"/host_session_gate/current"})}));
   let browserJourney=null;
   try{
    // TC-073/077/078/079/084: a distinct real-engine blend request is
    // linked to the immutable applied purchase/LOT snapshot, never a guessed bean.
    // Same collection-item pointers and AJV options as the standalone Runtime
    // validators. Recipe/RecipeVersion are not top-level $defs in RC4.
    const runtimeAjv=new Ajv2020({strict:false,allErrors:true,multipleOfPrecision:8});addFormats(runtimeAjv);runtimeAjv.addSchema(rc4);
    const runtimeValidationCache=new Map();
    const runtimeCollections={Recipe:"recipes",RecipeVersion:"recipe_versions",Source:"sources",SourceEvidence:"source_evidence"};
    const resultValidator=(definition,record)=>{
     if(!runtimeValidationCache.has(definition)){
      const col=Object.hasOwn(runtimeCollections,definition)?runtimeCollections[definition]:null;
      const ref=rc4.$id+(col?"#/properties/collections/properties/"+col+"/items":"#/$defs/"+definition);
      const validator=runtimeAjv.getSchema(ref);assert.equal(typeof validator,"function","missing runtime schema "+definition);
      runtimeValidationCache.set(definition,validator);
     }
     return runtimeValidationCache.get(definition)(record)===true;
    };
    const native=await authUser(3);
    await exerciseAccountNativeJourney({port:p.port,context:ctx,identity:token=>identity(token,candidateV2KeyBytes,true),account:native,foreign:b,request,engines,validateDefinition:resultValidator,validateItem:v,sessionValidator});
    const resultFor=token=>{
     const auth=identity(token);
     return createIsolatedActualResultWriter({mode:"isolated_test",context:ctx,projectId:"demo-brewmap-next",getAuthenticatedUid:auth.verifiedUid,resolveOwnerActorInTransaction:({tx,authUid})=>auth.resolveHostIdentityInTransaction(ctx.readTransaction(tx),authUid),validateDefinition:resultValidator,now:()=>clock});
    };
    assert.throws(()=>createIsolatedActualResultWriter({mode:"isolated_test",context:ctx,projectId:"brewmap-next"}),/RESULT_WRITER_ISOLATED_DISABLED/);
    assert.throws(()=>createActualResultWriter({projectId:"demo-brewmap-next",enabled:true}),/RESULT_WRITER_DISABLED/);
    // Sessions/Gates are root emulator documents, but calculations and
    // predictions live in this test run's catalog namespace. Project only
    // an exact verified prediction document name to the reader's logical path.
    // Keep the original transaction for identity checks and never stage writes.
    const prefix="projects/demo-brewmap-next/databases/(default)/documents/";
    const originalTx=new WeakMap();
    const readerClient={runTransaction:work=>ctx.client.runTransaction(async tx=>{
     const logical=Object.freeze({async getDocument({documentPath}){
      const match=/^prediction_snapshots\/([-A-Za-z0-9_]{1,150})$/.exec(documentPath);
      if(!match)return tx.getDocument({documentPath});
      const physical=ctx.documentPath("prediction_snapshots",match[1]);
      const doc=await tx.getDocument({documentPath:physical});
      if(doc===null)return null;
      assert.equal(doc.name,prefix+physical);
      assert.equal(doc.fields?.prediction_snapshot_id?.stringValue,match[1]);
      return Object.freeze({...doc,name:prefix+documentPath});
     },stageWrite(){throw Error("TEST_MOTION_READ_ONLY");}});
     originalTx.set(logical,tx);
     return work(logical);
    })};
    const readerFor=(factory,token)=>{const auth=identity(token);return factory({client:readerClient,projectId:"demo-brewmap-next",resolveOwnerActorInTransaction:({tx,authUid})=>auth.resolveHostIdentityInTransaction(ctx.readTransaction(originalTx.get(tx)),authUid),validateDefinition:resultValidator});};
    // Read only the exact result collections in the real demo project.
    // As in emulator-library-recovery, project validated physical names to
    // the existing production library's logical-name contract, never for writes.
    const libraryResults=async(token,uid,kind="results")=>{
     const auth=identity(token);
     const original=new WeakMap(),logicalRoot="projects/brewmap-next/databases/(default)/documents/";
     const validPath=/^(brew_sessions|extraction_measurements|tasting_evaluations|bean_masters|purchase_records|vendors|vendor_products|recipes|recipe_versions)\/[-A-Za-z0-9_]{1,150}$/;
     const physical=path=>{assert.match(path,validPath);const [c,i]=path.split("/");return ["brew_sessions","extraction_measurements","tasting_evaluations"].includes(c)?path:ctx.documentPath(c,i);};
     const project=(doc,path)=>{if(doc===null)return null;assert.equal(doc.name,prefix+physical(path));return {...doc,name:logicalRoot+path};};
     const client={runTransaction:work=>ctx.client.runTransaction(async tx=>{
      const mapped=Object.freeze({
       async getDocument({documentPath}){assert.match(documentPath,validPath);return project(await tx.getDocument({documentPath:physical(documentPath)}),documentPath);},
       async runQuery({collectionId,structuredQuery}){
        const fields={brew_sessions:"owner_actor_id",bean_masters:"owner_actor_id",purchase_records:"purchaser_actor_id",recipes:"owner_actor_id",recipe_versions:"recipe_id"};
        assert.ok(Object.hasOwn(fields,collectionId));assert.deepEqual(structuredQuery.from,[{collectionId}]);
        assert.equal(structuredQuery.where?.fieldFilter?.field?.fieldPath,fields[collectionId]);
        assert.equal(structuredQuery.where.fieldFilter.op,"EQUAL");assert.equal(typeof structuredQuery.where.fieldFilter.value?.stringValue,"string");
        assert.equal(structuredQuery.limit,collectionId==="recipe_versions"?101:21);assert.equal(structuredQuery.startAt,undefined);
        const parentDocumentPath=collectionId==="brew_sessions"?undefined:ctx.documentPath(collectionId,"fixture").split("/").slice(0,-2).join("/");
        const docs=await tx.runQuery({collectionId,structuredQuery,...(parentDocumentPath?{parentDocumentPath}:{})});
        return docs.map(d=>project(d,collectionId+"/"+d.name.split("/").at(-1)));
       },
       stageWrite(){throw Error("TEST_LIBRARY_READ_ONLY");}
      });
      original.set(mapped,tx);return work(mapped);
     })};
     const lib=createOwnerLibrary({client,uid,resolveOwner:({tx,authUid})=>auth.resolveHostIdentityInTransaction(ctx.readTransaction(original.get(tx)),authUid),resolveLegacyRecordOwner:({tx,authUid})=>auth.resolveLegacyRecordOwnerInTransaction(ctx.readTransaction(original.get(tx)),authUid),validateDefinition:resultValidator});
     return lib.list(kind);
    };
    // Read-only coherent account snapshot on real emulator transactions. Every
    // projected document name is checked against its actual run namespace.
    const integrityFetch=async(raw,init)=>{
     const request=new Request(raw,init),u=new URL(request.url);
     assert.equal(u.origin,testRuntimeOrigin);assert.equal(u.pathname,"/v1/library-integrity/correction/read-mixed");assert.equal(request.method,"POST");
     const token=/^Bearer (.+)$/.exec(request.headers.get("authorization")??"")?.[1];assert.ok(token);
     const auth=identity(token,candidateV2KeyBytes,true),uid=await auth.verifiedUid();
     const logicalRoot="projects/brewmap-next/databases/(default)/documents/";
     const validPath=/^(brew_sessions|extraction_measurements|purchase_records|vendors|vendor_products)\/[-A-Za-z0-9_]{1,150}$/;
     const physical=path=>{assert.match(path,validPath);const [c,i]=path.split("/");return ["brew_sessions","extraction_measurements"].includes(c)?path:ctx.documentPath(c,i);};
     const project=(doc,path)=>{if(doc===null)return null;assert.equal(doc.name,prefix+physical(path));return {...doc,name:logicalRoot+path};};
     let proof;
     const client={runTransaction:work=>ctx.client.runTransaction(async tx=>{
      proof=await auth.resolveAccountRecordScopeInTransaction(ctx.readTransaction(tx),uid);
      return work(Object.freeze({
       async getDocument({documentPath}){return project(await tx.getDocument({documentPath:physical(documentPath)}),documentPath);},
       async runQuery({collectionId,structuredQuery:q}){
        const fields={brew_sessions:"owner_actor_id",purchase_records:"purchaser_actor_id"};
        assert.ok(Object.hasOwn(fields,collectionId));assert.deepEqual(q.from,[{collectionId}]);
        const f=q.where?.fieldFilter;assert.ok(f&&[fields[collectionId],"owner_user_id"].includes(f.field.fieldPath));
        assert.equal(f.op,"EQUAL");assert.equal(typeof f.value.stringValue,"string");
        assert.deepEqual(q.orderBy,[{field:{fieldPath:"__name__"},direction:"ASCENDING"}]);assert.equal(q.limit,21);assert.equal(q.startAt,undefined);
        const parentDocumentPath=collectionId==="brew_sessions"?undefined:ctx.documentPath(collectionId,"fixture").split("/").slice(0,-2).join("/");
        return (await tx.runQuery({collectionId,structuredQuery:q,...(parentDocumentPath?{parentDocumentPath}:{})})).map(d=>project(d,collectionId+"/"+d.name.split("/").at(-1)));
       },stageWrite(){throw Error("BROWSER_MIXED_READ_ONLY");}
      }));
     })};
     const scope=async({authUid})=>{assert.equal(authUid,uid);assert.ok(proof);return proof;};
     try{
      const read=createIsolatedMixedCorrectionReader({mode:"isolated_anchor_test",client,uid,resolveAccountOwner:scope,resolveLegacyRecordOwner:scope,resolveAccountRecordScope:scope,validateDefinition:resultValidator,now:()=>new Date(clock).toISOString()});
      return Response.json(await read(),{headers:{"cache-control":"no-store"}});
     }catch(e){console.error("ISOLATED_BROWSER_MIXED_READ_FAILED",e?.message);return Response.json({error:"MIXED_READ_UNAVAILABLE"},{status:503});}
    };
    const transportConfig={mode:"isolated_test",verifyToken:token=>identity(token).verifiedUid(),hostFor,resultFor,readResults:libraryResults,
     calculate:async(token,{request,operationId,previousRequestId})=>{const admitted=await admission(token).admit(request,{operationId,previousRequestId});return actual(token).execute(admitted.request.request_id);},
     readMotion:(token,query)=>readerFor(createCommittedMotionPairReader,token)(query),readGate:(token,query)=>readerFor(createCommittedGateReader,token)(query)};
    assert.throws(()=>createIsolatedBrewHttpPort({...transportConfig,mode:"production"}),/BREW_HTTP_TEST_ONLY/);
    const fetchPort=createIsolatedBrewHttpPort(transportConfig);
    const clientFor=account=>createHostSessionHttpClient({baseUrl:testRuntimeOrigin,getIdToken:async()=>account.idToken,fetchImpl:fetchPort});
    const motionFor=account=>createCommittedMotionHttpClient({baseUrl:testRuntimeOrigin,authUid:account.localId,getCurrentUid:()=>account.localId,getIdToken:async()=>account.idToken,fetchImpl:fetchPort});
    // Test-only owner recipe fixture, created after the baseline catalog audit.
    const recipe=recipeRecords({owner:a.actor,operationId:"isolated-saved-"+randomUUID(),publishedAt:"2026-12-04T00:00:00Z",input:{name:"Isolated saved blend plan",brewMethod:"Pour-over",doseG:"18",contactWaterG:"270",bypassWaterG:"",waterTempC:"92",brewTimeSeconds:"150",grinderSetting:"14",grinderScale:"D",equipmentNote:""}});
    await p.port.seedFixture("recipes",recipe.parent.recipe_id,recipe.parent);await p.port.seedFixture("recipe_versions",recipe.version.recipe_version_id,recipe.version);
    let blendRequest={...request,selection:twentyBlend,confirmation:"CONFIRMED_RECIPE_INPUT",plan:{...request.plan,analysis:{...request.plan.analysis,source:{kind:"saved_recipe",recipeId:recipe.parent.recipe_id,recipeVersionId:recipe.version.recipe_version_id,versionNo:1,name:recipe.parent.recipe_name}}}};
    // Actual client coordinator, journal lock/clone semantics, simulated lost
    // calculation response after a real emulator commit. No new separate run.
    let journal=null,held=false,loseCalculation=true,scope=a.localId;
    const phases=[];
    const flow=createCalculatedBrewStart({baseUrl:testRuntimeOrigin,authUid:a.localId,getCurrentUid:()=>scope,getIdToken:async()=>a.idToken,store:{load:async()=>structuredClone(journal),save:async x=>{journal=structuredClone(x);phases.push(x?.phase??null);}},withLock:async work=>{assert.equal(held,false);held=true;try{return await work();}finally{held=false;}},fetchImpl:async(url,init)=>{const res=await fetchPort(url,init);if(loseCalculation&&new URL(url).pathname==="/v1/brewiq/calculations"){loseCalculation=false;assert.equal(res.status,200);throw Error("TEST_LOST_CALC_RESPONSE");}return res;}});
    const browserRequired=process.env.BM_REQUIRE_BROWSER_JOURNEY==="1";
    const purchaseIds=[];
    if(browserRequired){
     // Fixture-only standard purchase forms, using the existing real mapper and
     // same already-verified bean and LOT references. No operational records.
     for(const [i,c] of twentyBlend.components.entries()){
      const f=purchaseRecords({owner:a.actor,operationId:"browser-purchase-"+randomUUID(),createdAt:"2026-12-04T00:00:00Z",input:{beanId:c.beanId,coffeeLotId:i===0?pr.coffee_lot_id:null,date:"2026-12-04",quantity:200,unit:"g",seller:"Isolated seller",product:"Isolated purchase "+(i+1),amount:"",currency:"KRW",roastDate:"",bestBefore:"",memo:""}});
      for(const [col,key,row] of [["vendors","vendor_id",f.vendor],["vendor_products","vendor_product_id",f.product],["purchase_records","purchase_record_id",f.purchase]]){assert.equal(resultValidator(({vendors:"Vendor",vendor_products:"VendorProduct",purchase_records:"PurchaseRecord"})[col],row),true);await p.port.seedFixture(col,row[key],row);}
      purchaseIds.push(f.purchase.purchase_record_id);
     }
     // Verify the real mapped library projection before launching Chromium.
     // No write, duplicate catalog setup, or mocked library response.
     const check=await libraryResults(a.idToken,a.localId,"recipes");
     const selected=check.records.find(r=>r.id===recipe.parent.recipe_id);
     assert.equal(selected?.form?.versions?.[0]?.id,recipe.version.recipe_version_id,"isolated recipe form unavailable");
     console.log("ISOLATED_LIBRARY_PROJECTION recipe_form=PASS");
    }
    const beforeCalculation=p.commits;
    if(browserRequired){
     const {openActualBrowserJourney}=await import("./actual-browser-journey.mjs");
     browserJourney=await openActualBrowserJourney({account:a,fetchPort,integrityFetch,advanceClock:ms=>{clock+=ms;}});
     journal=await browserJourney.begin({recipeName:recipe.parent.recipe_name,purchaseIds});phases.push(journal.phase);loseCalculation=false;
     blendRequest=structuredClone(journal.calculation.request);
     assert.equal(blendRequest.plan.analysis.source.recipeVersionId,recipe.version.recipe_version_id);
     assert.equal(blendRequest.plan.analysis.doseG,20);assert.equal(blendRequest.plan.analysis.contactWaterG,300);assert.equal(blendRequest.plan.analysis.waterTempC,93);
     assert.equal(blendRequest.plan.grind.standardD,14);assert.equal(blendRequest.deviceId,request.deviceId);
     assert.equal(blendRequest.selection.brewType,"blend");assert.deepEqual(blendRequest.selection.components.map(c=>c.purchaseRecordId),purchaseIds);
     assert.deepEqual(blendRequest.selection.components.map(c=>c.doseG),[15,5]);assert.deepEqual(blendRequest.selection.components.map(c=>c.ratioBp),[7500,2500]);
    }else await assert.rejects(flow.start(blendRequest),/TEST_LOST_CALC_RESPONSE/);
    assert.equal(journal.phase,"PREPARED");assert.equal(p.commits,beforeCalculation+2);assert.deepEqual(journal.calculation.request,blendRequest);
    const calcRequest=structuredClone(journal.calculation);
    const requestCalculation=()=>fetchPort(testRuntimeOrigin+"/v1/brewiq/calculations",{method:"POST",headers:{authorization:"Bearer "+a.idToken,"content-type":"application/json"},body:JSON.stringify(calcRequest)});
    const firstCalc=await requestCalculation();assert.equal(firstCalc.status,200);
    const firstReceipt=await firstCalc.json();assert.equal(firstReceipt.status,"COMMITTED_SERVER_CANDIDATE");assert.equal(firstReceipt.executionEligible,false);
    assert.equal(p.commits,beforeCalculation+2);
    const blendAdmitted=await admission(a.idToken).admit(blendRequest,{operationId:calcRequest.operationId});assert.equal(blendAdmitted.replay,true);
    const blendComputed=await actual(a.idToken).execute(blendAdmitted.request.request_id);assert.equal(blendComputed.replay,true);
    assert.equal(p.commits,beforeCalculation+2);
    assert.deepEqual(firstReceipt.calculationResultRef,blendComputed.calculationResultRef);
    assert.deepEqual(firstReceipt.prediction,blendComputed.prediction);
    assert.deepEqual(firstReceipt.recommendation,blendComputed.recommendation);
    assert.equal(blendComputed.prediction.prediction_status,"uncalibrated_research");
    assert.equal(blendComputed.calculationResultRef.input_hash,blendAdmitted.input.input_hash);
    assert.notEqual(blendAdmitted.input.input_hash,active.input.input_hash);
    assert.equal(blendAdmitted.input.normalized_input.verified_recipe_source.recipe_version_id,recipe.version.recipe_version_id);
    assert.equal(blendAdmitted.input.normalized_input.verified_recipe_source.original_dose_g,18);
    const blendSessionId=journal.ids.sessionId;
    const blendHostRequest={...journal.ids,sessionDraft:{calculation_request_id:blendAdmitted.request.request_id}};
    const readBlend=()=>ctx.client.runTransaction(async tx=>({session:await tx.getDocument({documentPath:"brew_sessions/"+blendSessionId}),gate:await tx.getDocument({documentPath:"brew_sessions/"+blendSessionId+"/host_session_gate/current"})}));
    const beforeBlend=structuredClone(blendAdmitted.input);
    const resultKey=createHash("sha256").update(JSON.stringify({owner:a.actor,sessionId:blendSessionId}),"utf8").digest("hex");
    const measurementPath="extraction_measurements/BM-MEAS-"+resultKey,evaluationPath="tasting_evaluations/BM-EVAL-"+resultKey;
    const resultRecords=()=>ctx.client.runTransaction(async tx=>({m:await tx.getDocument({documentPath:measurementPath}),e:await tx.getDocument({documentPath:evaluationPath}),p:await tx.getDocument({documentPath:ctx.documentPath("prediction_snapshots",blendComputed.calculationResultRef.prediction_snapshot_id)})}));
    const actualRequest={sessionId:blendSessionId,inputHash:blendAdmitted.input.input_hash,input:{doseG:20,contactWaterG:300,bypassWaterG:0,beverageG:280,tdsPercent:1.4,scores:{acidity:3.7,sweetness:null,bitterness:3.7,body:4,balance:null,overall_rating:4},memo:"isolated blend measurement",stageObservations:[{sequence:1,amountG:39.8,pourS:10,waitS:10},{sequence:2,amountG:86.7,pourS:15,waitS:25},{sequence:3,amountG:86.7,pourS:15,waitS:null},{sequence:4,amountG:86.8,pourS:15,waitS:25}]}};

    const readLibrary=account=>fetchPort(testRuntimeOrigin+"/v1/library?kind=results",{headers:{authorization:"Bearer "+account.idToken}});
    const submitResult=async(account,body=actualRequest)=>fetchPort(testRuntimeOrigin+"/v1/brew-sessions/"+blendSessionId+"/results",{method:"POST",headers:{authorization:"Bearer "+account.idToken,"content-type":"application/json"},body:JSON.stringify({inputHash:body.inputHash,input:body.input})});
    try{
     assert.equal((await fetchPort("https://firestore.googleapis.com/v1/brew-sessions",{method:"POST"})).status,404);
     assert.equal((await fetchPort(testRuntimeOrigin+"/v1/brew-sessions",{method:"POST"})).status,401);
     const calcResponse=await requestCalculation();
     assert.equal(p.commits,beforeCalculation+2);
     assert.equal(calcResponse.status,200);
     const calcReceipt=await calcResponse.json();
     assert.equal(calcReceipt.status,"COMMITTED_SERVER_CANDIDATE");assert.equal(calcReceipt.executionEligible,false);
     assert.deepEqual(calcReceipt.calculationResultRef,blendComputed.calculationResultRef);
     assert.deepEqual(calcReceipt.prediction,blendComputed.prediction);
     assert.deepEqual(calcReceipt.recommendation,blendComputed.recommendation);
     await assert.rejects(clientFor(b).createBrewSession(blendHostRequest));
     await assert.rejects(hostFor(b.idToken).host.createBrewSession(blendHostRequest),/CALCULATED_HOST_REQUEST_FORBIDDEN/);
     const invalidResolver=createIsolatedCalculatedHostResolver({mode:"isolated_test",context:ctx,validateItem:(c,r)=>c==="brew_sessions"?false:v(c,r),now:()=>clock});
     await assert.rejects(hostFor(a.idToken,invalidResolver).host.createBrewSession(blendHostRequest),/CALCULATED_HOST_SCHEMA_INVALID:brew_sessions/);
     assert.deepEqual((await readBlend()).result,{session:null,gate:null});
     const coordinated=await flow.resume();assert.equal(coordinated.receipt.gateStatus,"OPEN");assert.equal(coordinated.receipt.sessionId,blendSessionId);assert.equal(coordinated.inputHash,blendAdmitted.input.input_hash);assert.deepEqual(phases,["PREPARED","CALCULATED","COMMITTED"]);
     assert.deepEqual(await flow.readPendingRequest({sessionId:blendSessionId,inputHash:coordinated.inputHash}),blendRequest);
     const beforeResume=p.commits;assert.deepEqual(await flow.resume(),coordinated);assert.equal(p.commits,beforeResume);
     scope=b.localId;await assert.rejects(flow.resume(),/BREW_START_SCOPE_CHANGED/);scope=a.localId;
     assert.equal(journal.phase,"COMMITTED");
     const stored=(await readBlend()).result;
     const motion=await motionFor(a).loadCommittedPair({sessionId:blendSessionId});
     assert.equal(motion.session.plan_snapshot.calculation_result_ref.input_hash,blendAdmitted.input.input_hash);
     assert.deepEqual(motion.prediction,blendComputed.prediction);
     await assert.rejects(motionFor(b).loadCommittedPair({sessionId:blendSessionId}));
     const gateResponse=await fetchPort(testRuntimeOrigin+"/v1/brew-sessions/"+blendSessionId+"/gate",{headers:{authorization:"Bearer "+a.idToken}});
     assert.equal(gateResponse.status,200);
     assert.deepEqual(await gateResponse.json(),{status:"VERIFIED",sessionId:blendSessionId,inputHash:blendAdmitted.input.input_hash,gateStatus:"OPEN"});
     const snapshot=stored.session.fields.plan_snapshot.mapValue.fields;
     assert.equal(stored.session.fields.brew_type.stringValue,"blend");
     assert.equal(stored.session.fields.recipe_version_id.stringValue,recipe.version.recipe_version_id);
     assert.equal(snapshot.recipe_version_ref.stringValue,recipe.version.recipe_version_id);
     assert.equal(snapshot.verified_recipe_source.mapValue.fields.version_digest.stringValue,blendAdmitted.input.normalized_input.verified_recipe_source.version_digest);
     assert.equal(stored.session.fields.owner_actor_id.stringValue,a.actor);
     assert.equal(snapshot.calculation_result_ref.mapValue.fields.input_hash.stringValue,blendAdmitted.input.input_hash);
     const applied=snapshot.blend_snapshot.mapValue.fields;
     const components=applied.components.arrayValue.values.map(x=>x.mapValue.fields);
     assert.equal(Number(applied.total_dose_g.integerValue??applied.total_dose_g.doubleValue),20);
     assert.equal(components.length,2);
     for(const [i,c] of components.entries()){
      const source=blendRequest.selection.components[i];
      assert.equal(c.bean_id.stringValue,source.beanId);
      assert.equal(c.purchase_record_id.stringValue,source.purchaseRecordId);
      assert.equal(Number(c.applied_ratio_bp.integerValue),source.ratioBp);
      assert.equal(Number(c.planned_dose_g.integerValue??c.planned_dose_g.doubleValue),source.doseG);
     }
     assert.equal(components[0].coffee_lot_id.stringValue,pr.coffee_lot_id);
     assert.ok(Object.hasOwn(components[1].coffee_lot_id,"nullValue"));
     assert.equal((await clientFor(a).createBrewSession(blendHostRequest)).replay,true);
     await assert.rejects(resultFor(a.idToken).save(actualRequest),/RESULT_TIMER_NOT_STOPPED/);
     assert.equal((await submitResult(a)).status,503);
     if(browserJourney){
      await browserJourney.recover(coordinated);
      await browserJourney.runTimer();
     }else{
     const timer=createTimerCore({sessionId:blendSessionId,authority:motionFor(a)});
     try{
      assert.equal((await timer.reconcile()).status,"SERVER_CONFIRMED");
      assert.equal((await timer.start("blend-start")).status,"CONFIRMED");
      clock+=1000;
      assert.equal((await timer.stop("blend-stop")).status,"CONFIRMED");
     }finally{timer.dispose();}
     }
     const finalBlend=(await readBlend()).result;
     const stoppedGate=await fetchPort(testRuntimeOrigin+"/v1/brew-sessions/"+blendSessionId+"/gate",{headers:{authorization:"Bearer "+a.idToken}});
     assert.equal(stoppedGate.status,200);assert.equal((await stoppedGate.json()).gateStatus,"START_COMMITTED");
     assert.deepEqual(finalBlend.session.fields.plan_snapshot,stored.session.fields.plan_snapshot);
     assert.equal(finalBlend.gate.fields.status.stringValue,"START_COMMITTED");
     assert.deepEqual(await p.port.runTransaction(tx=>tx.get(cin,blendAdmitted.input.calculation_input_snapshot_id)),beforeBlend);
     const beforeResult=(await resultRecords()).result;
     const emptyLibrary=await readLibrary(a);assert.equal(emptyLibrary.status,200);assert.ok(!(await emptyLibrary.json()).records.some(r=>r.id===blendSessionId));
     assert.equal(beforeResult.m,null);assert.equal(beforeResult.e,null);assert.ok(beforeResult.p);
     await assert.rejects(resultFor(b.idToken).save(actualRequest));
     assert.deepEqual((await resultRecords()).result,beforeResult);
     assert.equal((await submitResult(b)).status,503);
     const resultResponse=browserJourney?await browserJourney.submit(actualRequest.input):await submitResult(a);
     assert.equal(resultResponse.status,200);assert.equal(resultResponse.headers.get("cache-control"),"no-store");
     const committed=await resultResponse.json();
     assert.equal(committed.status,"RESULT_COMMITTED");assert.equal(committed.replay,false);
     assert.deepEqual(committed.stageObservations,actualRequest.input.stageObservations);
     assert.equal(committed.measurementId,measurementPath.split("/").at(-1));assert.equal(committed.evaluationId,evaluationPath.split("/").at(-1));
     assert.equal(committed.comparison.find(x=>x.key==="EY").actual,19.6);
     assert.equal(committed.comparison.find(x=>x.key==="TDS").actual,1.4);
     const after=(await resultRecords()).result;
     const beforeLibraryRead=p.commits;
     const libraryResponse=await readLibrary(a);assert.equal(libraryResponse.status,200);
     const library=await libraryResponse.json();assert.equal(library.status,"VERIFIED");
     const row=library.records.find(r=>r.id===blendSessionId);assert.ok(row);assert.equal(row.label,"블렌딩");
     assert.equal(row.metrics.tds.value,1.4);assert.equal(row.metrics.ey.value,19.6);assert.equal(row.metrics.beverage_mass.value,280);
     assert.equal(row.stageObservations.version,"BM-ACTUAL-STAGES-1");assert.equal(row.stageObservations.totalG,300);assert.equal(row.stageObservations.totalS,null);assert.equal(row.stageObservations.rows[0].averageFlowGPerS,39.8/10);assert.equal(row.stageObservations.rows[3].cumulativeG,300);assert.equal(row.stageObservations.rows[2].waitS,null);
     assert.equal(row.scores.acidity,3.7);assert.equal(row.scores.sweetness,null);assert.equal(row.scores.overall_rating,4);
     const otherLibrary=await readLibrary(b);assert.equal(otherLibrary.status,200);assert.ok(!(await otherLibrary.json()).records.some(r=>r.id===blendSessionId));
     assert.equal(p.commits,beforeLibraryRead);
     console.log("ISOLATED_BREWLOG_READBACK real_library=PASS exact_result=PASS missing_result_hidden=PASS foreign_hidden=PASS read_only=PASS");
     assert.ok(after.m&&after.e);assert.deepEqual(after.p,beforeResult.p);
     assert.equal(after.m.fields.brew_session_id.stringValue,blendSessionId);
     assert.equal(after.e.fields.evaluator_id.stringValue,a.actor);
     assert.equal(after.m.fields.measurements.mapValue.fields.ey.mapValue.fields.value.doubleValue,19.6);
     assert.ok([null,"NULL_VALUE"].includes(after.e.fields.fields.mapValue.fields.sweetness.mapValue.fields.value.nullValue));
     assert.equal((await (await submitResult(a)).json()).replay,true);
     assert.equal((await submitResult(a,{...actualRequest,input:{...actualRequest.input,tdsPercent:1.5}})).status,409);
     await assert.rejects(resultFor(a.idToken).save({...actualRequest,input:{...actualRequest.input,tdsPercent:1.5}}),/RESULT_EXISTING_CONFLICT/);
     assert.deepEqual((await resultRecords()).result,after);assert.deepEqual((await readBlend()).result,finalBlend);
     assert.equal((await submitResult(a,{...actualRequest,input:{...actualRequest.input,stageObservations:actualRequest.input.stageObservations.map((r,i)=>i===0?{...r,amountG:40}:r)}})).status,409);
     assert.equal(await flow.releaseAfterResult(committed),true);assert.equal(await flow.hasPending(),false);assert.equal(phases.at(-1),null);
     if(browserJourney)await browserJourney.verifyReadback();
     if(browserJourney)console.log("ACTUAL_BROWSER_MOTION_RESULT real_chromium=PASS auth_emulator=PASS real_renderer=PASS timer_start_pause_resume_stop=PASS actual_stage_editor=PASS actual_result_form=PASS journal_release=PASS owner_library_server_readback=PASS");
     console.log("VERIFIED_RECIPE_STAGE_JOURNEY saved_version=PASS actual_coordinator=PASS lost_calculation_response=RECOVERED account_scope=BLOCKED stage_write_read=PASS stage_replay_conflict=BLOCKED result_release=PASS");
     console.log("ISOLATED_HTTP_SERVICE_BRIDGE fresh_calculation=PASS calculation_replay=PASS motion_pair=PASS gate_reader=PASS host_client=PASS timer_client=PASS result_request=PASS replay=PASS foreign=BLOCKED external_target=BLOCKED early_result=BLOCKED changed_result=BLOCKED");
     console.log("ACTUAL_BLEND_RESULT firestore_write_read=PASS owner=PASS stopped_timer=PASS prediction_immutable=PASS replay=PASS changed_payload=BLOCKED");
     console.log("ACTUAL_BLEND_HOST real_engine=PASS applied_purchase_lot_ratio=PASS failed_validation_atomic=PASS cross_owner=BLOCKED timer=PASS immutable_snapshot=PASS");
    }finally{
     await browserJourney?.close();browserJourney=null;
     clock=Date.parse("2026-12-04T00:01:00Z");
     for(const relative of [measurementPath,evaluationPath]){const res=await fetch("http://"+process.env.FIRESTORE_EMULATOR_HOST+"/v1/projects/demo-brewmap-next/databases/(default)/documents/"+relative,{method:"DELETE",headers:{authorization:"Bearer owner"},redirect:"error"});assert.ok(res.ok||res.status===404);}
     const children=await ctx.client.runTransaction(async tx=>{
      const docs=[];for(const collectionId of ["timer_lifecycle","timer_lifecycle_events","timer_operations","host_session_gate"])docs.push(...await tx.runQuery({parentDocumentPath:"brew_sessions/"+blendSessionId,collectionId}));
      return docs.map(d=>d.name);
     });
     const prefix="projects/demo-brewmap-next/databases/(default)/documents/brew_sessions/"+blendSessionId;
     for(const name of [...children.result,prefix]){
      assert.ok(name===prefix||name.startsWith(prefix+"/"));
      const res=await fetch("http://"+process.env.FIRESTORE_EMULATOR_HOST+"/v1/"+name,{method:"DELETE",headers:{authorization:"Bearer owner"},redirect:"error"});
      assert.ok(res.ok||res.status===404);
     }
    }
    await assert.rejects(hostFor(b.idToken).host.createBrewSession(hostRequest),/CALCULATED_HOST_REQUEST_FORBIDDEN/);
    await assert.rejects(hostFor(a.idToken).host.createBrewSession({...hostRequest,sessionDraft:{...hostRequest.sessionDraft,bean_id:"forged"}}),/CALCULATED_HOST_INPUT_INVALID/);
    assert.equal((await hostRead()).result.session,null);
    const savedHost=await hostFor(a.idToken).host.createBrewSession(hostRequest);assert.equal(savedHost.gateStatus,"OPEN");
    const persistedHost=(await hostRead()).result;
    assert.equal(persistedHost.session.fields.owner_actor_id.stringValue,a.actor);
    assert.equal(persistedHost.session.fields.purchase_record_id.stringValue,first.purchaseRecordId);
    assert.equal(persistedHost.session.fields.coffee_lot_id.stringValue,pr.coffee_lot_id);
    assert.equal(persistedHost.session.fields.plan_snapshot.mapValue.fields.calculation_result_ref.mapValue.fields.input_hash.stringValue,active.input.input_hash);
    assert.equal(persistedHost.gate.fields.status.stringValue,"OPEN");
    assert.equal((await hostFor(a.idToken).host.createBrewSession(hostRequest)).replay,true);
    console.log("ACTUAL_ENGINE_HOST actual_auth=PASS real_engine=PASS firestore_result=PASS host_snapshot=PASS gate=PASS replay=PASS cross_owner=BLOCKED forged_lineage=BLOCKED");
    const {timerAuthority}=hostFor(a.idToken);
    const core=createTimerCore({sessionId,authority:timerAuthority}),bridge=new RendererTimerRuntimeBridge();
    const originalRef=structuredClone(persistedHost.session.fields.plan_snapshot);
    // Verify the persisted pair (rather than relying on a caller-created link).
    const prediction=await p.port.runTransaction(tx=>tx.get("prediction_snapshots",computed.prediction.prediction_snapshot_id));
    const refFields=persistedHost.session.fields.plan_snapshot.mapValue.fields.calculation_result_ref.mapValue.fields;
    const decodedRef=Object.fromEntries(Object.entries(refFields).map(([k,v])=>[k,Object.hasOwn(v,"integerValue")?Number(v.integerValue):v.stringValue??null]));
    function decode(v){if(Object.hasOwn(v,"nullValue"))return null;if(Object.hasOwn(v,"integerValue"))return Number(v.integerValue);if(Object.hasOwn(v,"doubleValue"))return v.doubleValue;if(Object.hasOwn(v,"booleanValue"))return v.booleanValue;if(Object.hasOwn(v,"stringValue"))return v.stringValue;if(v.mapValue)return Object.fromEntries(Object.entries(v.mapValue.fields??{}).map(([k,x])=>[k,decode(x)]));if(v.arrayValue)return (v.arrayValue.values??[]).map(decode);throw Error("TEST_FIRESTORE_DECODE_UNSUPPORTED");}
    const session=Object.fromEntries(Object.entries(persistedHost.session.fields).map(([k,v])=>[k,decode(v)]));
    assert.deepEqual(session.plan_snapshot.calculation_result_ref,decodedRef);
    let connection;
    const harness=makeHarness({rendererFactory:options=>{connection=createConfirmedRendererConnection({canvas:options.canvas,session,prediction,projectFrame:engines.projectConfirmedRendererFrame,getTimerRuntimeProjection:()=>bridge.projection,rendererOptions:options});return connection.renderer;}});
    const draw=ts=>{const next=[...harness.frames.entries()][0];assert.ok(next);harness.frames.delete(next[0]);next[1](ts);assert.equal(harness.renderer.running,true);};
    connection.mount();
    const project=()=>engines.projectConfirmedResearch(session,prediction,bridge.projection);
    try{
     const reconciliation=await core.reconcile();assert.equal(reconciliation.status,"SERVER_CONFIRMED");
     assert.equal(bridge.connect({sessionId,timerCore:core,reconciliation}).connected,true);
     assert.equal(project(),null);draw(100);assert.equal(harness.renderer.resourceSnapshot.dynamicBufferCount,0);
     assert.equal((await core.start("actual-start")).status,"CONFIRMED");assert.equal(project().elapsedS,0);
     assert.equal(connection.frame.isPouring,true);assert.equal(connection.frame.flowRate,4);draw(140);assert.ok(harness.renderer.resourceSnapshot.dynamicBufferCount>0);
     const before=harness.renderer.resourceSnapshot.dynamicSceneBuildCount;draw(180);assert.equal(harness.renderer.resourceSnapshot.dynamicSceneBuildCount,before);
     clock+=20000;assert.equal((await core.pause("actual-pause")).status,"CONFIRMED");
     assert.equal(project().elapsedS,20);assert.equal(project().expected.targetWaterG,40);assert.equal(project().expected.actualWaterG,null);
     assert.equal(connection.frame.isPouring,false);assert.equal(connection.frame.isRunning,false);draw(220);
     const paused=project();clock+=10000;
     assert.equal((await core.reconcile()).status,"SERVER_CONFIRMED");assert.equal(project().elapsedS,paused.elapsedS);
     assert.equal((await core.resume("actual-resume")).status,"CONFIRMED");assert.equal(connection.frame.isPouring,true);draw(260);clock+=15000;
     assert.equal((await core.stop("actual-stop")).status,"CONFIRMED");
     assert.equal(bridge.projection.status,"STOPPED");assert.equal(project().elapsedS,35);
     assert.equal(connection.frame.isPouring,false);assert.equal(connection.frame.activeDrip,false);draw(300);
     assert.ok(Math.abs(project().expected.targetWaterG-126.7)<1e-7);
     assert.equal(project().inputHash,active.input.input_hash);
     assert.equal(engines.projectConfirmedResearch(session,prediction,{...bridge.projection,verification:"UNVERIFIED",elapsedMs:null}),null);
     assert.equal(engines.projectConfirmedResearch(session,{...prediction,input_hash:"0".repeat(64)},bridge.projection),null);
     assert.equal(engines.projectConfirmedResearch(session,prediction,{...bridge.projection,sessionId:"other"}),null);
     const finalHost=(await hostRead()).result;
     assert.deepEqual(finalHost.session.fields.plan_snapshot,originalRef);assert.equal(finalHost.gate.fields.status.stringValue,"START_COMMITTED");
     const foreign=createTimerCore({sessionId,authority:hostFor(b.idToken).timerAuthority});
     try{assert.equal((await foreign.reconcile()).status,"UNVERIFIED");}finally{foreign.dispose();}
     console.log("ACTUAL_ENGINE_TIMER_RENDERER start_pause_resume_stop=PASS server_elapsed_projection=PASS snapshot_immutable=PASS cross_owner=BLOCKED stale_pair=BLOCKED unverified=BLOCKED");
     // Exercise the new client seam with real emulator Auth/Firestore/Timer.
     // This is deliberately NOT a deployed runtime provider.
     const scoped=identity(a.idToken),verifiedUid=await scoped.verifiedUid();
     const reattached=await attachCommittedMotionRuntime({
      receipt:{status:"COMMITTED",sessionId,gateStatus:"START_COMMITTED",replay:true},
      requestId:active.request.request_id,inputHash:active.input.input_hash,
      authUid:verifiedUid,getCurrentUid:()=>verifiedUid,authority:timerAuthority,
      loadCommittedPair:async ({sessionId:requested})=>{
       const uid=await scoped.verifiedUid();
       const loaded=await ctx.client.runTransaction(async tx=>{
        const adapter=ctx.readTransaction(tx);
        const actor=await scoped.resolveInTransaction(adapter,uid);
        const doc=await tx.getDocument({documentPath:"brew_sessions/"+requested});
        assert.ok(doc);const s=Object.fromEntries(Object.entries(doc.fields).map(([k,v])=>[k,decode(v)]));
        assert.equal(actor.bindingVerified,true);assert.equal(actor.actorId,s.owner_actor_id);
        const pred=await adapter.get("prediction_snapshots",s.plan_snapshot.calculation_result_ref.prediction_snapshot_id);
        return {verifiedUid:uid,session:s,prediction:pred};
       });return loaded.result;
      }
     });
     try{
      assert.equal(reattached.getProjection().status,"STOPPED");
      assert.equal(reattached.getProjection().elapsedMs,35000);
      assert.equal(engines.projectConfirmedRendererFrame(reattached.records.session,reattached.records.prediction,reattached.getProjection()).isRunning,false);
      console.log("COMMITTED_MOTION_RUNTIME real_auth_firestore_timer=PASS stopped_reattach=PASS");
     }finally{reattached.dispose();}

     bridge.clearSession("test-detach");assert.equal(connection.frame,null);draw(340);assert.equal(harness.renderer.resourceSnapshot.dynamicBufferCount,0);
     assert.ok(harness.calls.filter(x=>Array.isArray(x)&&x[0]==="draw").length>0);
     console.log("ACTUAL_ENGINE_DYNAMIC_RENDERER confirmed_frame=PASS draw_calls=PASS pause_stop=PASS detach=PASS mocked_webgl=PASS");
    }finally{connection.dispose();bridge.dispose();core.dispose();}
   }finally{
    await browserJourney?.close();
    // Firestore parent deletion does not delete nested Timer documents.
    const children=await ctx.client.runTransaction(async tx=>{
     const docs=[];for(const collectionId of ["timer_lifecycle","timer_lifecycle_events","timer_operations","host_session_gate"])docs.push(...await tx.runQuery({parentDocumentPath:"brew_sessions/"+sessionId,collectionId}));
     return docs.map(d=>d.name);
    });
    const prefix="projects/demo-brewmap-next/databases/(default)/documents/brew_sessions/"+sessionId+"/";
    for(const name of children.result){assert.ok(name.startsWith(prefix));const url="http://"+process.env.FIRESTORE_EMULATOR_HOST+"/v1/"+name;const res=await fetch(url,{method:"DELETE",headers:{authorization:"Bearer owner"},redirect:"error"});assert.ok(res.ok||res.status===404);}
    const deleted=await fetch(root,{method:"DELETE",headers:{authorization:"Bearer owner"},redirect:"error"});assert.ok(deleted.ok||deleted.status===404);
    await p.port.seedFixture("brewing_devices",deviceId,dev);
   }
  }


 }finally{try{await cleanup(p);}finally{for(const a of accounts)await fetch(authOrigin+"/identitytoolkit.googleapis.com/v1/accounts:delete?key=demo-api-key",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({idToken:a.idToken})}).catch(()=>{});}}
});
