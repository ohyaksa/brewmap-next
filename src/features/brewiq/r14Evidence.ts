// Evidence-only metadata for existing research candidate; never a parameter
// promotion, calibrated prediction interval or new numeric model.
import type {estimatePourReview} from "./pourResearchEstimate";
type Prediction=Omit<NonNullable<ReturnType<typeof estimatePourReview>>,"modelId">&{readonly modelId:string};
export const R14_SOURCE="https://app.notion.com/p/41fe5a4ced898131a530e27c439ad404";
export const R14_MEASUREMENTS="https://app.notion.com/p/41be5a4ced89806e83ffcacbde845178";
export const R14_SCOPE=Object.freeze({
 bb:{label:"Blue Bottle 일반",n:7,min:1.8567,max:2.235,coefficient:2.1148,notes:"20~30g, 일부 mL→g 근사 포함"},
 blend:{label:"Blue Bottle 코케 허니·콜롬비아 74~75:26~25",n:4,min:2.188,max:2.235,coefficient:2.20425,notes:"20~25g, 일부 mL→g 근사 포함"},
 hario:{label:"Hario V60",n:2,min:1.8567,max:1.9967,coefficient:1.9267,notes:"30g, 6회 메모 물량 기준"}
});
export function r14Evidence(prediction:Prediction){
 const p=prediction;
 // Match exact existing model ID + coefficient/profile. Do not attach
 // evidence to an unrelated future model or infer a blend from a name.
 if(p.modelId!=="BM-POUR-RESEARCH-0.1.0"||!Number.isFinite(p.eyPercent)||p.eyPercent<=0)return null;
 if(p.dripper==="kalita")return {kind:"NO_EVIDENCE" as const,reason:"14-R에 Kalita 실측 적합 계수 없음. 현재 2.05 g/g 및 EY 19.6%는 기존 계산기의 가정값입니다."};
 const profile=p.dripper==="bluebottle"&&p.bgcBasis==="BB_75_25 연구 프로파일"&&p.bgcK===2.20425?R14_SCOPE.blend:p.dripper==="bluebottle"&&p.bgcK===2.1148?R14_SCOPE.bb:p.dripper==="hario"&&p.bgcK===1.9267?R14_SCOPE.hario:null;
 if(!profile)return null;
 const dose=p.solidsG*100/p.eyPercent;
 const within=Number.isFinite(dose)&&(profile===R14_SCOPE.hario?Math.abs(dose-30)<1e-8:profile===R14_SCOPE.blend?dose>=20-1e-8&&dose<=25+1e-8:dose>=20-1e-8&&dose<=30+1e-8);
 const low=p.beverageBeforeBypassG+dose*(p.bgcK-profile.max);
 const high=p.beverageBeforeBypassG+dose*(p.bgcK-profile.min);
 const sensitivity=within&&low>0&&Number.isFinite(high)?{low,high}:null;
 return {kind:"OBSERVED_REFERENCE" as const,profile,withinDose:within,sensitivity};
}
// Chronologically later, not independent controlled experiments. Preserve
// the historical 14-R blend coefficient. Exclude 30g extrapolation, unknown
// dripper and missing masses; no TDS or EY ground truth inferred.
export function laterBlendMassCheck(){
 const records=[{dose:20,water:300,cup:257.9},{dose:20,water:300,cup:255.0},{dose:20,water:300,cup:251.8},{dose:25,water:377.4,cup:320.2}];
 const errors=records.map(r=>r.water-r.dose*R14_SCOPE.blend.coefficient-r.cup);
 return {n:errors.length,mae:errors.reduce((s,e)=>s+Math.abs(e),0)/errors.length,bias:errors.reduce((s,e)=>s+e,0)/errors.length,rmse:Math.sqrt(errors.reduce((s,e)=>s+e*e,0)/errors.length),min:Math.min(...errors),max:Math.max(...errors)};
}
