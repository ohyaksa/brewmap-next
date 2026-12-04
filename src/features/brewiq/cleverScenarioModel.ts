// Research-only Clever scenario model. Not an empirically calibrated predictor.
// Liang et al. 2021, doi:10.1038/s41598-021-85787-1: equilibrium E about 0.21,
// TDS = dissolved solids / (water + dissolved solids), retained liquid reduces cup yield.
// Transient, D, temperature, roast, drain and retention coefficients below are
// explicit engineering assumptions, NOT coefficients reported by the paper.
export const CLEVER_MODEL=Object.freeze({id:"BM-CLEVER-KINETIC-0.1.0-scenario",equilibriumFraction:0.21,baseRatePerS:0.012,temperatureQ10:1.3,dStepRate:0.065,drawdownWeight:0.5,retainedSolutionGPerG:2.5,rateSensitivity:[0.75,1.25] as const,retentionSensitivity:[2,3] as const});
export const ROAST_OPTIONS=[{id:"light",label:"약배전",rate:0.85},{id:"light_medium",label:"중약배전",rate:0.925},{id:"medium",label:"중배전",rate:1},{id:"medium_dark",label:"중강배전",rate:1.075},{id:"dark",label:"강배전",rate:1.15}] as const;
export type RoastScenario=typeof ROAST_OPTIONS[number]["id"];
export type CleverSize="S"|"L";
export type CleverScenario=Readonly<{size:CleverSize;roast:RoastScenario;doseG:number;waterG:number;temperatureC:number;standardD:number;immersionS:number;drawdownS:number;bypassG:number}>;
export const CLEVER_REVIEW_LIMITS=Object.freeze({S:Object.freeze({doseMin:10,doseMax:18,waterMax:250}),L:Object.freeze({doseMin:12,doseMax:30,waterMax:375})});
function valid(n:number,min:number,max:number){return typeof n==="number"&&Number.isFinite(n)&&n>=min&&n<=max;}
function check(x:CleverScenario){
 const lim=CLEVER_REVIEW_LIMITS[x.size],r=ROAST_OPTIONS.find(r=>r.id===x.roast);
 if(!lim||!r||!valid(x.doseG,lim.doseMin,lim.doseMax)||!valid(x.waterG,100,lim.waterMax)||!valid(x.waterG/x.doseG,10,20)||!valid(x.temperatureC,80,99)||!valid(x.standardD,10,30)||!Number.isInteger(x.standardD)||!valid(x.immersionS,30,300)||!valid(x.drawdownS,15,180)||!valid(x.bypassG,0,200))throw Error("클레버 검토 모델의 입력 범위를 확인해 주세요. 용량 한계·실제 안전 여부와는 별개입니다.");
 return r;
}
function compute(x:CleverScenario,rateFactor:number=1,retain:number=CLEVER_MODEL.retainedSolutionGPerG){
 const roast=check(x);
 const k=CLEVER_MODEL.baseRatePerS*rateFactor*roast.rate*Math.pow(CLEVER_MODEL.temperatureQ10,(x.temperatureC-92)/10)*Math.exp(-CLEVER_MODEL.dStepRate*(x.standardD-20));
 const time=x.immersionS+CLEVER_MODEL.drawdownWeight*x.drawdownS;
 const extracted=x.doseG*CLEVER_MODEL.equilibriumFraction*(-Math.expm1(-k*time));
 const solution=x.waterG+extracted;
 const retained=retain*x.doseG;
 if(retained>=solution)throw Error("잔류액 가정이 전체 용액량 이상입니다.");
 const fraction=extracted/solution,undiluted=solution-retained,cupSolids=undiluted*fraction,cup=undiluted+x.bypassG;
 return Object.freeze({tdsPercent:cupSolids/cup*100,cupEyPercent:cupSolids/x.doseG*100,totalDissolvedEyPercent:extracted/x.doseG*100,beverageMassG:cup,undilutedMassG:undiluted,beverageRecoveryPercent:undiluted/x.waterG*100,waterRecoveryPercent:(undiluted-cupSolids)/x.waterG*100,retainedSolutionG:retained,ratePerS:k,effectiveTimeS:time});
}
export function predictCleverScenario(input:CleverScenario){
 const central=compute(input);
 const variants=CLEVER_MODEL.rateSensitivity.flatMap(k=>CLEVER_MODEL.retentionSensitivity.map(r=>compute(input,k,r)));
 const range=(key:"tdsPercent"|"cupEyPercent"|"beverageMassG"|"beverageRecoveryPercent")=>Object.freeze([Math.min(central[key],...variants.map(v=>v[key])),Math.max(central[key],...variants.map(v=>v[key]))]);
 return Object.freeze({status:"UNCALIBRATED_SCENARIO" as const,modelId:CLEVER_MODEL.id,input:Object.freeze({...input}),central,range:Object.freeze({tdsPercent:range("tdsPercent"),cupEyPercent:range("cupEyPercent"),beverageMassG:range("beverageMassG"),beverageRecoveryPercent:range("beverageRecoveryPercent")}),executionEligible:false as const});
}
export function cleverTasteTendencies(x:CleverScenario,reference:CleverScenario){
 const current=predictCleverScenario(x).central,base=predictCleverScenario(reference).central;
 const delta=current.tdsPercent-base.tdsPercent;
 const strength=Math.abs(delta)<0.02?"기준과 비슷한 농도":delta>0?"기준보다 진한 농도":"기준보다 연한 농도";
 const acidity=x.roast==="light"||x.roast==="light_medium"?"밝은 산미가 드러날 가능성":"산미가 상대적으로 부드러울 가능성";
 const bitter=x.roast==="dark"||x.roast==="medium_dark"?"로스팅 유래 쓴맛이 두드러질 가능성":"강배전 대비 쓴맛이 덜할 가능성";
 return Object.freeze({strength,acidity:acidity+(delta>0.02?" · 진한 농도에서 산미 강도도 증가할 수 있음":""),sweetness:delta>0.02?"높아진 농도에서 단맛이 가려질 수 있음":delta< -0.02?"다른 강한 맛이 줄어 단맛이 드러날 수 있음":"단맛의 변화는 실측 관능평가 필요",bitterness:bitter+(delta>0.02?" · 높은 농도에서 쓴맛 증가 가능":""),body:delta>0.02?"농도가 높아져 질감이 묵직해질 가능성":delta< -0.02?"농도가 낮아져 가벼워질 가능성":"기준과 비슷한 농도; 바디는 별도 평가 필요",status:"QUALITATIVE_HYPOTHESIS" as const});
}
