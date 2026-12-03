// In-memory analysis input only. This is NOT a persisted CalculationInputSnapshot
// or a BrewSession plan_snapshot. No execution authority is conferred.
import type {ManualRecipeInput,RecipeInput} from "../recipes/recipeValidation";
import {validateManualRecipeInput} from "../recipes/recipeValidation";
export type BrewMethod="POUR_OVER"|"AEROPRESS"|"MOKA_POT";
export type AnalysisSource=
 | {kind:"manual"}
 | {kind:"saved_recipe";recipeId:string;recipeVersionId:string;versionNo:number;name:string}
 | {kind:"catalog_reference";candidateId:string;name:string};
export type AnalysisDraft=Readonly<{
 source:Readonly<AnalysisSource>; brewMethod:BrewMethod; rawBrewMethod:string;
 doseG:number; contactWaterG:number; bypassWaterG:number|null;
 waterTempC:number|null; brewTimeSeconds:number|null;
 grinderSetting:string|null;grinderScale:string|null;equipmentNote:string|null;
}>;
export function normalizeAnalysisMethod(raw:string):BrewMethod|null{
 const s=raw.trim().toLowerCase().replace(/\s+/g," ");
 if(["pour_over","pour-over","pour over","pour-over / v60","v60","hario v60","blue bottle","kalita wave","핸드드립","핸드 드립"].includes(s))return "POUR_OVER";
 if(["aeropress","aero press","에어로프레스"].includes(s))return "AEROPRESS";
 if(["moka_pot","moka pot","모카포트","모카 포트"].includes(s))return "MOKA_POT";
 return null;
}
const optional=(s:string)=>s.trim()===""?null:Number(s);
const textOrNull=(s:string)=>s.trim()===""?null:s;
export function buildAnalysisDraft(values:ManualRecipeInput|RecipeInput,source:AnalysisSource):AnalysisDraft{
 const error=validateManualRecipeInput(values);
 if(error)throw Error(error);
 const brewMethod=normalizeAnalysisMethod(values.brewMethod);
 if(!brewMethod)throw Error("BrewIQ 지원 추출 방식을 명확하게 선택해 주세요.");
 const doseG=Number(values.doseG),contactWaterG=Number(values.contactWaterG),bypassWaterG=optional(values.bypassWaterG),waterTempC=optional(values.waterTempC),brewTimeSeconds=optional(values.brewTimeSeconds);
 if([doseG,contactWaterG,bypassWaterG,waterTempC,brewTimeSeconds].some(n=>n!==null&&!Number.isFinite(n)))throw Error("유한한 수치를 입력해 주세요.");
 if(source.kind==="saved_recipe"&&(!source.recipeId.trim()||!source.recipeVersionId.trim()||!Number.isInteger(source.versionNo)||source.versionNo<1))throw Error("레시피 버전 참조를 확인해 주세요.");
 if(source.kind==="catalog_reference"&&!source.candidateId.trim())throw Error("참고 레시피 ID를 확인해 주세요.");
 return Object.freeze({source:Object.freeze({...source}),brewMethod,rawBrewMethod:values.brewMethod,doseG,contactWaterG,bypassWaterG,waterTempC,brewTimeSeconds,grinderSetting:textOrNull(values.grinderSetting),grinderScale:textOrNull(values.grinderScale),equipmentNote:textOrNull(values.equipmentNote)});
}
export function editAnalysisDraft(draft:AnalysisDraft,values:{brewMethod:string;doseG:string;contactWaterG:string}):AnalysisDraft{
 return buildAnalysisDraft({brewMethod:values.brewMethod,doseG:values.doseG,contactWaterG:values.contactWaterG,bypassWaterG:draft.bypassWaterG===null?"":String(draft.bypassWaterG),waterTempC:draft.waterTempC===null?"":String(draft.waterTempC),brewTimeSeconds:draft.brewTimeSeconds===null?"":String(draft.brewTimeSeconds),grinderSetting:draft.grinderSetting??"",grinderScale:draft.grinderScale??"",equipmentNote:draft.equipmentNote??""},draft.source);
}
