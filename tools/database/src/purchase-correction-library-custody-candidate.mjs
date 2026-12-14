// Test namespace backup integration only. NOT a personal account exporter:
 // the existing library recovery fixture includes multiple synthetic accounts.
import {createHash} from "node:crypto";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {verifyBackupPackage} from "./backup-package.js";
import {captureIsolatedCorrectionCheckpoint,verifyTrustedCorrectionCheckpoint} from "./purchase-correction-checkpoint-candidate.mjs";
import {correctionAnchorId} from "./purchase-correction-integrity-candidate.mjs";
import {correctionAction} from "./purchase-correction-audit-candidate.mjs";
const need=(ok,code="LIBRARY_CUSTODY_INVALID")=>{if(!ok)throw Error(code);};
const sha=b=>createHash("sha256").update(b).digest("hex");
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const maxBytes=32*1024*1024;
export function decode(v){
 need(v&&Object.keys(v).length===1);
 if(Object.hasOwn(v,"nullValue")){need(v.nullValue===null||v.nullValue==="NULL_VALUE");return null;}
 if(typeof v.stringValue==="string")return v.stringValue;
 if(typeof v.timestampValue==="string")return v.timestampValue;
 if(typeof v.booleanValue==="boolean")return v.booleanValue;
 if(typeof v.integerValue==="string"&&/^-?\d+$/.test(v.integerValue)){const n=Number(v.integerValue);need(Number.isSafeInteger(n));return n;}
 if(typeof v.doubleValue==="number"){need(Number.isFinite(v.doubleValue));return v.doubleValue;}
 if(v.mapValue)return Object.fromEntries(Object.entries(v.mapValue.fields??{}).map(([k,x])=>[k,decode(x)]));
 if(v.arrayValue)return (v.arrayValue.values??[]).map(decode);
 throw Error("LIBRARY_CUSTODY_FIELD_INVALID");
}
function checkpointFromBackup(backup,owner){
 need(verifyBackupPackage(backup).valid&&backup.payload.schema_version==="RC4-native-test-only"&&id(owner));
 const rows=backup.payload.records_by_collection;
 const read=(c,key)=>{
  need(Array.isArray(rows[c]));
  const m=new Map();
  for(const d of rows[c]){
   need(exact(d,["relativePath","fields"])&&typeof d.relativePath==="string");
   const k=d.relativePath.slice(c.length+1);
   need(id(k)&&d.relativePath===c+"/"+k&&!m.has(k));
   const record=Object.fromEntries(Object.entries(d.fields).map(([k,v])=>[k,decode(v)]));
   need(record[key]===k);m.set(k,record);
  }
  return m;
 };
 const purchases=read("purchase_records","purchase_record_id"),vendors=read("vendors","vendor_id"),products=read("vendor_products","vendor_product_id"),audits=read("audit_events","audit_event_id"),heads=read("isolated_correction_heads","id");
 const seenA=new Set(),seenH=new Set(),records=[];
 for(const record of purchases.values()){
  if(record.owner_user_id!==owner||Object.hasOwn(record,"purchaser_actor_id")||record.user_reported_form?.format!=="BM-SLICE1-PURCHASE-FORM-1"||record.roast_batch_id!==null||record.vendor_product_profile_version_id)continue;
  const key=record.purchase_record_id,anchor=heads.get(correctionAnchorId(owner,key));
  need(anchor,"LIBRARY_CUSTODY_HEAD_MISSING");seenH.add(anchor.id);
  const history=[...audits.values()].filter(a=>a.entity_id===key&&a.action===correctionAction);
  for(const row of history)seenA.add(row.audit_event_id);
  records.push({ctx:{record,vendor:vendors.get(record.vendor_id),product:products.get(record.vendor_product_id),verifiedOwnerUserId:owner},snapshot:{complete:true,rows:history},anchor});
 }
 need([...heads.values()].every(h=>h.ownerUserId!==owner||seenH.has(h.id))&&[...audits.values()].every(a=>a.owner_user_id!==owner||a.action!==correctionAction||seenA.has(a.audit_event_id)),"LIBRARY_CUSTODY_ORPHAN");
 return captureIsolatedCorrectionCheckpoint({mode:"isolated_checkpoint_test",ownerUserId:owner,records,complete:true,createdAt:backup.manifest.created_at});
}
export function createIsolatedLibraryCustody({mode,backup,expectedOwner,complete}){
 need(mode==="isolated_library_custody_test"&&complete===true,"LIBRARY_CUSTODY_SCOPE_UNVERIFIED");
 const cp=checkpointFromBackup(backup,expectedOwner);
 const bytes=Buffer.from(JSON.stringify({format:"BM-LIBRARY-CUSTODY-TEST-1",backup,checkpoint:cp.payload},null,2),"utf8");
 need(bytes.length<=maxBytes);
 const receipt={format:"BM-LIBRARY-INDEPENDENT-RECEIPT-TEST-1",manifestId:backup.manifest.backup_manifest_id,createdAt:backup.manifest.created_at,fileSha256:sha(bytes),payloadSha256:backup.manifest.file_checksum,checkpointSha256:cp.digest};
 reviewIsolatedLibraryCustody({mode,bytes,trustedReceipt:receipt,expectedOwner});
 return {bytes,receipt};
}
export function reviewIsolatedLibraryCustody({mode,bytes,trustedReceipt:r,expectedOwner}){
 need(mode==="isolated_library_custody_test"&&id(expectedOwner)&&Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=maxBytes);
 need(exact(r,["format","manifestId","createdAt","fileSha256","payloadSha256","checkpointSha256"])&&r.format==="BM-LIBRARY-INDEPENDENT-RECEIPT-TEST-1"&&[r.fileSha256,r.payloadSha256,r.checkpointSha256].every(hex));
 need(sha(bytes)===r.fileSha256,"LIBRARY_CUSTODY_FILE_CHANGED");
 const e=JSON.parse(bytes.toString("utf8"));
 need(exact(e,["format","backup","checkpoint"])&&e.format==="BM-LIBRARY-CUSTODY-TEST-1");
 const b=e.backup;need(verifyBackupPackage(b).valid&&b.manifest.backup_manifest_id===r.manifestId&&b.manifest.created_at===r.createdAt&&b.manifest.file_checksum===r.payloadSha256);
 const cp=verifyTrustedCorrectionCheckpoint(e.checkpoint,r.checkpointSha256);
 need(cp.ownerUserId===expectedOwner&&cp.createdAt===r.createdAt);
 const rebuilt=checkpointFromBackup(b,expectedOwner);
 need(rebuilt.digest===r.checkpointSha256&&canonicalJson(rebuilt.payload)===canonicalJson(cp),"LIBRARY_CUSTODY_CHECKPOINT_MISMATCH");
 return {status:"READY_FOR_REVIEW",writeCount:0,backup:b,correctionCount:cp.entries.length};
}
