// C-plan minimal read-only extraction of verified #221 preflight.
// No correction writer, backup, receipt, initialization, or Actor creation.
// Independent deployment inspector remains a required trusted server port.
import {createHash} from "node:crypto";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {accountOwnsRecord,accountMayReadScopedRecord,requireAccountRecordScope} from "./account-record-scope.mjs";
import {purchaseForm,purchaseFormView} from "./owner-library-form-mapping.mjs";
const root="projects/brewmap-next/databases/(default)/documents/";
const heads="isolated_correction_heads";
const cutovers="isolated_correction_cutovers";

const need=(condition,code="CUTOVER_TRANSACTION_INVALID")=>{if(!condition)throw Error(code);};
const id=value=>typeof value==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(value);
const hash=value=>createHash("sha256").update(canonicalJson(value),"utf8").digest("hex");
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const eq=(fieldPath,stringValue)=>({fieldFilter:{field:{fieldPath},op:"EQUAL",value:{stringValue}}});

function decode(v){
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

const correctionAction="PURCHASE_CORRECTION_V1";
const correctionAnchorId=(owner,purchase)=>{need(id(owner)&&id(purchase));return "BM-PC-HEAD-"+hash([owner,purchase]);};
export const cutoverProvenanceId=owner=>{need(id(owner));return "BM-PC-CUTOVER-"+hash(owner);};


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

export function createReadOnlyPurchaseCensus({client,uid,resolveAccountRecordScope,readVerifiedDeployment,validateDefinition}){
 need(id(uid)&&typeof client?.runTransaction==="function"&&[resolveAccountRecordScope,validateDefinition].every(f=>typeof f==="function"),"CENSUS_NOT_CONFIGURED");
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
 async function collect(tx,inspectOnly=false){
  if(!inspectOnly)need(typeof readVerifiedDeployment==="function","CUTOVER_DEPLOYMENT_UNVERIFIED");
  const before=inspectOnly?null:await readVerifiedDeployment();
  // Scope-completeness flags are derived below, never accepted from the caller.
  const proofKeys=["projectId","databaseId","mainSha","runtimeVersion","correctionRoutesDisabled"];
  const metadata=Object.fromEntries(proofKeys.map(k=>[k,before?.[k]]));
  if(!inspectOnly)need(metadata.projectId==="brewmap-next"&&metadata.databaseId==="(default)"&&
   metadata.correctionRoutesDisabled===true,"CUTOVER_DEPLOYMENT_UNVERIFIED");
  const scope=requireAccountRecordScope(await resolveAccountRecordScope({tx,authUid:uid}),uid);
  const owner=scope.ownerUserId;
  const provenancePath=cutovers+"/"+cutoverProvenanceId(owner);
  if(!inspectOnly){
  need(await tx.getDocument({documentPath:provenancePath})===null,"CUTOVER_ALREADY_INITIALIZED");
  // Detect orphaned history/heads of this account even if its purchase was
  // deleted or no longer matches the supported form. Do not reset them.
  await query(tx,"audit_events",[eq("owner_user_id",owner),eq("action",correctionAction)],0,"CUTOVER_EXISTING_HISTORY");
  await query(tx,heads,[eq("ownerUserId",owner)],0,"CUTOVER_EXISTING_HEAD");
  }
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
    if(!inspectOnly){
     await query(tx,"audit_events",[eq("entity_id",purchaseId),eq("action",correctionAction)],0,"CUTOVER_EXISTING_HISTORY");
     need(await tx.getDocument({documentPath:heads+"/"+correctionAnchorId(owner,purchaseId)})===null,"CUTOVER_EXISTING_HEAD");
    }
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
    const verified=original(ctx);purchaseForm(verified.input);
    records.push({ctx,snapshot:{complete:true,rows:[]},anchor:null});
   }
  }
  if(inspectOnly)return {formSupportedCount:records.length,otherCount:unsupportedIds.length,purchaseCount:seen.size};
  const after=await readVerifiedDeployment();
  need(same(metadata,Object.fromEntries(proofKeys.map(k=>[k,after?.[k]]))),"CUTOVER_DEPLOYMENT_CHANGED");
  return {ownerUserId:owner,records,unsupportedIds,verifiedReadProof:{
   ...metadata,purchaseScopeComplete:true,historyScopeComplete:true,sameReadSnapshot:true
  },provenancePath};
 }

 const within=async work=>(await client.runTransaction(work)).result;
 return Object.freeze({
 // Operational census has no authority to attest deployment or correction history.
 inspectExistingPurchases:()=>within(async tx=>{
   const readOnly=Object.freeze({getDocument:args=>tx.getDocument(args),runQuery:args=>tx.runQuery(args),stageWrite:()=>{throw Error("CUTOVER_PREFLIGHT_READ_ONLY");}});
   const counts=await collect(readOnly,true);
   return Object.freeze({status:"OWNER_PURCHASE_SCOPE_READ",...counts,scope:"EXISTING_PURCHASES_ONLY",deploymentVerification:"EXTERNAL_REQUIRED",historicalAbsence:"NOT_ESTABLISHED",initializationEligible:false,writeCount:0});
 }),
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
  })
 });
}
