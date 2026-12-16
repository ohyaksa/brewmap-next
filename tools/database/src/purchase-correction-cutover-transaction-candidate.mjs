// BM-DEC-PURCHASE-CORRECTION-CUTOVER-001 A. Isolated transaction candidate.
// No production routes, credentials, file I/O or schema registration.
import {createHash} from "node:crypto";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {accountOwnsRecord,accountMayReadScopedRecord,requireAccountRecordScope} from "./account-record-scope.mjs";
import {decode} from "./correction-firestore-value.mjs";
import {correctionAction,readCorrectionAudits} from "./purchase-correction-audit-candidate.mjs";
import {correctionAnchorId} from "./purchase-correction-integrity-candidate.mjs";
import {captureIsolatedCutover,reviewIsolatedCutover} from "./purchase-correction-cutover-candidate.mjs";

const root="projects/brewmap-next/databases/(default)/documents/";
const heads="isolated_correction_heads";
const cutovers="isolated_correction_cutovers";
const mode="isolated_cutover_transaction_test";
const envelopeMode="isolated_cutover_test";
const need=(condition,code="CUTOVER_TRANSACTION_INVALID")=>{if(!condition)throw Error(code);};
const id=value=>typeof value==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(value);
const hash=value=>createHash("sha256").update(canonicalJson(value),"utf8").digest("hex");
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const eq=(fieldPath,stringValue)=>({fieldFilter:{field:{fieldPath},op:"EQUAL",value:{stringValue}}});
const fieldValue=value=>{
 if(typeof value==="string")return {stringValue:value};
 if(Number.isSafeInteger(value))return {integerValue:String(value)};
 if(typeof value==="boolean")return {booleanValue:value};
 if(Array.isArray(value))return {arrayValue:{values:value.map(fieldValue)}};
 need(value&&typeof value==="object");return {mapValue:{fields:encode(value)}};
};
const encode=fields=>Object.fromEntries(Object.entries(fields).map(([key,value])=>[key,fieldValue(value)]));
export const cutoverProvenanceId=owner=>{need(id(owner));return "BM-PC-CUTOVER-"+hash(owner);};

// The only metadata accepted here comes from an independently authorized,
// server-side deployment inspector. A live implementation also requires an
// operator deployment freeze: Firestore cannot lock Cloudflare versions.
export function createIsolatedCutoverTransaction({
 mode:requestedMode,client,uid,resolveAccountRecordScope,readVerifiedDeployment,
 loadIndependentReceipt,validateDefinition,now,authorizeInitialization,initializationScope="read_only"
}){
 need(requestedMode===mode&&id(uid)&&typeof client?.runTransaction==="function"&&
  [resolveAccountRecordScope,readVerifiedDeployment,loadIndependentReceipt,validateDefinition,now,authorizeInitialization].every(f=>typeof f==="function"),
 "CUTOVER_ISOLATION_REQUIRED");
 need(["read_only","purchase_only_synthetic_rehearsal"].includes(initializationScope),"CUTOVER_INITIALIZATION_SCOPE_INVALID");
 function record(doc,collection,keyField,definition,key=doc?.name?.split("/").at(-1)){
  need(id(key)&&doc?.name===root+collection+"/"+key&&doc.fields,"CUTOVER_DOCUMENT_INVALID");
  const value=Object.fromEntries(Object.entries(doc.fields).map(([k,v])=>[k,decode(v)]));
  need(value[keyField]===key&&validateDefinition(definition,value)===true,"CUTOVER_SCHEMA_INVALID");
  return value;
 }
 async function query(tx,collection,filters,max,limitError="CUTOVER_SCOPE_LIMIT"){
  const docs=await tx.runQuery({collectionId:collection,structuredQuery:{
   from:[{collectionId:collection}],where:filters.length===1?filters[0]:{compositeFilter:{op:"AND",filters}},limit:max+1
  }});
  need(Array.isArray(docs)&&docs.length<=max,limitError);
  return docs;
 }
 async function collect(tx){
  const before=await readVerifiedDeployment();
  // Scope-completeness flags are derived below, never accepted from the caller.
  const proofKeys=["projectId","databaseId","mainSha","runtimeVersion","correctionRoutesDisabled"];
  const metadata=Object.fromEntries(proofKeys.map(k=>[k,before?.[k]]));
  need(metadata.projectId==="brewmap-next"&&metadata.databaseId==="(default)"&&
   metadata.correctionRoutesDisabled===true,"CUTOVER_DEPLOYMENT_UNVERIFIED");
  const scope=requireAccountRecordScope(await resolveAccountRecordScope({tx,authUid:uid}),uid);
  const owner=scope.ownerUserId;
  const provenancePath=cutovers+"/"+cutoverProvenanceId(owner);
  need(await tx.getDocument({documentPath:provenancePath})===null,"CUTOVER_ALREADY_INITIALIZED");
  // Detect orphaned history/heads of this account even if its purchase was
  // deleted or no longer matches the supported form. Do not reset them.
  await query(tx,"audit_events",[eq("owner_user_id",owner),eq("action",correctionAction)],0,"CUTOVER_EXISTING_HISTORY");
  await query(tx,heads,[eq("ownerUserId",owner)],0,"CUTOVER_EXISTING_HEAD");
  const owned=await query(tx,"purchase_records",[eq("owner_user_id",owner)],500);
  const legacy=scope.legacyRecordReferenceVerified?
   await query(tx,"purchase_records",[eq("purchaser_actor_id",scope.legacyRecordOwnerId)],500):[];
  need(owned.length+legacy.length<=500,"CUTOVER_SCOPE_LIMIT");
  const records=[],unsupportedIds=[],seen=new Set();
  for(const [documents,ownerField,ownerValue] of [[owned,"owner_user_id",owner],[legacy,"purchaser_actor_id",scope.legacyRecordOwnerId]]){
   for(const doc of documents){
    const purchase=record(doc,"purchase_records","purchase_record_id","PurchaseRecord");
    const purchaseId=purchase.purchase_record_id;
    need(!seen.has(purchaseId)&&purchase[ownerField]===ownerValue&&
     accountOwnsRecord(purchase,scope,{legacyField:"purchaser_actor_id",requirePrivate:false}),"CUTOVER_OWNER_MISMATCH");
    seen.add(purchaseId);
    // Check by entity and deterministic head ID as well as by owner. This
    // detects malformed/foreign rows attached to any purchased record.
    await query(tx,"audit_events",[eq("entity_id",purchaseId),eq("action",correctionAction)],0,"CUTOVER_EXISTING_HISTORY");
    need(await tx.getDocument({documentPath:heads+"/"+correctionAnchorId(owner,purchaseId)})===null,"CUTOVER_EXISTING_HEAD");
    const get=async(collection,key,keyField,definition)=>{
     need(id(key),"CUTOVER_REFERENCE_INVALID");
     return record(await tx.getDocument({documentPath:collection+"/"+key}),collection,keyField,definition,key);
    };
    const vendor=await get("vendors",purchase.vendor_id,"vendor_id","Vendor");
    const product=await get("vendor_products",purchase.vendor_product_id,"vendor_product_id","VendorProduct");
    need(accountMayReadScopedRecord(vendor,scope)&&accountMayReadScopedRecord(product,scope)&&
     product.vendor_id===purchase.vendor_id&&product.bean_id===purchase.bean_id,"CUTOVER_REFERENCE_INVALID");
    if(purchase.bean_id!==null&&purchase.bean_id!==undefined){
     const bean=await get("bean_masters",purchase.bean_id,"bean_id","BeanMaster");
     need(accountMayReadScopedRecord(bean,scope),"CUTOVER_REFERENCE_INVALID");
    }
    if(purchase.coffee_lot_id!=null){
     const lot=await get("coffee_lots",purchase.coffee_lot_id,"coffee_lot_id","CoffeeLot");
     need(accountMayReadScopedRecord(lot,scope)&&lot.bean_id===purchase.bean_id,"CUTOVER_REFERENCE_INVALID");
    }
    if(purchase.roast_batch_id!=null){
     const roast=await get("roast_batches",purchase.roast_batch_id,"roast_batch_id","RoastBatch");
     need(accountMayReadScopedRecord(roast,scope)&&roast.coffee_lot_id===purchase.coffee_lot_id,"CUTOVER_REFERENCE_INVALID");
    }
    if(purchase.vendor_product_profile_version_id!=null){
     const profile=await get("vendor_product_profile_versions",purchase.vendor_product_profile_version_id,"vendor_product_profile_version_id","VendorProductProfileVersion");
     need(accountMayReadScopedRecord(profile,scope)&&profile.vendor_product_id===purchase.vendor_product_id,"CUTOVER_REFERENCE_INVALID");
    }
    if(ownerField!=="owner_user_id"||purchase.user_reported_form?.format!=="BM-SLICE1-PURCHASE-FORM-1"||
      purchase.roast_batch_id!==null||purchase.vendor_product_profile_version_id){
     unsupportedIds.push(purchaseId);continue;
    }
    const ctx={record:purchase,vendor,product,verifiedOwnerUserId:owner};
    // Reuse the B contract's stricter private direct-purchase checks.
    readCorrectionAudits(ctx,[]);
    records.push({ctx,snapshot:{complete:true,rows:[]},anchor:null});
   }
  }
  const after=await readVerifiedDeployment();
  need(same(metadata,Object.fromEntries(proofKeys.map(k=>[k,after?.[k]]))),"CUTOVER_DEPLOYMENT_CHANGED");
  return {ownerUserId:owner,records,unsupportedIds,verifiedReadProof:{
   ...metadata,purchaseScopeComplete:true,historyScopeComplete:true,sameReadSnapshot:true
  },provenancePath};
 }
 const within=async work=>(await client.runTransaction(work)).result;
 function reviewArgs(current){const {provenancePath,...data}=current;return {mode:envelopeMode,...data,validateDefinition};}
 async function revalidate(tx,bytes,manifestId){
  const current=await collect(tx);
  const receipt=await loadIndependentReceipt({ownerUserId:current.ownerUserId,manifestId});
  need(receipt?.manifestId===manifestId,"CUTOVER_RECEIPT_UNVERIFIED");
  const review=reviewIsolatedCutover({...reviewArgs(current),bytes,trustedReceipt:receipt});
  return {current,review,receipt};
 }
 return Object.freeze({
  // Report only counts for the existing first-introduction purchase scope.
  // This does not create backup bytes, consult a receipt or authorize writes.
  preflight:()=>within(async tx=>{
   const readOnly=Object.freeze({
    getDocument:args=>tx.getDocument(args),runQuery:args=>tx.runQuery(args),
    stageWrite:()=>{throw Error("CUTOVER_PREFLIGHT_READ_ONLY");}
   });
   const current=await collect(readOnly);
   const {mainSha,runtimeVersion}=current.verifiedReadProof;
   need(typeof mainSha==="string"&&/^[a-f0-9]{40}$/.test(mainSha)&&
    typeof runtimeVersion==="string"&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(runtimeVersion),"CUTOVER_DEPLOYMENT_UNVERIFIED");
   return Object.freeze({
    status:current.records.length?"PURCHASE_SCOPE_REVIEWED":"NO_ELIGIBLE_PURCHASES",
    eligibleCount:current.records.length,excludedCount:current.unsupportedIds.length,
    purchaseCount:current.records.length+current.unsupportedIds.length,
    historicalAbsence:"NOT_ESTABLISHED",writeCount:0
   });
  }),
  capture:({manifestId})=>within(async tx=>{
   const current=await collect(tx);
   return captureIsolatedCutover({...reviewArgs(current),manifestId,createdAt:now()});
  }),
  review:({bytes,manifestId})=>within(async tx=>(await revalidate(tx,bytes,manifestId)).review),
  initialize:({bytes,manifestId})=>within(async tx=>{
   // The old purchase-only proof is sufficient solely for synthetic tests.
   // No full-library authority exists yet; default callers fail closed.
   need(initializationScope==="purchase_only_synthetic_rehearsal","CUTOVER_COMPLETE_BACKUP_REQUIRED");
   const {current,review,receipt}=await revalidate(tx,bytes,manifestId);
   need(await authorizeInitialization({ownerUserId:current.ownerUserId,manifestId,fileSha256:receipt.fileSha256})===true,"CUTOVER_INITIALIZATION_UNAPPROVED");
   need(review.candidates.length<500,"CUTOVER_ATOMIC_WRITE_LIMIT");
   const initializedAt=now();
   need(typeof initializedAt==="string"&&Number.isFinite(Date.parse(initializedAt))&&new Date(initializedAt).toISOString()===initializedAt&&initializedAt>=receipt.createdAt,"CUTOVER_INVALID_TIME");
   const provenance={
    format:"BM-PC-CUTOVER-PROVENANCE-TEST-1",id:cutoverProvenanceId(current.ownerUserId),
    ownerUserId:current.ownerUserId,manifestId,receiptSha256:receipt.fileSha256,
    capturedAt:receipt.createdAt,initializedAt,historicalAbsence:review.historicalAbsence,
    verifiedReadProof:current.verifiedReadProof,eligiblePurchaseIds:review.candidates.map(h=>h.purchaseId),
    unsupportedIds:[...current.unsupportedIds].sort()
   };
   // All reads, receipt check, scope check and approval precede writes. One
   // create-only batch preserves originals, prevents reset and binds genesis
   // to the independently retained receipt. Test namespace only.
   for(const head of review.candidates)tx.stageWrite({update:{name:root+heads+"/"+head.id,fields:encode(head)},currentDocument:{exists:false}});
   tx.stageWrite({update:{name:root+current.provenancePath,fields:encode(provenance)},currentDocument:{exists:false}});
   return {status:"INITIALIZED_ISOLATED",historicalAbsence:review.historicalAbsence,manifestId,writeCount:review.candidates.length+1};
  })
 });
}
