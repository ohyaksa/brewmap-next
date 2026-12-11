// Read-only review of single/blend purchase lineage, in caller-owned transaction.
// Never creates a Host session or authorizes execution.
import {requireAccountRecordScope,accountOwnsRecord,accountMayReadScopedRecord} from "./account-record-scope.mjs";
const must=(ok,c)=>{if(!ok)throw Error(c);};
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const scoped=(r,a)=>r&&((r.access_scope==="catalog"&&r.owner_actor_id==null)||(r.access_scope==="private"&&r.owner_actor_id===a));
const keys=(x,allowed)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).every(k=>allowed.includes(k));
export async function resolvePurchaseBrewLineageInTransaction({tx,ownerActorId,accountOwner,selection}){
 const account=accountOwner===undefined?null:requireAccountRecordScope(accountOwner);
 must((account?ownerActorId===undefined:id(ownerActorId))&&keys(selection,["brewType","totalDoseG","components"]),"BREW_PURCHASE_INPUT_INVALID");
 const visible=r=>account?accountMayReadScopedRecord(r,account):scoped(r,ownerActorId);
 const ownsPurchase=r=>account?accountOwnsRecord(r,account,{legacyField:"purchaser_actor_id",requirePrivate:false}):r?.purchaser_actor_id===ownerActorId;
 const {brewType,totalDoseG,components}=selection;
 must(["single","blend"].includes(brewType)&&Array.isArray(components)&&components.length>=(brewType==="single"?1:2)&&components.length<=(brewType==="single"?1:3),"BREW_PURCHASE_COMPONENTS_INVALID");
 must(Number.isFinite(totalDoseG)&&totalDoseG>0&&Math.abs(totalDoseG*10-Math.round(totalDoseG*10))<1e-8,"BREW_PURCHASE_DOSE_INVALID");
 let bp=0,dose=0;const out=[],ids=new Set();
 for(const c of components){
  must(keys(c,["componentId","beanId","purchaseRecordId","lotId","ratioBp","doseG"])&&id(c.componentId)&&id(c.beanId)&&!ids.has(c.componentId),"BREW_PURCHASE_COMPONENT_INVALID");ids.add(c.componentId);
  must(Number.isSafeInteger(c.ratioBp)&&c.ratioBp>0&&c.ratioBp<=10000&&Number.isFinite(c.doseG)&&c.doseG>0&&Math.abs(c.doseG*10-Math.round(c.doseG*10))<1e-8,"BREW_PURCHASE_COMPONENT_VALUE_INVALID");
  bp+=c.ratioBp;dose+=Math.round(c.doseG*10);
  const bean=await tx.get("bean_masters",c.beanId);must(visible(bean)&&bean.bean_id===c.beanId,"BREW_PURCHASE_BEAN_FORBIDDEN");
  const prId=c.purchaseRecordId??null;let lotId=c.lotId??null;
  must((prId===null||id(prId))&&(lotId===null||id(lotId)),"BREW_PURCHASE_REFERENCE_INVALID");
  if(prId!==null){
   const p=await tx.get("purchase_records",prId);
   must(p?.purchase_record_id===prId&&ownsPurchase(p)&&p.bean_id===c.beanId,"BREW_PURCHASE_OWNER_OR_BEAN_MISMATCH");
   must(lotId===null||lotId===p.coffee_lot_id,"BREW_PURCHASE_LOT_MISMATCH");lotId=p.coffee_lot_id??null;
  }
  if(lotId!==null){const l=await tx.get("coffee_lots",lotId);must(visible(l)&&l.bean_id===c.beanId&&l.coffee_lot_id===lotId,"BREW_PURCHASE_LOT_FORBIDDEN");}
  out.push({component_id:c.componentId,bean_id:c.beanId,coffee_lot_id:lotId,purchase_record_id:prId,applied_ratio_bp:c.ratioBp,planned_dose_g:c.doseG});
 }
 must(bp===10000&&dose===Math.round(totalDoseG*10),"BREW_PURCHASE_TOTAL_MISMATCH");
 for(const c of out)must(Math.abs(c.planned_dose_g-totalDoseG*c.applied_ratio_bp/10000)<=0.050000001,"BREW_PURCHASE_RATIO_DOSE_MISMATCH");
 return brewType==="single"?{brew_type:"single",bean_id:out[0].bean_id,coffee_lot_id:out[0].coffee_lot_id,purchase_record_id:out[0].purchase_record_id,blend_snapshot:null}:{brew_type:"blend",bean_id:null,coffee_lot_id:null,purchase_record_id:null,blend_snapshot:{total_dose_g:totalDoseG,components:out}};
}
export function createAuthenticatedPurchaseBrewReview({mode,port,authenticatedIdentity}={}){
 must(mode==="isolated_test"&&typeof port?.runTransaction==="function"&&typeof authenticatedIdentity?.verifiedUid==="function"&&typeof authenticatedIdentity?.resolveInTransaction==="function","BREW_PURCHASE_REVIEW_DISABLED");
 return Object.freeze({async review(selection){const uid=await authenticatedIdentity.verifiedUid();const input=structuredClone(selection);
  return port.runTransaction(async tx=>{const p=await authenticatedIdentity.resolveInTransaction(tx,uid);must(p.bindingVerified===true&&p.lifecycleStatus==="ACTIVE","BREW_PURCHASE_ACTOR_UNVERIFIED");return {status:"REVIEW_ONLY",executionEligible:false,owner_actor_id:p.actorId,...await resolvePurchaseBrewLineageInTransaction({tx,ownerActorId:p.actorId,selection:input})};});
 }});
}
