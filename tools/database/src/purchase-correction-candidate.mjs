// Isolated contract candidate, NOT a Firestore schema, writer, HTTP endpoint or authorization source.
import {createHash} from "node:crypto";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {purchaseForm,purchaseFormView} from "./owner-library-form-mapping.mjs";
const need=(ok,code="CORRECTION_INVALID")=>{if(!ok)throw Error(code);};
const id=v=>typeof v==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(v);
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(y=>Object.hasOwn(x,y));
const hash=x=>createHash("sha256").update(canonicalJson(x),"utf8").digest("hex");
const fields=["quantity","unit","amount","currency"];
const values=x=>Object.fromEntries(fields.map(k=>[k,x[k]]));
const validDate=x=>typeof x==="string"&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const maxHistory=100;
function original(ctx){
 const {record,vendor,product,verifiedOwnerUserId}=ctx;
 need(id(verifiedOwnerUserId)&&record?.owner_user_id===verifiedOwnerUserId&&!Object.hasOwn(record,"purchaser_actor_id")&&record.purchase_status==="user_recorded_review","CORRECTION_OWNER");
 need(vendor?.owner_user_id===verifiedOwnerUserId&&product?.owner_user_id===verifiedOwnerUserId&&vendor.access_scope==="private"&&product.access_scope==="private"&&!Object.hasOwn(vendor,"owner_actor_id")&&!Object.hasOwn(product,"owner_actor_id"),"CORRECTION_OWNER");
 need(id(record.purchase_record_id)&&record.vendor_id===vendor.vendor_id&&record.vendor_product_id===product.vendor_product_id&&product.vendor_id===vendor.vendor_id&&record.bean_id===product.bean_id&&record.coffee_lot_id===product.coffee_lot_id&&record.roast_batch_id===null&&!record.vendor_product_profile_version_id);
 const form=purchaseFormView(record,vendor,product);
 need(form!==null,"CORRECTION_UNSUPPORTED");
 const {id:purchaseId,...input}=form;
 return {purchaseId,input,originalHash:hash(record),owner:verifiedOwnerUserId};
}
const validValues=(base,patch)=>{
 need(exact(patch,fields));return purchaseForm({...base,...patch});
};
function chain(ctx,history){
 const o=original(ctx);need(Array.isArray(history)&&history.length<=maxHistory);
 let current=values(o.input),priorHash=o.originalHash;const seen=new Set();
 for(let i=0;i<history.length;i++){
  const e=history[i];
  need(exact(e,["ownerUserId","purchaseId","operationId","revision","previousHash","before","after","reason","occurredAt"])&&e.ownerUserId===o.owner&&e.purchaseId===o.purchaseId&&id(e.operationId)&&!seen.has(e.operationId)&&e.revision===i+1&&e.previousHash===priorHash&&canonicalJson(e.before)===canonicalJson(current)&&typeof e.reason==="string"&&e.reason.trim().length>0&&e.reason.length<=500&&validDate(e.occurredAt),"CORRECTION_HISTORY_INVALID");
  validValues(o.input,e.after);need(canonicalJson(e.before)!==canonicalJson(e.after),"CORRECTION_HISTORY_INVALID");
  seen.add(e.operationId);current=values(e.after);priorHash=hash(e);
 }
 return {...o,current,priorHash};
}
export function reviewPurchaseCorrection(ctx,history){
 const c=chain(ctx,history),f=validValues(c.input,c.current);
 return {purchaseId:c.purchaseId,revision:history.length,originalHash:c.originalHash,original:values(c.input),effective:{...c.current},weightG:f.weightG,price:f.amount};
}
// ctx and usage must be supplied by a future transaction-bound trusted adapter; never from the client.
export function proposePurchaseCorrection(ctx,history,request,usage,now){
 const c=chain(ctx,history);
 need(exact(request,["purchaseId","operationId","expectedRevision","changes","reason","confirmed"])&&request.purchaseId===c.purchaseId&&id(request.operationId)&&Number.isSafeInteger(request.expectedRevision)&&request.expectedRevision>=0&&request.confirmed===true&&typeof request.reason==="string"&&request.reason.trim().length>0&&request.reason.length<=500);
 const f=validValues(c.input,request.changes),prior=history.find(e=>e.operationId===request.operationId);
 if(prior){need(prior.revision===request.expectedRevision+1&&canonicalJson(prior.after)===canonicalJson(request.changes)&&prior.reason===request.reason,"CORRECTION_REPLAY_CONFLICT");return {replayed:true,event:structuredClone(prior),view:reviewPurchaseCorrection(ctx,history)};}
 need(history.length<maxHistory&&request.expectedRevision===history.length,"CORRECTION_REVISION_CONFLICT");
 need(canonicalJson(c.current)!==canonicalJson(request.changes),"CORRECTION_NO_CHANGE");
 const beforeWeight=validValues(c.input,c.current).weightG;
 if(f.weightG<beforeWeight){
  need(exact(usage,["complete","purchaseId","consumedG"])&&usage.complete===true&&usage.purchaseId===c.purchaseId&&typeof usage.consumedG==="number"&&Number.isFinite(usage.consumedG)&&usage.consumedG>=0,"CORRECTION_USAGE_UNVERIFIED");
  need(f.weightG>=usage.consumedG,"CORRECTION_BELOW_CONSUMPTION");
 }
 need(validDate(now));
 const event={ownerUserId:c.owner,purchaseId:c.purchaseId,operationId:request.operationId,revision:history.length+1,previousHash:c.priorHash,before:{...c.current},after:values(request.changes),reason:request.reason,occurredAt:now};
 return {replayed:false,event,view:reviewPurchaseCorrection(ctx,[...history,event])};
}
