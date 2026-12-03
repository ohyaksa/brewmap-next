// Single review catalog shared by app and DB-schema regression tests.
import data from "./cleverReferenceCatalog.json";
import type {SearchCandidate} from "./recipeSimilarity";
import type {SourceGrade} from "./weightedRecipeRanking";
export const CLEVER_DEVICE_OPTIONS=Object.freeze(data.brewing_devices.map(d=>({id:d.device_id,label:d.device_name+" · "+d.size.effective.value+"mL",filter:d.filter_family})));
export function cleverReference(id:string){
 const recipe=data.recipes.find(r=>"clever:"+r.recipe_id===id);
 const version=recipe&&data.recipe_versions.find(v=>v.recipe_version_id===recipe.current_version_id);
 return recipe&&version?{recipe,version}:null;
}
export function buildCleverReviewCandidates():SearchCandidate[]{
 return data.recipes.map(recipe=>{
  const version=data.recipe_versions.find(v=>v.recipe_version_id===recipe.current_version_id);
  if(!version)throw Error("CLEVER_VERSION_MISSING");
  const dose=Number(version.parameters.dose.effective.value),water=Number(version.parameters.water_total.effective.value);
  if(!Number.isFinite(dose)||dose<=0||!Number.isFinite(water)||water<=0)throw Error("CLEVER_MASS_INVALID");
  return {id:"clever:"+recipe.recipe_id,title:recipe.recipe_name,kind:"public_reference",beanScope:{kind:"general_applicable"},deviceFamily:recipe.device_id,doseG:dose,ratio:water/dose,compatibility:"family_reference",sourceGrade:recipe.source_grade as SourceGrade,sourceGradeVerified:true};
 });
}
