// Read-only BRI review ranking for quick brew. Never infer a bean/lot identity
// from a label, or turn a source prior into an actual tasting score.
import {buildPublicReviewCandidates,historicalReviewCandidate,savedRecipeReviewCandidate,userReviewedSavedRecipeLink,type ReviewedConditionLink} from "../recipes/recommendationCandidates";
import {reviewRecipeCandidates,type SearchConditions,type SearchCandidate} from "../recipes/recipeSimilarity";
import {resolveTransferReference} from "../recipes/recommendationAnalysis";
import {beanSearchKey} from "../recipes/preferredVendorBeans";
import {ACTIVE_DRIPPER_RECIPE_CANDIDATES} from "../recipes/beanDripperRecipeCombinations";
import {DRIPPER_ORIGINAL_PRESETS,BARISTA_PRESETS} from "../recipes/originalRecipeCatalog";
import {quickDefaults,savedQuickParameters,nativeGrind,type QuickBean,type QuickSettings,type QuickParameters} from "./quickBrew";
import type {RecipeView} from "../slice1/slice1Types";
import type {HistoryRecord,RecordedValue} from "../brewlog/BrewLogPage";
import type {AnalysisSource} from "../brewiq/analysisDraft";
import {decimal} from "../brewiq/fullPlanReview";
export type SavedApplicability=Readonly<{beanKey:string;device:QuickSettings["device"];recipeId:string;versionId:string;versionNo:number}>;
export function validSavedApplicability(x:unknown):x is SavedApplicability{
 if(!x||typeof x!=="object")return false;
 const v=x as SavedApplicability;
 return [v.beanKey,v.recipeId,v.versionId].every(k=>typeof k==="string"&&k.length>0&&k.length<=512)&&["bluebottle","hario","kalita"].includes(v.device)&&Number.isSafeInteger(v.versionNo)&&v.versionNo>0;
}
export function quickQuery(bean:QuickBean,settings:QuickSettings):SearchConditions|null{
 const dose=decimal(settings.dose);
 if(dose===null||dose<5||dose>40)return null;
 // Raw historical name is not identity. It may receive an explicitly confirmed
 // saved applicability link, but never be auto-matched to a catalog profile.
 return {components:[{beanKey:bean.profileId?beanSearchKey(bean.profileId):bean.key,ratioBp:10000}],deviceFamily:settings.device,doseG:dose,ratio:null};
}
export type QuickRanked=ReturnType<typeof reviewRecipeCandidates>["ranked"][number];
export type QuickRecommendation=Readonly<{parameters:QuickParameters;basis:string;source:AnalysisSource;ranked:QuickRanked|null}>;
const bounded=(n:unknown,a:number,b:number):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>=a&&n<=b;
const recorded=(v:RecordedValue|null|undefined,unit:string)=>v?.unit===unit&&["recorded","reported_actual","reported_measured","reported_execution","user_confirmed_timing"].includes(v.value_origin)&&typeof v.value==="number"&&Number.isFinite(v.value)?v.value:null;
function applyCandidate(row:QuickRanked,base:QuickParameters,recipes:readonly RecipeView[],history:readonly HistoryRecord[]):QuickParameters|null{
 const c=row.candidate;
 if(!bounded(c.ratio,10,20))return null;
 if(c.kind==="saved_recipe"){
  const v=recipes.find(r=>r.versions.at(-1)?.id===c.id.slice(6))?.versions.at(-1);if(!v)return null;
  try{return savedQuickParameters(v,base);}catch{return null;}
 }
 if(c.kind==="personal_history"){
  const h=history.find(r=>r.historical_brew_id===c.id.slice(8));if(!h)return null;
  // Never reinterpret ambiguous legacy program time as actual duration.
  // Only verified water/bean data and documented bypass are transferred.
  const bypass=recorded(h.content.bypass_water,"g");
  if(!bounded(bypass,0,500))return null;
  const temperature=recorded(h.content.temperature_recorded,"°C");
  return {...base,ratio:c.ratio,bypass,temp:bounded(temperature,80,100)?temperature:base.temp};
 }
 if(c.id.startsWith("derived:")){
  const x=ACTIVE_DRIPPER_RECIPE_CANDIDATES.find(r=>r.id===c.id.slice(8));if(!x)return null;
  return {...base,ratio:c.ratio,temp:bounded(x.effectiveTemperatureC,80,100)?x.effectiveTemperatureC:base.temp};
 }
 if(c.id.startsWith("original:")){
  const x=[...DRIPPER_ORIGINAL_PRESETS,...BARISTA_PRESETS].find(r=>r.id===c.id.slice(9));
  if(!x)return null;
  const raw=x as unknown as Record<string,unknown>,temp=raw.temperatureC??(raw.temperature as {recommendedC?:unknown}|undefined)?.recommendedC;
  return {...base,ratio:c.ratio,temp:bounded(temp,80,100)?temp:base.temp};
 }
 return null;
}
export function rankQuickRecommendations(bean:QuickBean,settings:QuickSettings,recipes:readonly RecipeView[],links:readonly SavedApplicability[],history:readonly HistoryRecord[]=[],historyLinks?:ReadonlyMap<string,ReviewedConditionLink>){
 const query=quickQuery(bean,settings);
 const fallback=quickDefaults(bean,settings);
 const source:AnalysisSource=fallback.candidateId?{kind:"catalog_reference",candidateId:"derived:"+fallback.candidateId,name:bean.label+" · 빠른 추출 참고"}:{kind:"manual"};
 const base:QuickRecommendation={parameters:fallback.parameters,basis:fallback.basis,source,ranked:null};
 if(!query)return {recommended:base,alternatives:[] as QuickRecommendation[]};
 const savedLinks=new Map<string,ReviewedConditionLink>();
 const privateCandidates:SearchCandidate[]=[];
 for(const recipe of recipes){
  const v=recipe.versions.at(-1);
  if(!v||!links.some(l=>l.beanKey===bean.key&&l.device===settings.device&&l.recipeId===recipe.id&&l.versionId===v.id&&l.versionNo===v.versionNo))continue;
  try{const link=userReviewedSavedRecipeLink(recipe,query,true);const row=savedRecipeReviewCandidate(recipe,link);if(row){savedLinks.set(v.id,link);privateCandidates.push(row);}}catch{/* Invalid or stale version excluded */}
 }
 for(const h of history){
  const link=historyLinks?.get(h.historical_brew_id);
  if(!link)continue;
  try{privateCandidates.push(historicalReviewCandidate(h,link));}catch{/* Invalid link excluded */}
 }
 const seen=new Set<string>();
 const rows=[...privateCandidates,...buildPublicReviewCandidates()].filter(c=>{if(seen.has(c.id))return false;seen.add(c.id);return c.deviceFamily===settings.device&&c.ratio!==null;});
 const ranked=reviewRecipeCandidates(query,rows).ranked;
 const alternatives:QuickRecommendation[]=[];
 for(const row of ranked){
  const parameters=applyCandidate(row,base.parameters,recipes,history);
  if(!parameters||nativeGrind(parameters.d,settings.grinder)===null)continue;
  try{
   const reference=resolveTransferReference({query,ranked:row,history,historyLinks,saved:recipes,savedLinks});
   alternatives.push({parameters,basis:row.candidate.title+" · BRI "+row.score.index.toFixed(1)+" · 유사도 "+row.match.similarity.toFixed(1)+"% · 새 4단계 참고 계획",source:{kind:"recommendation_reference",reference:{...reference,transferMode:"manual_adjustment"}},ranked:row});
  }catch{/* Missing provenance: do not recommend */}
 }
 const remembered=settings.personal.some(p=>p.key===bean.key&&p.device===settings.device);
 return {recommended:remembered?{...base,source:{kind:"manual"} as const}:alternatives[0]??base,alternatives};
}
