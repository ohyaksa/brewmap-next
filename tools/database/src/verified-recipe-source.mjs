// Trusted read-only saved recipe origin. The original version is not a
// measurement or an executable plan. Actual plan fields are independently
// confirmed and validated by the existing manual mapping.
import {createHash} from "node:crypto";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import legacy from "../fixtures/legacy-catalog-d9d6813.json" with {type:"json"};
import additional from "../../../src/features/recipes/additionalVendorBeans.json" with {type:"json"};
import publicIds from "../../../src/features/recipes/verifiedPublicRecipeIds.json" with {type:"json"};
import {historicalRecipeProof,checkHistoricalReference} from "./verified-history-recipe-source.mjs";
import {recipeFormView} from "./owner-library-form-mapping.mjs";
import {requireAccountRecordScope,accountOwnsRecord} from "./account-record-scope.mjs";
const need=(v,c="RECIPE_SOURCE_INVALID")=>{if(!v)throw Error(c);};
const id=v=>typeof v==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(v);
const digest=x=>createHash("sha256").update(canonicalJson(x),"utf8").digest("hex");
const deviceFamily=id=>id==="DEV-BLUE-BOTTLE-DRIPPER"?"bluebottle":id==="DEV-HARIO-V60-CLASSIC"?"hario":["DEV-KALITA-WAVE-155","DEV-KALITA-WAVE-185"].includes(id)?"kalita":null;
const pour=raw=>["pour_over","pour-over","pourover","pour-over/v60","v60","hariov60","bluebottle","kalitawave","핸드드립"].includes(raw.trim().toLowerCase().replace(/\s+/g,""));
async function original(tx,owner,recipeId,versionId,versionNo,account){
 need((account?owner===undefined:id(owner))&&id(recipeId)&&id(versionId)&&Number.isSafeInteger(versionNo)&&versionNo>0);
 const parent=await tx.get("recipes",recipeId);
 need(parent?.recipe_id===recipeId&&(account?accountOwnsRecord(parent,account):parent.access_scope==="private"&&parent.owner_actor_id===owner),"RECIPE_SOURCE_FORBIDDEN");
 const version=await tx.get("recipe_versions",versionId);
 need(version?.recipe_version_id===versionId&&version.recipe_id===recipeId&&version.version===String(versionNo)&&version.version_status==="published"&&version.is_immutable===true,"RECIPE_SOURCE_VERSION_INVALID");
 const form=recipeFormView(parent,version);
 need(form&&form.versionNo===versionNo&&pour(form.brewMethod),"RECIPE_SOURCE_FORM_INVALID");
 return {parent,version,form};
}
function proof({kind,recipeId,versionId,versionNo,deviceId,parent,version,form}){
 return {contract:"BM-VERIFIED-RECIPE-SOURCE-1",kind,recipe_id:recipeId,recipe_version_id:versionId,version_no:versionNo,device_family:deviceFamily(deviceId),original_name:parent.recipe_name,original_dose_g:Number(form.doseG),original_contact_water_g:Number(form.contactWaterG),version_digest:digest(version),...(kind==="recommended_saved_recipe"?{candidate_id:"saved:"+versionId,ranking_status:"not_server_verified"}:{})};
}
function derivedProof(candidateId,deviceId){
 const family=deviceFamily(deviceId),candidate=candidateId.slice("derived:".length),suffix="__"+family;
 need(candidate.endsWith(suffix),"RECIPE_PUBLIC_SOURCE_INVALID");
 const profile=candidate.slice(0,-suffix.length);
 const g2=profile==="yirgacheffe_g2",product=additional.products.find(p=>p.id===profile);
 const ref=g2?"yirgacheffe":product?product.referenceProfileId:profile;
 const b=legacy.beans[ref],pair=legacy.pairs.find(p=>p.beanProfileId===ref&&p.dripperId===family);
 const preset=legacy.dripperPresets.find(p=>p.id===pair?.presetId);
 need(b&&pair&&preset&&b.dripperRecipes?.[family]?.presetId===preset.id&&preset.dripper===family&&Number.isFinite(preset.coffeeDoseG)&&preset.coffeeDoseG>0&&Number.isFinite(preset.waterAmountG)&&preset.waterAmountG>0,"RECIPE_PUBLIC_SOURCE_INVALID");
 const ratio=typeof b.defaultRatio==="number"?b.defaultRatio:preset.ratio;
 need(Number.isFinite(ratio)&&ratio>0,"RECIPE_PUBLIC_SOURCE_INVALID");
 const name=g2?"에티오피아 예가체프 G2 하이커머셜":product?product.productName:b.name;
 const labels={hario:"HARIO V60",bluebottle:"Blue Bottle Dripper",kalita:"Kalita Wave"};
 const identity={profile,reference_profile:ref,bean:b,preset,product:product??null,g2};
 return {contract:"BM-VERIFIED-RECIPE-SOURCE-1",kind:"recommended_public_derived",candidate_id:candidateId,device_family:family,original_name:name+" × "+labels[family],original_dose_g:preset.coffeeDoseG,original_reference_water_g:Math.round(preset.coffeeDoseG*ratio*10)/10,original_water_basis:"derived_reference_calculated",source_revision:legacy.source.blob_sha+":"+preset.id,version_digest:digest(identity),reference_profile_id:ref,reference_scope:"calculated_starting_point_only",ranking_status:"not_server_verified"};
}
function publicProof(candidateId,deviceId){
 need(publicIds.includes(candidateId),"RECIPE_SOURCE_RECOMMENDATION_UNSUPPORTED");
 if(candidateId.startsWith("derived:"))return derivedProof(candidateId,deviceId);
 const r=legacy.dripperPresets.find(x=>"original:"+x.id===candidateId);
 need(r&&r.dripper===deviceFamily(deviceId)&&r.requiresSpecialEquipment!==true&&Number.isFinite(r.coffeeDoseG)&&r.coffeeDoseG>0&&Number.isFinite(r.waterAmountG)&&r.waterAmountG>0,"RECIPE_PUBLIC_SOURCE_INVALID");
 return {contract:"BM-VERIFIED-RECIPE-SOURCE-1",kind:"recommended_public_original",candidate_id:candidateId,device_family:r.dripper,original_name:r.name,original_dose_g:r.coffeeDoseG,original_reference_water_g:r.waterAmountG,original_water_basis:"legacy_reference_water_not_verified_contact",source_revision:legacy.source.blob_sha,version_digest:digest(r),ranking_status:"not_server_verified"};
}
export async function resolveRecipeSource({tx,owner,accountOwner,source,deviceId}){
 const account=accountOwner===undefined?null:requireAccountRecordScope(accountOwner);
 need(!account||owner===undefined);
 if(source?.kind==="manual")return null;
 need(!!deviceFamily(deviceId));
 let recipeId,versionId,versionNo,kind;
 if(source?.kind==="saved_recipe"){
  need(Object.keys(source).sort().join(",")==="kind,name,recipeId,recipeVersionId,versionNo");
  ({recipeId,recipeVersionId:versionId,versionNo}=source);kind="saved_recipe";
 }else if(source?.kind==="recommendation_reference"){
  const r=source.reference;
  if(r?.candidateKind==="personal_history"){
   const p=await historicalRecipeProof({tx,owner:account?account.legacyRecordOwnerId:owner,accountOwner:account??undefined,candidateId:r.candidateId,family:deviceFamily(deviceId)});checkHistoricalReference(r,p);return p;
  }
  if(r?.candidateKind==="public_reference"){
   const p=publicProof(r.candidateId,deviceId);
   need(r.sourceRevision===p.source_revision&&r.deviceFamily===p.device_family&&r.name===p.original_name&&r.originalDoseG===p.original_dose_g&&r.originalWater?.value===p.original_reference_water_g&&r.originalWater.unit==="g"&&r.originalWater.basis===p.original_water_basis,"RECIPE_SOURCE_REFERENCE_MISMATCH");
   return p;
  }
  need(r?.candidateKind==="saved_recipe","RECIPE_SOURCE_RECOMMENDATION_UNSUPPORTED");
  need(typeof r.sourceRevision==="string"&&r.sourceRevision.length<=350);
  const parts=r.sourceRevision.split(":");need(parts.length===3&&/^[1-9][0-9]*$/.test(parts[2]));
  [recipeId,versionId]=parts;versionNo=Number(parts[2]);kind="recommended_saved_recipe";
  need(r.candidateId==="saved:"+versionId&&r.deviceFamily===deviceFamily(deviceId));
 }else throw Error("RECIPE_SOURCE_UNSUPPORTED");
 const data=await original(tx,owner,recipeId,versionId,versionNo,account);
 if(kind==="saved_recipe")need(source.name===data.parent.recipe_name,"RECIPE_SOURCE_LABEL_MISMATCH");
 else {const r=source.reference;
  need(r.name===data.parent.recipe_name+" · v"+versionNo&&r.originalDoseG===Number(data.form.doseG)&&r.originalWater?.value===Number(data.form.contactWaterG)&&r.originalWater.unit==="g"&&r.originalWater.basis==="saved_plan_reference","RECIPE_SOURCE_REFERENCE_MISMATCH");
 }
 return proof({kind,recipeId,versionId,versionNo,deviceId,...data});
}
export async function reverifyRecipeSource({tx,owner,accountOwner,stored,deviceId}){
 const account=accountOwner===undefined?null:requireAccountRecordScope(accountOwner);
 need(!account||owner===undefined);
 need(stored?.contract==="BM-VERIFIED-RECIPE-SOURCE-1"&&deviceFamily(deviceId));
 if(stored.kind==="recommended_private_history"){
  const expected=await historicalRecipeProof({tx,owner:account?account.legacyRecordOwnerId:owner,accountOwner:account??undefined,candidateId:stored.candidate_id,family:deviceFamily(deviceId)});need(canonicalJson(stored)===canonicalJson(expected),"RECIPE_SOURCE_CHANGED");return expected;
 }
 if(["recommended_public_original","recommended_public_derived"].includes(stored.kind)){
  const expected=publicProof(stored.candidate_id,deviceId);
  need(canonicalJson(stored)===canonicalJson(expected),"RECIPE_SOURCE_CHANGED");return expected;
 }
 need(["saved_recipe","recommended_saved_recipe"].includes(stored.kind));
 const data=await original(tx,owner,stored.recipe_id,stored.recipe_version_id,stored.version_no,account);
 const expected=proof({kind:stored.kind,recipeId:stored.recipe_id,versionId:stored.recipe_version_id,versionNo:stored.version_no,deviceId,...data});
 need(canonicalJson(stored)===canonicalJson(expected),"RECIPE_SOURCE_CHANGED");
 return expected;
}
