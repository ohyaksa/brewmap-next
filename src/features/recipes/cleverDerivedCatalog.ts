import data from "./cleverDerivedCatalog.json";
import {LEGACY_BEAN_PROFILES} from "./originalRecipeCatalog";
import {preferredBeanLabel} from "./preferredVendorBeans";
import type {CleverSize,RoastScenario,CleverScenario} from "../brewiq/cleverScenarioModel";
import {buildAnalysisDraft,type AnalysisDraft} from "../brewiq/analysisDraft";
export const CLEVER_DERIVED_COUNT=data.recipes.length;
export const CLEVER_BEAN_OPTIONS=Object.freeze(Object.entries(LEGACY_BEAN_PROFILES).map(([key,b])=>({key,label:preferredBeanLabel(key,b.name),roastScope:b.roastLevel})));
export const CLEVER_DERIVED_POLICY=data.contract_version;
export function findCleverDerived(bean:string,size:CleverSize,roast:RoastScenario){
 const recipe=data.recipes.find(r=>r.applicability_scope.legacy_bean_profile_id===bean&&r.applicability_scope.device_size===size&&r.applicability_scope.roast_scenario===roast);
 const version=recipe&&data.recipe_versions.find(v=>v.recipe_version_id===recipe.current_version_id);
 return recipe&&version?{recipe,version}:null;
}
export function cleverDerivedById(id:string){
 const r=data.recipes.find(r=>"clever-derived:"+r.recipe_id===id);
 return r?findCleverDerived(r.applicability_scope.legacy_bean_profile_id,r.applicability_scope.device_size as CleverSize,r.applicability_scope.roast_scenario as RoastScenario):null;
}
type Item=NonNullable<ReturnType<typeof findCleverDerived>>;
export function cleverDerivedScenario(item:Item):CleverScenario{
 const {recipe,version}=item,p=version.parameters;
 return Object.freeze({size:recipe.applicability_scope.device_size as CleverSize,roast:recipe.applicability_scope.roast_scenario as RoastScenario,doseG:Number(p.dose.effective.value),waterG:Number(p.water_total.effective.value),temperatureC:Number(p.water_temperature.effective.value),standardD:Number(p.grind.effective.value),immersionS:version.data_provenance.immersion_scenario_s,drawdownS:version.data_provenance.drawdown_scenario_s,bypassG:0});
}
export function cleverDerivedAnalysis(item:Item):AnalysisDraft{
 const p=cleverDerivedScenario(item);
 return buildAnalysisDraft({brewMethod:"CLEVER",doseG:String(p.doseG),contactWaterG:String(p.waterG),bypassWaterG:"0",waterTempC:String(p.temperatureC),brewTimeSeconds:String(p.immersionS+p.drawdownS),grinderSetting:String(p.standardD),grinderScale:"standard_d",equipmentNote:item.recipe.device_id},{kind:"catalog_reference",candidateId:"clever-derived:"+item.recipe.recipe_id,name:item.recipe.recipe_name});
}
