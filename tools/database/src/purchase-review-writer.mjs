// Isolated review purchase writer. Actor context MUST be supplied by trusted server
// resolver, never by request JSON. Not an authenticated production endpoint.
import {createHash} from "node:crypto";
import {validateNewRecordRc3} from "./bm-sdb-rc3-business-validator.mjs";
const must=(ok,c)=>{if(!ok)throw Error(c);};
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const canon=x=>Array.isArray(x)?x.map(canon):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canon(x[k])])):x;
const same=(a,b)=>hash(canon(a))===hash(canon(b));
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const txt=x=>typeof x==="string"&&x.trim()===x&&x.length>0&&x.length<=200;
const date=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const fv=(v,unit=null)=>({source:{value:v,status:v===null?"not_stated":"user_entered",unit,raw_text:v===null?null:String(v),evidence_refs:[]},effective:{value:v,status:v===null?"not_yet_recorded":"user_override",unit,policy_id:null}});
const keys=(x,allowed)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).every(k=>allowed.includes(k));
const scoped=(r,owner)=>r&&((r.access_scope==="catalog"&&r.owner_actor_id==null)||(r.access_scope==="private"&&r.owner_actor_id===owner));
export function createPurchaseReviewWriter({mode,port,resolveTrustedActor,authenticatedIdentity=null,validateItem,now=()=>new Date()}={}){
 must(mode==="isolated_test"&&typeof port?.runTransaction==="function"&&(typeof resolveTrustedActor==="function"||authenticatedIdentity&&typeof authenticatedIdentity.verifiedUid==="function"&&typeof authenticatedIdentity.resolveInTransaction==="function")&&typeof validateItem==="function","PURCHASE_WRITER_DISABLED");
 async function owner(tx,uid){
  const c=authenticatedIdentity?await authenticatedIdentity.resolveInTransaction(tx,uid):await resolveTrustedActor();
  must(c?.lifecycleStatus==="ACTIVE"&&id(c.actorId)&&c.bindingVerified===true,"PURCHASE_ACTOR_UNVERIFIED");
  return c.actorId;
 }
 async function actorCheck(tx,actorId){const a=await tx.get("actors",actorId);must(a?.actor_id===actorId&&a.status==="active"&&a.actor_type==="person","PURCHASE_ACTOR_INACTIVE");}
 async function save(raw){
  const uid=authenticatedIdentity?await authenticatedIdentity.verifiedUid():null,input=structuredClone(raw);
  must(keys(input,["requestId","vendorProductId","beanId","purchaseDate","weightG","price","currency","quantity","lotId","newLot","roastBatchId","newRoast"]),"PURCHASE_INPUT_FIELDS");
  must(id(input.requestId)&&id(input.vendorProductId),"PURCHASE_ID_INVALID");
  const p={...input,beanId:input.beanId??null,purchaseDate:input.purchaseDate??null,weightG:input.weightG??null,price:input.price??null,currency:input.currency??null,quantity:input.quantity??null,lotId:input.lotId??null,newLot:input.newLot??null,roastBatchId:input.roastBatchId??null,newRoast:input.newRoast??null};
  must(p.purchaseDate===null||date(p.purchaseDate),"PURCHASE_DATE_INVALID");
  must(p.weightG===null||(Number.isFinite(p.weightG)&&p.weightG>0),"PURCHASE_WEIGHT_INVALID");
  must(p.price===null||(Number.isFinite(p.price)&&p.price>=0),"PURCHASE_PRICE_INVALID");
  must(p.currency===null||/^[A-Z]{3}$/.test(p.currency),"PURCHASE_CURRENCY_INVALID");
  must(p.price===null||p.currency!==null,"PURCHASE_CURRENCY_REQUIRED");
  must(p.quantity===null||(Number.isSafeInteger(p.quantity)&&p.quantity>0),"PURCHASE_QUANTITY_INVALID");
  must(!(p.lotId&&p.newLot)&&!(p.roastBatchId&&p.newRoast),"PURCHASE_REFERENCE_CONFLICT");
  for(const x of [p.beanId,p.lotId,p.roastBatchId])must(x===null||id(x),"PURCHASE_REFERENCE_ID_INVALID");
  const requestHash=hash(canon(p));
  const createdAt=now().toISOString();
  return port.runTransaction(async tx=>{
   const actorId=await owner(tx,uid),suffix=hash([actorId,p.requestId]),purchaseId="BM-PUR-"+suffix;
   await actorCheck(tx,actorId);
   const old=await tx.get("purchase_records",purchaseId);
   if(old){must(old.purchaser_actor_id===actorId&&old.request_hash===requestHash,"PURCHASE_REQUEST_CONFLICT");return {purchaseRecordId:purchaseId,createdCount:0,replayed:true};}
   const product=await tx.get("vendor_products",p.vendorProductId);
   must(scoped(product,actorId)&&product.vendor_product_id===p.vendorProductId,"PURCHASE_PRODUCT_FORBIDDEN");
   const vendor=await tx.get("vendors",product.vendor_id);
   must(scoped(vendor,actorId)&&vendor.vendor_id===product.vendor_id,"PURCHASE_VENDOR_FORBIDDEN");
   // Unknown product identity stays null. No name-based or analog auto-link.
   must(p.beanId===null||p.beanId===product.bean_id,"PURCHASE_BEAN_PRODUCT_MISMATCH");
   const beanId=product.bean_id??null;
   const bean=beanId===null?null:await tx.get("bean_masters",beanId);
   must(beanId===null||(scoped(bean,actorId)&&bean.bean_id===beanId),"PURCHASE_BEAN_FORBIDDEN");
   const pending=[];
   let lotId=p.lotId??product.coffee_lot_id??null,lot=null;
   if(p.newLot){
    must(beanId!==null&&product.coffee_lot_id==null&&keys(p.newLot,["lotCode"])&&txt(p.newLot.lotCode),"PURCHASE_LOT_FACT_REQUIRED");
    // A seller label alone is not a global lot ID. Create a private observation
    // tied to this purchase request; explicit lot selection is needed for reuse.
    lotId="BM-LOT-"+suffix;
    lot={coffee_lot_id:lotId,bean_id:beanId,lot_code:p.newLot.lotCode,lot_status:"user_reported_review",source_evidence_refs:[],created_at:createdAt,access_scope:"private",owner_actor_id:actorId};
    must(await tx.get("coffee_lots",lotId)===null,"PURCHASE_LOT_CONFLICT");
    must(validateItem("coffee_lots",lot)===true&&validateNewRecordRc3("coffee_lots",lot,{ownerActorId:actorId}).length===0,"PURCHASE_LOT_INVALID");
    pending.push(["coffee_lots",lotId,lot]);
   }else if(lotId!==null){lot=await tx.get("coffee_lots",lotId);}
   must(lotId===null||(scoped(lot,actorId)&&lot.coffee_lot_id===lotId&&lot.bean_id===beanId),"PURCHASE_LOT_FORBIDDEN");
   must(product.coffee_lot_id==null||product.coffee_lot_id===lotId,"PURCHASE_PRODUCT_LOT_MISMATCH");
   let roastId=p.roastBatchId,roast=null;
   if(p.newRoast){
    must(keys(p.newRoast,["roasterName","roastDate","roastLevel","batchCode"])&&txt(p.newRoast.roasterName)&&date(p.newRoast.roastDate),"PURCHASE_ROAST_FACT_REQUIRED");
    const level=p.newRoast.roastLevel??null,code=p.newRoast.batchCode??null;
    must((level===null||txt(level))&&(code===null||txt(code)),"PURCHASE_ROAST_VALUE_INVALID");
    roastId="BM-ROAST-"+suffix;
    roast={roast_batch_id:roastId,coffee_lot_id:lotId,roaster_name:p.newRoast.roasterName,roast_date:p.newRoast.roastDate,roast_level:fv(level),roast_batch_code:code,batch_status:"user_reported_review",created_at:createdAt,source_evidence_refs:[],access_scope:"private",owner_actor_id:actorId,bean_id:beanId,vendor_product_id:product.vendor_product_id};
    must(await tx.get("roast_batches",roastId)===null&&validateItem("roast_batches",roast)===true,"PURCHASE_ROAST_INVALID");
    pending.push(["roast_batches",roastId,roast]);
   }else if(roastId!==null){roast=await tx.get("roast_batches",roastId);}
   // Existing roast_batches has no complete owner business validator. Require
   // explicit private owner, product, bean and lot linkage in this isolated candidate.
   must(roastId===null||(roast?.owner_actor_id===actorId&&roast.access_scope==="private"&&roast.roast_batch_id===roastId&&roast.bean_id===beanId&&roast.vendor_product_id===product.vendor_product_id&&roast.coffee_lot_id===lotId),"PURCHASE_ROAST_FORBIDDEN");
   must(roast===null||p.purchaseDate===null||roast.roast_date<=p.purchaseDate,"PURCHASE_ROAST_AFTER_PURCHASE");
   const record={purchase_record_id:purchaseId,vendor_id:vendor.vendor_id,vendor_product_id:product.vendor_product_id,bean_id:beanId,coffee_lot_id:lotId,roast_batch_id:roastId,purchase_date:p.purchaseDate,purchased_weight_g:fv(p.weightG,"g"),purchase_price:fv(p.price,p.currency),quantity:fv(p.quantity,"count"),...(p.currency===null?{}:{currency:p.currency}),purchase_status:"user_recorded_review",created_at:createdAt,purchaser_actor_id:actorId,request_hash:requestHash};
   const refs=new Map([["vendor_products/"+product.vendor_product_id,product],["vendors/"+vendor.vendor_id,vendor],["coffee_lots/"+lotId,lot]]);
   must(validateItem("purchase_records",record)===true&&validateNewRecordRc3("purchase_records",record,{ownerActorId:actorId,resolve:(c,i)=>refs.get(c+"/"+i)}).length===0,"PURCHASE_RECORD_INVALID");
   for(const [c,i,r] of pending)await tx.create(c,i,r);
   await tx.create("purchase_records",purchaseId,record);
   return {purchaseRecordId:purchaseId,createdCount:pending.length+1,replayed:false};
  });
 }
 async function get(purchaseId){
  must(id(purchaseId),"PURCHASE_ID_INVALID");const uid=authenticatedIdentity?await authenticatedIdentity.verifiedUid():null;
  return port.runTransaction(async tx=>{const actorId=await owner(tx,uid);await actorCheck(tx,actorId);const r=await tx.get("purchase_records",purchaseId);return r?.purchaser_actor_id===actorId?r:null;});
 }
 return Object.freeze({save,get});
}
