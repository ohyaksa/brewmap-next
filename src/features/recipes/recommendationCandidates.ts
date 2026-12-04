import {buildCleverReviewCandidates} from "./cleverReferenceCatalog";
import {DRIPPER_ORIGINAL_PRESETS,BARISTA_PRESETS} from "./originalRecipeCatalog.ts";
import {REVIEWED_ORIGINAL_SOURCES} from "./reviewedOriginalSources";
import {beanSearchKey} from "./preferredVendorBeans";
import {ACTIVE_DRIPPER_RECIPE_CANDIDATES} from "./beanDripperRecipeCombinations";
import type {HistoryRecord,RecordedValue} from "../brewlog/BrewLogPage";
import type {RecipeView} from "../slice1/slice1Types";
import type {SearchCandidate,BeanScope,SearchConditions} from "./recipeSimilarity";
import {normalizeAnalysisMethod} from "../brewiq/analysisDraft";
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
 if(link&&(link.recordId!==v.id||normalizeAnalysisMethod(v.brewMethod)!=="POUR_OVER"||!["hario","bluebottle","kalita"].includes(link.deviceFamily)))throw Error("VERSION_LINK_MISMATCH");
 const parse=(s:string)=>/^\d+(?:\.\d+)?$/.test(s.trim())?positiveOrNull(Number(s)):null;
 const dose=parse(v.doseG),water=parse(v.contactWaterG);
 return {id:"saved:"+v.id,title:recipe.name+" · v"+v.versionNo,kind:"saved_recipe",beanScope:link?.beanScope??{kind:"unknown"},deviceFamily:link?.deviceFamily??null,doseG:dose,ratio:dose!==null&&water!==null?water/dose:null,compatibility:link?.compatibility??"unknown",legacyOverall:null};
}

// Explicit user applicability review, not a canonical BeanMaster or LOT mapping.
// Never infer a saved recipe's original bean or equipment from free text.
export function userReviewedSavedRecipeLink(recipe:RecipeView,query:SearchConditions,confirmed:boolean):ReviewedConditionLink{
 const v=recipe.versions.at(-1);
 if(!confirmed||!v||normalizeAnalysisMethod(v.brewMethod)!=="POUR_OVER"||!["hario","bluebottle","kalita"].includes(query.deviceFamily))throw Error("저장 레시피의 적용 범위를 확인해 주세요.");
 const parts=query.components;
 if(parts.length<1||parts.length>3||new Set(parts.map(x=>x.beanKey)).size!==parts.length||parts.some(x=>!x.beanKey.trim()||!Number.isInteger(x.ratioBp)||x.ratioBp<=0)||parts.reduce((s,x)=>s+x.ratioBp,0)!==10000)throw Error("원두 구성이 올바르지 않습니다.");
 return Object.freeze({recordId:v.id,beanScope:Object.freeze({kind:"exact" as const,components:Object.freeze(parts.map(x=>Object.freeze({...x})))}),deviceFamily:query.deviceFamily,compatibility:"family_reference" as const});
}
