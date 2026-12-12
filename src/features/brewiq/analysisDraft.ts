// In-memory analysis input only. This is NOT a persisted CalculationInputSnapshot
// or a BrewSession plan_snapshot. No execution authority is conferred.
import type {ManualRecipeInput,RecipeInput} from "../recipes/recipeValidation";
import {validateManualRecipeInput} from "../recipes/recipeValidation";
export type BrewMethod="POUR_OVER"|"AEROPRESS"|"MOKA_POT"|"CLEVER";
export type RecommendationComponent=Readonly<{beanKey:string;ratioBp:number}>;
export type RecommendationReference=Readonly<{
 candidateId:string; name:string; candidateKind:"personal_history"|"saved_recipe"|"public_reference";
 deviceFamily:"bluebottle"|"hario"|"kalita"; originalDoseG:number;
 originalWater:Readonly<{value:number|null;unit:string|null;basis:string}>;
 originalBeanScope:"exact"|"general_applicable"; originalComponents:readonly RecommendationComponent[];
 selectedComponents:readonly RecommendationComponent[]; searchDoseG:number; searchRatio:number|null;
 rankingPolicy:string; similarityPolicy:string; similarity:number; bri:number; scoreBasis:string;
 sourceRevision:string; transferMode:"confirmed_reference"|"confirmed_search"|"manual_adjustment";
 originalConditionsNote:string;
}>;
export type AnalysisSource=
 | {kind:"manual"}
 | {kind:"saved_recipe";recipeId:string;recipeVersionId:string;versionNo:number;name:string}
 | {kind:"catalog_reference";candidateId:string;name:string}
 | {kind:"recommendation_reference";reference:RecommendationReference};
export type AnalysisDraft=Readonly<{
 source:Readonly<AnalysisSource>; brewMethod:BrewMethod; rawBrewMethod:string;
 doseG:number; contactWaterG:number; bypassWaterG:number|null;
 waterTempC:number|null; brewTimeSeconds:number|null;
 grinderSetting:string|null;grinderScale:string|null;equipmentNote:string|null;
}>;
// Only explicit, unambiguous supported dripper labels; never infer from recipe name.
export function explicitRecipeDripper(raw:string):"bluebottle"|"hario"|"kalita"|undefined{
 const s=raw.trim().toLowerCase().replace(/\s+/g," ");
 if(["blue bottle","bluebottle","블루보틀","블루 보틀"].includes(s))return "bluebottle";
 if(["v60","hario v60","하리오 v60","하리오v60","pour-over / v60"].includes(s))return "hario";
 if(["kalita wave","칼리타 웨이브","칼리타웨이브"].includes(s))return "kalita";
 return undefined;
}
export function normalizeAnalysisMethod(raw:string):BrewMethod|null{
 const s=raw.trim().toLowerCase().replace(/\s+/g," ");
 if(explicitRecipeDripper(raw)||["pour_over","pour-over","pour over","핸드드립","핸드 드립","푸어오버","푸어 오버"].includes(s))return "POUR_OVER";
 if(["clever","clever dripper","클레버"].includes(s))return "CLEVER";
 if(["aeropress","aero press","에어로프레스"].includes(s))return "AEROPRESS";
 if(["moka_pot","moka pot","모카포트","모카 포트"].includes(s))return "MOKA_POT";
 return null;
}
const optional=(s:string)=>s.trim()===""?null:Number(s);
const textOrNull=(s:string)=>s.trim()===""?null:s;
function freezeRecommendation(r:RecommendationReference):RecommendationReference{
 const copy=(rows:readonly RecommendationComponent[])=>Object.freeze(rows.map(x=>Object.freeze({...x})));
 const validParts=(rows:readonly RecommendationComponent[])=>rows.length>=1&&rows.length<=3&&new Set(rows.map(x=>x.beanKey)).size===rows.length&&rows.every(x=>typeof x.beanKey==="string"&&x.beanKey.trim()&&Number.isInteger(x.ratioBp)&&x.ratioBp>0)&&rows.reduce((s,x)=>s+x.ratioBp,0)===10000;
 if(!r.candidateId.trim()||!r.sourceRevision.trim()||!["bluebottle","hario","kalita"].includes(r.deviceFamily)||!Number.isFinite(r.originalDoseG)||r.originalDoseG<=0||!validParts(r.selectedComponents)||!(r.originalBeanScope==="exact"?validParts(r.originalComponents):r.originalBeanScope==="general_applicable"&&r.originalComponents.length===0)||!Number.isFinite(r.searchDoseG)||r.searchDoseG<=0||(r.searchRatio!==null&&(!Number.isFinite(r.searchRatio)||r.searchRatio<=0))||![r.bri,r.similarity].every(x=>Number.isFinite(x)&&x>=0&&x<=100)||!["confirmed_reference","confirmed_search","manual_adjustment"].includes(r.transferMode))throw Error("추천 출처와 조건을 확인해 주세요.");
 if(r.originalWater.value!==null&&(!Number.isFinite(r.originalWater.value)||r.originalWater.value<0))throw Error("원본 물량을 확인해 주세요.");
 return Object.freeze({...r,originalWater:Object.freeze({...r.originalWater}),originalComponents:copy(r.originalComponents),selectedComponents:copy(r.selectedComponents)});
}
export function buildAnalysisDraft(values:ManualRecipeInput|RecipeInput,source:AnalysisSource):AnalysisDraft{
 const error=validateManualRecipeInput(values);
 if(error)throw Error(error);
 const brewMethod=normalizeAnalysisMethod(values.brewMethod);
 if(!brewMethod)throw Error("BrewIQ 지원 추출 방식을 명확하게 선택해 주세요.");
 const doseG=Number(values.doseG),contactWaterG=Number(values.contactWaterG),bypassWaterG=optional(values.bypassWaterG),waterTempC=optional(values.waterTempC),brewTimeSeconds=optional(values.brewTimeSeconds);
 if([doseG,contactWaterG,bypassWaterG,waterTempC,brewTimeSeconds].some(n=>n!==null&&!Number.isFinite(n)))throw Error("유한한 수치를 입력해 주세요.");
 if(source.kind==="saved_recipe"&&(!source.recipeId.trim()||!source.recipeVersionId.trim()||!Number.isInteger(source.versionNo)||source.versionNo<1))throw Error("레시피 버전 참조를 확인해 주세요.");
 if(source.kind==="catalog_reference"&&!source.candidateId.trim())throw Error("참고 레시피 ID를 확인해 주세요.");
 if(brewMethod==="CLEVER"&&(source.kind!=="catalog_reference"||!source.candidateId.startsWith("clever-derived:")))throw Error("클레버는 원두·배전도·규격별 파생 참고 레시피에서 연구 예측을 시작해 주세요.");
 if(source.kind==="recommendation_reference"&&brewMethod!=="POUR_OVER")throw Error("추천 드리퍼의 추출 방식은 푸어오버로 유지해 주세요.");
 const frozenSource=source.kind==="recommendation_reference"?Object.freeze({kind:source.kind,reference:freezeRecommendation(source.reference)}):Object.freeze({...source});
 return Object.freeze({source:frozenSource,brewMethod,rawBrewMethod:values.brewMethod,doseG,contactWaterG,bypassWaterG,waterTempC,brewTimeSeconds,grinderSetting:textOrNull(values.grinderSetting),grinderScale:textOrNull(values.grinderScale),equipmentNote:textOrNull(values.equipmentNote)});
}
export function editAnalysisDraft(draft:AnalysisDraft,values:{brewMethod:string;doseG:string;contactWaterG:string}):AnalysisDraft{
 return buildAnalysisDraft({brewMethod:values.brewMethod,doseG:values.doseG,contactWaterG:values.contactWaterG,bypassWaterG:draft.bypassWaterG===null?"":String(draft.bypassWaterG),waterTempC:draft.waterTempC===null?"":String(draft.waterTempC),brewTimeSeconds:draft.brewTimeSeconds===null?"":String(draft.brewTimeSeconds),grinderSetting:draft.grinderSetting??"",grinderScale:draft.grinderScale??"",equipmentNote:draft.equipmentNote??""},draft.source);
}
