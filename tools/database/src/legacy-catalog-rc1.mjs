// Read-only legacy catalog migration. No network, Firebase or storage writes.
// Records are REVIEW_REQUIRED candidates, not approved catalog or executable recipes.
import {runMigrationDryRun} from "./migration-dry-run.js";
import {createHash} from "node:crypto";
const DEVICE_IDS=Object.freeze({bluebottle:"blue_bottle_pourover",hario:"hario_v60",kalita:"kalita_wave"});
const copy=x=>JSON.parse(JSON.stringify(x));
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const digest=x=>createHash("sha256").update(JSON.stringify(canonical(x))).digest("hex");
function checkedId(x){if(typeof x!=="string"||! /^[a-z0-9_]+$/.test(x))throw Object.assign(new Error("invalid source id"),{code:"SOURCE_ID_INVALID"});return x;}
function fv(value,unit=null,{calculated=false,range=false}={}){
 const known=value!==undefined&&value!==null;
 return {source:{value:known?copy(value):null,status:known?(range?"source_range":"source_reported"):"not_stated",unit,raw_text:known?JSON.stringify(value):null,evidence_refs:[]},effective:{value:known&&!range&&!calculated?copy(value):null,status:known&&!range&&!calculated?"source_reported":"not_yet_recorded",unit,policy_id:null}};
}
function provenance(kind,id,raw,source){return {source_blob_sha:source.blob_sha,source_path:source.path,source_repository:source.repository,source_data_version:source.sourceDataVersion,legacy_kind:kind,legacy_id:id,raw_sha256:digest(raw),verification_status:"legacy_source_unverified"};}
function candidateId(kind,id){return "legacy_"+kind+"_"+checkedId(id);}
export function mapBeanCandidate(raw,{source,createdAt}){
 const id=checkedId(raw.id);if(typeof raw.name!=="string"||!raw.name.trim())throw Error("missing name");
 const origin=Object.fromEntries(["country","region"].filter(k=>raw[k]!=null).map(k=>[k,fv(raw[k])]));
 return {bean_id:candidateId("bean",id),canonical_name:raw.name,origin,variety:raw.variety==null?[]:[fv(raw.variety)],process:raw.process==null?[]:[fv(raw.process)],verification_status:"legacy_unverified",source_evidence_refs:[],created_at:createdAt,status:"pending_review",legacy_provenance:provenance("bean",id,raw,source)};
}
function params(raw,derived=null){
 const dose=raw.coffeeDoseG??raw.coffeeDose,water=derived?.effectiveWaterG??raw.waterAmountG??raw.waterAmount;
 const temp=derived?.effectiveTemperatureC??raw.temperatureC??raw.temperature?.recommendedC;
 const time=raw.targetTime?.targetSec??raw.targetTimeRangeSec??raw.targetTime?.rangeSec;
 const originalWater=raw.waterAmountG??raw.waterAmount,originalTemp=raw.temperatureC??raw.temperature?.recommendedC;
 const result={dose:fv(dose,"g"),water_total:fv(originalWater,"g"),water_temperature:fv(originalTemp,"degC"),grind:fv(raw.grindGuidance),target_total_time:fv(time,"s",{range:Array.isArray(time)}),brew_ratio:fv(raw.ratio)};
 // A legacy rounded ratio is a source value, not authoritative executable ratio.
 if(typeof dose==="number"&&dose>0&&typeof water==="number"){
  result.brew_ratio.effective={value:water/dose,status:"calculated",unit:null,policy_id:null,derivation:"contact water g / dose g"};
 }
 if(derived){
  result.water_total.effective={value:water,status:"calculated",unit:"g",policy_id:null,derivation:"legacy bean default ratio × preset dose; candidate only"};
  result.water_temperature.effective={value:temp??null,status:temp==null?"not_yet_recorded":"source_reported",unit:"degC",policy_id:null,note:"Legacy bean recommended starting value; not verified for actual roast batch"};
 }
 return result;
}
function pair(raw,bean,dripper){
 const dose=raw.coffeeDoseG;
 if(!Number.isFinite(dose)||dose<=0||!Number.isFinite(raw.waterAmountG)||raw.waterAmountG<=0)throw Error("invalid preset amounts");
 const ratio=typeof bean.defaultRatio==="number"?bean.defaultRatio:raw.ratio;
 const water=Math.round(dose*ratio*10)/10;
 return {effectiveWaterG:water,effectiveTemperatureC:bean.recommendedTemperature?.startC??raw.temperatureC,dripper,ratio,sourceWaterG:raw.waterAmountG};
}
export function mapRecipeCandidate(raw,{source,kind="original",bean=null,dripper=null}){
 const originalId=checkedId(raw.id);
 const id=kind==="derived"?checkedId(bean.id)+"__"+checkedId(dripper):originalId;
 const recipeId=candidateId("recipe",id),versionId=recipeId+"_v1";
 const derived=kind==="derived"?pair(raw,bean,dripper):null;
 const device=DEVICE_IDS[derived?dripper:raw.dripper]??null;
 const name=raw.name??raw.recipeName;
 const category=derived?"converted":raw.recipeType==="roaster"?"roaster_specific":"standard_original";
 const prov=provenance(kind,id,derived?{preset:raw,bean,dripper}:raw,source);
 // S5 is provisional source grade for this unverified legacy copy, not a judgment of the original publisher.
 // Do not manufacture Source/Evidence IDs or executable stages from ambiguous legacy timing.
 const recipe={recipe_id:recipeId,recipe_name:derived?bean.name+" × "+dripper:name,recipe_family:"legacy_pour_over",recipe_kind:category,device_id:device,applicability_scope:{legacy_dripper:derived?dripper:raw.dripper,legacy_bean_profile_id:bean?.id??null},catalog_status:"pending_review",source_grade:"S5",source_refs:[],current_version_id:versionId,registration_basis:derived?"combined":"dripper_based"};
 const version={recipe_version_id:versionId,recipe_id:recipeId,version:"1",version_status:"reference_only",is_immutable:true,applicability_scope:copy(recipe.applicability_scope),parameters:params(raw,derived),pour_events:[],data_provenance:{...prov,legacy_pour_schedule:copy(raw.pourSchedule??[]),legacy_source_urls:[...new Set([raw.sourceUrl,raw.secondarySourceUrl,...(raw.sourceUrls??[])].filter(Boolean))],derived_candidate:derived,readiness_reason:"Source evidence, canonical IDs and time semantics require review; no executable stages generated"},testing_status:"not_tested",readiness_status:"reference_only"};
 return {recipe,version,blockers:["SOURCE_EVIDENCE_UNVERIFIED","CANONICAL_ID_CROSSWALK_REQUIRED","POUR_EVENT_SEMANTICS_UNVERIFIED",...(!device||raw.requiresSpecialEquipment?["SPECIAL_DEVICE_REQUIRED"]:[])]};
}
export function runLegacyCatalogRc1({fixture,createdAt,validateItem}){
 if(typeof validateItem!=="function")throw Error("schema validator required");
 if(typeof createdAt!=="string"||!Number.isFinite(Date.parse(createdAt)))throw Error("explicit timestamp required");
 if(fixture.source?.blob_sha!=="d9d68136ee45dbd315985ee56de6b30585cde075")throw Error("source revision mismatch");
 const before=digest(fixture);
 const beans=Object.values(fixture.beans);
 const originals=[...fixture.dripperPresets,...fixture.baristaPresets];
 const candidates=fixture.pairs.map(p=>{const bean=fixture.beans[p.beanProfileId],raw=fixture.dripperPresets.find(x=>x.id===p.presetId);if(!bean||!raw||bean.dripperRecipes?.[p.dripperId]?.presetId!==raw.id||p.id!==bean.id+"__"+p.dripperId)throw Error("pair reference mismatch");return {raw,bean,dripper:p.dripperId};});
 for(const rows of [beans,originals,fixture.pairs])if(new Set(rows.map(x=>x.id)).size!==rows.length)throw Error("duplicate source id");
 const check=(col,record)=>validateItem(col,record);
 const beanRun=runMigrationDryRun({sourceName:"legacy beans",records:beans,mapRecord:r=>mapBeanCandidate(r,{source:fixture.source,createdAt}),validateRecord:r=>check("bean_masters",r)});
 const recipeRun=(name,rows,fn)=>runMigrationDryRun({sourceName:name,records:rows,mapRecord:fn,validateRecord:r=>[...check("recipes",r.recipe),...check("recipe_versions",r.version)]});
 const originalRun=recipeRun("legacy originals",originals,r=>mapRecipeCandidate(r,{source:fixture.source}));
 const derivedRun=recipeRun("legacy derived candidates",candidates,r=>mapRecipeCandidate(r.raw,{source:fixture.source,kind:"derived",bean:r.bean,dripper:r.dripper}));
 const after=digest(fixture);if(before!==after)throw Error("source mutated");
 const runs=[beanRun,originalRun,derivedRun];return {mode:"DRY_RUN_ONLY",status:"REVIEW_REQUIRED",sourceFingerprint:before,sourceUnchanged:true,writeCount:0,sourceRecordCount:runs.reduce((n,r)=>n+r.sourceRecordCount,0),readyForReviewCount:runs.reduce((n,r)=>n+r.readyForReviewCount,0),rejectedCount:runs.reduce((n,r)=>n+r.rejectedCount,0),executionReadyCount:0,beans:beanRun,originals:originalRun,derived:derivedRun};
}
