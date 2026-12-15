import {assertIsolatedPurchaseCommitScope} from "../src/purchase-correction-commit-guard-candidate.mjs";
import {captureIsolatedCutover,reviewIsolatedCutover} from "../src/purchase-correction-cutover-candidate.mjs";
import {reviewIsolatedExistingPurchaseBaseline} from "../src/purchase-correction-existing-baseline-candidate.mjs";
import {createIsolatedCorrectionCustody,reviewIsolatedCorrectionCustody} from "../src/purchase-correction-custody-candidate.mjs";
import {captureIsolatedCorrectionCheckpoint,reviewIsolatedCorrectionCheckpoint,planIsolatedGenesis,verifyTrustedCorrectionCheckpoint} from "../src/purchase-correction-checkpoint-candidate.mjs";
import {createIsolatedAnchoredCorrectionService,initialCorrectionAnchor,verifyCorrectionAnchor,correctionAnchorId} from "../src/purchase-correction-integrity-candidate.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {purchaseRecords} from "../src/owner-library-form-mapping.mjs";
import {createBackupPackage,verifyBackupPackage,restoreBackupDryRun} from "../src/backup-package.js";
import {createIsolatedPurchaseCorrectionService,readCorrectionAudits,projectCorrectionPurchase} from "../src/purchase-correction-audit-candidate.mjs";
const schema=JSON.parse(readFileSync(new URL("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC4.json",import.meta.url),"utf8"));
const ajv=new Ajv2020({strict:false});addFormats(ajv);ajv.addSchema(schema);
const valid=r=>ajv.getSchema(schema.$id+"#/$defs/AuditEvent")(r)===true;
const owner="usr1_"+"A".repeat(43),now="2026-12-13T00:00:00.000Z";
const input={beanId:"synthetic-bean",coffeeLotId:null,date:"2026-12-01",quantity:10,unit:"kg",seller:"synthetic seller",product:"synthetic product",amount:"50000",currency:"KRW",roastDate:"",bestBefore:"",memo:""};
function fixture(){
 const {purchase:record,vendor,product}=purchaseRecords({owner,operationId:"create",input,createdAt:now,accountOwned:true});
 const ctx={record,vendor,product,verifiedOwnerUserId:owner},rows=new Map();
 // Serial synthetic transaction port, not a real Firestore emulator.
 let tail=Promise.resolve();
 const port={mode:"isolated_test",runTransaction(work){const run=tail.then(async()=>{const staged=[];const result=await work({readVerifiedPurchase:async id=>{assert.equal(id,record.purchase_record_id);return structuredClone(ctx);},readCompleteCorrectionHistory:async()=>({complete:true,rows:[...rows.values()].map(r=>structuredClone(r))}),createAuditOnly:async(id,row,pre)=>{assert.deepEqual(pre,{exists:false});assert.ok(!rows.has(id));staged.push([id,structuredClone(row)]);}});for(const [id,row] of staged)rows.set(id,row);return result;});tail=run.catch(()=>{});return run;}};
 const service=createIsolatedPurchaseCorrectionService({port,validateAudit:valid,now:()=>now});
 const request={purchaseId:record.purchase_record_id,operationId:"edit1",expectedRevision:0,changes:{quantity:10,unit:"kg",amount:"45000",currency:"KRW"},reason:"synthetic price correction",confirmed:true};
 return {ctx,rows,service,request,port};
}
test("isolated audit append validates RC4, preserves original, exact replay and competing revision",async()=>{
 const f=fixture(),before=structuredClone(f.ctx);
 const results=await Promise.allSettled([f.service.correct(f.request),f.service.correct({...f.request,operationId:"competing",changes:{...f.request.changes,amount:"44000"}})]);
 assert.equal(results[0].status,"fulfilled");assert.equal(results[1].status,"rejected");assert.match(results[1].reason.message,/REVISION_CONFLICT/);
 assert.equal(f.rows.size,1);assert.deepEqual(f.ctx,before);assert.ok(valid([...f.rows.values()][0]));
 assert.equal((await f.service.correct(f.request)).replayed,true);assert.equal(f.rows.size,1);
 assert.equal(readCorrectionAudits(f.ctx,[...f.rows.values()]).view.price,45000);
 await assert.rejects(f.service.correct({...f.request,operationId:"decrease",expectedRevision:1,changes:{...f.request.changes,quantity:1}}),/USAGE_UNVERIFIED/);
 assert.equal(f.rows.size,1);
 assert.throws(()=>createIsolatedPurchaseCorrectionService({port:{...f.port,mode:"production"},validateAudit:valid,now:()=>now}),/ISOLATION/);
});
test("backup dry run includes original purchase and audit history and detects tampering against trusted snapshot",async()=>{
 const f=fixture();await f.service.correct(f.request);
 await f.service.correct({...f.request,operationId:"edit2",expectedRevision:1,changes:{...f.request.changes,amount:"40000"}});
 const rows=[...f.rows.values()],records={purchase_records:[f.ctx.record],vendors:[f.ctx.vendor],vendor_products:[f.ctx.product],audit_events:rows};
 const backup=createBackupPackage({recordsByCollection:records,schemaVersion:"RC4-correction-isolated-only",createdAt:now});
 const loaded=JSON.parse(JSON.stringify(backup));assert.ok(verifyBackupPackage(loaded).valid);
 const payload=loaded.payload.records_by_collection;
 const restored={record:payload.purchase_records[0],vendor:payload.vendors[0],product:payload.vendor_products[0],verifiedOwnerUserId:owner};
 assert.equal(readCorrectionAudits(restored,payload.audit_events).view.price,40000);
 const dry=restoreBackupDryRun({backupPackage:loaded,validateRecord:({collection,record})=>records[collection]?.some(r=>JSON.stringify(r)===JSON.stringify(record)||JSON.stringify(createBackupPackage({recordsByCollection:{x:[r]},createdAt:now}).payload.records_by_collection.x[0])===JSON.stringify(record))?[]:[{code:"SNAPSHOT_MISMATCH"}]});
 assert.equal(dry.status,"READY_FOR_REVIEW");assert.equal(dry.writeCount,0);
 assert.throws(()=>readCorrectionAudits(restored,[rows[1]]));
 assert.throws(()=>readCorrectionAudits(restored,[{...rows[0],owner_user_id:"other"}]));
 loaded.payload.records_by_collection.audit_events.pop();assert.equal(verifyBackupPackage(loaded).valid,false);
});

test("single correction projection drives list and stock with same revision, preserves unknown price and fails closed",async()=>{
 const f=fixture(),id=f.ctx.record.purchase_record_id;
 const before=await f.service.readProjection(id);
 assert.equal(before.purchase.pricePer100,500);assert.equal(before.correction.revision,0);assert.equal(before.correction.latest,null);
 await f.service.correct({...f.request,changes:{quantity:12,unit:"kg",amount:"",currency:"KRW"}});
 const after=await f.service.readProjection(id);
 assert.equal(after.purchase.form.quantity,12);assert.equal(after.purchase.weightG,12000);assert.equal(after.inventory.weightG,12000);
 assert.equal(after.purchase.price,null);assert.equal(after.purchase.pricePer100,null);assert.equal(after.correction.originalForm.amount,"50000");
 assert.equal(after.correction.revision,1);assert.equal(after.correction.latest.reason,f.request.reason);
 assert.throws(()=>projectCorrectionPurchase(f.ctx,{complete:false,rows:[]}),/HISTORY_UNVERIFIED/);
 const row=[...f.rows.values()][0];
 assert.throws(()=>projectCorrectionPurchase(f.ctx,{complete:true,rows:[{...row,owner_user_id:"foreign"}]}));
 assert.equal(f.ctx.record.user_reported_form.input.quantity,10);
});

function anchoredFixture(){
 const f=fixture(),baseline=readCorrectionAudits(f.ctx,[]).view;
 const genesis=initialCorrectionAnchor(f.ctx,{complete:true,rows:[]},{mode:"isolated_verified_baseline",purchaseId:baseline.purchaseId,ownerUserId:owner,revision:0,originalHash:baseline.originalHash});
 let head=structuredClone(genesis),failCommit=false,tail=Promise.resolve(),commits=0;
 const port={mode:"isolated_anchor_test",runTransaction(work){
  const run=tail.then(async()=>{
   let stage;
   const result=await work({
    readVerifiedPurchase:async id=>{assert.equal(id,f.ctx.record.purchase_record_id);return structuredClone(f.ctx);},
    readCompleteCorrectionHistory:async()=>({complete:true,rows:[...f.rows.values()].map(r=>structuredClone(r))}),
    readAnchor:async id=>{assert.equal(id,genesis.id);return structuredClone(head);},
    stageAuditAndAnchor:async w=>{assert.equal(stage,undefined);assert.deepEqual(w.expectedAnchor,head);assert.ok(!f.rows.has(w.audit.audit_event_id));stage=structuredClone(w);}
   });
   if(stage){if(failCommit)throw Error("SYNTHETIC_ATOMIC_ABORT");f.rows.set(stage.audit.audit_event_id,stage.audit);head=stage.nextAnchor;commits++;}
   return result;
  });tail=run.catch(()=>{});return run;
 }};
 return {...f,genesis,port,service:createIsolatedAnchoredCorrectionService({port,validateAudit:valid,now:()=>now}),head:()=>structuredClone(head),setHead:x=>{head=structuredClone(x);},fail:x=>{failCommit=x;},commits:()=>commits};
}
test("B anchor: explicit zero baseline, atomic head advance, replay, conflict and rollback",async()=>{
 const f=anchoredFixture(),before=structuredClone(f.ctx),id=f.request.purchaseId;
 assert.equal(f.head().id,correctionAnchorId(owner,id));assert.equal(f.head().revision,0);
 assert.throws(()=>initialCorrectionAnchor(f.ctx,{complete:true,rows:[]},null),/BASELINE_UNVERIFIED/);
 f.fail(true);await assert.rejects(f.service.correct(f.request),/ATOMIC_ABORT/);
 assert.equal(f.rows.size,0);assert.deepEqual(f.head(),f.genesis);
 f.fail(false);
 const results=await Promise.allSettled([f.service.correct(f.request),f.service.correct({...f.request,operationId:"conflict",changes:{...f.request.changes,amount:"44000"}})]);
 assert.equal(results.filter(r=>r.status==="fulfilled").length,1);assert.match(results[1].reason.message,/REVISION_CONFLICT/);
 assert.equal(f.head().revision,1);assert.equal(f.rows.size,1);assert.equal(f.commits(),1);
 assert.equal((await f.service.correct(f.request)).replayed,true);assert.equal(f.commits(),1);
 assert.equal((await f.service.readProjection(id)).purchase.price,45000);assert.deepEqual(f.ctx,before);
});
test("B anchor detects deleted tail, missing head, foreign head and refuses automatic initialization",async()=>{
 const f=anchoredFixture(),id=f.request.purchaseId;
 await f.service.correct(f.request);
 await f.service.correct({...f.request,operationId:"edit2",expectedRevision:1,changes:{...f.request.changes,amount:"40000"}});
 const saved=f.head(),rows=[...f.rows.values()];
 f.rows.delete(rows[1].audit_event_id);
 assert.equal(readCorrectionAudits(f.ctx,[...f.rows.values()]).view.revision,1); // legacy chain alone accepts prefix
 await assert.rejects(f.service.readProjection(id),/ANCHOR_MISMATCH/);
 await assert.rejects(f.service.correct({...f.request,operationId:"new",expectedRevision:1}),/ANCHOR_MISMATCH/);
 f.rows.set(rows[1].audit_event_id,rows[1]);
 f.setHead({...saved,ownerUserId:"foreign"});
 await assert.rejects(f.service.readProjection(id),/ANCHOR_MISMATCH/);
 f.setHead(null);await assert.rejects(f.service.readProjection(id),/ANCHOR_MISSING/);
 f.rows.clear();await assert.rejects(f.service.correct(f.request),/ANCHOR_MISSING/);
 assert.equal(f.commits(),2);assert.equal(f.rows.size,0);
});
test("B anchor survives backup and rejects recomputed partial history against preserved head",async()=>{
 const f=anchoredFixture();await f.service.correct(f.request);
 await f.service.correct({...f.request,operationId:"edit2",expectedRevision:1,changes:{...f.request.changes,amount:"40000"}});
 const records={purchase_records:[f.ctx.record],vendors:[f.ctx.vendor],vendor_products:[f.ctx.product],audit_events:[...f.rows.values()],isolated_correction_heads:[f.head()]};
 const backup=createBackupPackage({recordsByCollection:records,schemaVersion:"B-anchor-isolated-only",createdAt:now});
 const loaded=JSON.parse(JSON.stringify(backup));assert.ok(verifyBackupPackage(loaded).valid);
 const p=loaded.payload.records_by_collection,ctx={record:p.purchase_records[0],vendor:p.vendors[0],product:p.vendor_products[0],verifiedOwnerUserId:owner};
 assert.equal(verifyCorrectionAnchor(ctx,{complete:true,rows:p.audit_events},p.isolated_correction_heads[0]).view.price,40000);
 const partial={...records,audit_events:records.audit_events.slice(0,1)};
 const repacked=createBackupPackage({recordsByCollection:partial,schemaVersion:"B-anchor-isolated-only",createdAt:now});
 assert.ok(verifyBackupPackage(repacked).valid);
 assert.throws(()=>verifyCorrectionAnchor(ctx,{complete:true,rows:repacked.payload.records_by_collection.audit_events},repacked.payload.records_by_collection.isolated_correction_heads[0]),/ANCHOR_MISMATCH/);
});

test("independent checkpoint rejects joint head/history rollback and permits a verified extension",async()=>{
 const f=anchoredFixture(),mode="isolated_checkpoint_test";
 const records=()=>[{ctx:f.ctx,snapshot:{complete:true,rows:[...f.rows.values()]},anchor:f.head()}];
 await f.service.correct(f.request);
 const oldRows=[...f.rows.values()],oldHead=f.head();
 await f.service.correct({...f.request,operationId:"edit2",expectedRevision:1,changes:{...f.request.changes,amount:"40000"}});
 const saved=captureIsolatedCorrectionCheckpoint({mode,ownerUserId:owner,records:records(),complete:true,createdAt:now});
 const review=()=>reviewIsolatedCorrectionCheckpoint({mode,payload:saved.payload,trustedDigest:saved.digest,records:records(),complete:true});
 assert.equal(review().status,"READY_FOR_REVIEW");
 await f.service.correct({...f.request,operationId:"edit3",expectedRevision:2,changes:{...f.request.changes,amount:"39000"}});
 assert.equal(review().verified[0].revision,3);
 f.rows.clear();for(const row of oldRows)f.rows.set(row.audit_event_id,row);f.setHead(oldHead);
 assert.equal((await f.service.readProjection(f.request.purchaseId)).correction.revision,1);
 assert.equal(review().issues[0].code,"REVISION_ROLLBACK");
 const repacked=captureIsolatedCorrectionCheckpoint({mode,ownerUserId:owner,records:records(),complete:true,createdAt:now});
 assert.throws(()=>verifyTrustedCorrectionCheckpoint(repacked.payload,saved.digest),/CHECKPOINT_UNTRUSTED/);
 assert.equal(reviewIsolatedCorrectionCheckpoint({mode,payload:saved.payload,trustedDigest:saved.digest,records:[],complete:true}).issues[0].code,"PURCHASE_MISSING");
});
test("genesis planning is dry-run only and requires independently retained complete baseline",()=>{
 const f=anchoredFixture(),mode="isolated_checkpoint_test";
 const records=[{ctx:f.ctx,snapshot:{complete:true,rows:[]},anchor:f.head()}];
 const saved=captureIsolatedCorrectionCheckpoint({mode,ownerUserId:owner,records,complete:true,createdAt:now});
 const args={mode,payload:saved.payload,trustedDigest:saved.digest,records:[{...records[0],anchor:null}],complete:true};
 const plan=planIsolatedGenesis(args);
 assert.equal(plan.status,"READY_FOR_REVIEW");assert.equal(plan.writeCount,0);assert.deepEqual(plan.candidates,[f.genesis]);
 assert.equal(f.commits(),0);
 assert.equal(planIsolatedGenesis({...args,records:[]}).status,"BLOCKED");
 assert.equal(planIsolatedGenesis({...args,records}).issues[0].code,"ANCHOR_ALREADY_PRESENT");
 assert.throws(()=>planIsolatedGenesis({...args,complete:false}),/SCOPE_UNVERIFIED/);
 assert.throws(()=>planIsolatedGenesis({...args,trustedDigest:"0".repeat(64)}),/CHECKPOINT_UNTRUSTED/);
});

test("private correction evidence and independently retained receipt bind exact bytes, owner, manifest and checkpoint",async()=>{
 const f=anchoredFixture(),mode="isolated_custody_test";
 await f.service.correct(f.request);
 const records=[{ctx:f.ctx,snapshot:{complete:true,rows:[...f.rows.values()]},anchor:f.head()}];
 const saved=createIsolatedCorrectionCustody({mode,ownerUserId:owner,records,complete:true,createdAt:now,backupId:"synthetic-backup-1"});
 const args={mode,bytes:saved.bytes,trustedReceipt:saved.receipt,expectedOwner:owner};
 assert.deepEqual(reviewIsolatedCorrectionCustody(args),{status:"READY_FOR_REVIEW",writeCount:0,purchaseCount:1,manifestId:"synthetic-backup-1"});
 assert.deepEqual(Object.keys(saved.receipt).sort(),["format","manifestId","createdAt","fileSha256","payloadSha256","checkpointSha256"].sort());
 assert.ok(!JSON.stringify(saved.receipt).includes(owner));
 assert.throws(()=>reviewIsolatedCorrectionCustody({...args,bytes:Buffer.concat([saved.bytes,Buffer.from(" ")])}),/CUSTODY_FILE_CHANGED/);
 assert.throws(()=>reviewIsolatedCorrectionCustody({...args,expectedOwner:"other-owner"}),/SCOPE_MISMATCH/);
 assert.throws(()=>reviewIsolatedCorrectionCustody({...args,trustedReceipt:{...saved.receipt,manifestId:"different"}}),/MANIFEST_MISMATCH/);
 assert.throws(()=>createIsolatedCorrectionCustody({mode,ownerUserId:owner,records,complete:false,createdAt:now,backupId:"not-complete"}),/SCOPE_UNVERIFIED/);
 assert.equal(f.commits(),1);
});
test("repacked correction backup cannot pass preserved independent receipt or mismatched checkpoint",async()=>{
 const f=anchoredFixture(),mode="isolated_custody_test";
 await f.service.correct(f.request);
 const records=[{ctx:f.ctx,snapshot:{complete:true,rows:[...f.rows.values()]},anchor:f.head()}];
 const saved=createIsolatedCorrectionCustody({mode,ownerUserId:owner,records,complete:true,createdAt:now,backupId:"old"});
 await f.service.correct({...f.request,operationId:"edit2",expectedRevision:1,changes:{...f.request.changes,amount:"40000"}});
 const newer=createIsolatedCorrectionCustody({mode,ownerUserId:owner,records:[{ctx:f.ctx,snapshot:{complete:true,rows:[...f.rows.values()]},anchor:f.head()}],complete:true,createdAt:now,backupId:"new"});
 assert.throws(()=>reviewIsolatedCorrectionCustody({mode,bytes:saved.bytes,trustedReceipt:newer.receipt,expectedOwner:owner}),/FILE_CHANGED/);
 assert.equal(reviewIsolatedCorrectionCustody({mode,bytes:newer.bytes,trustedReceipt:newer.receipt,expectedOwner:owner}).writeCount,0);
});

test("existing baseline review blocks missing evidence and never initializes a damaged or nonzero history",async()=>{
 const f=anchoredFixture(),mode="isolated_existing_baseline_test";
 const records=()=>[{ctx:f.ctx,snapshot:{complete:true,rows:[...f.rows.values()]},anchor:f.head()}];
 const saved=captureIsolatedCorrectionCheckpoint({mode:"isolated_checkpoint_test",ownerUserId:owner,records:records(),complete:true,createdAt:now});
 const args={mode,ownerUserId:owner,records:[{...records()[0],anchor:null}],unsupportedIds:["selected-read-only"],complete:true};
 const missing=reviewIsolatedExistingPurchaseBaseline(args);
 assert.equal(missing.status,"BLOCKED");assert.deepEqual(missing.candidates,[]);
 const independentCheckpoint={payload:saved.payload,trustedDigest:saved.digest};
 const ready=reviewIsolatedExistingPurchaseBaseline({...args,independentCheckpoint});
 assert.equal(ready.status,"READY_FOR_REVIEW");assert.equal(ready.writeCount,0);assert.deepEqual(ready.candidates,[f.genesis]);assert.equal(ready.results[1].status,"UNSUPPORTED_READ_ONLY");
 assert.equal(reviewIsolatedExistingPurchaseBaseline({...args,records:records(),independentCheckpoint}).results[0].status,"EXISTING_HEAD_VERIFIED");
 await f.service.correct(f.request);
 assert.equal(reviewIsolatedExistingPurchaseBaseline({...args,records:records(),independentCheckpoint}).status,"READY_FOR_REVIEW");
 assert.equal(reviewIsolatedExistingPurchaseBaseline({...args,records:[{...records()[0],anchor:null}],independentCheckpoint}).status,"BLOCKED");
 assert.equal(reviewIsolatedExistingPurchaseBaseline({...args,records:[],independentCheckpoint}).status,"BLOCKED");
 assert.throws(()=>reviewIsolatedExistingPurchaseBaseline({...args,complete:false,independentCheckpoint}),/SCOPE_UNVERIFIED/);
 assert.throws(()=>reviewIsolatedExistingPurchaseBaseline({...args,independentCheckpoint:{...independentCheckpoint,trustedDigest:"0".repeat(64)}}),/CHECKPOINT_UNTRUSTED/);
 assert.equal(f.commits(),1);
});

test("cutover evidence is independent of historical absence and requires exact current original and deployment scope",async()=>{
 const f=anchoredFixture(),mode="isolated_cutover_test";
 const validateDefinition=(def,r)=>ajv.getSchema(schema.$id+"#/$defs/"+def)(r)===true;
 const verifiedReadProof={projectId:"brewmap-next",databaseId:"(default)",mainSha:"a".repeat(40),runtimeVersion:"550d8912-d241-45a6-94ae-aed19f5af6be",correctionRoutesDisabled:true,purchaseScopeComplete:true,historyScopeComplete:true,sameReadSnapshot:true};
 const records=[{ctx:f.ctx,snapshot:{complete:true,rows:[]},anchor:null}];
 const args={mode,ownerUserId:owner,records,unsupportedIds:["selected-read-only"],verifiedReadProof,validateDefinition,createdAt:now,manifestId:"synthetic-cutover"};
 const saved=captureIsolatedCutover(args);
 const review={...args,bytes:saved.bytes,trustedReceipt:saved.receipt};
 const result=reviewIsolatedCutover(review);
 assert.equal(result.status,"READY_FOR_REVIEW");assert.equal(result.historicalAbsence,"NOT_ESTABLISHED");assert.equal(result.writeCount,0);
 assert.deepEqual(result.candidates,[f.genesis]);assert.equal(f.commits(),0);
 assert.throws(()=>reviewIsolatedCutover({...review,bytes:Buffer.concat([saved.bytes,Buffer.from(" ")])}),/FILE_CHANGED/);
 assert.throws(()=>reviewIsolatedCutover({...review,unsupportedIds:[]}),/SNAPSHOT_CHANGED/);
 assert.throws(()=>reviewIsolatedCutover({...review,verifiedReadProof:{...verifiedReadProof,mainSha:"b".repeat(40)}}),/SNAPSHOT_CHANGED/);
 assert.throws(()=>captureIsolatedCutover({...args,verifiedReadProof:{...verifiedReadProof,historyScopeComplete:false}}),/SCOPE_UNVERIFIED/);
 assert.throws(()=>captureIsolatedCutover({...args,records:[{...records[0],anchor:f.genesis}]}),/EXISTING_HISTORY_OR_HEAD/);
 const changed=structuredClone(records);changed[0].ctx.vendor.vendor_name="changed seller";
 assert.throws(()=>reviewIsolatedCutover({...review,records:changed}));
 await f.service.correct(f.request);
 assert.throws(()=>captureIsolatedCutover({...args,records:[{...records[0],snapshot:{complete:true,rows:[...f.rows.values()]}}]}),/EXISTING_HISTORY_OR_HEAD/);
});

test("B commit guard permits only route-bound atomic audit/head and new purchase/head batches",async()=>{
 const f=anchoredFixture(),root="projects/brewmap-next/databases/(default)/documents/";
 const encode=v=>v===null?{nullValue:null}:typeof v==="string"?{stringValue:v}:typeof v==="number"?(Number.isSafeInteger(v)?{integerValue:String(v)}:{doubleValue:v}):typeof v==="boolean"?{booleanValue:v}:Array.isArray(v)?{arrayValue:{values:v.map(encode)}}:{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]))}};
 const write=(collection,key,row,pre={exists:false})=>({update:{name:root+collection+"/"+key,fields:encode(row).mapValue.fields},currentDocument:pre});
 const validateDefinition=(def,r)=>ajv.getSchema(schema.$id+"#/$defs/"+def)(r)===true;
 const old=f.genesis,stamp=now;
 const tx={getDocument:async({documentPath})=>{assert.equal(documentPath,"isolated_correction_heads/"+old.id);return {name:root+documentPath,fields:encode(old).mapValue.fields,updateTime:stamp};}};
 const createArgs={operationId:"create",input},ctx=f.ctx;
 const newWrites=[write("vendors",ctx.vendor.vendor_id,ctx.vendor),write("vendor_products",ctx.product.vendor_product_id,ctx.product),write("purchase_records",ctx.record.purchase_record_id,ctx.record),write("isolated_correction_heads",old.id,old)];
 const args={ownerUserId:owner,validateDefinition,tx};
 await assertIsolatedPurchaseCommitScope({...args,kind:"create",writes:newWrites,createArgs});
 await assert.rejects(assertIsolatedPurchaseCommitScope({...args,kind:"create",writes:newWrites.slice(0,3),createArgs}),/PURCHASE_COMMIT_SCOPE/);
 await f.service.correct(f.request);
 const audit=[...f.rows.values()][0],head=f.head();
 const writes=[write("audit_events",audit.audit_event_id,audit),write("isolated_correction_heads",head.id,head,{updateTime:stamp})];
 await assertIsolatedPurchaseCommitScope({...args,kind:"correct",writes});
 for(const bad of [writes.slice(0,1),[...writes,newWrites[2]],[writes[0],{...writes[1],currentDocument:{exists:false}}],[{delete:writes[0].update.name},writes[1]],[writes[0],write("isolated_correction_heads",head.id,{...head,headHash:"0".repeat(64)},{updateTime:stamp})]]){
  await assert.rejects(assertIsolatedPurchaseCommitScope({...args,kind:"correct",writes:bad}),/PURCHASE_COMMIT_SCOPE/);
 }
 await assert.rejects(assertIsolatedPurchaseCommitScope({...args,kind:"read",writes}),/PURCHASE_COMMIT_SCOPE/);
 await assert.rejects(assertIsolatedPurchaseCommitScope({...args,ownerUserId:"other-owner",kind:"correct",writes}),/PURCHASE_COMMIT_SCOPE/);
});
