// Research scenario, deliberately separate from calibrated prediction engine and measured results.
// Prior BrewIQ_Mobile_v0.51 (2026-11-25), 14-R Existing 14 Trials Refit v0.1.
// This is a cup-based EY estimate, not total extraction from retained solution.
import type {Component} from "../recipes/recipeSimilarity";
import type {PlanReview} from "./fullPlanReview";
export const DRIPPER_ESTIMATE_OPTIONS=["bluebottle","hario","kalita"] as const;
export type EstimateDripper=typeof DRIPPER_ESTIMATE_OPTIONS[number];
export const POUR_ESTIMATE_MODEL_ID="BM-POUR-RESEARCH-0.1.0";
export const BGC_REFERENCE=Object.freeze({bluebottle:2.1148,hario:1.9267,kalita:2.05});
export const FIXED_EY_REFERENCE=19.6;
export function estimatePourReview(plan:PlanReview,dripper:EstimateDripper|"",localReviewComponents?:readonly Component[]){
 const a=plan.analysis;
 if(a.brewMethod!=="POUR_OVER"||!DRIPPER_ESTIMATE_OPTIONS.some(d=>d===dripper))return null;
 const device=dripper as EstimateDripper;
 const d=a.doseG,w=a.contactWaterG,r=w/d;
 if(!Number.isFinite(d)||d<=0||!Number.isFinite(w)||w<=0||!Number.isFinite(r))return null;
 const notes:string[]=["미보정 연구 추정값: TDS/EY 실측 검증 전. 원두·배전도·로스팅일별 보정은 아직 적용하지 않습니다."];
 const components=a.source.kind==="recommendation_reference"?a.source.reference.selectedComponents:localReviewComponents??[];
 if(localReviewComponents!==undefined&&(a.source.kind!=="manual"||components.length<1||components.length>3||new Set(components.map(x=>x.beanKey)).size!==components.length||components.some(x=>!x.beanKey.trim()||!Number.isSafeInteger(x.ratioBp)||x.ratioBp<=0)||components.reduce((n,x)=>n+x.ratioBp,0)!==10000))return null;
 const exactBlend=device==="bluebottle"&&d>=20&&d<=25&&components.length===2&&components.some(x=>x.beanKey==="legacy:ethiopia_koke_honey"&&x.ratioBp>=7400&&x.ratioBp<=7500)&&components.some(x=>x.beanKey==="legacy:colombia"&&x.ratioBp>=2500&&x.ratioBp<=2600);
 const k=exactBlend?2.20425:BGC_REFERENCE[device];
 if(components.length>1)notes.push(exactBlend?"한정된 기존 BB 75:25 BGC 연구 프로파일만 적용. EY에는 별도 블렌딩 보정 없음.":"블렌딩 조합별 보정 자료 미확인: 일반 드리퍼 모델 사용, 개별 원두 예측값을 임의 혼합하지 않음.");
 const bgcBasis=exactBlend?"BB_75_25 연구 프로파일":device==="bluebottle"?"BB_GENERAL 7건 평균":device==="hario"?"HARIO 30g 연구 프로파일(n=2)":"KALITA 가정 계수(실측 미확인)";
 if(device==="bluebottle"&&(d<20||d>30)||device==="hario"&&d!==30)notes.push("BGC 기존 관측 원두량 범위 밖: 외삽 추정입니다.");
 if(device==="kalita")notes.push("Kalita BGC=2.05는 연구 계산기의 가정값입니다.");
 const b0=w-d*k;
 if(!Number.isFinite(b0)||b0<=0)return null;
 const temp=a.waterTempC,time=a.brewTimeSeconds;
 const tBase=device==="bluebottle"?175:device==="hario"?155:null;
 let ey=FIXED_EY_REFERENCE,gOffset:number|null=null,eyBasis:"EMPIRICAL_CANDIDATE"|"FIXED_REFERENCE"="FIXED_REFERENCE";
 if(tBase!==null&&temp!==null&&temp>0&&temp<=100&&time!==null&&time>0){
  const g=plan.grind;
  const native=Number(g.nativeSetting);
  if(plan.standardDConfirmed!==true&&g.choice==="feima_600n"&&g.nativeSetting!==null&&g.standardD!==null){
   gOffset=(4.5-native)*0.45;
   notes.push("FEIMA 원래 눈금 경험 보정(미검증).");
  }else if(g.standardD!==null){
   gOffset=((d<=22?12:14)-g.standardD)*0.15;
   if(g.choice!=="encore_original"||plan.standardDConfirmed===true)notes.push("표준 D를 Encore 눈금의 경험적 대용값으로 사용(물리적 입자 동일성 아님).");
  }else{
   gOffset=0;
   notes.push("분쇄도 미확정: 중립 0 보정(낮은 신뢰도).");
  }
  const raw=19.3+0.22*(r-14)+0.06*(temp-93)+0.28*((time-tBase)/30)+gOffset;
  if(!Number.isFinite(raw))return null;
  ey=Math.max(15.5,Math.min(23.5,raw));eyBasis="EMPIRICAL_CANDIDATE";
  if(ey!==raw)notes.push("기존 경험식 제한값 15.5~23.5% 적용: 범위 경계 결과입니다.");
  if(r<10||r>17||temp<85||temp>96||time<90||time>240)notes.push("일반 참고 조건 밖: 경험식 외삽 가능성이 큽니다.");
  notes.push("계획된 전체 추출시간 기준이며 실제 접촉·배수시간과 다를 수 있습니다.");
 }else notes.push("드리퍼 기준시간·수온·시간 중 미확정 항목: 조건별 EY 모델 대신 19.6% 기준 가정을 적용했습니다.");
 const bypass=a.bypassWaterG;
 const finalMass=bypass===null?null:b0+bypass;
 const solids=d*ey/100,tds0=100*solids/b0,tdsFinal=finalMass===null?null:100*solids/finalMass;
 if(!Number.isFinite(solids)||!Number.isFinite(tds0)||tds0<=0||tds0>100||tdsFinal!==null&&(!Number.isFinite(tdsFinal)||tdsFinal<=0||tdsFinal>100))return null;
 if(bypass===null)notes.push("바이패스 미입력: 희석 전 TDS만 추정, 최종 TDS는 미확정입니다. 없음은 0g으로 입력하세요.");
 const golden=tdsFinal===null?null:ey>=18&&ey<=22&&tdsFinal>=1.15&&tdsFinal<=1.35;
 return Object.freeze({status:"UNCALIBRATED_ESTIMATE" as const,modelId:POUR_ESTIMATE_MODEL_ID,dripper:device,bgcK:k,bgcBasis,eyBasis,eyPercent:ey,gOffset,beverageBeforeBypassG:b0,beverageFinalG:finalMass,tdsBeforeBypassPercent:tds0,tdsFinalPercent:tdsFinal,solidsG:solids,goldenCupReference:golden,notes:Object.freeze(notes),executionEligible:false as const});
}
