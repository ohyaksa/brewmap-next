// Explicit mapping of existing Slice1 form fields to RC4 records. Review
// required before enabling the separate purchase/recipe write flags.
import {createHash} from "node:crypto";
import {canonicalJson} from "../../brewiq/recipe-value.js";
const need=(v)=>{if(!v)throw Error("LIBRARY_FORM_INVALID");};
const id=v=>typeof v==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(v);
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const sha=v=>createHash("sha256").update(canonicalJson(v),"utf8").digest("hex");
const date=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const optionalDate=v=>v===""||date(v);
const numeric=(v,min,max,optional=false)=>{
 need(typeof v==="string"&&(optional&&v.trim()===""||/^\d+(?:\.\d+)?$/.test(v.trim())));
 if(v.trim()==="")return null;const n=Number(v);need(Number.isFinite(n)&&n>=min&&n<=max);return n;
};
const field=(v,unit=null,raw=v===null?null:String(v))=>({source:{value:v,status:v===null?"not_stated":"user_entered",unit,raw_text:raw,evidence_refs:[]},effective:{value:v,status:v===null?"not_yet_recorded":"user_override",unit,policy_id:null}});
export function purchaseForm(input){
 const keys=["beanId","coffeeLotId","date","quantity","unit","seller","product","amount","currency","roastDate","bestBefore","memo"];
 need(exact(input,keys)&&id(input.beanId)&&(input.coffeeLotId===null||id(input.coffeeLotId))&&date(input.date)&&optionalDate(input.roastDate)&&optionalDate(input.bestBefore)&&(!input.roastDate||input.roastDate<=input.date)&&(!input.roastDate||!input.bestBefore||input.roastDate<=input.bestBefore)&&typeof input.quantity==="number"&&Number.isFinite(input.quantity)&&input.quantity>0&&["g","kg"].includes(input.unit)&&input.quantity*(input.unit==="kg"?1000:1)<=1000000);
 for(const k of ["seller","product","memo"])need(typeof input[k]==="string"&&input[k].length<=(k==="memo"?2000:200));
 need(typeof input.currency==="string"&&/^[A-Z]{3}$/.test(input.currency));
 const amount=numeric(input.amount,0,1e12,true);
 return {input,weightG:input.quantity*(input.unit==="kg"?1000:1),amount};
}
export function purchaseRecords({owner,operationId,input,createdAt,accountOwned=false}){
 need(id(owner)&&id(operationId)&&typeof accountOwned==="boolean");const f=purchaseForm(input),i=f.input,suffix=sha([owner,operationId]),vendorId="BM-VENDOR-"+suffix,productId="BM-PRODUCT-"+suffix,purchaseId="BM-PUR-"+suffix;
 const scope={access_scope:"private",[accountOwned?"owner_user_id":"owner_actor_id"]:owner,created_at:createdAt,source_evidence_refs:[]};
 // Per-purchase private reported labels, no inferred global identity or
 // fictitious roast batch. Unknown labels explicitly marked as not recorded.
 const vendor={vendor_id:vendorId,vendor_name:i.seller.trim()||"판매처 미기록",status:i.seller.trim()?"user_reported_review":"user_reported_unknown",...scope};
 const product={vendor_product_id:productId,vendor_id:vendorId,product_name:i.product.trim()||"상품명 미기록",bean_id:i.beanId,coffee_lot_id:i.coffeeLotId,product_status:i.product.trim()?"user_reported_review":"user_reported_unknown",...scope};
 const purchase={purchase_record_id:purchaseId,vendor_id:vendorId,vendor_product_id:productId,bean_id:i.beanId,coffee_lot_id:i.coffeeLotId,roast_batch_id:null,purchase_date:i.date,purchased_weight_g:field(f.weightG,"g",String(i.quantity)+" "+i.unit),purchase_price:field(f.amount,i.currency,i.amount||null),quantity:field(null,"count"),currency:i.currency,purchase_status:"user_recorded_review",created_at:createdAt,[accountOwned?"owner_user_id":"purchaser_actor_id"]:owner,request_hash:sha(i),user_reported_form:{format:"BM-SLICE1-PURCHASE-FORM-1",input:{...i}}};
 return {vendor,product,purchase};
}
export function recipeForm(input){
 const keys=["name","brewMethod","doseG","contactWaterG","bypassWaterG","waterTempC","brewTimeSeconds","grinderSetting","grinderScale","equipmentNote"];
 need(exact(input,keys)&&keys.every(k=>typeof input[k]==="string"&&input[k].length<=(k==="equipmentNote"?2000:200))&&input.name.trim()&&input.brewMethod.trim());
 const dose=numeric(input.doseG,.000001,10000),water=numeric(input.contactWaterG,.000001,100000),bypass=numeric(input.bypassWaterG,0,100000,true),temp=numeric(input.waterTempC,0,100,true),time=numeric(input.brewTimeSeconds,0,3600,true);
 return {dose,water,bypass,temp,time};
}
export function recipeRecords({owner,operationId,input,publishedAt,parentId=null,versionNo=1,accountOwned=false}){
 need(typeof accountOwned==="boolean");
 need(id(owner)&&id(operationId)&&Number.isSafeInteger(versionNo)&&versionNo>=1&&(parentId===null||id(parentId))&&typeof publishedAt==="string"&&Number.isFinite(Date.parse(publishedAt)));
 const f=recipeForm(input),recipeId=parentId??"BM-RECIPE-"+sha([owner,operationId]),versionId="BM-RV-"+sha([owner,recipeId,operationId]);
 const parent={recipe_id:recipeId,recipe_name:input.name.trim(),recipe_family:"user_manual",recipe_kind:"user_single",device_id:null,applicability_scope:{},catalog_status:"private_user_record",source_grade:"S5",source_refs:[],current_version_id:versionId,access_scope:"private",[accountOwned?"owner_user_id":"owner_actor_id"]:owner};
 const v={recipe_version_id:versionId,recipe_id:recipeId,version:String(versionNo),version_status:"published",is_immutable:true,applicability_scope:{},parameters:{dose:field(f.dose,"g",input.doseG),water_total:field(f.water,"g",input.contactWaterG),bypass_water:field(f.bypass,"g",input.bypassWaterG||null),water_temperature:field(f.temp,"degC",input.waterTempC||null),target_total_time:field(f.time,"s",input.brewTimeSeconds||null),grind:field(input.grinderSetting.trim()?input.grinderSetting:null,null,input.grinderSetting||null),brew_ratio:field(f.water/f.dose,null)},pour_events:[],data_provenance:{format:"BM-SLICE1-RECIPE-FORM-1",input:{...input},published_at:publishedAt,request_hash:sha([input,publishedAt])},testing_status:"not_tested",readiness_status:"needs_input"};
 return {parent,version:v};
}
export function recipeFormView(parent,v){
 const p=v?.data_provenance;
 if(p?.format!=="BM-SLICE1-RECIPE-FORM-1")return null;
 recipeForm(p.input);
 const n=Number(v.version);
 need(Number.isSafeInteger(n)&&n>=1&&String(n)===v.version&&p.input.name.trim()===parent.recipe_name&&typeof p.published_at==="string"&&Number.isFinite(Date.parse(p.published_at))&&p.request_hash===sha([p.input,p.published_at])&&v.recipe_id===parent.recipe_id&&v.is_immutable===true);
 // Ensure retained raw form and effective parameters have not diverged.
 const f=recipeForm(p.input);
 need(v.parameters.dose?.effective?.value===f.dose&&v.parameters.water_total?.effective?.value===f.water&&v.parameters.bypass_water?.effective?.value===f.bypass&&v.parameters.water_temperature?.effective?.value===f.temp&&v.parameters.target_total_time?.effective?.value===f.time&&v.parameters.grind?.effective?.value===(p.input.grinderSetting.trim()?p.input.grinderSetting:null));
 return {...p.input,name:parent.recipe_name,id:v.recipe_version_id,versionNo:n,publishedAt:p.published_at};
}
export function purchaseFormView(r,vendor,product){
 const f=r.user_reported_form;if(f?.format!=="BM-SLICE1-PURCHASE-FORM-1")return null;
 const p=purchaseForm(f.input),i=p.input;
 need(r.request_hash===sha(i)&&i.beanId===r.bean_id&&i.coffeeLotId===r.coffee_lot_id&&i.date===r.purchase_date&&p.weightG===r.purchased_weight_g?.effective?.value&&p.amount===r.purchase_price?.effective?.value&&i.currency===r.currency&&vendor.vendor_name===(i.seller.trim()||"판매처 미기록")&&product?.product_name===(i.product.trim()||"상품명 미기록"));
 return {...i,id:r.purchase_record_id};
}
