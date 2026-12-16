import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {mapPrivateBean} from "../src/owner-library-worker.mjs";
import {purchaseRecords} from "../src/owner-library-form-mapping.mjs";
import {createIsolatedCutoverTransaction,cutoverProvenanceId} from "../src/purchase-correction-cutover-transaction-candidate.mjs";
import {captureIsolatedPreCutoverBackup,reviewIsolatedPreCutoverBackup,reviewPreCutoverCollectionScope,recheckIsolatedPreCutoverSnapshot} from "../src/purchase-correction-personal-library-candidate.mjs";
import {createIsolatedLibraryCustody} from "../src/purchase-correction-library-custody-candidate.mjs";
import {correctionAnchorId} from "../src/purchase-correction-integrity-candidate.mjs";
import {correctionAction} from "../src/purchase-correction-audit-candidate.mjs";
import {decode} from "../src/purchase-correction-library-custody-candidate.mjs";
import {createIsolatedBPurchaseCorrectionRuntime} from "../src/purchase-correction-b-runtime-candidate.mjs";

const schema=JSON.parse(readFileSync(new URL("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC4.json",import.meta.url),"utf8"));
const ajv=new Ajv2020({strict:false});addFormats(ajv);ajv.addSchema(schema);
const validateDefinition=(def,row)=>ajv.getSchema(schema.$id+(def.startsWith("collection:")?"#/properties/collections/properties/"+def.slice(11)+"/items":"#/$defs/"+def))(row)===true;
const owner="usr1_"+"A".repeat(43),uid="synthetic-uid",legacy="synthetic-old-reference",now="2026-12-15T00:00:00.000Z";
const root="projects/brewmap-next/databases/(default)/documents/";
const encode=v=>v===null?{nullValue:null}:typeof v==="string"?{stringValue:v}:typeof v==="boolean"?{booleanValue:v}:typeof v==="number"?{doubleValue:v}:Array.isArray(v)?{arrayValue:{values:v.map(encode)}}:{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]))}};
const value=doc=>Object.fromEntries(Object.entries(doc.fields).map(([k,v])=>[k,decode(v)]));
function fixture({initializationScope="purchase_only_synthetic_rehearsal"}={}){
 const records=new Map(),receipts=new Map();
 const put=(path,row)=>records.set(path,{name:root+path,fields:encode(row).mapValue.fields});
 const fv={source:{value:null,status:"not_stated",unit:null,raw_text:null,evidence_refs:[]},effective:{value:null,status:"not_yet_recorded",unit:null,policy_id:null}};
 put("brewing_devices/synthetic-device",{device_id:"synthetic-device",device_family:"synthetic",device_name:"Synthetic",device_category:"dripper",manufacturer:null,model:null,size:fv,material:fv,filter_family:"paper",brew_method:"pour_over",status:"active"});
 const bean=mapPrivateBean({owner,ownerField:"owner_user_id",operationId:"bean",createdAt:now,input:{name:"Synthetic",country:"",region:"",farm:"",producer:"",varieties:"",process:"",altitude:""}});
 put("bean_masters/"+bean.bean_id,bean);
 const input={beanId:bean.bean_id,coffeeLotId:null,date:"2026-12-01",quantity:200,unit:"g",seller:"Synthetic",product:"Synthetic",amount:"20000",currency:"KRW",roastDate:"",bestBefore:"",memo:""};
 const made=purchaseRecords({owner,operationId:"direct",input,createdAt:now,accountOwned:true});
 const prior=purchaseRecords({owner:legacy,operationId:"legacy",input,createdAt:now});
 for(const p of [made,prior]){
  put("purchase_records/"+p.purchase.purchase_record_id,p.purchase);
  put("vendors/"+p.vendor.vendor_id,p.vendor);
  put("vendor_products/"+p.product.vendor_product_id,p.product);
 }
 let fail=false,authorized=true,active=true,changeDeployment=false,readCount=0,commits=0,tail=Promise.resolve();
 const client={runTransaction(work){
  const run=tail.then(async()=>{
   const staged=[];
   const tx={
    getDocument:async({documentPath})=>{assert.equal(staged.length,0);return structuredClone(records.get(documentPath)??null);},
    runQuery:async({collectionId,structuredQuery:q})=>{
     assert.equal(staged.length,0);assert.equal(q.from[0].collectionId,collectionId);
     const filters=q.where.compositeFilter?.filters??[q.where];
     return [...records.entries()].filter(([p,d])=>p.startsWith(collectionId+"/")&&filters.every(({fieldFilter:f})=>d.fields[f.field.fieldPath]?.stringValue===f.value.stringValue)).
      slice(0,q.limit).map(([,d])=>structuredClone(d));
    },
    stageWrite:w=>{assert.deepEqual(w.currentDocument,{exists:false});staged.push(w);}
   };
   const result=await work(tx);
   if(staged.length){
    if(fail)throw Error("SYNTHETIC_COMMIT_ABORT");
    const next=new Map(records);
    for(const w of staged){const path=w.update.name.slice(root.length);assert.ok(!next.has(path));next.set(path,w.update);}
    records.clear();for(const [k,v] of next)records.set(k,v);commits++;
   }
   return {result};
  });tail=run.catch(()=>{});return run;
 }};
 const service=createIsolatedCutoverTransaction({mode:"isolated_cutover_transaction_test",initializationScope,client,uid,validateDefinition,now:()=>now,
  resolveAccountRecordScope:async({authUid})=>({authUid,ownerUserId:owner,lifecycleStatus:active?"ACTIVE":"SUSPENDED",identityMappingVerified:true,legacyRecordOwnerId:legacy,legacyRecordReferenceVerified:true}),
  readVerifiedDeployment:async()=>({projectId:"brewmap-next",databaseId:"(default)",mainSha:(changeDeployment&&++readCount%2===0?"b":"a").repeat(40),runtimeVersion:"550d8912-d241-45a6-94ae-aed19f5af6be",correctionRoutesDisabled:true}),
  loadIndependentReceipt:async({ownerUserId,manifestId})=>{assert.equal(ownerUserId,owner);return receipts.get(manifestId);},
  authorizeInitialization:async()=>authorized
 });
 return {service,client,records,receipts,put,made,prior,fail:x=>{fail=x;},authorize:x=>{authorized=x;},active:x=>{active=x;},changeDeployment:x=>{changeDeployment=x;},commits:()=>commits};
}
test("cutover collects the verified account and legacy scope; initialization is atomic, create-only and preserves provenance",async()=>{
 const f=fixture(),manifestId="synthetic-manifest",before=structuredClone(f.records);
 const captured=await f.service.capture({manifestId});
 assert.equal(captured.writeCount,0);assert.deepEqual(f.records,before);
 const saved=JSON.parse(captured.bytes);
 assert.deepEqual(saved.unsupportedIds,[f.prior.purchase.purchase_record_id]);assert.equal(saved.entries.length,1);
 assert.equal(saved.historicalAbsence,"NOT_ESTABLISHED");
 await assert.rejects(f.service.review({bytes:captured.bytes,manifestId}),/RECEIPT_UNVERIFIED/);
 f.receipts.set(manifestId,captured.receipt);
 assert.equal((await f.service.review({bytes:captured.bytes,manifestId})).writeCount,0);
 f.authorize(false);await assert.rejects(f.service.initialize({bytes:captured.bytes,manifestId}),/UNAPPROVED/);
 f.authorize(true);f.fail(true);await assert.rejects(f.service.initialize({bytes:captured.bytes,manifestId}),/COMMIT_ABORT/);
 assert.deepEqual(f.records,before);
 f.fail(false);
 const competing=await Promise.allSettled([f.service.initialize({bytes:captured.bytes,manifestId}),f.service.initialize({bytes:captured.bytes,manifestId})]);
 assert.equal(competing[0].value.writeCount,2);assert.match(competing[1].reason.message,/ALREADY_INITIALIZED/);
 assert.equal(f.commits(),1);
 for(const [key,doc] of before)assert.deepEqual(f.records.get(key),doc);
 const head=value(f.records.get("isolated_correction_heads/"+correctionAnchorId(owner,f.made.purchase.purchase_record_id)));
 const provenance=value(f.records.get("isolated_correction_cutovers/"+cutoverProvenanceId(owner)));
 assert.equal(head.revision,0);assert.equal(provenance.receiptSha256,captured.receipt.fileSha256);
 assert.equal(provenance.historicalAbsence,"NOT_ESTABLISHED");
});
test("changed originals, mismatched evidence, orphaned events and account/deployment changes never initialize",async()=>{
 const f=fixture(),manifestId="synthetic-manifest",saved=await f.service.capture({manifestId});
 f.receipts.set(manifestId,saved.receipt);
 const args={bytes:saved.bytes,manifestId};
 await assert.rejects(f.service.review({...args,bytes:Buffer.concat([args.bytes,Buffer.from(" ")])}),/FILE_CHANGED/);
 f.put("vendors/"+f.made.vendor.vendor_id,{...f.made.vendor,vendor_name:"Changed"});
 await assert.rejects(f.service.initialize(args),/LIBRARY_FORM_INVALID/);
 f.put("vendors/"+f.made.vendor.vendor_id,{...f.made.vendor,created_at:"2026-12-14T00:00:00.000Z"});
 await assert.rejects(f.service.initialize(args),/SNAPSHOT_CHANGED/);
 f.put("vendors/"+f.made.vendor.vendor_id,f.made.vendor);
 f.active(false);await assert.rejects(f.service.initialize(args),/ACCOUNT_RECORD_SCOPE/);f.active(true);
 f.changeDeployment(true);await assert.rejects(f.service.initialize(args),/DEPLOYMENT_CHANGED/);f.changeDeployment(false);
 f.put("audit_events/orphan",{owner_user_id:owner,action:correctionAction,entity_id:"deleted"});
 await assert.rejects(f.service.initialize(args),/EXISTING_HISTORY/);
 assert.equal(f.commits(),0);
});
test("B runtime defaults closed and cannot enable correction writes without the correction reader",async()=>{
 const opts={mode:"isolated_b_runtime_test",authenticate:()=>assert.fail("authentication must not execute")};
 const request=()=>new Request("https://isolated.invalid/isolated/correction/write",{method:"POST"});
 assert.equal((await createIsolatedBPurchaseCorrectionRuntime(opts).dispatch(request())).status,503);
 assert.equal((await createIsolatedBPurchaseCorrectionRuntime({...opts,readEnabled:true}).dispatch(request())).status,503);
 assert.throws(()=>createIsolatedBPurchaseCorrectionRuntime({...opts,writeEnabled:true}),/READERS_REQUIRED/);
 assert.throws(()=>createIsolatedBPurchaseCorrectionRuntime(opts).createPurchaseForVerifiedUid(uid,{}),/DISABLED/);
});

test("authenticated B purchase creation requires a complete mixed scope, atomically creates genesis and replays without duplicate writes",async()=>{
 const {fixture}=await import("./purchase-correction-app-fixture.mjs"),f=fixture();
 const req=(path,body,token="signed")=>new Request("https://isolated.invalid/isolated/correction/"+path,{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+token},body:JSON.stringify(body)});
 const args={operationId:"new-purchase",input:{...f.input,quantity:250,amount:"25000"}};
 const send=body=>f.dispatch(req("create-purchase",body));
 assert.equal((await f.dispatch(req("create-purchase",args,"invalid"))).status,401);
 assert.equal((await send({...args,ownerUserId:"other"})).status,400);
 assert.equal(f.commits(),0);
 f.fail(true);assert.equal((await send(args)).status,403);assert.equal(f.commits(),0);f.fail(false);
 const res=await send(args);assert.equal(res.status,200);
 const receipt=await res.json();assert.equal(receipt.replayed,false);assert.equal(f.commits(),1);
 assert.deepEqual(Object.keys(receipt).sort(),["id","replayed"]);
 const read=await f.dispatch(req("read-mixed",{}));assert.equal(read.status,200);
 const mixed=await read.json(),created=mixed.projections.find(p=>p.purchase.id===receipt.id);
 assert.equal(created.correction.revision,0);assert.equal(created.purchase.weightG,250);
 assert.equal(created.purchase.pricePer100,10000);assert.equal(mixed.purchases.length,3);
 const replay=await send(args);assert.equal(replay.status,200);assert.deepEqual(await replay.json(),{id:receipt.id,replayed:true});
 assert.equal(f.commits(),1);
 for(const [path,doc] of f.originals)assert.deepEqual(f.records.get(path),doc);
 f.removeAnchor();assert.equal((await send({...args,operationId:"blocked"})).status,403);assert.equal(f.commits(),1);
});


test("cutover preflight returns only scoped counts without receipt, export or writes",async()=>{
 const f=fixture(),before=structuredClone(f.records);
 f.authorize(false);
 assert.deepEqual(await f.service.preflight(),{
  status:"PURCHASE_SCOPE_REVIEWED",eligibleCount:1,excludedCount:1,purchaseCount:2,
  historicalAbsence:"NOT_ESTABLISHED",writeCount:0
 });
 assert.deepEqual(f.records,before);assert.equal(f.receipts.size,0);assert.equal(f.commits(),0);
 f.active(false);await assert.rejects(f.service.preflight(),/ACCOUNT_RECORD_SCOPE/);f.active(true);
 f.changeDeployment(true);await assert.rejects(f.service.preflight(),/DEPLOYMENT_CHANGED/);f.changeDeployment(false);
 f.put("audit_events/orphan",{owner_user_id:owner,action:correctionAction,entity_id:"deleted"});
 await assert.rejects(f.service.preflight(),/EXISTING_HISTORY/);
 assert.equal(f.commits(),0);
});


test("A separate pre-cutover pair preserves typed originals before heads exist and cannot masquerade as post-cutover custody",async()=>{
 const f=fixture(),before=structuredClone(f.records);
 const verifiedScope={authUid:uid,ownerUserId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true,legacyRecordOwnerId:legacy,legacyRecordReferenceVerified:true};
 const mode="isolated_pre_cutover_backup_test";
 const args={mode,client:f.client,uid,resolveAccountRecordScope:async()=>verifiedScope,readVerifiedDeployment:async()=>({projectId:"brewmap-next",databaseId:"(default)",mainSha:"a".repeat(40),runtimeVersion:"550d8912-d241-45a6-94ae-aed19f5af6be",correctionRoutesDisabled:true}),validateDefinition,createdAt:now,backupId:"pre-synthetic"};
 const saved=await captureIsolatedPreCutoverBackup(args);
 const review={mode,bytes:saved.bytes,trustedReceipt:saved.receipt,cutoverBytes:saved.cutoverBytes,trustedCutoverReceipt:saved.cutoverReceipt,verifiedScope,authenticatedUid:uid,validateDefinition};
 const result=reviewIsolatedPreCutoverBackup(review);
 assert.equal(result.status,"PARTIAL_REVIEW_REQUIRED");assert.equal(result.recordCounts.purchase_records,2);assert.equal(result.recordCounts.tasting_evaluations,0);
 const packageData=JSON.parse(saved.bytes).backup;
 assert.deepEqual(packageData.payload.records_by_collection.purchase_records.find(r=>r.relativePath==="purchase_records/"+f.made.purchase.purchase_record_id).fields,before.get("purchase_records/"+f.made.purchase.purchase_record_id).fields);
 assert.throws(()=>createIsolatedLibraryCustody({mode:"isolated_library_custody_test",backup:packageData,expectedOwner:owner,complete:true}));
 assert.throws(()=>reviewIsolatedPreCutoverBackup({...review,bytes:Buffer.concat([saved.bytes,Buffer.from(" ")])}),/RECEIPT_INVALID/);
 assert.throws(()=>reviewIsolatedPreCutoverBackup({...review,cutoverBytes:Buffer.concat([saved.cutoverBytes,Buffer.from(" ")])}),/EVIDENCE_INVALID/);
 assert.deepEqual(f.records,before);assert.equal(f.commits(),0);
});


test("expanded pre-cutover preserves populated evaluations, notes, blends and calculation links without foreign rows",async()=>{
 const f=fixture(),first=f.made.purchase.bean_id;
 const second=mapPrivateBean({owner,ownerField:"owner_user_id",operationId:"second-bean",createdAt:now,input:{name:"Second synthetic",country:"",region:"",farm:"",producer:"",varieties:"",process:"",altitude:""}});
 f.put("bean_masters/"+second.bean_id,second);
 f.put("blend_profile_families/family",{blend_profile_family_id:"family",profile_name:"Synthetic blend",owner_actor_id:legacy,blend_stage:"post_roast",status:"active",created_at:now});
 f.put("blend_profile_versions/version",{blend_profile_version_id:"version",blend_profile_family_id:"family",version:"1",components:[{bean_id:first,ratio_bp:7500},{bean_id:second.bean_id,ratio_bp:2500}],ratio_total_bp:10000,blend_stage:"post_roast",is_immutable:true,created_at:now});
 f.put("brew_sessions/session",{brew_session_id:"session",owner_user_id:owner,brew_type:"blend",blend_profile_version_id:"version",device_id:"synthetic-device",plan_snapshot:{parameters:{},pour_events:[]},execution_events:[],session_status:"committed",created_at:now});
 f.put("tasting_evaluations/evaluation",{evaluation_id:"evaluation",brew_session_id:"session",owner_user_id:owner,evaluation_status:"recorded",fields:{acidity:{value:4,status:"user_entered"},memo:{value:"Synthetic memo",status:"user_entered"}},created_at:now});
 f.put("coffee_notes/note",{coffee_note_id:"note",owner_actor_id:legacy,note_type:"blend_note",note_scope:"blend",blend_profile_version_id:"version",note_text:"Synthetic note",note_status:"active",created_at:now});
 f.put("coffee_note_session_links/link",{coffee_note_session_link_id:"link",coffee_note_id:"note",brew_session_id:"session",relation_type:"same_blend_experience",created_at:now});
 const common={owner_user_id:owner,request_id:"request",calculation_input_snapshot_id:"input",created_at:now},identity={input_revision_no:1,input_hash:"a".repeat(64)},execution={...identity,calculation_run_id:"run"};
 f.put("brewiq_calculation_requests/request",{...common,requested_outputs:["prediction"],admission_status:"committed"});
 f.put("brewiq_calculation_input_snapshots/input",{...common,...identity,canonicalization_version:"1",normalized_input:{}});
 f.put("brewiq_calculation_runs/run",{...common,...execution,execution_status:"completed",engine_version:"synthetic"});
 f.put("recommendation_snapshots/recommendation",{...common,...execution,recommendation_snapshot_id:"recommendation",target_context:{},recommendations:[],engine_version:"synthetic"});
 f.put("prediction_snapshots/prediction",{...common,...execution,prediction_snapshot_id:"prediction",brew_session_id:"session",recommendation_snapshot_id:"recommendation",input_context:{},predicted_outputs:{},engine_version:"synthetic",prediction_status:"recorded"});
 const before=structuredClone(f.records);
 const verifiedScope={authUid:uid,ownerUserId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true,legacyRecordOwnerId:legacy,legacyRecordReferenceVerified:true};
 const mode="isolated_pre_cutover_backup_test";
 const args={mode,client:f.client,uid,resolveAccountRecordScope:async()=>verifiedScope,readVerifiedDeployment:async()=>({projectId:"brewmap-next",databaseId:"(default)",mainSha:"a".repeat(40),runtimeVersion:"550d8912-d241-45a6-94ae-aed19f5af6be",correctionRoutesDisabled:true}),validateDefinition,createdAt:now,backupId:"pre-expanded"};
 const saved=await captureIsolatedPreCutoverBackup(args);
 const review=reviewIsolatedPreCutoverBackup({mode,bytes:saved.bytes,trustedReceipt:saved.receipt,cutoverBytes:saved.cutoverBytes,trustedCutoverReceipt:saved.cutoverReceipt,verifiedScope,authenticatedUid:uid,validateDefinition});
 assert.equal(review.status,"PARTIAL_REVIEW_REQUIRED");
 const rows=JSON.parse(saved.bytes).backup.payload.records_by_collection;
 for(const c of ["tasting_evaluations","coffee_notes","coffee_note_session_links","blend_profile_families","blend_profile_versions","brewiq_calculation_requests","brewiq_calculation_input_snapshots","brewiq_calculation_runs","recommendation_snapshots","prediction_snapshots"]){
  assert.equal(review.recordCounts[c],1);assert.deepEqual(rows[c][0].fields,before.get(rows[c][0].relativePath).fields);
 }
 assert.deepEqual(f.records,before);assert.equal(f.commits(),0);
 f.put("coffee_note_session_links/foreign",{coffee_note_session_link_id:"foreign",coffee_note_id:"foreign-note",brew_session_id:"session",relation_type:"same_blend_experience",created_at:now});
 await assert.rejects(captureIsolatedPreCutoverBackup(args),/PRE_CUTOVER_NOTE_LINK_OWNER|PERSONAL_BACKUP_EXTERNAL_OR_MISSING_REFERENCE/);
 assert.equal(f.commits(),0);
});


test("nested committed brew plan retains linked purchases and calculation proof, rejects mismatches",async()=>{
 const f=fixture(),bean=f.made.purchase.bean_id,other=mapPrivateBean({owner,ownerField:"owner_user_id",operationId:"nested-second",createdAt:now,input:{name:"Other",country:"",region:"",farm:"",producer:"",varieties:"",process:"",altitude:""}});
 f.put("bean_masters/"+other.bean_id,other);
 const blend={total_dose_g:20,components:[{component_id:"one",bean_id:bean,coffee_lot_id:null,purchase_record_id:f.made.purchase.purchase_record_id,applied_ratio_bp:7500,planned_dose_g:15},{component_id:"two",bean_id:other.bean_id,coffee_lot_id:null,purchase_record_id:null,applied_ratio_bp:2500,planned_dose_g:5}]};
 const {hashNormalizedInput,INPUT_CANONICALIZATION_VERSION}=await import("../src/calculation-input-review.mjs");
 const normalized={verified_lineage:{brew_type:"blend",bean_id:null,coffee_lot_id:null,purchase_record_id:null,blend_snapshot:blend}};
 const common={owner_user_id:owner,request_id:"req",calculation_input_snapshot_id:"in",created_at:now};
 const hash=hashNormalizedInput(normalized),identity={input_revision_no:1,input_hash:hash},execution={...identity,calculation_run_id:"run"};
 f.put("brewiq_calculation_requests/req",{...common,requested_outputs:["prediction"],admission_status:"committed"});
 f.put("brewiq_calculation_input_snapshots/in",{...common,...identity,canonicalization_version:INPUT_CANONICALIZATION_VERSION,normalized_input:normalized});
 f.put("brewiq_calculation_runs/run",{...common,...execution,execution_status:"completed",engine_version:"synthetic"});
 f.put("prediction_snapshots/pred",{...common,...execution,prediction_snapshot_id:"pred",input_context:{},predicted_outputs:{},engine_version:"synthetic",prediction_status:"recorded"});
 const ref={request_id:"req",calculation_input_snapshot_id:"in",...execution,prediction_snapshot_id:"pred",recommendation_snapshot_id:null,candidate_id:null};
 const session={brew_session_id:"nested",owner_user_id:owner,brew_type:"blend",device_id:"synthetic-device",plan_snapshot:{parameters:{},pour_events:[],blend_snapshot:blend,calculation_result_ref:ref},execution_events:[],session_status:"committed",created_at:now};
 f.put("brew_sessions/nested",session);
 const scope={authUid:uid,ownerUserId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true,legacyRecordOwnerId:legacy,legacyRecordReferenceVerified:true};
 const args={mode:"isolated_pre_cutover_backup_test",client:f.client,uid,resolveAccountRecordScope:async()=>scope,readVerifiedDeployment:async()=>({projectId:"brewmap-next",databaseId:"(default)",mainSha:"a".repeat(40),runtimeVersion:"550d8912-d241-45a6-94ae-aed19f5af6be",correctionRoutesDisabled:true}),validateDefinition,createdAt:now,backupId:"nested"};
 const before=structuredClone(f.records),saved=await captureIsolatedPreCutoverBackup(args);
 const rows=JSON.parse(saved.bytes).backup.payload.records_by_collection;
 assert.deepEqual(rows.brew_sessions[0].fields,before.get("brew_sessions/nested").fields);
 assert.equal(saved.scopeStatus,"PARTIAL_REVIEW_REQUIRED");
 const altered=structuredClone(session);altered.plan_snapshot.blend_snapshot.components[0].bean_id=other.bean_id;
 f.put("brew_sessions/nested",altered);
 await assert.rejects(captureIsolatedPreCutoverBackup(args),/PRE_CUTOVER_NESTED_PURCHASE/);
 f.put("brew_sessions/nested",{...session,plan_snapshot:{...session.plan_snapshot,calculation_result_ref:{...ref,input_hash:"b".repeat(64)}}});
 await assert.rejects(captureIsolatedPreCutoverBackup(args),/PRE_CUTOVER_NESTED_CALC_HASH/);
 f.put("brew_sessions/nested",session);
 f.put("brewiq_calculation_input_snapshots/in",{...common,...identity,canonicalization_version:INPUT_CANONICALIZATION_VERSION,normalized_input:{...normalized,changed:true}});
 await assert.rejects(captureIsolatedPreCutoverBackup(args),/PRE_CUTOVER_NESTED_INPUT_HASH/);
 assert.equal(f.commits(),0);
});


test("pre-cutover retains immutable historical imports and session environment with verified source references",async()=>{
 const f=fixture();
 const {historicalContentHash,historicalRecordId}=await import("../src/historical-brew-import-rc2.mjs");
 const val=(value,unit,value_origin="recorded")=>({value,unit,value_origin,source:null}),missing=unit=>val(null,unit,"not_recorded");
 const content={source_record_key:"synthetic-history",recorded_date:"2026-01-01",source_row:2,original_experiment_no:1,bean_label_raw:"Synthetic only",dose:val(30,"g"),components_recorded:{},water:val(300,"mL","reported_measured"),bypass_water:null,device_label_raw:null,grinder_label_raw:null,native_setting_raw:null,temperature_recorded:missing("degC"),program_time_recorded:missing("s"),stages:[],measurements:{initial_beverage_g:missing("g"),tds:missing("%"),ey:missing("%")},delayed_discharge:null,initial_recovery_recorded:missing("fraction"),sensory:{acidity:missing("score_0_to_5"),sweetness:missing("score_0_to_5"),bitterness:missing("score_0_to_5"),overall_rating:val(3.9,"score_0_to_5","reported_subjective")},historical_predictions:[],memo_raw:null,flags:[]};
 const sourceHash="c".repeat(64),contentHash=historicalContentHash(content),historyId=historicalRecordId(owner,sourceHash,content.source_record_key);
 const history={historical_brew_id:historyId,owner_user_id:owner,access_scope:"private",record_origin:"historical_import",record_status:"historical",execution_eligible:false,source_document_sha256:sourceHash,record_content_sha256:contentHash,hash_contract:"BM-HISTORICAL-CANONICAL-JSON-V1",recorded_date:content.recorded_date,imported_at:now,linked_brew_session_id:null,content};
 f.put("historical_brew_records/"+historyId,history);
 const recipe={kind:"recommended_private_history",historical_brew_id:historyId,candidate_id:"history:"+historyId,source_revision:contentHash,source_document_sha256:sourceHash};
 const session={brew_session_id:"env-session",owner_user_id:owner,brew_type:"single",device_id:"synthetic-device",plan_snapshot:{parameters:{},pour_events:[],verified_recipe_source:recipe},execution_events:[],session_status:"committed",environment_snapshot_ids:["env"],created_at:now};
 const environment={environment_snapshot_id:"env",brew_session_id:"env-session",environment:{temperature_c:26},equipment_snapshot:{grinder_label:"synthetic"},created_at:now};
 f.put("brew_sessions/env-session",session);f.put("brew_environment_snapshots/env",environment);
 const scope={authUid:uid,ownerUserId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true,legacyRecordOwnerId:legacy,legacyRecordReferenceVerified:true};
 const args={mode:"isolated_pre_cutover_backup_test",client:f.client,uid,resolveAccountRecordScope:async()=>scope,readVerifiedDeployment:async()=>({projectId:"brewmap-next",databaseId:"(default)",mainSha:"a".repeat(40),runtimeVersion:"550d8912-d241-45a6-94ae-aed19f5af6be",correctionRoutesDisabled:true}),validateDefinition,createdAt:now,backupId:"historical-env"};
 const before=structuredClone(f.records),saved=await captureIsolatedPreCutoverBackup(args),rows=JSON.parse(saved.bytes).backup.payload.records_by_collection;
 for(const c of ["historical_brew_records","brew_environment_snapshots"]){assert.equal(rows[c].length,1);assert.deepEqual(rows[c][0].fields,before.get(rows[c][0].relativePath).fields);}
 assert.equal(saved.scopeStatus,"PARTIAL_REVIEW_REQUIRED");assert.deepEqual(f.records,before);
 f.put("historical_brew_records/"+historyId,{...history,content:{...content,memo_raw:"tampered"}});
 await assert.rejects(captureIsolatedPreCutoverBackup(args),/PRE_CUTOVER_HISTORY_INTEGRITY/);
 f.put("historical_brew_records/"+historyId,history);
 f.put("brew_sessions/env-session",{...session,plan_snapshot:{...session.plan_snapshot,verified_recipe_source:{...recipe,source_revision:"d".repeat(64)}}});
 await assert.rejects(captureIsolatedPreCutoverBackup(args),/PRE_CUTOVER_HISTORY_SOURCE/);
 f.put("brew_sessions/env-session",session);
 f.put("brew_environment_snapshots/env",{...environment,brew_session_id:"other-session"});
 await assert.rejects(captureIsolatedPreCutoverBackup(args),/PRE_CUTOVER_ENVIRONMENT_LINK|PERSONAL_BACKUP_EXTERNAL_OR_MISSING_REFERENCE/);
 assert.equal(f.commits(),0);
});


test("pre-cutover follows only referenced equipment and checks conversion profile relationships",async()=>{
 const f=fixture(),device=value(f.records.get("brewing_devices/synthetic-device"));
 f.put("brewing_devices/unused",{...device,device_id:"unused"});
 const grinder={grinder_id:"grinder",manufacturer:"Synthetic",model:"Synthetic",adjustment_scale:"D",status:"active"};
 f.put("grinders/grinder",grinder);f.put("grinders/unused",{...grinder,grinder_id:"unused"});
 const profile={conversion_profile_id:"profile",grinder_id:"grinder",version:1,created_at:now,native_grinder_scale:"D",conversion_method:"identity_mapping",source_confidence:"synthetic",rows:[{native_grinder_setting:18,raw_d:18,brewmap_standard_d:18}],source_evidence_refs:[]};
 f.put("grinder_conversion_profiles/profile",profile);
 const session={brew_session_id:"equipment-session",owner_user_id:owner,brew_type:"single",device_id:"synthetic-device",grinder_id:"grinder",plan_snapshot:{parameters:{},pour_events:[],grind_context:{grinder_id:"grinder",native_grinder_setting:18,native_grinder_scale:"D",conversion_profile_id:"profile",conversion_profile_version:1}},execution_events:[],session_status:"committed",created_at:now};
 f.put("brew_sessions/equipment-session",session);
 const scope={authUid:uid,ownerUserId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true,legacyRecordOwnerId:legacy,legacyRecordReferenceVerified:true};
 const args={mode:"isolated_pre_cutover_backup_test",client:f.client,uid,resolveAccountRecordScope:async()=>scope,readVerifiedDeployment:async()=>({projectId:"brewmap-next",databaseId:"(default)",mainSha:"a".repeat(40),runtimeVersion:"550d8912-d241-45a6-94ae-aed19f5af6be",correctionRoutesDisabled:true}),validateDefinition,createdAt:now,backupId:"equipment"};
 const before=structuredClone(f.records),saved=await captureIsolatedPreCutoverBackup(args),rows=JSON.parse(saved.bytes).backup.payload.records_by_collection;
 for(const [c,k] of [["brewing_devices","synthetic-device"],["grinders","grinder"],["grinder_conversion_profiles","profile"]]){
  assert.equal(rows[c].length,1);assert.deepEqual(rows[c][0].fields,before.get(c+"/"+k).fields);
 }
 assert.deepEqual(f.records,before);assert.equal(saved.scopeStatus,"PARTIAL_REVIEW_REQUIRED");
 f.put("grinder_conversion_profiles/profile",{...profile,grinder_id:"unused"});
 await assert.rejects(captureIsolatedPreCutoverBackup(args),/PRE_CUTOVER_GRIND_PROFILE_LINK/);
 f.put("grinder_conversion_profiles/profile",profile);
 f.put("grinders/grinder",{...grinder,owner_user_id:"foreign"});
 await assert.rejects(captureIsolatedPreCutoverBackup(args),/PERSONAL_BACKUP_FOREIGN_REFERENCE/);
 assert.equal(f.commits(),0);
});


test("pre-cutover retains explicit evidence and policy references and accounts for all RC4 collections",async()=>{
 const f=fixture(),device=value(f.records.get("brewing_devices/synthetic-device"));
 const catalog={access_scope:"catalog",owner_actor_id:null};
 const src={source_id:"source",publisher:"Synthetic",title:"Synthetic",url:"https://example.invalid/source",source_type:"guide",source_directness:"direct",source_grade:"S1",...catalog};
 const ev={evidence_id:"evidence",source_id:"source",evidence_scope:"equipment",captured_text:"Synthetic evidence",verification_status:"source_recorded",source_grade:"S1",url:"https://example.invalid/source",...catalog};
 f.put("sources/source",src);f.put("source_evidence/evidence",ev);
 const policy={policy_id:"policy",version:"1",scope:"synthetic",rule:"Preserve original"};
 f.put("default_value_policies/policy",policy);f.put("default_value_policies/unused",{...policy,policy_id:"unused"});
 const size=structuredClone(device.size);size.source.evidence_refs=["evidence"];size.effective.policy_id="policy";
 f.put("brewing_devices/synthetic-device",{...device,size});
 const guide={brew_guide_id:"guide",guide_name:"Synthetic",guide_type:"test",publisher:"Synthetic",source_id:"source",recipe_refs:["recipe"],evidence_refs:["evidence"],source_grade:"S1",status:"active",version:"1",device_id:"synthetic-device"};
 f.put("brew_guides/guide",guide);
 const recipe={recipe_id:"recipe",recipe_name:"Synthetic",recipe_family:"user_manual",recipe_kind:"user_single",device_id:"synthetic-device",applicability_scope:{},catalog_status:"private_user_record",source_grade:"S1",source_refs:["evidence"],brew_guide_ids:["guide"],current_version_id:"version",access_scope:"private",owner_user_id:owner};
 f.put("recipes/recipe",recipe);
 f.put("recipe_versions/version",{recipe_version_id:"version",recipe_id:"recipe",version:"1",version_status:"published",is_immutable:true,applicability_scope:{},parameters:{},pour_events:[],data_provenance:{},testing_status:"not_tested",readiness_status:"needs_input"});
 const scope={authUid:uid,ownerUserId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true,legacyRecordOwnerId:legacy,legacyRecordReferenceVerified:true};
 const args={mode:"isolated_pre_cutover_backup_test",client:f.client,uid,resolveAccountRecordScope:async()=>scope,readVerifiedDeployment:async()=>({projectId:"brewmap-next",databaseId:"(default)",mainSha:"a".repeat(40),runtimeVersion:"550d8912-d241-45a6-94ae-aed19f5af6be",correctionRoutesDisabled:true}),validateDefinition,createdAt:now,backupId:"policy"};
 const before=structuredClone(f.records),saved=await captureIsolatedPreCutoverBackup(args),rows=JSON.parse(saved.bytes).backup.payload.records_by_collection;
 for(const c of ["sources","source_evidence","brew_guides","default_value_policies","recipes","recipe_versions"]){assert.equal(rows[c].length,1);assert.deepEqual(rows[c][0].fields,before.get(rows[c][0].relativePath).fields);}
 assert.ok(saved.readUsage.calls>0);assert.ok(saved.readUsage.returnedDocuments>0);
 const schemaCollections=Object.keys(schema.properties.collections.properties),classification=reviewPreCutoverCollectionScope({schemaCollections});
 assert.equal(classification.declared.length,33);assert.equal(Object.keys(classification.outside).length,4);assert.equal(classification.status,"PARTIAL_REVIEW_REQUIRED");
 assert.throws(()=>reviewPreCutoverCollectionScope({schemaCollections:[...schemaCollections,"new_unknown"]}),/UNCLASSIFIED_COLLECTION/);
 f.records.delete("default_value_policies/policy");
 await assert.rejects(captureIsolatedPreCutoverBackup(args),/PERSONAL_BACKUP_FOREIGN_REFERENCE/);
 assert.equal(f.commits(),0);
});


test("read-only default blocks initialization even with valid purchase proof; matching partial full snapshot is still ineligible",async()=>{
 const f=fixture({initializationScope:"read_only"}),before=structuredClone(f.records);
 const scope={authUid:uid,ownerUserId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true,legacyRecordOwnerId:legacy,legacyRecordReferenceVerified:true};
 const args={mode:"isolated_pre_cutover_backup_test",client:f.client,uid,resolveAccountRecordScope:async()=>scope,readVerifiedDeployment:async()=>({projectId:"brewmap-next",databaseId:"(default)",mainSha:"a".repeat(40),runtimeVersion:"550d8912-d241-45a6-94ae-aed19f5af6be",correctionRoutesDisabled:true}),validateDefinition,createdAt:now,backupId:"partial-gate"};
 const saved=await captureIsolatedPreCutoverBackup(args);
 f.receipts.set(args.backupId,saved.cutoverReceipt);
 await assert.rejects(f.service.initialize({bytes:saved.cutoverBytes,manifestId:args.backupId}),/COMPLETE_BACKUP_REQUIRED/);
 const review={...args,bytes:saved.bytes,trustedReceipt:saved.receipt,cutoverBytes:saved.cutoverBytes,trustedCutoverReceipt:saved.cutoverReceipt,verifiedScope:scope,authenticatedUid:uid};
 assert.deepEqual(await recheckIsolatedPreCutoverSnapshot(review),{status:"PARTIAL_SNAPSHOT_MATCHED",initializationEligible:false,writeCount:0});
 assert.deepEqual(f.records,before);
 const bean=mapPrivateBean({owner,ownerField:"owner_user_id",operationId:"changed-since-backup",createdAt:now,input:{name:"New synthetic",country:"",region:"",farm:"",producer:"",varieties:"",process:"",altitude:""}});
 f.put("bean_masters/"+bean.bean_id,bean);
 await assert.rejects(recheckIsolatedPreCutoverSnapshot(review),/SNAPSHOT_CHANGED/);
 assert.equal(f.commits(),0);
});


test("unmounted owner census uses a read-only REST transaction, returns counts only and rejects writes",async()=>{
 const {createPurchaseCutoverReadOnlyWorkerCandidate,createCensusReadTransport}=await import("../src/purchase-cutover-readonly-worker-candidate.mjs");
 const f=fixture(),before=structuredClone(f.records),calls=[];
 const firestore="https://firestore.googleapis.com/v1/projects/brewmap-next/databases/(default)/documents";
 const reply=value=>new Response(JSON.stringify(value),{status:200});
 const transport=async(url,init)=>{
  const b=JSON.parse(init.body);
  if(url.startsWith("https://identitytoolkit.googleapis.com/")){calls.push("lookup");return reply({users:[{localId:uid,disabled:false,validSince:"1"}]});}
  assert.ok(url.startsWith(firestore+":"));const op=url.slice(firestore.length+1);calls.push(op);
  if(op==="beginTransaction"){assert.deepEqual(b,{options:{readOnly:{}}});return reply({transaction:"synthetic-transaction"});}
  assert.equal(b.transaction,"synthetic-transaction");
  if(op==="batchGet"){const name=b.documents[0],d=f.records.get(name.slice(root.length));return reply([d?{found:d}:{missing:name}]);}
  if(op==="runQuery"){
   const q=b.structuredQuery,c=q.from[0].collectionId,filters=q.where.compositeFilter?.filters??[q.where];
   return reply([...f.records.entries()].filter(([p,d])=>p.startsWith(c+"/")&&filters.every(({fieldFilter:g})=>d.fields[g.field.fieldPath]?.stringValue===g.value.stringValue)).slice(0,q.limit).map(([,document])=>({document})));
  }
  if(op==="rollback")return reply({});
  assert.fail("Unexpected operation "+op);
 };
 const scope={authUid:uid,ownerUserId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true,legacyRecordOwnerId:legacy,legacyRecordReferenceVerified:true};
 const opts={mode:"isolated_readonly_census_test",readVerifiedDeployment:async()=>({projectId:"brewmap-next",databaseId:"(default)",mainSha:"a".repeat(40),runtimeVersion:"550d8912-d241-45a6-94ae-aed19f5af6be",correctionRoutesDisabled:true}),validateDefinition,fetchImpl:transport,
  createAuth:()=>({verifyFirebaseIdToken:async t=>({uid:t==="foreign"?"other":uid,claims:{auth_time:2}}),getFirestoreAccessToken:async()=>"synthetic-token"}),
  createBinding:()=>({resolveAccountRecordScopeInTransaction:async args=>{assert.equal(args.authUid,uid);return scope;}})};
 const env={FIREBASE_PROJECT_ID:"brewmap-next",BREWMAP_ALLOWED_ORIGIN:"https://ohyaksa.github.io",BM_DIAGNOSTIC_OWNER_UID:uid,FIRESTORE_SERVICE_ACCOUNT_EMAIL:"synthetic",FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY:"synthetic",FIREBASE_WEB_API_KEY:"synthetic"};
 const request=(token="owner",method="GET",query="")=>new Request("https://example.invalid/isolated/cutover/preflight"+query,{method,headers:{origin:"https://ohyaksa.github.io",authorization:"Bearer "+token}});
 const disabled=createPurchaseCutoverReadOnlyWorkerCandidate(opts);
 assert.equal((await disabled(request(),env)).status,503);assert.deepEqual(calls,[]);
 const worker=createPurchaseCutoverReadOnlyWorkerCandidate({...opts,enabled:true});
 assert.equal((await worker(request("foreign"),env)).status,403);assert.equal((await worker(request("owner","POST"),env)).status,405);assert.equal((await worker(request("owner","GET","?uid=other"),env)).status,404);assert.deepEqual(calls,[]);
 const response=await worker(request(),env);assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{status:"PURCHASE_SCOPE_REVIEWED",purchaseCount:2,eligibleCount:1,excludedCount:1,historicalAbsence:"NOT_ESTABLISHED",writeCount:0,scope:"PURCHASE_ONLY",initializationEligible:false});
 assert.equal(calls[0],"lookup");assert.equal(calls.at(-1),"rollback");assert.ok(!calls.includes("commit"));assert.deepEqual(f.records,before);assert.equal(f.commits(),0);
 const guarded=createCensusReadTransport(transport);
 await assert.rejects(guarded(firestore+":commit",{method:"POST",body:"{}"}),/TRANSPORT_DENIED/);
 await assert.rejects(guarded("https://example.invalid/anything",{method:"POST",body:"{}"}),/TRANSPORT_DENIED/);
});
