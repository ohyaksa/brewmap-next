import data from "./cleverDerivedCatalog.json";
import extra from "./cleverAdditionalDerivedCatalog.json";
import g2data from "./cleverG2DerivedCatalog.json";
import {ACTIVE_BEAN_OPTIONS} from "./activeBeanOptions";
import {preferredBeanLabel} from "./preferredVendorBeans";
import type {CleverSize,RoastScenario,CleverScenario} from "../brewiq/cleverScenarioModel";
import {buildAnalysisDraft,type AnalysisDraft} from "../brewiq/analysisDraft";
const recipes=[...data.recipes,...g2data.recipes,...extra.recipes];
const versions=[...data.recipe_versions,...g2data.recipe_versions,...extra.recipe_versions];
export const CLEVER_DERIVED_COUNT=recipes.length;
export const CLEVER_BEAN_OPTIONS=Object.freeze(ACTIVE_BEAN_OPTIONS.map(b=>({key:b.key,label:preferredBeanLabel(b.key,b.name),roastScope:b.roastScope})));
export const CLEVER_DERIVED_POLICY=data.contract_version;
// All three JSON catalogs have distinct inferred object types. Validate the
// optional active key explicitly rather than asserting an unknown value is a string.
export function cleverBeanProfileId(scope:{legacy_bean_profile_id:string;active_bean_profile_id?:unknown}):string{
 const key="active_bean_profile_id" in scope?scope.active_bean_profile_id:scope.legacy_bean_profile_id;
 if(typeof key!=="string"||!key.trim())throw Error("CLEVER_BEAN_PROFILE_ID_INVALID");
 return key;
}
export function findCleverDerived(bean:string,size:CleverSize,roast:RoastScenario){
 const recipe=recipes.find(r=>cleverBeanProfileId(r.applicability_scope)===bean&&r.applicability_scope.device_size===size&&r.applicability_scope.roast_scenario===roast);
 const version=recipe&&versions.find(v=>v.recipe_version_id===recipe.current_version_id);
 return recipe&&version?{recipe,version}:null;
}
export function cleverDerivedById(id:string){
 const r=recipes.find(r=>"clever-derived:"+r.recipe_id===id);
 return r?findCleverDerived(cleverBeanProfileId(r.applicability_scope),r.applicability_scope.device_size as CleverSize,r.applicability_scope.roast_scenario as RoastScenario):null;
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
