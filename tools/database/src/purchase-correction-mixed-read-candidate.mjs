// Isolated read-only composition. Existing account scope and list mappers remain
// authoritative, including legacy and selected purchases. No production route.
import {decode} from "./correction-firestore-value.mjs";
import {createOwnerLibrary} from "./owner-library-worker.mjs";
import {createIsolatedCorrectionFirestorePort} from "./purchase-correction-server-candidate.mjs";
import {createIsolatedPurchaseCorrectionService} from "./purchase-correction-audit-candidate.mjs";
import {createIsolatedAnchoredCorrectionService} from "./purchase-correction-integrity-candidate.mjs";
const need=(ok,code="CORRECTION_MIXED_READ_INVALID")=>{if(!ok)throw Error(code);};
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const positiveOrNull=x=>x===null||typeof x==="number"&&Number.isFinite(x)&&x>0;
const index=rows=>{need(Array.isArray(rows)&&rows.every(r=>id(r.id)));const m=new Map(rows.map(r=>[r.id,r]));need(m.size===rows.length);return m;};
export function mergeMixedCorrectionRows({purchases,inventory,usage,projections}){
 const p=index(purchases),i=index(inventory);index(usage);
 need(p.size===i.size);
 for(const [key,row] of p){
  const inv=i.get(key);need(inv&&row.beanId===inv.beanId&&positiveOrNull(inv.weightG));
 }
 const corrected=new Map();
 for(const s of projections){
  const key=s.purchase.id,old=p.get(key),inv=i.get(key);
  need(!corrected.has(key)&&old&&inv&&s.inventory.id===key&&s.inventory.beanId===old.beanId&&s.purchase.beanId===old.beanId&&s.purchase.form.id===key&&s.inventory.weightG===s.purchase.weightG&&positiveOrNull(s.inventory.weightG)&&s.inventory.weightG!==null);
  need(old.form&&s.correction.originalForm.id===key&&["beanId","coffeeLotId","date","quantity","unit","seller","product","amount","currency","roastDate","bestBefore","memo"].every(k=>old.form[k]===s.correction.originalForm[k]));
  corrected.set(key,s);
 }
 return {purchases:purchases.map(row=>{
  const s=corrected.get(row.id);
  if(!s||s.correction.revision===0)return row;
  return {...row,form:s.purchase.form,weight:{value:s.purchase.weightG,status:"user_override",unit:"g"},price:{value:s.purchase.price,status:s.purchase.price===null?"not_yet_recorded":"user_override",unit:s.purchase.currency},quantity:{value:s.purchase.form.quantity,status:"user_override",unit:s.purchase.form.unit},correctionRevision:s.correction.revision};
 }),inventory:inventory.map(row=>{const s=corrected.get(row.id);return s?{...row,weightG:s.inventory.weightG,correctionRevision:s.correction.revision}:row;}),usage,projections};
}
export function createIsolatedMixedCorrectionReader({mode,client,uid,resolveAccountOwner,resolveLegacyRecordOwner,resolveAccountRecordScope,validateDefinition,now}){
 need(["isolated_test","isolated_anchor_test"].includes(mode)&&typeof resolveAccountRecordScope==="function","CORRECTION_ISOLATION_REQUIRED");
 return async()=>(await client.runTransaction(async tx=>{
  // All lists and histories share ONE outer transaction. The library sees
  // only the read methods; writes are not delegated.
  const readTx={getDocument:args=>tx.getDocument(args),runQuery:args=>tx.runQuery(args),stageWrite:()=>{throw Error("CORRECTION_READ_ONLY");}};
  const bound={runTransaction:async work=>({result:await work(readTx)})};
  const library=createOwnerLibrary({client:bound,uid,resolveOwner:()=>{throw Error("ACTOR_LOOKUP_FORBIDDEN");},resolveAccountOwner,resolveLegacyRecordOwner,resolveAccountRecordScope,validateDefinition,accountNativeLibrary:true});
  const collect=async kind=>{
   const rows=[],cursors=new Set();let cursor=null;
   for(let page=0;page<25;page++){
    const result=await library.list(kind,cursor);
    need(Array.isArray(result.records)&&result.records.length<=20);
    rows.push(...result.records);
    if(result.nextCursor===null){index(rows);return rows;}
    need(id(result.nextCursor)&&!cursors.has(result.nextCursor)&&(cursor===null||result.nextCursor>cursor));
    cursors.add(result.nextCursor);cursor=result.nextCursor;
   }
   throw Error("CORRECTION_LIST_LIMIT");
  };
  const purchases=await collect("purchases"),inventory=await collect("inventoryPurchases"),usage=await collect("inventoryUsage");
  const proof=await resolveAccountOwner({tx:readTx,authUid:uid});
  need(proof?.authUid===uid&&proof.lifecycleStatus==="ACTIVE"&&proof.identityMappingVerified===true&&id(proof.ownerUserId));
  const port=createIsolatedCorrectionFirestorePort({mode,client:bound,uid,resolveAccountOwner,validateDefinition});
  const service=(mode==="isolated_anchor_test"?createIsolatedAnchoredCorrectionService:createIsolatedPurchaseCorrectionService)({port,validateAudit:r=>validateDefinition("AuditEvent",r),now});
  const projections=[];
  for(const p of purchases){
   const d=await readTx.getDocument({documentPath:"purchase_records/"+p.id});
   need(d?.name==="projects/brewmap-next/databases/(default)/documents/purchase_records/"+p.id);
   const f=d.fields;
   // FORM-2 is not correction-eligible. Retain the verified immutable
   // selection for exact receipt reconciliation; no owner fields returned.
   if(f.user_reported_form?.mapValue?.fields?.format?.stringValue==="BM-SLICE1-PURCHASE-FORM-2")
    p.selectedInput=decode(f.user_reported_form.mapValue.fields.input);
   if(f.owner_user_id?.stringValue!==proof.ownerUserId||Object.hasOwn(f,"purchaser_actor_id")||f.user_reported_form?.mapValue?.fields?.format?.stringValue!=="BM-SLICE1-PURCHASE-FORM-1"||!Object.hasOwn(f.roast_batch_id??{},"nullValue")||f.vendor_product_profile_version_id?.stringValue)continue;
   projections.push(await service.readProjection(p.id));
  }
  return {scope:"verified-account-record-scope",complete:true,...mergeMixedCorrectionRows({purchases,inventory,usage,projections})};
 })).result;
}
