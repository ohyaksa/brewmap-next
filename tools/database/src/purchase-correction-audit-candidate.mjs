// Isolated adapter candidate. No Runtime import, production client or HTTP route.
// Port must be a trusted transaction-bound emulator/test adapter.
import {createHash} from "node:crypto";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {proposePurchaseCorrection,reviewPurchaseCorrection} from "./purchase-correction-candidate.mjs";
import {purchaseFormView} from "./owner-library-form-mapping.mjs";
const need=(x,code="CORRECTION_AUDIT_INVALID")=>{if(!x)throw Error(code);};
const hash=x=>createHash("sha256").update(canonicalJson(x),"utf8").digest("hex");
const id=v=>typeof v==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(v);
export const correctionAction="PURCHASE_CORRECTION_V1";
export const correctionId=(owner,purchase,revision)=>{
 need(id(owner)&&id(purchase)&&Number.isInteger(revision)&&revision>=1&&revision<=100);
 return "BM-PC-AUDIT-"+hash([owner,purchase,revision]);
};
export function mapCorrectionAudit(event){
 return {audit_event_id:correctionId(event.ownerUserId,event.purchaseId,event.revision),entity_type:"PurchaseRecord",entity_id:event.purchaseId,action:correctionAction,actor_id:null,owner_user_id:event.ownerUserId,occurred_at:event.occurredAt,before_snapshot:event.before,after_snapshot:event.after,change_reason:event.reason,correction_revision:event.revision,operation_id:event.operationId,previous_hash:event.previousHash};
}
export function readCorrectionAudits(ctx,rows){
 need(Array.isArray(rows)&&rows.length<=100);
 const events=rows.map(r=>{
  need(r&&r.action===correctionAction&&r.entity_type==="PurchaseRecord"&&r.entity_id===ctx.record.purchase_record_id&&r.owner_user_id===ctx.verifiedOwnerUserId&&r.actor_id===null);
  const event={ownerUserId:r.owner_user_id,purchaseId:r.entity_id,operationId:r.operation_id,revision:r.correction_revision,previousHash:r.previous_hash,before:r.before_snapshot,after:r.after_snapshot,reason:r.change_reason,occurredAt:r.occurred_at};
  need(canonicalJson(r)===canonicalJson(mapCorrectionAudit(event)));
  return event;
 }).sort((a,b)=>a.revision-b.revision);
 const view=reviewPurchaseCorrection(ctx,events);
 return {events,view};
}
// One read snapshot for list form, stock input and price. Never write the
// effective projection back into the original purchase document.
export function projectCorrectionPurchase(ctx,snapshot){
 need(snapshot?.complete===true,"CORRECTION_HISTORY_UNVERIFIED");
 const {events,view}=readCorrectionAudits(ctx,snapshot.rows);
 const originalForm=purchaseFormView(ctx.record,ctx.vendor,ctx.product);
 const form={...originalForm,...view.effective};
 const unitPrice=view.price===null?null:view.price*100/view.weightG;
 const latest=events.at(-1);
 return {purchase:{id:view.purchaseId,beanId:ctx.record.bean_id,form,weightG:view.weightG,price:view.price,currency:form.currency,pricePer100:Number.isFinite(unitPrice)?unitPrice:null},inventory:{id:view.purchaseId,beanId:ctx.record.bean_id,status:ctx.record.purchase_status,weightG:view.weightG},correction:{revision:view.revision,originalForm,latest:latest?{reason:latest.reason,occurredAt:latest.occurredAt}:null}};
}
// The caller must provide a verified complete history from the same transaction.
// Missing trailing events cannot be detected from an arbitrary truncated array.
export function createIsolatedPurchaseCorrectionService({port,validateAudit,now}){
 need(port?.mode==="isolated_test"&&typeof port.runTransaction==="function"&&typeof validateAudit==="function"&&typeof now==="function","CORRECTION_ISOLATION_REQUIRED");
 return Object.freeze({readProjection:async purchaseId=>port.runTransaction(async tx=>{
  const ctx=await tx.readVerifiedPurchase(purchaseId);
  return projectCorrectionPurchase(ctx,await tx.readCompleteCorrectionHistory(ctx));
 }),correct:async(request)=>port.runTransaction(async tx=>{
  const ctx=await tx.readVerifiedPurchase(request.purchaseId);
  const snapshot=await tx.readCompleteCorrectionHistory(ctx);
  need(snapshot?.complete===true,"CORRECTION_HISTORY_UNVERIFIED");
  const {events}=readCorrectionAudits(ctx,snapshot.rows);
  // First storage candidate deliberately disables decreases until a complete
  // transaction-bound usage reader and concurrent brew writer contract exist.
  const result=proposePurchaseCorrection(ctx,events,request,null,now());
  if(!result.replayed){
   const row=mapCorrectionAudit(result.event);
   need(validateAudit(row)===true);
   await tx.createAuditOnly(row.audit_event_id,row,{exists:false});
  }
  return result;
 })});
}
