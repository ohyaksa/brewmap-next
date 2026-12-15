// First-introduction cutover evidence, separate from historical proof.
// Isolated only: no production collector, file I/O, provisioning or route.
// All input scopes and Runtime metadata must be supplied by trusted adapters.
import {createHash} from "node:crypto";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {readCorrectionAudits} from "./purchase-correction-audit-candidate.mjs";
import {initialCorrectionAnchor} from "./purchase-correction-integrity-candidate.mjs";
const need=(ok,code="CUTOVER_INVALID")=>{if(!ok)throw Error(code);};
const hash=b=>createHash("sha256").update(b).digest("hex");
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const date=x=>typeof x==="string"&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const compare=(a,b)=>a<b?-1:a>b?1:0;
const maxBytes=16*1024*1024;
function proof(p){
 need(exact(p,["projectId","databaseId","mainSha","runtimeVersion","correctionRoutesDisabled","purchaseScopeComplete","historyScopeComplete","sameReadSnapshot"])&&p.projectId==="brewmap-next"&&p.databaseId==="(default)"&&typeof p.mainSha==="string"&&/^[a-f0-9]{40}$/.test(p.mainSha)&&typeof p.runtimeVersion==="string"&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(p.runtimeVersion)&&p.correctionRoutesDisabled===true&&p.purchaseScopeComplete===true&&p.historyScopeComplete===true&&p.sameReadSnapshot===true,"CUTOVER_SCOPE_UNVERIFIED");
 return p;
}
function snapshot({ownerUserId,records,unsupportedIds,verifiedReadProof,createdAt,manifestId,validateDefinition}){
 need(id(ownerUserId)&&id(manifestId)&&date(createdAt)&&typeof validateDefinition==="function");
 proof(verifiedReadProof);
 need(Array.isArray(records)&&records.length>0&&records.length<=500&&Array.isArray(unsupportedIds)&&unsupportedIds.length<=500&&unsupportedIds.every(id),"CUTOVER_SCOPE_UNVERIFIED");
 const seen=new Set(unsupportedIds);need(seen.size===unsupportedIds.length);
 const entries=records.map(r=>{
  need(exact(r,["ctx","snapshot","anchor"])&&exact(r.ctx,["record","vendor","product","verifiedOwnerUserId"])&&r.ctx.verifiedOwnerUserId===ownerUserId&&r.ctx.record?.owner_user_id===ownerUserId,"CUTOVER_OWNER_MISMATCH");
  for(const [k,def] of [["record","PurchaseRecord"],["vendor","Vendor"],["product","VendorProduct"]])need(validateDefinition(def,r.ctx[k])===true,"CUTOVER_SCHEMA_INVALID");
  need(exact(r.snapshot,["complete","rows"])&&r.snapshot.complete===true&&Array.isArray(r.snapshot.rows),"CUTOVER_HISTORY_UNVERIFIED");
  // This is only a statement about what the complete current query shows.
  // It does not assert that a deleted pre-cutover history never existed.
  need(r.anchor===null&&r.snapshot.rows.length===0,"CUTOVER_EXISTING_HISTORY_OR_HEAD");
  const {view}=readCorrectionAudits(r.ctx,r.snapshot.rows);
  need(!seen.has(view.purchaseId)&&view.revision===0,"CUTOVER_DUPLICATE_OR_HISTORY");seen.add(view.purchaseId);
  return {purchaseId:view.purchaseId,originalHash:view.originalHash,context:r.ctx};
 }).sort((a,b)=>compare(a.purchaseId,b.purchaseId));
 return {format:"BM-PC-CUTOVER-1",historicalAbsence:"NOT_ESTABLISHED",decision:"BM-DEC-PURCHASE-CORRECTION-CUTOVER-001",ownerUserId,manifestId,createdAt,verifiedReadProof,unsupportedIds:[...unsupportedIds].sort(compare),entries};
}
function modeOK(mode){need(mode==="isolated_cutover_test","CUTOVER_ISOLATION_REQUIRED");}
// Output bytes are correction-scope evidence, NOT an entire personal backup.
// Keep separately retained receipt and actual bytes before any provisioning.
export function captureIsolatedCutover({mode,...args}){
 modeOK(mode);
 const payload=snapshot(args),bytes=Buffer.from(canonicalJson(payload),"utf8");
 need(bytes.length<=maxBytes,"CUTOVER_SIZE_LIMIT");
 return {bytes,receipt:{format:"BM-PC-CUTOVER-RECEIPT-1",manifestId:payload.manifestId,createdAt:payload.createdAt,fileSha256:hash(bytes)},writeCount:0};
}
export function reviewIsolatedCutover({mode,bytes,trustedReceipt,ownerUserId,records,unsupportedIds,verifiedReadProof,validateDefinition}){
 modeOK(mode);
 need(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=maxBytes);
 need(exact(trustedReceipt,["format","manifestId","createdAt","fileSha256"])&&trustedReceipt.format==="BM-PC-CUTOVER-RECEIPT-1"&&id(trustedReceipt.manifestId)&&date(trustedReceipt.createdAt)&&hex(trustedReceipt.fileSha256),"CUTOVER_RECEIPT_UNVERIFIED");
 need(hash(bytes)===trustedReceipt.fileSha256,"CUTOVER_FILE_CHANGED");
 const saved=JSON.parse(bytes.toString("utf8"));
 need(saved.ownerUserId===ownerUserId&&saved.manifestId===trustedReceipt.manifestId&&saved.createdAt===trustedReceipt.createdAt,"CUTOVER_SCOPE_MISMATCH");
 const current=snapshot({ownerUserId,records,unsupportedIds,verifiedReadProof,createdAt:saved.createdAt,manifestId:saved.manifestId,validateDefinition});
 need(canonicalJson(current)===canonicalJson(saved),"CUTOVER_SNAPSHOT_CHANGED");
 const candidates=records.map(r=>{
  const entry=current.entries.find(e=>e.purchaseId===r.ctx.record.purchase_record_id);
  return initialCorrectionAnchor(r.ctx,r.snapshot,{mode:"isolated_verified_baseline",ownerUserId,purchaseId:entry.purchaseId,revision:0,originalHash:entry.originalHash});
 }).sort((a,b)=>compare(a.purchaseId,b.purchaseId));
 // Carry provenance explicitly; do not treat this as a historical checkpoint.
 // Future operational provisioning must persist the cutover provenance and
 // revalidate the same scope/evidence in a transaction; not implemented here.
 return {status:"READY_FOR_REVIEW",historicalAbsence:"NOT_ESTABLISHED",manifestId:saved.manifestId,receiptSha256:trustedReceipt.fileSha256,writeCount:0,candidates};
}
