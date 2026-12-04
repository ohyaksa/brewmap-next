// Transfer a ranked review reference to a new plan. Original source amounts
// remain provenance, not actual observations or execution-ready instructions.
import {DRIPPER_ORIGINAL_PRESETS,BARISTA_PRESETS,LEGACY_RECIPE_CATALOG_SOURCE} from "./originalRecipeCatalog";
import {ACTIVE_DRIPPER_RECIPE_CANDIDATES} from "./beanDripperRecipeCombinations";
import {buildPublicReviewCandidates,historicalReviewCandidate,savedRecipeReviewCandidate,type ReviewedConditionLink} from "./recommendationCandidates";
import {reviewRecipeCandidates,type SearchCandidate,type SearchConditions} from "./recipeSimilarity";
import type {HistoryRecord} from "../brewlog/BrewLogPage";
import type {RecipeView} from "../slice1/slice1Types";
import {buildAnalysisDraft,type AnalysisDraft,type RecommendationReference} from "../brewiq/analysisDraft";
type Ranked=ReturnType<typeof reviewRecipeCandidates>["ranked"][number];
type Context=Readonly<{query:SearchConditions;ranked:Ranked;history:readonly HistoryRecord[];historyLinks?:ReadonlyMap<string,ReviewedConditionLink>;saved:readonly RecipeView[];savedLinks?:ReadonlyMap<string,ReviewedConditionLink>}>;
export type TransferReference=Omit<RecommendationReference,"transferMode">;
const positive=(x:unknown):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>0;
const clean=(x:unknown)=>typeof x==="string"?x:"";
function reject():never{throw Error("추천 후보의 원본 조건 또는 연결을 다시 확인해 주세요.");}
export function resolveTransferReference({query,ranked,history,historyLinks,saved,savedLinks}:Context):TransferReference{
 const c=ranked.candidate;
 if(!ranked.match.eligible||!positive(c.doseG)||!["bluebottle","hario","kalita"].includes(c.deviceFamily??"")||c.beanScope.kind==="unknown")return reject();
 let water:RecommendationReference["originalWater"],revision:string,note:string;
 let current:SearchCandidate=c;
 if(c.kind==="public_reference"){const original=buildPublicReviewCandidates().find(x=>x.id===c.id);if(!original)return reject();current=original;}
 if(c.id.startsWith("original:")&&c.kind==="public_reference"){
  const r=[...DRIPPER_ORIGINAL_PRESETS,...BARISTA_PRESETS].find(x=>x.id===c.id.slice(9));
  if(!r||r.dripper!==c.deviceFamily||("requiresSpecialEquipment" in r&&r.requiresSpecialEquipment===true))return reject();
  const raw=r as unknown as Record<string,unknown>;
  const rawDose=raw.coffeeDoseG??raw.coffeeDose,rawWater=raw.waterAmountG??raw.waterAmount;
  if(rawDose!==c.doseG||!positive(rawWater))return reject();
  water={value:rawWater,unit:"g",basis:"legacy_reference_water_not_verified_contact"};
  revision=LEGACY_RECIPE_CATALOG_SOURCE.sourceBlobSha;
  const temp=raw.temperatureC??(raw.temperature as {recommendedC?:unknown}|null|undefined)?.recommendedC;
  note="원본 안내: 수온 "+(typeof temp==="number"&&Number.isFinite(temp)?temp+"°C":"미기록")+" / "+clean(r.grindGuidance)+" / 단계·장비 호환 미검증";
 }else if(c.id.startsWith("derived:")&&c.kind==="public_reference"){
  const r=ACTIVE_DRIPPER_RECIPE_CANDIDATES.find(x=>x.id===c.id.slice(8));
  if(!r||r.dripperId!==c.deviceFamily||r.doseG!==c.doseG||!positive(r.effectiveWaterG))return reject();
  water={value:r.effectiveWaterG,unit:"g",basis:"derived_reference_calculated"};
  revision=LEGACY_RECIPE_CATALOG_SOURCE.sourceBlobSha+":"+r.sourcePresetId;
  note="파생 시작값: 수온 "+String(r.effectiveTemperatureC??"미기록")+"°C / "+r.grindGuidance+" / 추출 실측·단계 미검증";
 }else if(c.id.startsWith("history:")&&c.kind==="personal_history"){
  const id=c.id.slice(8),r=history.find(x=>x.historical_brew_id===id) as (HistoryRecord&{record_content_sha256?:string})|undefined;
  const link=historyLinks?.get(id);
  if(!r||!link||typeof r.record_content_sha256!=="string"||!/^[a-f0-9]{64}$/.test(r.record_content_sha256))return reject();
  current=historicalReviewCandidate(r,link);
  water={value:r.content.water.value,unit:r.content.water.unit,basis:r.content.water.value_origin};
  revision=r.record_content_sha256;
  note="과거 기록: "+r.recorded_date+" / "+(r.content.grinder_label_raw??"그라인더 미기록")+" "+String(r.content.native_setting_raw??"")+" / 당시 실측·평가·단계는 새 분석으로 복사하지 않음";
 }else if(c.id.startsWith("saved:")&&c.kind==="saved_recipe"){
  const recipe=saved.find(x=>x.versions.at(-1)?.id===c.id.slice(6)),v=recipe?.versions.at(-1);
  if(!recipe||!v)return reject();
  const link=savedLinks?.get(v.id);
  if(!link)return reject();
  const reviewed=savedRecipeReviewCandidate(recipe,link);if(!reviewed)return reject();current=reviewed;
  if(Number(v.doseG)!==c.doseG||c.ratio===null||!positive(Number(v.contactWaterG))||Number(v.contactWaterG)/Number(v.doseG)!==c.ratio)return reject();
  water={value:Number(v.contactWaterG),unit:"g",basis:"saved_plan_reference"};
  revision=recipe.id+":"+v.id+":"+v.versionNo;
  note="저장 버전 v"+v.versionNo+" / "+v.brewMethod+" / 사용자가 이번 화면에서 확인한 원두·장비 적용 범위이며 원래 원두·LOT의 증거가 아닙니다. 원본 추출 계획, 실측 아님";
 }else return reject();
 const latest=reviewRecipeCandidates(query,[current]).ranked[0];
 if(!latest||latest.candidate.id!==c.id||latest.match.similarity!==ranked.match.similarity||latest.score.index!==ranked.score.index||latest.score.basis!==ranked.score.basis||latest.score.policyVersion!==ranked.score.policyVersion||latest.match.policyVersion!==ranked.match.policyVersion||current.doseG!==c.doseG||current.ratio!==c.ratio||current.deviceFamily!==c.deviceFamily||current.title!==c.title||JSON.stringify(current.beanScope)!==JSON.stringify(c.beanScope))return reject();
 return {candidateId:c.id,name:c.title,candidateKind:c.kind,deviceFamily:c.deviceFamily as TransferReference["deviceFamily"],originalDoseG:c.doseG,originalWater:water,originalBeanScope:c.beanScope.kind,originalComponents:c.beanScope.kind==="exact"?c.beanScope.components:[],selectedComponents:query.components,searchDoseG:query.doseG,searchRatio:query.ratio,rankingPolicy:ranked.score.policyVersion,similarityPolicy:ranked.match.policyVersion,similarity:ranked.match.similarity,bri:ranked.score.index,scoreBasis:ranked.score.basis,sourceRevision:revision,originalConditionsNote:note};
}
export function referenceContactWater(ref:TransferReference):number|null{
 const w=ref.originalWater;
 const eligible=ref.candidateKind==="public_reference"?["legacy_reference_water_not_verified_contact","derived_reference_calculated"].includes(w.basis):ref.candidateKind==="personal_history"?["recorded","reported_measured","reported_actual","reported_execution"].includes(w.basis):w.basis==="saved_plan_reference";
 return eligible&&w.unit==="g"&&positive(w.value)?w.value:null;
}
export function searchWater(ref:TransferReference):number|null{
 if(ref.searchRatio===null)return null;
 const n=Math.round(ref.searchDoseG*ref.searchRatio*10)/10;
 return positive(n)?n:null;
}
export function buildRecommendationAnalysis(ref:TransferReference,input:{doseG:string;contactWaterG:string;confirmed:boolean;transferMode:RecommendationReference["transferMode"]}):AnalysisDraft{
 if(!input.confirmed)throw Error("새 추출 계획의 접촉수량과 원두 구성을 확인해 주세요.");
 if(input.transferMode==="confirmed_reference"&&(Number(input.doseG)!==ref.originalDoseG||referenceContactWater(ref)!==Number(input.contactWaterG)))return reject();
 if(input.transferMode==="confirmed_search"&&(Number(input.doseG)!==ref.searchDoseG||searchWater(ref)!==Number(input.contactWaterG)))return reject();
 // Other unverified reference fields stay in provenance text, not plan inputs.
 return buildAnalysisDraft({brewMethod:"POUR_OVER",doseG:input.doseG,contactWaterG:input.contactWaterG,bypassWaterG:"",waterTempC:"",brewTimeSeconds:"",grinderSetting:"",grinderScale:"",equipmentNote:ref.deviceFamily},{kind:"recommendation_reference",reference:{...ref,transferMode:input.transferMode}});
}
