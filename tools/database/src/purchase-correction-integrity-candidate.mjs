// BM-DEC-PURCHASE-CORRECTION-INTEGRITY-001 B: isolated contract only.
// No production collection, schema, HTTP route or authorization is enabled.
import {createHash} from "node:crypto";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {readCorrectionAudits,mapCorrectionAudit,projectCorrectionPurchase} from "./purchase-correction-audit-candidate.mjs";
import {proposePurchaseCorrection} from "./purchase-correction-candidate.mjs";
const need=(ok,code="CORRECTION_ANCHOR_INVALID")=>{if(!ok)throw Error(code);};
const hash=x=>createHash("sha256").update(canonicalJson(x),"utf8").digest("hex");
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
export function correctionAnchorId(owner,purchase){
 need(id(owner)&&id(purchase));
 return "BM-PC-HEAD-"+hash([owner,purchase]);
}
function expectedAnchor(ctx,events,view){
 return {format:"BM-PC-HEAD-1",id:correctionAnchorId(ctx.verifiedOwnerUserId,view.purchaseId),ownerUserId:ctx.verifiedOwnerUserId,purchaseId:view.purchaseId,originalHash:view.originalHash,revision:view.revision,headHash:events.length?hash(events.at(-1)):view.originalHash};
}
function readHistory(ctx,snapshot){
 need(snapshot?.complete===true,"CORRECTION_HISTORY_UNVERIFIED");
 return readCorrectionAudits(ctx,snapshot.rows);
}
export function verifyCorrectionAnchor(ctx,snapshot,anchor){
 const {events,view}=readHistory(ctx,snapshot);
 need(anchor&&typeof anchor==="object","CORRECTION_ANCHOR_MISSING");
 const expected=expectedAnchor(ctx,events,view);
 need(canonicalJson(anchor)===canonicalJson(expected),"CORRECTION_ANCHOR_MISMATCH");
 return {events,view,anchor:expected};
}
// Never called automatically by read/write or on absence. The initial baseline
// must be separately approved and independently trusted by the provisioning
// operator; this pure helper cannot authenticate that evidence.
export function initialCorrectionAnchor(ctx,snapshot,verifiedBaseline){
 const {events,view}=readHistory(ctx,snapshot);
 need(events.length===0&&verifiedBaseline?.mode==="isolated_verified_baseline"&&verifiedBaseline.purchaseId===view.purchaseId&&verifiedBaseline.ownerUserId===ctx.verifiedOwnerUserId&&verifiedBaseline.revision===0&&hex(verifiedBaseline.originalHash)&&verifiedBaseline.originalHash===view.originalHash,"CORRECTION_BASELINE_UNVERIFIED");
 return expectedAnchor(ctx,events,view);
}
export function createIsolatedAnchoredCorrectionService({port,validateAudit,now}){
 need(port?.mode==="isolated_anchor_test"&&typeof port.runTransaction==="function"&&typeof validateAudit==="function"&&typeof now==="function","CORRECTION_ISOLATION_REQUIRED");
 const load=async(tx,purchaseId)=>{
  const ctx=await tx.readVerifiedPurchase(purchaseId);
  const snapshot=await tx.readCompleteCorrectionHistory(ctx);
  const anchor=await tx.readAnchor(correctionAnchorId(ctx.verifiedOwnerUserId,purchaseId));
  return {ctx,snapshot,...verifyCorrectionAnchor(ctx,snapshot,anchor)};
 };
 return Object.freeze({
  readProjection:purchaseId=>port.runTransaction(async tx=>{
   const current=await load(tx,purchaseId);return projectCorrectionPurchase(current.ctx,current.snapshot);
  }),
  correct:request=>port.runTransaction(async tx=>{
   const current=await load(tx,request.purchaseId);
   const result=proposePurchaseCorrection(current.ctx,current.events,request,null,now());
   if(!result.replayed){
    const row=mapCorrectionAudit(result.event);
    need(validateAudit(row)===true);
    const next=expectedAnchor(current.ctx,[...current.events,result.event],result.view);
    need(next.revision===current.anchor.revision+1&&result.event.previousHash===current.anchor.headHash,"CORRECTION_ANCHOR_ADVANCE_INVALID");
    // Adapter contract: one atomic commit, create-only audit, compare-and-set
    // head, no purchase write; rollback both on any failure.
    await tx.stageAuditAndAnchor({audit:row,expectedAnchor:current.anchor,nextAnchor:next});
   }
   return result;
  })
 });
}
