import {buildCleverReviewCandidates} from "./cleverReferenceCatalog";
import {DRIPPER_ORIGINAL_PRESETS,BARISTA_PRESETS} from "./originalRecipeCatalog.ts";
import {REVIEWED_ORIGINAL_SOURCES} from "./reviewedOriginalSources";
import {beanSearchKey} from "./preferredVendorBeans";
import {ACTIVE_DRIPPER_RECIPE_CANDIDATES} from "./beanDripperRecipeCombinations";
import type {HistoryRecord,RecordedValue} from "../brewlog/BrewLogPage";
import type {RecipeView} from "../slice1/slice1Types";
import type {SearchCandidate,BeanScope} from "./recipeSimilarity";
const positive=(x:unknown):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>0;
const positiveOrNull=(x:unknown)=>positive(x)?x:null;
const readMass=(x:RecordedValue|undefined)=>x?.unit==="g"&&positive(x.value)&&["recorded","reported_measured","reported_actual","reported_execution"].includes(x.value_origin)?x.value:null;
export function buildPublicReviewCandidates():SearchCandidate[]{
 const originals=[...DRIPPER_ORIGINAL_PRESETS,...BARISTA_PRESETS].map(raw=>{
  const r=raw as unknown as Record<string,unknown>;
  const dose=positiveOrNull(r.coffeeDoseG??r.coffeeDose),water=positiveOrNull(r.waterAmountG??r.waterAmount);
  const dripper=typeof r.dripper==="string"?r.dripper:null;
  const ordinary=dripper!==null&&["hario","bluebottle","kalita"].includes(dripper)&&r.requiresSpecialEquipment!==true;
  const reviewed=ordinary?REVIEWED_ORIGINAL_SOURCES[String(r.id)]:undefined;
  return {id:"original:"+String(r.id),title:String(r.name??r.recipeName??r.id),kind:"public_reference" as const,beanScope:reviewed?.scope??{kind:"unknown" as const},deviceFamily:dripper,doseG:dose,ratio:dose!==null&&water!==null?water/dose:null,compatibility:ordinary?"family_reference" as const:"incompatible" as const,sourceGrade:reviewed?.grade??"S5" as const,sourceGradeVerified:!!reviewed,sourceReviewNote:reviewed?.basis};
 });
 const derived=ACTIVE_DRIPPER_RECIPE_CANDIDATES.map(r=>({id:"derived:"+r.id,title:r.title,kind:"public_reference" as const,beanScope:{kind:"exact" as const,components:[{beanKey:beanSearchKey(r.beanProfileId),ratioBp:10000}]},deviceFamily:r.dripperId,doseG:r.doseG,ratio:r.effectiveWaterG/r.doseG,compatibility:"family_reference" as const,sourceGrade:"S5" as const,sourceGradeVerified:false}));
 return [...originals,...derived,...buildCleverReviewCandidates()];
}
// Callers must obtain records from a verified owner-scoped repository.
// A mapping is an explicitly reviewed identity/application link, NOT an
// inferred match from a bean name, a dripper name, or a purchase label.
export type ReviewedConditionLink=Readonly<{
 recordId:string;beanScope:BeanScope;deviceFamily:string;
 compatibility:"family_reference"|"verified_compatible";
}>;
export function historicalReviewCandidate(r:HistoryRecord,link?:ReviewedConditionLink):SearchCandidate{
 if(link&&link.recordId!==r.historical_brew_id)throw Error("HISTORY_LINK_MISMATCH");
 const c=r.content,dose=readMass(c.dose),water=readMass(c.water);
 const rating=c.sensory.overall_rating;
 const personal=rating?.value_origin==="reported_subjective"&&typeof rating.value==="number"&&Number.isFinite(rating.value)&&rating.value>=0&&rating.value<=5&&Math.abs(rating.value*10-Math.round(rating.value*10))<1e-8?rating.value:null;
 return {id:"history:"+r.historical_brew_id,title:c.bean_label_raw??"원두 미확인",kind:"personal_history",beanScope:link?.beanScope??{kind:"unknown"},deviceFamily:link?.deviceFamily??null,doseG:dose,ratio:dose!==null&&water!==null?water/dose:null,compatibility:link?.compatibility??"unknown",legacyOverall:personal};
}
export function savedRecipeReviewCandidate(recipe:RecipeView,link?:ReviewedConditionLink):SearchCandidate|null{
 const v=recipe.versions.at(-1);if(!v)return null;
 if(link&&link.recordId!==v.id)throw Error("VERSION_LINK_MISMATCH");
 const parse=(s:string)=>/^\d+(?:\.\d+)?$/.test(s.trim())?positiveOrNull(Number(s)):null;
 const dose=parse(v.doseG),water=parse(v.contactWaterG);
 return {id:"saved:"+v.id,title:recipe.name+" · v"+v.versionNo,kind:"saved_recipe",beanScope:link?.beanScope??{kind:"unknown"},deviceFamily:link?.deviceFamily??null,doseG:dose,ratio:dose!==null&&water!==null?water/dose:null,compatibility:link?.compatibility??"unknown",legacyOverall:null};
}
