// New product registration and selected-purchase mapping. No Firestore I/O.
import {createHash} from "node:crypto";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {purchaseForm,purchaseRecords} from "./owner-library-form-mapping.mjs";
export const selectedPurchaseFormat="BM-SLICE1-PURCHASE-FORM-2";
const hash=x=>createHash("sha256").update(canonicalJson(x),"utf8").digest("hex");
const need=(x,c="LIBRARY_INVALID")=>{if(!x)throw Error(c);};
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const reported=(v,unit=null)=>({source:{value:v,status:"user_entered",unit,raw_text:String(v),evidence_refs:[]},effective:{value:v,status:"user_override",unit,policy_id:null}});
const scope=(owner,createdAt)=>({access_scope:"private",owner_actor_id:owner,created_at:createdAt,source_evidence_refs:[]});
export const profileVersionId=(productId,version)=>"BM-PPV-"+hash([productId,version]);
export const firstProfileId=productId=>profileVersionId(productId,1);
const profileDetailMap=Object.freeze({"productNameEn":"product_name_en","qualityGrade":"seller_quality_grade","sellerRoastGroup":"seller_roast_group","originGradeCriteria":"origin_grade_criteria_summary","sellerOrigin":"seller_origin_label","sellerAltitude":"seller_altitude_m","sellerVariety":"seller_variety_label","sellerProcess":"seller_process_label","growingSeason":"growing_season_label","roastPoint":"seller_roast_point","roastStrategy":"seller_roast_strategy","cuppingScore":"vendor_cupping_score","flavorTags":"flavor_tags_raw","tagline":"tagline","description":"origin_processing_description"});
const sensoryKeys=["acidity","sweetness","bitterness","body","aroma","balance"];
const detailKeys=[...Object.keys(profileDetailMap),...sensoryKeys];
function checkDetails(details){
 need(details&&typeof details==="object"&&!Array.isArray(details)&&Object.keys(details).length>0&&Object.keys(details).every(k=>detailKeys.includes(k)));
 for(const [k,v] of Object.entries(details))need(typeof v==="string"&&v===v.trim()&&v.length>0&&v.length<=(k==="description"?2000:500));
}
function checkSource(source){
 need(exact(source,["url","capturedText"])&&typeof source.url==="string"&&source.url.length<=2048&&source.url===source.url.trim()&&typeof source.capturedText==="string"&&source.capturedText===source.capturedText.trim()&&source.capturedText.length>0&&source.capturedText.length<=2000);
 let url;try{url=new URL(source.url);}catch{throw Error("LIBRARY_INVALID");}
 need(["http:","https:"].includes(url.protocol)&&!url.username&&!url.password);
}
export function productRegistrationForm(input){
 const keys=["beanId","vendorId","vendorName","productName","sku","packageWeightG","roastLevel","originGrade","cuppingNotes"];
 need(input&&typeof input==="object"&&!Array.isArray(input)&&keys.every(k=>Object.hasOwn(input,k))&&Object.keys(input).every(k=>keys.includes(k)||k==="details"||k==="source")&&id(input.beanId)&&(input.vendorId===null||id(input.vendorId)));
 if(Object.hasOwn(input,"details"))checkDetails(input.details);
 if(Object.hasOwn(input,"source"))checkSource(input.source);
 for(const k of ["vendorName","productName","sku","roastLevel","originGrade","cuppingNotes"])need(typeof input[k]==="string"&&input[k]===input[k].trim()&&input[k].length<=(k==="cuppingNotes"?2000:200));
 need(input.vendorName.trim()&&input.productName.trim());
 need(input.packageWeightG===null||typeof input.packageWeightG==="number"&&Number.isFinite(input.packageWeightG)&&input.packageWeightG>0&&input.packageWeightG<=1000000);
 return input;
}
export function productRegistrationRecords({owner,operationId,input,createdAt}){
 need(id(owner)&&id(operationId));const i=productRegistrationForm(input),suffix=hash([owner,operationId]),vendorId=i.vendorId??"BM-VENDOR-PRE-"+suffix,productId="BM-PRODUCT-PRE-"+suffix;
 need(i.vendorId!=="BM-VENDOR-PRE-"+suffix);
 const vendor=i.vendorId===null?{vendor_id:vendorId,vendor_name:i.vendorName.trim(),status:"user_reported_review",...scope(owner,createdAt)}:null;
 const product={vendor_product_id:productId,vendor_id:vendorId,product_name:i.productName.trim(),bean_id:i.beanId,coffee_lot_id:null,product_status:"user_reported_review",...scope(owner,createdAt),...(i.sku.trim()?{seller_sku:i.sku.trim()}:{}),...(i.packageWeightG!==null?{package_weight_g:reported(i.packageWeightG,"g")}:{}),...(i.roastLevel.trim()?{roast_level:reported(i.roastLevel.trim())}:{})};
 const details=i.details??{},extra=Object.fromEntries(Object.entries(profileDetailMap).filter(([k])=>Object.hasOwn(details,k)).map(([k,v])=>[v,reported(details[k])]));
 const sensory=Object.fromEntries(sensoryKeys.filter(k=>Object.hasOwn(details,k)).map(k=>[k,reported(details[k])]));
 const profile={...extra,...(Object.keys(sensory).length?{vendor_sensory_scores:sensory}:{}),vendor_product_profile_version_id:firstProfileId(productId),vendor_product_id:productId,version:1,profile_status:"pending_review",...scope(owner,createdAt),...(i.originGrade.trim()?{origin_grade_label:reported(i.originGrade.trim())}:{}),...(i.cuppingNotes.trim()?{cupping_notes:reported(i.cuppingNotes.trim())}:{})};
 let source=null,evidence=null;
 if(i.source){
  const sourceId="BM-SOURCE-PRE-"+suffix,evidenceId="BM-EVIDENCE-PRE-"+suffix;
  source={source_id:sourceId,publisher:i.vendorName,title:i.productName,url:i.source.url,source_type:"user_reported_product_url",source_directness:"user_supplied_excerpt",source_grade:"S5",access_scope:"private",owner_actor_id:owner};
  evidence={evidence_id:evidenceId,source_id:sourceId,evidence_scope:"vendor_product_profile",captured_text:i.source.capturedText,verification_status:"user_reported_unverified",source_grade:"S5",url:i.source.url,access_scope:"private",owner_actor_id:owner};
  product.source_evidence_refs=[evidenceId];profile.source_evidence_refs=[evidenceId];
  // The excerpt is not independently verified; link only as reported evidence.
 }
 return {vendor,product,profile,source,evidence};
}
export function selectedPurchaseForm(input){
 need(exact(input,["vendorProductId","profileVersionId","packageCount","purchase"]));
 need(id(input.vendorProductId)&&(input.profileVersionId===null||id(input.profileVersionId)));
 need(input.packageCount===null||Number.isSafeInteger(input.packageCount)&&input.packageCount>0);
 const f=purchaseForm(input.purchase);need(input.purchase.seller.trim()&&input.purchase.product.trim());
 return f;
}
export function selectedPurchaseRecord({owner,operationId,input,createdAt,vendor,product,profile}){
 const f=selectedPurchaseForm(input),i=input.purchase;
 need(vendor&&product&&product.vendor_product_id===input.vendorProductId&&product.vendor_id===vendor.vendor_id&&product.bean_id===i.beanId);
 need(vendor.vendor_name===i.seller.trim()&&product.product_name===i.product.trim());
 need(input.profileVersionId===null?profile===null:profile&&profile.vendor_product_profile_version_id===input.profileVersionId&&profile.vendor_product_id===product.vendor_product_id);
 const p=product.package_weight_g?.effective?.value;
 if(input.packageCount!==null&&p!=null)need(typeof p==="number"&&Number.isFinite(p)&&p>0&&Math.abs(f.weightG-p*input.packageCount)<=1e-8);
 // Keep v1 purchase raw payload intact as a legacy-compatible display view.
 const r=purchaseRecords({owner,operationId,input:i,createdAt}).purchase;
 return {...r,vendor_id:vendor.vendor_id,vendor_product_id:product.vendor_product_id,vendor_product_profile_version_id:input.profileVersionId,
 quantity:input.packageCount===null?r.quantity:reported(input.packageCount,"count"),request_hash:hash(input),
 user_reported_form:{format:selectedPurchaseFormat,input:{...input,purchase:{...i}}}};
}
export function selectedPurchaseFormView(record,vendor,product){
 const f=record.user_reported_form;need(f?.format===selectedPurchaseFormat);
 const input=f.input,p=selectedPurchaseForm(input),i=input.purchase;
 need(record.request_hash===hash(input)&&record.vendor_product_id===input.vendorProductId&&record.vendor_product_profile_version_id===input.profileVersionId&&record.vendor_id===vendor?.vendor_id&&product?.vendor_product_id===record.vendor_product_id&&product?.vendor_id===record.vendor_id&&product?.bean_id===record.bean_id&&record.bean_id===i.beanId&&record.coffee_lot_id===i.coffeeLotId&&record.purchase_date===i.date&&record.purchased_weight_g?.effective?.value===p.weightG&&record.purchase_price?.effective?.value===p.amount&&record.quantity?.effective?.value===input.packageCount&&record.currency===i.currency);
 // Current vendor/product labels may be corrected later. The verified v2 raw form and hash preserve the labels at purchase time.
 return {...i,id:record.purchase_record_id};
}

/** Append seller tasting/profile corrections only; identity/grade/roast/pack changes require a separate product. */
export function profileAppendForm(input){
 need(exact(input,["productId","expectedProfileId","cuppingNotes","details"])&&id(input.productId)&&id(input.expectedProfileId));
 need(typeof input.cuppingNotes==="string"&&input.cuppingNotes===input.cuppingNotes.trim()&&input.cuppingNotes.length<=2000);
 const keys=["cuppingScore","flavorTags","tagline","description",...sensoryKeys];
 need(input.details&&typeof input.details==="object"&&!Array.isArray(input.details)&&Object.keys(input.details).every(k=>keys.includes(k)));
 if(Object.keys(input.details).length)checkDetails(input.details);
 need(input.cuppingNotes||Object.keys(input.details).length);
 return input;
}
export function appendProfileRecord({owner,previous,input,createdAt}){
 const i=profileAppendForm(input);
 need(previous?.access_scope==="private"&&previous.owner_actor_id===owner&&previous.vendor_product_id===i.productId&&previous.vendor_product_profile_version_id===i.expectedProfileId&&previous.profile_status!=="withdrawn"&&Number.isSafeInteger(previous.version)&&previous.version>0&&previous.version<100);
 const next={...previous,version:previous.version+1,vendor_product_profile_version_id:profileVersionId(i.productId,previous.version+1),created_at:createdAt,profile_status:"pending_review"};
 if(i.cuppingNotes)next.cupping_notes=reported(i.cuppingNotes);
 for(const [k,v] of Object.entries(i.details)){
  if(sensoryKeys.includes(k))next.vendor_sensory_scores={...next.vendor_sensory_scores,[k]:reported(v)};
  else next[profileDetailMap[k]]=reported(v);
 }
 const changes=Object.keys(next).filter(k=>!["version","vendor_product_profile_version_id","created_at","profile_status"].includes(k));
 need(changes.some(k=>canonicalJson(next[k])!==canonicalJson(previous[k]??null)));
 return next;
}
