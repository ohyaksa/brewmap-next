import {purchaseForm,purchaseRecords,purchaseFormView,recipeForm,recipeRecords,recipeFormView} from "./owner-library-form-mapping.mjs";
import {productRegistrationForm,productRegistrationRecords,firstProfileId,selectedPurchaseForm,selectedPurchaseRecord,selectedPurchaseFormView,selectedPurchaseFormat,profileAppendForm,appendProfileRecord,newSelectedRoast,assertSelectedRoast,productProfileDetailsView} from "./owner-library-product-mapping.mjs";
// Production library adapter. The trusted Firebase UID and existing Actor
// resolver remains mandatory for legacy private records. Catalog reads require
// only verified active account ownership. No owner input from the browser.
import {createCloudflareFirebaseAuth} from "../../timer-authority/src/cloudflare-worker-auth.mjs";
import {createFirestoreRestTransactionClient} from "./firestore-rest-transaction-client.mjs";
import {createUserAccountActorBindingAdapter} from "./user-account-actor-binding.mjs";
import {runtimeOwnerVerification} from "./runtime-owner-verification.mjs";
import {requireAccountRecordScope} from "./account-record-scope.mjs";
import {validateNewRecordRc3} from "./bm-sdb-rc3-business-validator.mjs";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {createHash} from "node:crypto";
const PROJECT="brewmap-next",ROOT="projects/"+PROJECT+"/databases/(default)/documents/",ORIGIN="https://ohyaksa.github.io";
const FLAGS=["BM_LIBRARY_ENABLED","BM_LIBRARY_ROOT_MAPPING_REVIEWED","BM_LIBRARY_IAM_REVIEWED","BM_LIBRARY_RECOVERY_REVIEWED"];
const kinds={inventoryPurchases:["purchase_records","purchase_record_id","PurchaseRecord","purchaser_actor_id"],inventoryUsage:["brew_sessions","brew_session_id","BrewSession","owner_actor_id"],roasts:["roast_batches","roast_batch_id","RoastBatch","owner_actor_id"],catalogBeans:["bean_masters","bean_id","BeanMaster","owner_actor_id"],catalogProducts:["vendor_products","vendor_product_id","VendorProduct","owner_actor_id"],products:["vendor_products","vendor_product_id","VendorProduct","owner_actor_id"],vendors:["vendors","vendor_id","Vendor","owner_actor_id"],beans:["bean_masters","bean_id","BeanMaster","owner_actor_id"],purchases:["purchase_records","purchase_record_id","PurchaseRecord","purchaser_actor_id"],recipes:["recipes","recipe_id","Recipe","owner_actor_id"],lots:["coffee_lots","coffee_lot_id","CoffeeLot","owner_actor_id"],results:["brew_sessions","brew_session_id","BrewSession","owner_actor_id"]};
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const need=(x,c="LIBRARY_INVALID")=>{if(!x)throw Error(c);};
const hash=x=>createHash("sha256").update(canonicalJson(x),"utf8").digest("hex");
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const json=(status,body,cors={})=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer",...cors}});
function encode(v){
 if(v===null)return {nullValue:null};
 if(typeof v==="string")return {stringValue:v};
 if(typeof v==="boolean")return {booleanValue:v};
 if(typeof v==="number"&&Number.isFinite(v))return Number.isSafeInteger(v)?{integerValue:String(v)}:{doubleValue:v};
 if(Array.isArray(v))return {arrayValue:{values:v.map(encode)}};
 if(v&&typeof v==="object"&&!Array.isArray(v))return {mapValue:{fields:fields(v,encode)}};
 throw Error("LIBRARY_VALUE_INVALID");
}
function fields(f,fn){need(f&&typeof f==="object"&&!Array.isArray(f));return Object.fromEntries(Object.entries(f).map(([k,v])=>[k,fn(v)]));}
function decode(v){
 need(v&&typeof v==="object"&&Object.keys(v).length===1);
 if(typeof v.stringValue==="string")return v.stringValue;
 if(typeof v.timestampValue==="string"&&Number.isFinite(Date.parse(v.timestampValue)))return v.timestampValue;
 if(typeof v.booleanValue==="boolean")return v.booleanValue;
 if(Object.hasOwn(v,"nullValue")&&(v.nullValue===null||v.nullValue==="NULL_VALUE"))return null;
 if(typeof v.integerValue==="string"&&/^-?\d+$/.test(v.integerValue)&&Number.isSafeInteger(Number(v.integerValue)))return Number(v.integerValue);
 if(typeof v.doubleValue==="number"&&Number.isFinite(v.doubleValue))return v.doubleValue;
 if(v.arrayValue&&Array.isArray(v.arrayValue.values??[]))return (v.arrayValue.values??[]).map(decode);
 if(v.mapValue)return fields(v.mapValue.fields??{},decode);
 throw Error("LIBRARY_VALUE_INVALID");
}
function document(d,col,key,keyField,definition,validate){
 need(id(key)&&d?.name===ROOT+col+"/"+key);
 const r=fields(d.fields,decode);need(r[keyField]===key&&validate(definition,r)===true);return r;
}
const proofOwner=(proof,uid)=>{
 need(proof?.authUid===uid&&proof.lifecycleStatus==="ACTIVE"&&proof.identityMappingVerified===true&&proof.actorOwnershipVerified===true&&proof.actorStatusVerified===true&&proof.oneToOneVerified===true&&id(proof.ownerActorId),"LIBRARY_OWNER_UNVERIFIED");return proof.ownerActorId;
};
const scalar=x=>typeof x==="string"?x.slice(0,500):typeof x==="number"&&Number.isFinite(x)?x:null;
const fv=v=>({source:{value:v,status:"user_entered",unit:null,raw_text:v,evidence_refs:[]},effective:{value:v,status:"user_override",unit:null,policy_id:null}});
const observed=v=>({value:scalar(v?.effective?.value),status:v?.effective?.status??null,unit:v?.effective?.unit??null});
const measured=v=>({value:typeof v?.value==="number"&&Number.isFinite(v.value)?v.value:null,status:v?.status??null,unit:v?.unit??null});
const scoped=(v,actor)=>v&&((v.access_scope==="catalog"&&v.owner_actor_id===null)||(v.access_scope==="private"&&v.owner_actor_id===actor));
const recordKeys=["name","country","region","farm","producer","varieties","process","altitude"];
const optionalBeanKeys=["subregion","cooperative","mill","species"];
const reportedFact=v=>typeof v==="string"&&!["","unknown","미확인","미상","not stated","n/a","-"].includes(v.trim().toLowerCase());
const completeReportedBean=i=>["country","region","varieties","process"].every(k=>reportedFact(i[k]))&&(reportedFact(i.farm)||reportedFact(i.producer));
export function mapPrivateBean({owner,operationId,input,createdAt,ownerField="owner_actor_id"}){
 need(["owner_actor_id","owner_user_id"].includes(ownerField));
 need(id(owner)&&id(operationId)&&input&&typeof input==="object"&&!Array.isArray(input)&&recordKeys.every(k=>Object.hasOwn(input,k))&&Object.keys(input).every(k=>[...recordKeys,...optionalBeanKeys].includes(k)&&typeof input[k]==="string"&&input[k].length<=200)&&input.name.trim().length>0&&typeof createdAt==="string"&&Number.isFinite(Date.parse(createdAt)));
 const raw=input;
 // Preserve free-text altitude as a reported raw string, not an inferred number.
 const origin=Object.fromEntries([["country","country"],["region","region"],["farm","farm"],["producer","producer"],["altitude","altitude_m"],["subregion","subregion"],["cooperative","cooperative"],["mill","mill"]].filter(([k])=>raw[k]?.trim()).map(([k,d])=>[d,fv(raw[k])]));
 return {bean_id:"BM-BEAN-"+hash([owner,operationId]),canonical_name:raw.name.trim(),origin,...(raw.species?.trim()?{species:fv(raw.species)}:{}),variety:raw.varieties.trim()?[fv(raw.varieties)]:[],process:raw.process.trim()?[fv(raw.process)]:[],verification_status:"user_reported_unverified",source_evidence_refs:[],created_at:createdAt,status:"active",access_scope:"private",[ownerField]:owner};
}
export function lotRegistrationForm(input){
 const keys=["beanId","code","harvestYear","harvestPeriod","producerLotRef","processingLotRef","process"];
 need(exact(input,keys)&&id(input.beanId));
 for(const k of keys.filter(k=>k!=="beanId"))need(typeof input[k]==="string"&&input[k]===input[k].trim()&&input[k].length<=200);
 need([input.code,input.producerLotRef,input.processingLotRef].some(reportedFact));
 need([input.code,input.producerLotRef,input.processingLotRef].every(v=>!v||reportedFact(v)));
 need(!input.harvestYear||/^\d{4}$/.test(input.harvestYear)&&Number(input.harvestYear)>=1900&&Number(input.harvestYear)<=2100);
 return input;
}
export function mapPrivateLot({owner,operationId,input,createdAt,accountOwned=false}){
 const i=lotRegistrationForm(input);need(id(owner)&&id(operationId));
 const reportedYear=v=>({source:{value:Number(v),status:"user_entered",unit:null,raw_text:v,evidence_refs:[]},effective:{value:Number(v),status:"user_override",unit:null,policy_id:null}});
 return {coffee_lot_id:"BM-LOT-"+hash([owner,operationId]),bean_id:i.beanId,lot_code:i.code||null,producer_lot_ref:i.producerLotRef||null,processing_lot_ref:i.processingLotRef||null,...(i.harvestYear?{harvest_year:reportedYear(i.harvestYear)}:{}),...(i.harvestPeriod?{harvest_period:fv(i.harvestPeriod)}:{}),...(i.process?{process:fv(i.process)}:{}),lot_status:"user_reported_review",source_evidence_refs:[],created_at:createdAt,access_scope:"private",[accountOwned?"owner_user_id":"owner_actor_id"]:owner};
}
export function createOwnerLibrary({client,uid,resolveOwner,resolveAccountOwner,resolveLegacyRecordOwner,resolveAccountRecordScope,validateDefinition,now=()=>Date.now(),accountNativeLibrary=false}){
 need(typeof client?.runTransaction==="function"&&typeof resolveOwner==="function"&&typeof validateDefinition==="function");
 async function get(tx,col,key,keyField,def){need(id(key));const d=await tx.getDocument({documentPath:col+"/"+key});return d===null?null:document(d,col,key,keyField,def,validateDefinition);}
 async function owner(tx){return proofOwner(await resolveOwner({tx,authUid:uid,requirePersonActor:true}),uid);}
 async function existingRecordOwner(tx){
  need(typeof resolveLegacyRecordOwner==="function","LIBRARY_LEGACY_REFERENCE_UNVERIFIED");
  const p=await resolveLegacyRecordOwner({tx,authUid:uid});
  need(p?.authUid===uid&&p.lifecycleStatus==="ACTIVE"&&p.identityMappingVerified===true&&id(p.ownerUserId)&&p.legacyRecordReferenceVerified===true&&id(p.legacyRecordOwnerId),"LIBRARY_LEGACY_REFERENCE_UNVERIFIED");
  return p.legacyRecordOwnerId;
 }
 async function assertCatalogAccount(tx){
  need(typeof resolveAccountOwner==="function","LIBRARY_ACCOUNT_UNVERIFIED");
  const p=await resolveAccountOwner({tx,authUid:uid});
  need(p?.authUid===uid&&p.lifecycleStatus==="ACTIVE"&&p.identityMappingVerified===true&&/^usr[12]_[A-Za-z0-9_-]{43}$/.test(p.ownerUserId),"LIBRARY_ACCOUNT_UNVERIFIED");
  return p.ownerUserId;
 }
 async function catalogProfile(tx,product){
  const docs=await tx.runQuery({collectionId:"vendor_product_profile_versions",structuredQuery:{from:[{collectionId:"vendor_product_profile_versions"}],where:{compositeFilter:{op:"AND",filters:[{fieldFilter:{field:{fieldPath:"vendor_product_id"},op:"EQUAL",value:{stringValue:product.vendor_product_id}}},{fieldFilter:{field:{fieldPath:"access_scope"},op:"EQUAL",value:{stringValue:"catalog"}}}]}},limit:101}});
  need(Array.isArray(docs)&&docs.length<=100);
  const profiles=docs.map(d=>document(d,"vendor_product_profile_versions",d.name?.split("/").at(-1),"vendor_product_profile_version_id","VendorProductProfileVersion",validateDefinition));
  need(profiles.every(p=>p.access_scope==="catalog"&&p.owner_actor_id===null&&p.vendor_product_id===product.vendor_product_id));
  const published=profiles.filter(p=>p.profile_status==="published").sort((a,b)=>b.version-a.version);
  need(new Set(published.map(p=>p.version)).size===published.length);
  return published[0]??null;
 }
 async function privateProfile(tx,product,actor,accountScope=null){
  if(accountScope){const profiles=(await ownerRows(tx,"vendor_product_profile_versions","vendor_product_profile_version_id","VendorProductProfileVersion",actor,[["vendor_product_id",product.vendor_product_id]],accountScope)).sort((a,b)=>a.version-b.version);need(profiles.length<=100&&profiles.every((p,i)=>p.version===i+1));return profiles.at(-1)??null;}
  const docs=await tx.runQuery({collectionId:"vendor_product_profile_versions",structuredQuery:{from:[{collectionId:"vendor_product_profile_versions"}],where:{compositeFilter:{op:"AND",filters:[{fieldFilter:{field:{fieldPath:"vendor_product_id"},op:"EQUAL",value:{stringValue:product.vendor_product_id}}},{fieldFilter:{field:{fieldPath:"owner_actor_id"},op:"EQUAL",value:{stringValue:actor}}}]}},limit:101}});
  need(Array.isArray(docs)&&docs.length<=100);
  const profiles=docs.map(d=>document(d,"vendor_product_profile_versions",d.name?.split("/").at(-1),"vendor_product_profile_version_id","VendorProductProfileVersion",validateDefinition)).sort((a,b)=>a.version-b.version);
  need(profiles.every((p,i)=>p.access_scope==="private"&&p.owner_actor_id===actor&&p.vendor_product_id===product.vendor_product_id&&p.version===i+1));
  return profiles.at(-1)??null;
 }
 async function ownerRows(tx,col,keyField,def,actor,filters,accountScope=null){
  if(accountScope){const rows=[];for(const [field,value] of [["owner_user_id",accountScope.account],["owner_actor_id",accountScope.legacy]]){if(value===null)continue;const entries=[[field,value],...filters];const docs=await tx.runQuery({collectionId:col,structuredQuery:{from:[{collectionId:col}],where:{compositeFilter:{op:"AND",filters:entries.map(([k,v])=>({fieldFilter:{field:{fieldPath:k},op:"EQUAL",value:{stringValue:v}}}))}},limit:101}});need(Array.isArray(docs)&&docs.length<=100);for(const d of docs){const r=document(d,col,d.name?.split("/").at(-1),keyField,def,validateDefinition);assertAccountRecordScope(r,field,value);need(filters.every(([k,v])=>r[k]===v));rows.push(r);}}need(rows.length<=100&&new Set(rows.map(r=>r[keyField])).size===rows.length);return rows;}
  const entries=[["owner_actor_id",actor],...filters];
  const docs=await tx.runQuery({collectionId:col,structuredQuery:{from:[{collectionId:col}],where:{compositeFilter:{op:"AND",filters:entries.map(([k,v])=>({fieldFilter:{field:{fieldPath:k},op:"EQUAL",value:{stringValue:v}}}))}},limit:101}});
  need(Array.isArray(docs)&&docs.length<=100);
  return docs.map(d=>document(d,col,d.name?.split("/").at(-1),keyField,def,validateDefinition)).map(r=>{need(r.access_scope==="private"&&r.owner_actor_id===actor&&filters.every(([k,v])=>r[k]===v));return r;});
 }
 // Native library storage uses only the existing member owner ID. Legacy records
 // retain their original ID/hash and are read via the verified existing reference.
 // The candidate is deliberately not enabled on the runtime route until the
 // remaining purchase/recipe/session consumers accept the new data contract.
 async function accountScope(tx){
  if(typeof resolveAccountRecordScope==="function"){const p=requireAccountRecordScope(await resolveAccountRecordScope({tx,authUid:uid}),uid);return {account:p.ownerUserId,legacy:p.legacyRecordOwnerId};}
  const account=await assertCatalogAccount(tx);
  let legacy=null;
  need(typeof resolveLegacyRecordOwner==="function","LIBRARY_LEGACY_REFERENCE_UNVERIFIED");
  try{
   const p=await resolveLegacyRecordOwner({tx,authUid:uid});
   need(p?.authUid===uid&&p.lifecycleStatus==="ACTIVE"&&p.identityMappingVerified===true&&p.ownerUserId===account&&p.legacyRecordReferenceVerified===true&&id(p.legacyRecordOwnerId),"LIBRARY_LEGACY_REFERENCE_UNVERIFIED");
   legacy=p.legacyRecordOwnerId;
  }catch(e){if(e?.message!=="LEGACY_RECORD_REFERENCE_UNAVAILABLE")throw e;}
  return {account,legacy};
 }
 const beanView=r=>({id:r.bean_id,label:r.canonical_name,country:observed(r.origin?.country),region:observed(r.origin?.region),farm:observed(r.origin?.farm),producer:observed(r.origin?.producer),subregion:observed(r.origin?.subregion),cooperative:observed(r.origin?.cooperative),mill:observed(r.origin?.mill),species:observed(r.species),altitude:observed(r.origin?.altitude_m),varieties:(r.variety??[]).map(observed),process:(r.process??[]).map(observed)});
 function assertAccountRecordScope(r,field,value,legacyField="owner_actor_id",requirePrivate=true){
  const other=field==="owner_user_id"?legacyField:"owner_user_id";
  need(r&&(!requirePrivate||r.access_scope==="private")&&r[field]===value&&!Object.hasOwn(r,other),"LIBRARY_OWNER_MISMATCH");
  return r;
 }
 function accountRecordScoped(r,scope,legacyField="owner_actor_id",requirePrivate=true){
  return !!r&&(!requirePrivate||r.access_scope==="private")&&(
   r.owner_user_id===scope.account&&!Object.hasOwn(r,legacyField)||
   scope.legacy!==null&&r[legacyField]===scope.legacy&&!Object.hasOwn(r,"owner_user_id"));
 }
 const accountReferenceScoped=(r,scope)=>!!r&&(r.access_scope==="catalog"&&r.owner_actor_id===null&&!Object.hasOwn(r,"owner_user_id")||accountRecordScoped(r,scope));
 async function accountRows(tx,scope,kind,{cursor=null,name=null,limit=21}={}){
  const [col,keyField,def,legacyField]=kinds[kind],out=[];
  for(const [field,value] of [["owner_user_id",scope.account],[legacyField,scope.legacy]]){
   if(value===null)continue;
   const filters=[[field,value],...(name===null?[]:[["canonical_name",name]])].map(([fieldPath,stringValue])=>({fieldFilter:{field:{fieldPath},op:"EQUAL",value:{stringValue}}}));
   const docs=await tx.runQuery({collectionId:col,structuredQuery:{from:[{collectionId:col}],where:filters.length===1?filters[0]:{compositeFilter:{op:"AND",filters}},orderBy:[{field:{fieldPath:"__name__"},direction:"ASCENDING"}],limit,...(cursor?{startAt:{values:[{referenceValue:ROOT+col+"/"+cursor}],before:false}}:{})}});
   need(Array.isArray(docs)&&docs.length<=limit&&(name===null||docs.length<limit));
   for(const d of docs){const r=assertAccountRecordScope(document(d,col,d.name?.split("/").at(-1),keyField,def,validateDefinition),field,value,legacyField,!["purchase_records","brew_sessions"].includes(col));need((cursor===null||r[keyField]>cursor)&&(name===null||r.canonical_name===name));out.push(r);}
  }
  need(new Set(out.map(r=>r[keyField])).size===out.length,"LIBRARY_CONFLICT");
  return out.sort((a,b)=>a[keyField]<b[keyField]?-1:a[keyField]>b[keyField]?1:0);
 }
 const beanRows=(tx,scope,options)=>accountRows(tx,scope,"beans",options);
 async function listAccountBeans(cursor){
  return (await client.runTransaction(async tx=>{
   const scope=await accountScope(tx),rows=await beanRows(tx,scope,{cursor});
   return {records:rows.slice(0,20).map(beanView),nextCursor:rows.length>20?rows[19].bean_id:null};
  })).result;
 }
 async function createAccountBean({operationId,input}){
  need(id(operationId));
  return (await client.runTransaction(async tx=>{
   const scope=await accountScope(tx),createdAt=new Date(now()).toISOString();
   const candidate=mapPrivateBean({owner:scope.account,ownerField:"owner_user_id",operationId,input,createdAt});
   const legacy=scope.legacy===null?null:mapPrivateBean({owner:scope.legacy,operationId,input,createdAt});
   const old=await get(tx,"bean_masters",candidate.bean_id,"bean_id","BeanMaster");
   const prior=legacy&&legacy.bean_id!==candidate.bean_id?await get(tx,"bean_masters",legacy.bean_id,"bean_id","BeanMaster"):null;
   need(!(old&&prior),"LIBRARY_CONFLICT");
   if(old||prior){
    const r=old??prior,expected=old?candidate:legacy;
    assertAccountRecordScope(r,old?"owner_user_id":"owner_actor_id",old?scope.account:scope.legacy);
    need(canonicalJson(r)===canonicalJson({...expected,created_at:r.created_at}),"LIBRARY_CONFLICT");
    return {id:r.bean_id,replayed:true};
   }
   need(validateDefinition("BeanMaster",candidate)&&validateNewRecordRc3("bean_masters",candidate,{ownerUserId:scope.account}).length===0);
   if(completeReportedBean(input)){
    const rows=await beanRows(tx,scope,{name:candidate.canonical_name,limit:101});
    const match=rows.find(r=>{const expected=Object.hasOwn(r,"owner_user_id")?candidate:legacy;return expected&&canonicalJson(r)===canonicalJson({...expected,bean_id:r.bean_id,created_at:r.created_at});});
    if(match)return {id:match.bean_id,replayed:false,duplicateCandidate:true};
   }
   tx.stageWrite({update:{name:ROOT+"bean_masters/"+candidate.bean_id,fields:fields(candidate,encode)},currentDocument:{exists:false}});
   return {id:candidate.bean_id,replayed:false};
  })).result;
 }
 async function list(kind,cursor=null){
  need(Object.hasOwn(kinds,kind)&&(cursor===null||id(cursor)));if(accountNativeLibrary&&kind==="beans")return listAccountBeans(cursor);const [col,keyField,def,ownerField]=kinds[kind];
  return (await client.runTransaction(async tx=>{
   const catalog=kind==="catalogBeans"||kind==="catalogProducts";
   // Catalog documents have no private owner. Never request Actor proof here.
   const native=accountNativeLibrary&&!catalog;
   const scope=native?await accountScope(tx):null;
   const actor=catalog||native?null:await existingRecordOwner(tx);
   if(catalog)await assertCatalogAccount(tx);
   const docs=native?await accountRows(tx,scope,kind,{cursor}):await tx.runQuery({collectionId:col,structuredQuery:{from:[{collectionId:col}],where:{fieldFilter:{field:{fieldPath:catalog?"access_scope":ownerField},op:"EQUAL",value:{stringValue:catalog?"catalog":actor}}},orderBy:[{field:{fieldPath:"__name__"},direction:"ASCENDING"}],limit:21,...(cursor?{startAt:{values:[{referenceValue:ROOT+col+"/"+cursor}],before:false}}:{})}});
   need(Array.isArray(docs)&&docs.length<=(native?42:21));
   const records=[];let last=null;
   for(const d of docs.slice(0,20)){
    const key=native?d[keyField]:d.name?.split("/").at(-1);const r=native?d:document(d,col,key,keyField,def,validateDefinition);
    need(native?accountRecordScoped(r,scope,ownerField,!["purchase_records","brew_sessions"].includes(col)):catalog?r.access_scope==="catalog"&&r.owner_actor_id===null:r[ownerField]===actor,"LIBRARY_OWNER_MISMATCH");last=key;
    if(kind==="beans"||kind==="catalogBeans"){need(r.access_scope===(catalog?"catalog":"private"));records.push({id:key,label:r.canonical_name,country:observed(r.origin?.country),region:observed(r.origin?.region),farm:observed(r.origin?.farm),producer:observed(r.origin?.producer),subregion:observed(r.origin?.subregion),cooperative:observed(r.origin?.cooperative),mill:observed(r.origin?.mill),species:observed(r.species),altitude:observed(r.origin?.altitude_m),varieties:(r.variety??[]).map(observed),process:(r.process??[]).map(observed)});}
    else if(kind==="vendors"){need(r.access_scope==="private");records.push({id:key,label:r.vendor_name});}
    else if(kind==="products"||kind==="catalogProducts"){
     need(r.access_scope===(catalog?"catalog":"private"));const vendor=await get(tx,"vendors",r.vendor_id,"vendor_id","Vendor");need(catalog?vendor?.access_scope==="catalog"&&vendor.owner_actor_id===null:native?accountReferenceScoped(vendor,scope):scoped(vendor,actor));
     if(catalog&&r.bean_id){const b=await get(tx,"bean_masters",r.bean_id,"bean_id","BeanMaster");need(b?.access_scope==="catalog"&&b.owner_actor_id===null);}
     const profile=catalog?await catalogProfile(tx,r):await privateProfile(tx,r,actor,scope);
     need(!profile||profile.vendor_product_id===key&&(catalog?profile.access_scope==="catalog"&&profile.owner_actor_id===null&&profile.profile_status==="published":(native?accountRecordScoped(profile,scope):scoped(profile,actor))&&profile.profile_status!=="withdrawn"));
     const evidenceRefs=profile?.source_evidence_refs??[],evidence=[];
     // Private user-supplied evidence only; never expose an unrelated owner or unscoped legacy source.
     if(!catalog)for(const eid of evidenceRefs.slice(0,3)){
      if(!id(eid))continue;
      try{const ev=await get(tx,"source_evidence",eid,"evidence_id","SourceEvidence");if((native?accountRecordScoped(ev,scope):ev?.access_scope==="private"&&ev.owner_actor_id===actor)&&ev.evidence_scope==="vendor_product_profile")evidence.push({id:eid,url:typeof ev.url==="string"?ev.url.slice(0,2048):"",excerpt:typeof ev.captured_text==="string"?ev.captured_text.slice(0,2000):"",verificationStatus:ev.verification_status});}catch{/* inaccessible or invalid evidence is not displayed */}
     }
     records.push({id:key,label:r.product_name,profileStatus:profile?.profile_status??null,profileDetails:productProfileDetailsView(profile),evidence,evidenceCount:evidenceRefs.length,accessScope:r.access_scope,beanId:r.bean_id??null,lotId:r.coffee_lot_id??null,vendorId:r.vendor_id,vendorName:vendor.vendor_name,profileVersionId:profile?.vendor_product_profile_version_id??null,profileVersionNo:profile?.version??null,sku:r.seller_sku??null,packageWeightG:observed(r.package_weight_g).value,roastLevel:observed(r.roast_level).value,originGrade:observed(profile?.origin_grade_label).value,cuppingNotes:typeof profile?.cupping_notes?.effective?.value==="string"?profile.cupping_notes.effective.value:null});
    }
    else if(kind==="lots"){need(r.access_scope==="private"&&id(r.bean_id));records.push({id:key,label:r.lot_code??"LOT",beanId:r.bean_id,code:r.lot_code??r.producer_lot_ref??r.processing_lot_ref??"",harvestYear:observed(r.harvest_year),harvestPeriod:observed(r.harvest_period),process:observed(r.process)});}
    else if(kind==="inventoryPurchases"){
     const weight=r.purchased_weight_g?.effective;
     records.push({id:key,beanId:r.bean_id??null,status:r.purchase_status,weightG:r.purchase_status==="user_recorded_review"&&weight?.unit==="g"&&typeof weight.value==="number"&&Number.isFinite(weight.value)&&weight.value>0?weight.value:null});
    }
    else if(kind==="inventoryUsage"){
     // Never use planned or predicted dose for stock consumption.
     if(r.session_status!=="committed")continue;
     const namespace=native?(r.owner_user_id??r.owner_actor_id):actor;
     const measurementId="BM-MEAS-"+hash({owner:namespace,sessionId:key});
     const m=await get(tx,"extraction_measurements",measurementId,"measurement_id","ExtractionMeasurement");
     need(!m||m.brew_session_id===key&&(!native||Object.hasOwn(m,"owner_user_id")?(!native||m.owner_user_id===scope.account):!Object.hasOwn(r,"owner_user_id"))&&(!native||!Object.hasOwn(m,"owner_actor_id")));
     const dose=m?.measurements?.dose;
     const measuredDose=dose?.status==="measured"&&dose.unit==="g"&&dose.basis==="actual_dry_dose"&&typeof dose.value==="number"&&Number.isFinite(dose.value)&&dose.value>0?dose.value:null;
     const purchase=r.brew_type==="single"&&r.purchase_record_id?await get(tx,"purchase_records",r.purchase_record_id,"purchase_record_id","PurchaseRecord"):null;
     const linked=!!(purchase&&(native?accountRecordScoped(purchase,scope,"purchaser_actor_id",false):purchase.purchaser_actor_id===actor)&&id(r.bean_id)&&purchase.bean_id===r.bean_id);
     records.push({id:key,beanId:r.brew_type==="single"&&id(r.bean_id)?r.bean_id:null,purchaseId:linked?purchase.purchase_record_id:null,doseG:linked?measuredDose:null});
    }
    else if(kind==="roasts"){
     need(r.access_scope==="private"&&id(r.bean_id)&&id(r.vendor_product_id));
     const product=await get(tx,"vendor_products",r.vendor_product_id,"vendor_product_id","VendorProduct");need((native?accountReferenceScoped(product,scope):scoped(product,actor))&&product.bean_id===r.bean_id);
     const bean=await get(tx,"bean_masters",r.bean_id,"bean_id","BeanMaster");need(native?accountReferenceScoped(bean,scope):scoped(bean,actor));
     const lot=r.coffee_lot_id?await get(tx,"coffee_lots",r.coffee_lot_id,"coffee_lot_id","CoffeeLot"):null;need(!r.coffee_lot_id||(native?accountReferenceScoped(lot,scope):scoped(lot,actor))&&lot.bean_id===r.bean_id);
     records.push({id:key,beanId:r.bean_id,productId:r.vendor_product_id,lotId:r.coffee_lot_id??null,roasterName:r.roaster_name,roastDate:r.roast_date,roastLevel:observed(r.roast_level).value,batchCode:r.roast_batch_code??""});
    }
    else if(kind==="purchases"){
     // Do not return seller/product records across a private owner boundary.
     const vendor=await get(tx,"vendors",r.vendor_id,"vendor_id","Vendor");
     const product=r.vendor_product_id?await get(tx,"vendor_products",r.vendor_product_id,"vendor_product_id","VendorProduct"):null;
     const visible=x=>native?accountReferenceScoped(x,scope):scoped(x,actor);
     need(visible(vendor)&&(!r.vendor_product_id||visible(product)&&product.vendor_id===r.vendor_id&&product.bean_id===(r.bean_id??null)));
     const roast=r.user_reported_form?.format===selectedPurchaseFormat&&r.roast_batch_id?await get(tx,"roast_batches",r.roast_batch_id,"roast_batch_id","RoastBatch"):null;
     if(native&&roast)need(accountReferenceScoped(roast,scope));
     records.push({id:key,label:product?.product_name??vendor.vendor_name,beanId:r.bean_id??null,lotId:r.coffee_lot_id??null,date:r.purchase_date??null,seller:vendor.vendor_name,weight:observed(r.purchased_weight_g),price:observed(r.purchase_price),quantity:observed(r.quantity),form:r.user_reported_form?.format===selectedPurchaseFormat?selectedPurchaseFormView(r,vendor,product,roast,{legacyRecordOwnerId:scope?.legacy??null}):purchaseFormView(r,vendor,product)});
    }else if(kind==="recipes"){
     need(r.access_scope==="private");
     const v=await get(tx,"recipe_versions",r.current_version_id,"recipe_version_id","RecipeVersion");
     need(v&&v.recipe_id===key&&v.is_immutable===true);
     let form=null;
     if(v.data_provenance?.format==="BM-SLICE1-RECIPE-FORM-1"){
      const docs=await tx.runQuery({collectionId:"recipe_versions",structuredQuery:{from:[{collectionId:"recipe_versions"}],where:{fieldFilter:{field:{fieldPath:"recipe_id"},op:"EQUAL",value:{stringValue:key}}},limit:101}});
      need(Array.isArray(docs)&&docs.length>0&&docs.length<=100);
      const versions=docs.map(d=>recipeFormView(r,document(d,"recipe_versions",d.name?.split("/").at(-1),"recipe_version_id","RecipeVersion",validateDefinition))).sort((a,b)=>(a?.versionNo??0)-(b?.versionNo??0));
      need(versions.every((x,i)=>x&&x.versionNo===i+1)&&versions.at(-1)?.id===r.current_version_id);
      form={id:key,name:r.recipe_name,versions};
     }
     records.push({id:key,label:r.recipe_name,device:r.device_id,version:v.version,status:v.readiness_status??v.version_status,form,parameters:Object.fromEntries(["dose","water_total","bypass_water","water_temperature","target_total_time","grind","brew_ratio"].map(k=>[k,observed(v.parameters[k])]))});
    }else{
     if(r.session_status!=="committed")continue;
     const namespace=native?(r.owner_user_id??r.owner_actor_id):actor;
     const measurementId="BM-MEAS-"+hash({owner:namespace,sessionId:key}),evaluationId="BM-EVAL-"+hash({owner:namespace,sessionId:key});
     const m=await get(tx,"extraction_measurements",measurementId,"measurement_id","ExtractionMeasurement");
     if(!m)continue;
     need(m.brew_session_id===key&&(!native||!Object.hasOwn(m,"owner_actor_id")&&(Object.hasOwn(m,"owner_user_id")?m.owner_user_id===scope.account:!Object.hasOwn(r,"owner_user_id"))));
     const evalRef=m.measurement_protocol?.evaluation_id;
     need(evalRef===null||evalRef===undefined||evalRef===evaluationId);
     const e=evalRef?await get(tx,"tasting_evaluations",evaluationId,"evaluation_id","TastingEvaluation"):null;
     need(!evalRef||e&&e.brew_session_id===key&&(native?(Object.hasOwn(m,"owner_user_id")?e.owner_user_id===scope.account&&!Object.hasOwn(e,"evaluator_id"):!Object.hasOwn(e,"owner_user_id")&&e.evaluator_id===namespace):e.evaluator_id===actor));
     records.push({id:key,label:r.bean_id??(r.brew_type==="blend"?"블렌딩":"원두 미확인"),device:r.device_id,date:m.created_at,metrics:Object.fromEntries(["dose","water_total","bypass_water","beverage_mass","tds","ey"].map(k=>[k,measured(m.measurements[k])])),scores:Object.fromEntries(["acidity","sweetness","bitterness","body","balance","overall_rating"].map(k=>[k,scalar(e?.fields?.[k]?.value)])),memo:typeof e?.fields?.memo?.value==="string"&&e.fields.memo.status==="user_entered"?e.fields.memo.value.slice(0,2000):null,...(m.measurement_protocol?.stage_observations?{stageObservations:m.measurement_protocol.stage_observations}:{})});
    }
   }
   return {records,nextCursor:docs.length>20?last:null};
  })).result;
 }
 async function createBean({operationId,input}){
  if(accountNativeLibrary)return createAccountBean({operationId,input});
  need(id(operationId));
  return (await client.runTransaction(async tx=>{
   const actor=await owner(tx),candidate=mapPrivateBean({owner:actor,operationId,input,createdAt:new Date(now()).toISOString()});
   const old=await get(tx,"bean_masters",candidate.bean_id,"bean_id","BeanMaster");
   if(old){
    need(old.owner_actor_id===actor&&old.access_scope==="private"&&canonicalJson(old)===canonicalJson({...candidate,created_at:old.created_at}),"LIBRARY_CONFLICT");
    return {id:old.bean_id,replayed:true};
   }
   need(validateDefinition("BeanMaster",candidate)&&validateNewRecordRc3("bean_masters",candidate,{ownerActorId:actor}).length===0);
   // A completely repeated raw report is a duplicate candidate, not a certified identity.
   // Do not merge, return submitted data as an existing record, or block incomplete reports.
   if(completeReportedBean(input)){
    const rows=await ownerRows(tx,"bean_masters","bean_id","BeanMaster",actor,[["canonical_name",candidate.canonical_name]]);
    const match=rows.find(r=>canonicalJson(r)===canonicalJson({...candidate,bean_id:r.bean_id,created_at:r.created_at}));
    if(match)return {id:match.bean_id,replayed:false,duplicateCandidate:true};
   }
   tx.stageWrite({update:{name:ROOT+"bean_masters/"+candidate.bean_id,fields:fields(candidate,encode)},currentDocument:{exists:false}});
   return {id:candidate.bean_id,replayed:false};
  })).result;
 }
 async function createAccountPurchase({operationId,input}){
  purchaseForm(input);need(id(operationId));
  return (await client.runTransaction(async tx=>{
   const scope=await accountScope(tx),createdAt=new Date(now()).toISOString();
   const bean=await get(tx,"bean_masters",input.beanId,"bean_id","BeanMaster");need(accountReferenceScoped(bean,scope));
   const lot=input.coffeeLotId?await get(tx,"coffee_lots",input.coffeeLotId,"coffee_lot_id","CoffeeLot"):null;
   need(!input.coffeeLotId||accountReferenceScoped(lot,scope)&&lot.bean_id===input.beanId);
   const candidate=purchaseRecords({owner:scope.account,operationId,input,createdAt,accountOwned:true});
   const prior=scope.legacy===null?null:purchaseRecords({owner:scope.legacy,operationId,input,createdAt});
   const entries=r=>[["vendors","Vendor","vendor_id",r.vendor],["vendor_products","VendorProduct","vendor_product_id",r.product],["purchase_records","PurchaseRecord","purchase_record_id",r.purchase]];
   const read=async r=>{const items=entries(r);return Promise.all(items.map(([col,def,k,x])=>get(tx,col,x[k],k,def)));};
   const same=prior&&prior.purchase.purchase_record_id===candidate.purchase.purchase_record_id;
   const current=await read(candidate),old=prior&&!same?await read(prior):[null,null,null];
   need(!current.some(Boolean)||!old.some(Boolean),"LIBRARY_CONFLICT");
   for(const [actual,expected] of [[current,candidate],[old,prior]]){
    if(!actual.some(Boolean))continue;
    need(expected&&actual.every(Boolean),"LIBRARY_CONFLICT");
    const expectedRows=entries(expected);
    need(actual.every((r,i)=>canonicalJson(r)===canonicalJson({...expectedRows[i][3],created_at:r.created_at})),"LIBRARY_CONFLICT");
    const [vendor,product,purchase]=actual;
    need(accountRecordScoped(vendor,scope)&&accountRecordScoped(product,scope)&&accountRecordScoped(purchase,scope,"purchaser_actor_id",false),"LIBRARY_CONFLICT");
    return {id:purchase.purchase_record_id,replayed:true,form:purchaseFormView(purchase,vendor,product)};
   }
   const refs=new Map([["vendors/"+candidate.vendor.vendor_id,candidate.vendor],["vendor_products/"+candidate.product.vendor_product_id,candidate.product],["coffee_lots/"+input.coffeeLotId,lot]]);
   const context={ownerUserId:scope.account,legacyRecordOwnerId:scope.legacy,resolve:(c,i)=>refs.get(c+"/"+i)};
   for(const [col,def,k,r] of entries(candidate))need(validateDefinition(def,r)&&validateNewRecordRc3(col,r,context).length===0);
   for(const [col,def,k,r] of entries(candidate))tx.stageWrite({update:{name:ROOT+col+"/"+r[k],fields:fields(r,encode)},currentDocument:{exists:false}});
   return {id:candidate.purchase.purchase_record_id,replayed:false,form:purchaseFormView(candidate.purchase,candidate.vendor,candidate.product)};
  })).result;
 }
 async function createPurchase({operationId,input}){
  if(accountNativeLibrary)return createAccountPurchase({operationId,input});
  purchaseForm(input);need(id(operationId));
  return (await client.runTransaction(async tx=>{
   const actor=await owner(tx),r=purchaseRecords({owner:actor,operationId,input,createdAt:new Date(now()).toISOString()});
   const bean=await get(tx,"bean_masters",input.beanId,"bean_id","BeanMaster");need(scoped(bean,actor));
   const lot=input.coffeeLotId?await get(tx,"coffee_lots",input.coffeeLotId,"coffee_lot_id","CoffeeLot"):null;need(!input.coffeeLotId||scoped(lot,actor)&&lot.bean_id===input.beanId);
   const old=await get(tx,"purchase_records",r.purchase.purchase_record_id,"purchase_record_id","PurchaseRecord");
   const vendor=await get(tx,"vendors",r.vendor.vendor_id,"vendor_id","Vendor"),product=await get(tx,"vendor_products",r.product.vendor_product_id,"vendor_product_id","VendorProduct");
   if(old){
    need(old.purchaser_actor_id===actor&&scoped(vendor,actor)&&scoped(product,actor)&&product.vendor_id===vendor.vendor_id&&canonicalJson(old)===canonicalJson({...r.purchase,created_at:old.created_at})&&canonicalJson(vendor)===canonicalJson({...r.vendor,created_at:vendor.created_at})&&canonicalJson(product)===canonicalJson({...r.product,created_at:product.created_at}),"LIBRARY_CONFLICT");
    return {id:old.purchase_record_id,replayed:true,form:purchaseFormView(old,vendor,product)};
   }
   need(!vendor&&!product,"LIBRARY_CONFLICT");
   const refs=new Map([["vendors/"+r.vendor.vendor_id,r.vendor],["vendor_products/"+r.product.vendor_product_id,r.product],["coffee_lots/"+input.coffeeLotId,lot]]);
   const batch=[["vendors","Vendor",r.vendor.vendor_id,r.vendor],["vendor_products","VendorProduct",r.product.vendor_product_id,r.product],["purchase_records","PurchaseRecord",r.purchase.purchase_record_id,r.purchase]];
   for(const [col,def,key,v] of batch)need(validateDefinition(def,v)&&validateNewRecordRc3(col,v,{ownerActorId:actor,resolve:(c,i)=>refs.get(c+"/"+i)}).length===0);
   for(const [col,def,key,v] of batch)tx.stageWrite({update:{name:ROOT+col+"/"+key,fields:fields(v,encode)},currentDocument:{exists:false}});
   return {id:r.purchase.purchase_record_id,replayed:false,form:purchaseFormView(r.purchase,r.vendor,r.product)};
  })).result;
 }
 async function createLot({operationId,input}){
  lotRegistrationForm(input);need(id(operationId));
  return (await client.runTransaction(async tx=>{
   const scope=accountNativeLibrary?await accountScope(tx):null,actor=scope?.account??await owner(tx),createdAt=new Date(now()).toISOString();
   const candidate=mapPrivateLot({owner:actor,operationId,input,createdAt,accountOwned:!!scope});
   const visible=r=>scope?accountReferenceScoped(r,scope):scoped(r,actor);
   const bean=await get(tx,"bean_masters",input.beanId,"bean_id","BeanMaster");need(visible(bean));
   const current=await get(tx,"coffee_lots",candidate.coffee_lot_id,"coffee_lot_id","CoffeeLot");
   const prior=scope?.legacy?mapPrivateLot({owner:scope.legacy,operationId,input,createdAt}):null;
   const legacy=prior&&prior.coffee_lot_id!==candidate.coffee_lot_id?await get(tx,"coffee_lots",prior.coffee_lot_id,"coffee_lot_id","CoffeeLot"):null;
   need(!(current&&legacy),"LIBRARY_CONFLICT");
   const old=current??legacy;
   if(old){const expected=current?candidate:prior;need(old.access_scope==="private"&&visible(old)&&canonicalJson(old)===canonicalJson({...expected,created_at:old.created_at}),"LIBRARY_CONFLICT");return {id:old.coffee_lot_id,replayed:true,duplicateCandidate:false};}
   // A real identifier is mandatory; year alone never creates a fictitious lot.
   const identityFields=["lot_code","producer_lot_ref","processing_lot_ref"];
   const key=identityFields.find(k=>candidate[k]);
   const candidates=await ownerRows(tx,"coffee_lots","coffee_lot_id","CoffeeLot",actor,[["bean_id",candidate.bean_id],[key,candidate[key]]],scope);
   const year=r=>r.harvest_year?.effective?.value??null;
   const duplicate=candidates.find(r=>year(r)===year(candidate)&&identityFields.every(k=>(r[k]??null)===(candidate[k]??null)));
   if(duplicate)return {id:duplicate.coffee_lot_id,replayed:false,duplicateCandidate:true};
   need(validateDefinition("CoffeeLot",candidate)&&validateNewRecordRc3("coffee_lots",candidate,scope?{ownerUserId:actor,legacyRecordOwnerId:scope.legacy}:{ownerActorId:actor}).length===0);
   tx.stageWrite({update:{name:ROOT+"coffee_lots/"+candidate.coffee_lot_id,fields:fields(candidate,encode)},currentDocument:{exists:false}});
   return {id:candidate.coffee_lot_id,replayed:false,duplicateCandidate:false};
  })).result;
 }
 async function createProduct({operationId,input}){
  productRegistrationForm(input);need(id(operationId));
  return (await client.runTransaction(async tx=>{
   const scope=accountNativeLibrary?await accountScope(tx):null,actor=scope?.account??await owner(tx),createdAt=new Date(now()).toISOString();
   const visible=x=>scope?accountReferenceScoped(x,scope):scoped(x,actor);
   let r=productRegistrationRecords({owner:actor,operationId,input,createdAt,accountOwned:!!scope});
   const bean=await get(tx,"bean_masters",input.beanId,"bean_id","BeanMaster");need(visible(bean));
   if(scope?.legacy){const prior=productRegistrationRecords({owner:scope.legacy,operationId,input,createdAt});
    if(prior.product.vendor_product_id!==r.product.vendor_product_id){
     const keys=x=>[["vendor_products",x.product.vendor_product_id,"vendor_product_id","VendorProduct"],["vendor_product_profile_versions",x.profile.vendor_product_profile_version_id,"vendor_product_profile_version_id","VendorProductProfileVersion"],...(x.vendor?[["vendors",x.vendor.vendor_id,"vendor_id","Vendor"]]:[]),...(x.source?[["sources",x.source.source_id,"source_id","Source"],["source_evidence",x.evidence.evidence_id,"evidence_id","SourceEvidence"]]:[])];
     const present=async x=>(await Promise.all(keys(x).map(([c,k,f,d])=>get(tx,c,k,f,d)))).some(Boolean);
     const legacy=await present(prior);if(legacy){need(!await present(r),"LIBRARY_CONFLICT");r=prior;}
    }
   }
   const vendor=await get(tx,"vendors",r.product.vendor_id,"vendor_id","Vendor");
   const product=await get(tx,"vendor_products",r.product.vendor_product_id,"vendor_product_id","VendorProduct");
   const profile=await get(tx,"vendor_product_profile_versions",r.profile.vendor_product_profile_version_id,"vendor_product_profile_version_id","VendorProductProfileVersion");
   const source=r.source?await get(tx,"sources",r.source.source_id,"source_id","Source"):null;
   const evidence=r.evidence?await get(tx,"source_evidence",r.evidence.evidence_id,"evidence_id","SourceEvidence"):null;
   const equal=(old,candidate)=>old&&canonicalJson(old)===canonicalJson({...candidate,created_at:old.created_at});
   const equalEvidence=(!r.source&&!source&&!r.evidence&&!evidence)||(r.source&&source&&r.evidence&&evidence&&canonicalJson(source)===canonicalJson(r.source)&&canonicalJson(evidence)===canonicalJson(r.evidence)&&visible(source)&&visible(evidence));
   if(input.vendorId!==null)need(visible(vendor)&&vendor.vendor_name===input.vendorName.trim());
   if(product||profile){
    need(equalEvidence&&equal(product,r.product)&&equal(profile,r.profile)&&visible(product)&&visible(profile)&&visible(vendor)&&(!r.vendor||equal(vendor,r.vendor)),"LIBRARY_CONFLICT");
    return {id:product.vendor_product_id,profileVersionId:profile.vendor_product_profile_version_id,replayed:true};
   }
   need((!r.vendor||!vendor)&&!source&&!evidence&&(!scope||r.product.owner_user_id===actor),"LIBRARY_CONFLICT");
   // Only a complete exact reported variant with an explicitly selected vendor is blocked as a candidate.
   // Missing SKU/grade/roast/pack or different values never imply equality.
   if(input.vendorId&&input.sku&&input.originGrade&&input.roastLevel&&input.packageWeightG!==null){
    const rows=await ownerRows(tx,"vendor_products","vendor_product_id","VendorProduct",actor,[["vendor_id",input.vendorId],["seller_sku",input.sku],["bean_id",input.beanId]],scope);
    for(const p of rows){
     if(p.package_weight_g?.effective?.value!==input.packageWeightG||p.roast_level?.effective?.value!==input.roastLevel)continue;
     const v=await privateProfile(tx,p,actor,scope);
     if(v&&v.profile_status!=="withdrawn"&&v.origin_grade_label?.effective?.value===input.originGrade)return {id:p.vendor_product_id,profileVersionId:v.vendor_product_profile_version_id,replayed:false,duplicateCandidate:true};
    }
   }
   const batch=[...(r.source?[["sources","Source",r.source.source_id,r.source],["source_evidence","SourceEvidence",r.evidence.evidence_id,r.evidence]]:[]),...(r.vendor?[["vendors","Vendor",r.vendor.vendor_id,r.vendor]]:[]),["vendor_products","VendorProduct",r.product.vendor_product_id,r.product],["vendor_product_profile_versions","VendorProductProfileVersion",r.profile.vendor_product_profile_version_id,r.profile]];
   for(const [col,def,key,v] of batch)need(validateDefinition(def,v)&&validateNewRecordRc3(col,v,scope?{ownerUserId:actor,legacyRecordOwnerId:scope.legacy}:{ownerActorId:actor}).length===0);
   for(const [col,def,key,v] of batch)tx.stageWrite({update:{name:ROOT+col+"/"+key,fields:fields(v,encode)},currentDocument:{exists:false}});
   return {id:r.product.vendor_product_id,profileVersionId:r.profile.vendor_product_profile_version_id,replayed:false};
  })).result;
 }
 async function appendProductProfile({operationId,input}){
  profileAppendForm(input);need(id(operationId));
  return (await client.runTransaction(async tx=>{
   const scope=accountNativeLibrary?await accountScope(tx):null,actor=scope?.account??await owner(tx),product=await get(tx,"vendor_products",input.productId,"vendor_product_id","VendorProduct");
   need(scope?accountRecordScoped(product,scope):product?.access_scope==="private"&&product.owner_actor_id===actor);
   const previous=await get(tx,"vendor_product_profile_versions",input.expectedProfileId,"vendor_product_profile_version_id","VendorProductProfileVersion");
   const candidate=appendProfileRecord({owner:actor,previous,input,createdAt:new Date(now()).toISOString(),accountOwned:!!scope,legacyRecordOwnerId:scope?.legacy??null});
   const existing=await get(tx,"vendor_product_profile_versions",candidate.vendor_product_profile_version_id,"vendor_product_profile_version_id","VendorProductProfileVersion");
   if(existing){
    need((scope?accountRecordScoped(existing,scope):existing.owner_actor_id===actor&&existing.access_scope==="private")&&existing.vendor_product_id===product.vendor_product_id,"LIBRARY_CONFLICT");
    const expected=scope&&Object.hasOwn(existing,"owner_actor_id")?appendProfileRecord({owner:scope.legacy,previous,input,createdAt:existing.created_at}):{...candidate,created_at:existing.created_at};
    need(canonicalJson(existing)===canonicalJson(expected),"LIBRARY_CONFLICT_PROFILE_SLOT");
    return {id:product.vendor_product_id,profileVersionId:existing.vendor_product_profile_version_id,version:existing.version,replayed:true};
   }
   const latest=await privateProfile(tx,product,actor,scope);
   need(latest?.vendor_product_profile_version_id===input.expectedProfileId,"LIBRARY_CONFLICT");
   need(validateDefinition("VendorProductProfileVersion",candidate)&&validateNewRecordRc3("vendor_product_profile_versions",candidate,scope?{ownerUserId:actor,legacyRecordOwnerId:scope.legacy}:{ownerActorId:actor}).length===0);
   tx.stageWrite({update:{name:ROOT+"vendor_product_profile_versions/"+candidate.vendor_product_profile_version_id,fields:fields(candidate,encode)},currentDocument:{exists:false}});
   return {id:product.vendor_product_id,profileVersionId:candidate.vendor_product_profile_version_id,version:candidate.version,replayed:false};
  })).result;
 }
 async function createSelectedPurchase({operationId,input}){
  selectedPurchaseForm(input);need(id(operationId));
  return (await client.runTransaction(async tx=>{
   const scope=accountNativeLibrary?await accountScope(tx):null,actor=scope?.account??await owner(tx),i=input.purchase,createdAt=new Date(now()).toISOString();
   const visible=r=>scope?accountReferenceScoped(r,scope):scoped(r,actor);
   const key=purchaseRecords({owner:actor,operationId,input:i,createdAt,accountOwned:!!scope}).purchase.purchase_record_id;
   const current=await get(tx,"purchase_records",key,"purchase_record_id","PurchaseRecord");
   const prior=scope?.legacy?purchaseRecords({owner:scope.legacy,operationId,input:i,createdAt}).purchase.purchase_record_id:null;
   const legacy=prior&&prior!==key?await get(tx,"purchase_records",prior,"purchase_record_id","PurchaseRecord"):null;
   need(!(current&&legacy),"LIBRARY_CONFLICT");const old=current??legacy;
   if(old){
    need((scope?accountRecordScoped(old,scope,"purchaser_actor_id",false):old.purchaser_actor_id===actor)&&old.user_reported_form?.format===selectedPurchaseFormat&&old.request_hash===hash(input)&&canonicalJson(old.user_reported_form.input)===canonicalJson(input),"LIBRARY_CONFLICT");
    const oldVendor=await get(tx,"vendors",old.vendor_id,"vendor_id","Vendor"),oldProduct=await get(tx,"vendor_products",old.vendor_product_id,"vendor_product_id","VendorProduct");
    need(visible(oldVendor)&&visible(oldProduct));
    const oldRoast=old.roast_batch_id?await get(tx,"roast_batches",old.roast_batch_id,"roast_batch_id","RoastBatch"):null;
    need(!oldRoast||visible(oldRoast));return {id:old.purchase_record_id,replayed:true,form:selectedPurchaseFormView(old,oldVendor,oldProduct,oldRoast,{legacyRecordOwnerId:scope?.legacy??null})};
   }
   const bean=await get(tx,"bean_masters",i.beanId,"bean_id","BeanMaster");need(visible(bean));
   const product=await get(tx,"vendor_products",input.vendorProductId,"vendor_product_id","VendorProduct");need(visible(product)&&product.bean_id===i.beanId);
   const vendor=await get(tx,"vendors",product.vendor_id,"vendor_id","Vendor");need(visible(vendor));
   const lot=i.coffeeLotId?await get(tx,"coffee_lots",i.coffeeLotId,"coffee_lot_id","CoffeeLot"):null;
   need(!i.coffeeLotId||visible(lot)&&lot.bean_id===i.beanId);
   need(!product.coffee_lot_id||product.coffee_lot_id===i.coffeeLotId);
   const first=product.access_scope==="catalog"?await catalogProfile(tx,product):await privateProfile(tx,product,actor,scope);
   const profile=input.profileVersionId===null?null:input.profileVersionId===first?.vendor_product_profile_version_id?first:await get(tx,"vendor_product_profile_versions",input.profileVersionId,"vendor_product_profile_version_id","VendorProductProfileVersion");
   need((!first||input.profileVersionId!==null)&&(!input.profileVersionId||visible(profile)&&profile.vendor_product_id===product.vendor_product_id&&profile.profile_status!=="withdrawn"&&(product.access_scope!=="catalog"||profile.access_scope==="catalog"&&profile.profile_status==="published")));
   if(product.access_scope==="catalog")need(vendor.access_scope==="catalog"&&bean.access_scope==="catalog");
   let roast=null;
   if(input.roast?.mode==="existing")roast=await get(tx,"roast_batches",input.roast.id,"roast_batch_id","RoastBatch");
   else if(input.roast?.mode==="new"){
    roast=newSelectedRoast({owner:actor,purchaseId:key,input,createdAt,accountOwned:!!scope});
    need(await get(tx,"roast_batches",roast.roast_batch_id,"roast_batch_id","RoastBatch")===null,"LIBRARY_CONFLICT");
    need(validateDefinition("RoastBatch",roast));
   }
   assertSelectedRoast({owner:actor,purchaseId:key,input,roastBatch:roast,accountOwned:!!scope,legacyRecordOwnerId:scope?.legacy??null});
   const r=selectedPurchaseRecord({owner:actor,operationId,input,createdAt,vendor,product,profile,roastBatch:roast,accountOwned:!!scope,legacyRecordOwnerId:scope?.legacy??null});
   need(r.purchase_record_id===key);
   const refs=new Map([["vendors/"+vendor.vendor_id,vendor],["vendor_products/"+product.vendor_product_id,product],["coffee_lots/"+i.coffeeLotId,lot],["vendor_product_profile_versions/"+input.profileVersionId,profile]]);
   need(validateDefinition("PurchaseRecord",r)&&validateNewRecordRc3("purchase_records",r,{...(scope?{ownerUserId:actor,legacyRecordOwnerId:scope.legacy}:{ownerActorId:actor}),resolve:(c,key)=>refs.get(c+"/"+key)}).length===0);
   if(input.roast?.mode==="new")tx.stageWrite({update:{name:ROOT+"roast_batches/"+roast.roast_batch_id,fields:fields(roast,encode)},currentDocument:{exists:false}});
   tx.stageWrite({update:{name:ROOT+"purchase_records/"+r.purchase_record_id,fields:fields(r,encode)},currentDocument:{exists:false}});
   return {id:r.purchase_record_id,replayed:false,form:selectedPurchaseFormView(r,vendor,product,roast,{legacyRecordOwnerId:scope?.legacy??null})};
  })).result;
 }
 async function saveAccountRecipe({operationId,input,publishedAt,parentId=null}){
  recipeForm(input);need(id(operationId)&&typeof publishedAt==="string"&&Number.isFinite(Date.parse(publishedAt))&&(parentId===null||id(parentId)));
  return (await client.runTransaction(async tx=>{
   const scope=await accountScope(tx);
   let namespace=scope.account,native=true;
   const initial=recipeRecords({owner:namespace,operationId,input,publishedAt,parentId,accountOwned:true});
   let key=initial.parent.recipe_id,raw=await tx.getDocument({documentPath:"recipes/"+key});
   if(parentId===null&&scope.legacy!==null){
    const legacyKey=recipeRecords({owner:scope.legacy,operationId,input,publishedAt}).parent.recipe_id;
    if(legacyKey!==key){
     const prior=await tx.getDocument({documentPath:"recipes/"+legacyKey});
     need(!(raw&&prior),"LIBRARY_CONFLICT");
     if(prior){raw=prior;key=legacyKey;}
    }
   }
   const old=raw===null?null:document(raw,"recipes",key,"recipe_id","Recipe",validateDefinition);
   if(old){
    need(accountRecordScoped(old,scope)&&old.recipe_family==="user_manual"&&old.recipe_name===input.name.trim(),"LIBRARY_CONFLICT");
    native=Object.hasOwn(old,"owner_user_id");namespace=native?scope.account:scope.legacy;
   }
   need(parentId===null||old!==null,"LIBRARY_CONFLICT");
   const make=versionNo=>recipeRecords({owner:namespace,operationId,input,publishedAt,parentId:old?key:parentId,versionNo,accountOwned:native});
   const base=make(1),vid=base.version.recipe_version_id;
   need(base.parent.recipe_id===key,"LIBRARY_CONFLICT");
   const replay=await get(tx,"recipe_versions",vid,"recipe_version_id","RecipeVersion");
   if(replay){
    need(old&&recipeFormView(old,replay)&&canonicalJson(replay)===canonicalJson(make(Number(replay.version)).version),"LIBRARY_CONFLICT");
    return {id:key,replayed:true,form:recipeFormView(old,replay)};
   }
   need(parentId===null?old===null:old!==null,"LIBRARY_CONFLICT");
   let versionNo=1;
   if(old){
    const current=await get(tx,"recipe_versions",old.current_version_id,"recipe_version_id","RecipeVersion"),view=recipeFormView(old,current);
    need(view&&view.versionNo<100&&typeof raw.updateTime==="string","LIBRARY_CONFLICT");versionNo=view.versionNo+1;
   }
   const r=make(versionNo),parent=old?{...old,current_version_id:vid}:r.parent;
   // The existing legacy recipe namespace is used only to preserve version
   // IDs; authority came exclusively from the verified account mapping above.
   const context=native?{ownerUserId:scope.account}:{ownerActorId:scope.legacy};
   need(validateDefinition("Recipe",parent)&&validateDefinition("RecipeVersion",r.version)&&validateNewRecordRc3("recipes",parent,context).length===0&&validateNewRecordRc3("recipe_versions",r.version,context).length===0);
   tx.stageWrite({update:{name:ROOT+"recipe_versions/"+vid,fields:fields(r.version,encode)},currentDocument:{exists:false}});
   tx.stageWrite({update:{name:ROOT+"recipes/"+key,fields:fields(parent,encode)},currentDocument:old?{updateTime:raw.updateTime}:{exists:false}});
   return {id:key,replayed:false,form:recipeFormView(parent,r.version)};
  })).result;
 }
 async function saveRecipe({operationId,input,publishedAt,parentId=null}){
  if(accountNativeLibrary)return saveAccountRecipe({operationId,input,publishedAt,parentId});
  recipeForm(input);need(id(operationId)&&typeof publishedAt==="string"&&Number.isFinite(Date.parse(publishedAt))&&(parentId===null||id(parentId)));
  return (await client.runTransaction(async tx=>{
   const actor=await owner(tx),base=recipeRecords({owner:actor,operationId,input,publishedAt,parentId}),key=base.parent.recipe_id,vid=base.version.recipe_version_id;
   const raw=await tx.getDocument({documentPath:"recipes/"+key}),old=raw===null?null:document(raw,"recipes",key,"recipe_id","Recipe",validateDefinition);
   const replay=await get(tx,"recipe_versions",vid,"recipe_version_id","RecipeVersion");
   if(old)need(old.access_scope==="private"&&old.owner_actor_id===actor&&old.recipe_family==="user_manual"&&old.recipe_name===input.name.trim(),"LIBRARY_CONFLICT");
   if(replay){
    need(old&&recipeFormView(old,replay)&&canonicalJson(replay)===canonicalJson(recipeRecords({owner:actor,operationId,input,publishedAt,parentId,versionNo:Number(replay.version)}).version),"LIBRARY_CONFLICT");
    return {id:key,replayed:true,form:recipeFormView(old,replay)};
   }
   need(parentId===null?old===null:old!==null,"LIBRARY_CONFLICT");
   let versionNo=1;
   if(old){
    const current=await get(tx,"recipe_versions",old.current_version_id,"recipe_version_id","RecipeVersion"),view=recipeFormView(old,current);
    need(view&&view.versionNo<100&&typeof raw.updateTime==="string","LIBRARY_CONFLICT");versionNo=view.versionNo+1;
   }
   const r=recipeRecords({owner:actor,operationId,input,publishedAt,parentId,versionNo}),parent=old?{...old,current_version_id:vid}:r.parent;
   need(validateDefinition("Recipe",parent)&&validateDefinition("RecipeVersion",r.version)&&validateNewRecordRc3("recipes",parent,{ownerActorId:actor}).length===0&&validateNewRecordRc3("recipe_versions",r.version,{ownerActorId:actor}).length===0);
   tx.stageWrite({update:{name:ROOT+"recipe_versions/"+vid,fields:fields(r.version,encode)},currentDocument:{exists:false}});
   tx.stageWrite({update:{name:ROOT+"recipes/"+key,fields:fields(parent,encode)},currentDocument:old?{updateTime:raw.updateTime}:{exists:false}});
   return {id:key,replayed:false,form:recipeFormView(parent,r.version)};
  })).result;
 }
 return Object.freeze({list,createBean,createPurchase,createLot,createProduct,appendProductProfile,createSelectedPurchase,saveRecipe});
}
async function readBody(req){
 need((req.headers.get("content-type")??"").split(";")[0].trim().toLowerCase()==="application/json"&&req.body);
 const reader=req.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();throw Error("LIBRARY_SIZE");}chunks.push(value);}}finally{reader.releaseLock();}
 const b=new Uint8Array(size);let at=0;for(const c of chunks){b.set(c,at);at+=c.byteLength;}return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(b));
}
// Defense in depth for the first three Library write routes. IAM cannot
// restrict these permissions to individual collections. Existing ownership,
// schema validation and transaction checks remain authoritative.
const FIRST_WRITE_SCOPE=Object.freeze({
 bean:Object.freeze({bean_masters:"bean_id"}),
 purchase:Object.freeze({vendors:"vendor_id",vendor_products:"vendor_product_id",purchase_records:"purchase_record_id"}),
 recipe:Object.freeze({recipes:"recipe_id",recipe_versions:"recipe_version_id"})
});
export function assertFirstLibraryCommitScope(kind,body){
 const reject=condition=>need(condition,"LIBRARY_COMMIT_SCOPE");
 reject(Object.hasOwn(FIRST_WRITE_SCOPE,kind));
 const allowed=FIRST_WRITE_SCOPE[kind];
 const b=JSON.parse(body);
 reject(exact(b,["transaction","writes"])&&typeof b.transaction==="string"&&b.transaction.length>0&&Array.isArray(b.writes)&&b.writes.length===Object.keys(allowed).length);
 const seen=new Set();
 for(const w of b.writes){
  reject(exact(w,["update","currentDocument"])&&exact(w.update,["name","fields"]));
  const {name,fields}=w.update;
  reject(typeof name==="string"&&name.startsWith(ROOT)&&fields&&typeof fields==="object"&&!Array.isArray(fields));
  const parts=name.slice(ROOT.length).split("/"),[col,key]=parts;
  reject(parts.length===2&&Object.hasOwn(allowed,col)&&id(key)&&!seen.has(col)&&fields[allowed[col]]?.stringValue===key);
  seen.add(col);
  const pre=w.currentDocument;
  reject((exact(pre,["exists"])&&pre.exists===false)||(kind==="recipe"&&col==="recipes"&&exact(pre,["updateTime"])&&typeof pre.updateTime==="string"&&Number.isFinite(Date.parse(pre.updateTime))));
 }
}
export function createOwnerLibraryWorker({validateDefinition,fetchImpl=globalThis.fetch,createAuth=createCloudflareFirebaseAuth,createClient=createFirestoreRestTransactionClient,createLibrary=createOwnerLibrary,accountNativeLibrary=false,now=()=>Date.now()}={}){
 return async(request,env={})=>{
  const url=new URL(request.url),writeKinds={"/v1/library/beans":"bean","/v1/library/purchases":"purchase","/v1/library/recipes":"recipe","/v1/library/products":"product","/v1/library/selected-purchases":"selected_purchase","/v1/library/product-profiles":"profile","/v1/library/lots":"lot"},create=Object.hasOwn(writeKinds,url.pathname)?writeKinds[url.pathname]:null;
  if(!create&&url.pathname!=="/v1/library")return json(404,{status:"UNVERIFIED"});
  if(request.headers.get("origin")!==ORIGIN||env.BREWMAP_ALLOWED_ORIGIN!==ORIGIN)return json(403,{status:"UNVERIFIED"});
  const cors={"access-control-allow-origin":ORIGIN,"access-control-allow-methods":"GET, POST, OPTIONS","access-control-allow-headers":"Authorization, Content-Type","vary":"Origin"};
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  if(request.method!==(create?"POST":"GET"))return json(405,{status:"UNVERIFIED"},cors);
  if(env.FIREBASE_PROJECT_ID!==PROJECT||!FLAGS.every(k=>env[k]==="true")||!env.FIRESTORE_SERVICE_ACCOUNT_EMAIL||!env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY||!env.FIREBASE_WEB_API_KEY||create&&env["BM_LIBRARY_"+create.toUpperCase()+"_WRITE_ENABLED"]!=="true")return json(503,{status:"DISABLED"},cors);
  const token=/^Bearer ([A-Za-z0-9._-]{1,16384})$/.exec(request.headers.get("authorization")??"")?.[1];
  if(!token)return json(401,{status:"UNVERIFIED"},cors);
  let auth,uid;
  try{
   auth=createAuth({projectId:PROJECT,serviceAccountEmail:env.FIRESTORE_SERVICE_ACCOUNT_EMAIL,serviceAccountPrivateKey:env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY,fetchImpl,now});
   const verified=await auth.verifyFirebaseIdToken(token);
   const reply=await fetchImpl("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key="+encodeURIComponent(env.FIREBASE_WEB_API_KEY),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({idToken:token}),redirect:"error"});
   need(reply.ok);const data=await reply.json(),u=data?.users?.length===1?data.users[0]:null;
   need(u&&u.localId===verified.uid&&u.disabled!==true&&typeof u.validSince==="string"&&/^\d+$/.test(u.validSince)&&Number.isSafeInteger(Number(u.validSince))&&Number.isSafeInteger(verified.claims?.auth_time)&&verified.claims.auth_time>=Number(u.validSince));uid=verified.uid;
  }catch{return json(401,{status:"UNVERIFIED"},cors);}
  let body,kind,cursor;
  try{
   if(create){
    need(!url.search);body=await readBody(request);
    if(create==="recipe"){need(exact(body,["operationId","input","publishedAt","parentId"]));recipeRecords({owner:"validation",...body});}
    else {need(exact(body,["operationId","input"])&&id(body.operationId));if(create==="bean")mapPrivateBean({owner:"validation",operationId:body.operationId,input:body.input,createdAt:new Date(now()).toISOString()});else if(create==="product")productRegistrationForm(body.input);else if(create==="selected_purchase")selectedPurchaseForm(body.input);else if(create==="profile")profileAppendForm(body.input);else if(create==="lot")lotRegistrationForm(body.input);else purchaseForm(body.input);}
   }
   else{kind=url.searchParams.get("kind");cursor=url.searchParams.get("cursor");need(Object.hasOwn(kinds,kind??"")&&(cursor===null||id(cursor))&&[...url.searchParams.keys()].every(k=>["kind","cursor"].includes(k))&&url.searchParams.getAll("kind").length===1&&url.searchParams.getAll("cursor").length<=1);}
  }catch{return json(400,{status:"UNVERIFIED",error:"INVALID_REQUEST"},cors);}
  if((create==="selected_purchase"&&Object.hasOwn(body.input,"roast")||!create&&kind==="roasts")&&env.BM_LIBRARY_ROAST_WRITE_ENABLED!=="true")return json(503,{status:"DISABLED"},cors);
  try{
   const client=createClient({projectId:PROJECT,maxAttempts:1,getAccessToken:auth.getFirestoreAccessToken,fetchImpl:(u,init)=>{
    const x=new URL(u);need(x.origin==="https://firestore.googleapis.com"&&x.pathname.startsWith("/v1/"+ROOT.slice(0,-1))&&(create?/:(beginTransaction|batchGet|runQuery|rollback|commit)$/:/:(beginTransaction|batchGet|runQuery|rollback)$/).test(x.pathname));
    if(x.pathname.endsWith(":commit")&&Object.hasOwn(FIRST_WRITE_SCOPE,create??"")){
     need(x.pathname==="/v1/"+ROOT.slice(0,-1)+":commit"&&!x.search&&!x.hash&&init?.method==="POST","LIBRARY_COMMIT_SCOPE");
     assertFirstLibraryCommitScope(create,init.body);
    }
    return fetchImpl(u,{...init,redirect:"error"});
   }});
   const binding=createUserAccountActorBindingAdapter({...runtimeOwnerVerification(env),transactionClient:client,writeMode:"disabled",locators:{userAccountsByActorIdQuery:({actorId})=>({collectionId:"user_accounts",structuredQuery:{from:[{collectionId:"user_accounts"}],where:{fieldFilter:{field:{fieldPath:"actor_id"},op:"EQUAL",value:{stringValue:actorId}}}}})},mappers:{
    userAccountFromDocument:d=>({ownerUserId:d.fields?.owner_user_id?.stringValue,canonicalUserId:d.fields?.canonical_user_id?.stringValue,authUid:d.fields?.auth_uid?.stringValue,actorId:d.fields?.actor_id?.stringValue??null,lifecycleStatus:d.fields?.account_lifecycle_status?.stringValue}),
    actorMasterFromDocument:d=>({actorId:d.fields?.actor_id?.stringValue,actorType:d.fields?.actor_type?.stringValue,status:d.fields?.status?.stringValue}),mapActorBindingUpdate:()=>{throw Error("LIBRARY_IDENTITY_WRITE_FORBIDDEN");}
   }});
   const lib=createLibrary({client,uid,accountNativeLibrary,resolveOwner:accountNativeLibrary?()=>{throw Error("LIBRARY_ACTOR_ROUTE_DISABLED");}:args=>binding.resolveOwnerActorInTransaction(args),resolveAccountOwner:args=>binding.resolveAccountOwnerInTransaction(args),resolveLegacyRecordOwner:args=>binding.resolveLegacyRecordOwnerInTransaction(args),resolveAccountRecordScope:args=>binding.resolveAccountRecordScopeInTransaction(args),validateDefinition,now});
   return json(200,{status:"VERIFIED",...(!create&&kind==="products"?{productCapabilities:{productWriteEnabled:env.BM_LIBRARY_PRODUCT_WRITE_ENABLED==="true",profileWriteEnabled:env.BM_LIBRARY_PROFILE_WRITE_ENABLED==="true",lotWriteEnabled:env.BM_LIBRARY_LOT_WRITE_ENABLED==="true",roastWriteEnabled:env.BM_LIBRARY_ROAST_WRITE_ENABLED==="true",selectedPurchaseWriteEnabled:env.BM_LIBRARY_SELECTED_PURCHASE_WRITE_ENABLED==="true"}}:{}),...(create==="bean"?await lib.createBean(body):create==="purchase"?await lib.createPurchase(body):create==="recipe"?await lib.saveRecipe(body):create==="product"?await lib.createProduct(body):create==="selected_purchase"?await lib.createSelectedPurchase(body):create==="profile"?await lib.appendProductProfile(body):create==="lot"?await lib.createLot(body):await lib.list(kind,cursor))},cors);
  }catch(e){if(create==="profile"&&e?.message==="LIBRARY_CONFLICT_PROFILE_SLOT")return json(409,{status:"REJECTED_NO_WRITE",error:"PROFILE_SLOT_CONFLICT",operationId:body.operationId,expectedProfileId:body.input.expectedProfileId},cors);return json(e?.message==="LIBRARY_CONFLICT"?409:503,{status:"UNVERIFIED"},cors);}
 };
}
