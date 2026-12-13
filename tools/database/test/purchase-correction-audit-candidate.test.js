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
