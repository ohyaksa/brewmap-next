// BM-DEC-PURCHASE-CORRECTION-BACKUP-001: isolated correction evidence only.
// No operational export, private storage connector, encryption or restore writer.
import {createHash} from "node:crypto";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {createBackupPackage,verifyBackupPackage} from "./backup-package.js";
import {captureIsolatedCorrectionCheckpoint,verifyTrustedCorrectionCheckpoint} from "./purchase-correction-checkpoint-candidate.mjs";
import {correctionAnchorId} from "./purchase-correction-integrity-candidate.mjs";
const need=(ok,code="CUSTODY_INVALID")=>{if(!ok)throw Error(code);};
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
const equal=(a,b)=>canonicalJson(a)===canonicalJson(b);
const collections=["purchase_records","vendors","vendor_products","audit_events","isolated_correction_heads"];
const schemaVersion="BM-PC-CUSTODY-ISOLATED-1";
const modeOK=mode=>need(mode==="isolated_custody_test","CUSTODY_ISOLATION_REQUIRED");
const maxBytes=16*1024*1024;
function index(rows,key){
 need(Array.isArray(rows));const m=new Map();
 for(const row of rows){need(row&&id(row[key])&&!m.has(row[key]));m.set(row[key],row);}
 return m;
}
function uniqueRecords(rows,key){
 const m=new Map();
 for(const row of rows){need(row&&id(row[key]));const prior=m.get(row[key]);need(!prior||equal(prior,row));m.set(row[key],row);}
 return [...m.values()].sort((a,b)=>a[key]<b[key]?-1:a[key]>b[key]?1:0);
}
function makeRecords(owner,records){
 return {purchase_records:uniqueRecords(records.map(r=>r.ctx.record),"purchase_record_id"),
 vendors:uniqueRecords(records.map(r=>r.ctx.vendor),"vendor_id"),
 vendor_products:uniqueRecords(records.map(r=>r.ctx.product),"vendor_product_id"),
 audit_events:uniqueRecords(records.flatMap(r=>r.snapshot.rows),"audit_event_id"),
 isolated_correction_heads:uniqueRecords(records.map(r=>r.anchor),"id")};
}
function readRecords(owner,c){
 need(exact(c,collections));
 const purchases=index(c.purchase_records,"purchase_record_id"),vendors=index(c.vendors,"vendor_id"),products=index(c.vendor_products,"vendor_product_id"),audits=index(c.audit_events,"audit_event_id"),heads=index(c.isolated_correction_heads,"id");
 const usedV=new Set(),usedP=new Set(),usedA=new Set(),usedH=new Set();
 const records=[];
 for(const [purchaseId,record] of purchases){
  const vendor=vendors.get(record.vendor_id),product=products.get(record.vendor_product_id),headId=correctionAnchorId(owner,purchaseId),anchor=heads.get(headId);
  need(record.owner_user_id===owner&&vendor&&product&&anchor);
  usedV.add(record.vendor_id);usedP.add(record.vendor_product_id);usedH.add(headId);
  const rows=[...audits.values()].filter(a=>a.entity_id===purchaseId);
  for(const row of rows)usedA.add(row.audit_event_id);
  records.push({ctx:{record,vendor,product,verifiedOwnerUserId:owner},snapshot:{complete:true,rows},anchor});
 }
 need(usedV.size===vendors.size&&usedP.size===products.size&&usedA.size===audits.size&&usedH.size===heads.size,"CUSTODY_ORPHAN_RECORD");
 return records;
}
// Output is a private file candidate and a minimal separate receipt. Neither
// is written anywhere by this function. No raw data is put in the receipt.
export function createIsolatedCorrectionCustody({mode,ownerUserId,records,complete,createdAt,backupId}){
 modeOK(mode);need(id(backupId));
 const captured=captureIsolatedCorrectionCheckpoint({mode:"isolated_checkpoint_test",ownerUserId,records,complete,createdAt});
 const backup=createBackupPackage({recordsByCollection:makeRecords(ownerUserId,records),schemaVersion,createdAt,backupId});
 const bytes=Buffer.from(JSON.stringify({format:"BM-PC-PRIVATE-EVIDENCE-1",backup,checkpoint:captured.payload},null,2),"utf8");
 need(bytes.length<=maxBytes,"CUSTODY_SIZE_LIMIT");
 const receipt={format:"BM-PC-INDEPENDENT-RECEIPT-1",manifestId:backupId,createdAt,fileSha256:sha(bytes),payloadSha256:backup.manifest.file_checksum,checkpointSha256:captured.digest};
 // Verify the exact exported bytes and cross-record relation before offering
 // the receipt for independently restricted retention.
 reviewIsolatedCorrectionCustody({mode,bytes,trustedReceipt:receipt,expectedOwner:ownerUserId});
 return {bytes,receipt};
}
export function reviewIsolatedCorrectionCustody({mode,bytes,trustedReceipt,expectedOwner}){
 modeOK(mode);need(id(expectedOwner)&&Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=maxBytes);
 const receipt=trustedReceipt;
 need(exact(receipt,["format","manifestId","createdAt","fileSha256","payloadSha256","checkpointSha256"])&&receipt.format==="BM-PC-INDEPENDENT-RECEIPT-1"&&id(receipt.manifestId)&&[receipt.fileSha256,receipt.payloadSha256,receipt.checkpointSha256].every(hex),"CUSTODY_RECEIPT_UNVERIFIED");
 need(sha(bytes)===receipt.fileSha256,"CUSTODY_FILE_CHANGED");
 const envelope=JSON.parse(bytes.toString("utf8"));
 need(exact(envelope,["format","backup","checkpoint"])&&envelope.format==="BM-PC-PRIVATE-EVIDENCE-1");
 const {backup,checkpoint}=envelope;
 need(verifyBackupPackage(backup).valid&&backup.payload.schema_version===schemaVersion&&backup.manifest.backup_manifest_id===receipt.manifestId&&backup.manifest.created_at===receipt.createdAt&&backup.manifest.file_checksum===receipt.payloadSha256,"CUSTODY_MANIFEST_MISMATCH");
 const verified=verifyTrustedCorrectionCheckpoint(checkpoint,receipt.checkpointSha256);
 need(verified.ownerUserId===expectedOwner&&verified.createdAt===receipt.createdAt,"CUSTODY_SCOPE_MISMATCH");
 const records=readRecords(expectedOwner,backup.payload.records_by_collection);
 const rebuilt=captureIsolatedCorrectionCheckpoint({mode:"isolated_checkpoint_test",ownerUserId:expectedOwner,records,complete:true,createdAt:receipt.createdAt});
 need(equal(rebuilt.payload,verified)&&rebuilt.digest===receipt.checkpointSha256,"CUSTODY_CHECKPOINT_MISMATCH");
 return {status:"READY_FOR_REVIEW",writeCount:0,purchaseCount:records.length,manifestId:receipt.manifestId};
}
