// Temporal research scenarios. Endpoint estimates retain their original model IDs.
// No calibrated hydraulic/sensory coefficients; relative indices are NOT evaluation scores.
import type {PlanReview} from "./fullPlanReview";
import type {estimatePourReview} from "./pourResearchEstimate";
import {CLEVER_MODEL,type predictCleverScenario} from "./cleverScenarioModel";
export const LEGACY_TEMPORAL_MODEL_ID="BM-TEMPORAL-SCENARIO-0.3.0";
export const TEMPORAL_MODEL_ID="BM-TEMPORAL-SCENARIO-0.4.0";
type Taste=Readonly<{acidity:number;sweetness:number;bitterness:number}>;
export type TemporalPoint=Readonly<{seconds:number;targetWaterG:number|null;cupMassG:number;deltaCupG:number;cupFlowGPerS:number;taste:Taste|null}>;
export type TemporalReview=Readonly<{modelId:string;method:"POUR_OVER"|"CLEVER";durationS:number;contactWaterG:number;endpoint:Readonly<{modelId:string;eyPercent:number;tdsFinalPercent:number|null;tdsBeforeBypassPercent:number;beverageFinalG:number|null}>;points:readonly TemporalPoint[];tasteBasis:string;notes:readonly string[];executionEligible:false}>;
const clamp=(n:number)=>Math.max(0,Math.min(1,n));
function times(duration:number,boundaries:readonly number[]){
 if(!Number.isFinite(duration)||duration<=0||duration>3600)return [];
 const step=Math.max(5,Math.ceil(duration/120));
 const s=new Set<number>([0,duration,...boundaries.filter(t=>Number.isFinite(t)&&t>=0&&t<=duration)]);
 for(let t=step;t<duration;t+=step)s.add(t);
 return [...s].sort((a,b)=>a-b);
}
function point(t:number,mass:number,prev:TemporalPoint|undefined,taste:Taste|null,targetWaterG:number|null):TemporalPoint{
 const delta=prev?Math.max(0,mass-prev.cupMassG):0;
 return Object.freeze({seconds:t,targetWaterG,cupMassG:mass,deltaCupG:delta,cupFlowGPerS:prev?delta/(t-prev.seconds):0,taste:taste?Object.freeze(taste):null});
}
export function pourTemporalReview(plan:PlanReview,estimate:NonNullable<ReturnType<typeof estimatePourReview>>):TemporalReview|null{
 const a=plan.analysis;
 if(a.brewMethod!=="POUR_OVER"||plan.stageStatus!=="complete"||!plan.stages.length||a.brewTimeSeconds===null||plan.stageTimeS===null||a.brewTimeSeconds<plan.stageTimeS||a.contactWaterG<=0)return null;
 const duration=a.brewTimeSeconds,lastPour=plan.stages.at(-1)!.pourEndS;
 // Five-second lag assumption, capped so completed water schedule can reach the endpoint.
 const lag=Math.min(5,Math.max(0,duration-lastPour));
 // Distribute available discharge over a short finite delay, ending within the
 // planned time. This is an uncalibrated display drainage scenario, not measured flow.
 const tail=Math.min(12,Math.max(0,duration-lastPour-lag));
 const taps=tail>0?[0,.25,.5,.75,1].map(x=>({delay:lag+x*tail,weight:[.28,.25,.22,.15,.10][Math.round(x*4)]})): [{delay:lag,weight:1}];
 const grid=times(duration,plan.stages.flatMap(s=>[s.startS,s.pourEndS,s.endS,s.startS+lag,s.pourEndS+lag,s.pourEndS+lag+tail]));
 if(!grid.length)return null;
 const deficit=a.contactWaterG-estimate.beverageBeforeBypassG;
 const waterAt=(t:number)=>plan.stages.reduce((sum,s)=>sum+s.addedG*clamp((t-s.startS)/s.pourS),0);
 const points:TemporalPoint[]=[];
 for(const t of grid){
  const available=(delay:number)=>Math.max(0,Math.min(estimate.beverageBeforeBypassG,waterAt(t-delay)-deficit));
  const predicted=taps.reduce((sum,tap)=>sum+tap.weight*available(tap.delay),0);
  const mass=t===duration?estimate.beverageBeforeBypassG:Math.max(points.at(-1)?.cupMassG??0,Math.min(estimate.beverageBeforeBypassG,predicted));
  const prev=points.at(-1);let taste:Taste|null=null;
  if(prev&&mass>prev.cupMassG){
   // Illustrative decreasing concentration/masking trend by fraction recovery; not chemical mass or validated scores.
   const progress=clamp((mass+prev.cupMassG)/(2*estimate.beverageBeforeBypassG));
   const strength=Math.exp(-2.5*progress);
   taste={acidity:100*strength,bitterness:85*strength,sweetness:100*(1-0.75*strength)};
  }
  points.push(point(t,mass,prev,taste,Math.min(a.contactWaterG,waterAt(t))));
 }
 return Object.freeze({modelId:TEMPORAL_MODEL_ID,method:"POUR_OVER",durationS:duration,contactWaterG:a.contactWaterG,endpoint:Object.freeze({modelId:estimate.modelId,eyPercent:estimate.eyPercent,tdsFinalPercent:estimate.tdsFinalPercent,tdsBeforeBypassPercent:estimate.tdsBeforeBypassPercent,beverageFinalG:estimate.beverageFinalG}),points:Object.freeze(points),tasteBasis:"구간 배출액의 상대 맛 경향 (0~100, 관능 점수 아님)",notes:Object.freeze(["수량: 계획 누적 주입 − BGC 순 질량 차이, 초기 충전, 최대 5초 지연 및 최대 12초 분산 배수의 단순 시나리오. 실제 배수·막힘·D5/D15는 예측하지 않습니다.","맛: 배출 구간 기준, 초기 산미·쓴맛 강도 감소와 단맛 인상 변화 가설. 0~100 계수는 예시 가정이며 논문의 실측 계수가 아닙니다.","첫 모델값 이전은 미산출, 중간 빈 구간은 보간하며 마지막 이후는 표시용 추세를 유지합니다. 구간 배출액 자체의 맛은 미산출입니다. 바이패스는 추출액 그래프에서 제외. 시간 미배정 구간은 추가 주입을 가정하지 않습니다."]),executionEligible:false});
}
export function cleverTemporalReview(result:ReturnType<typeof predictCleverScenario>):TemporalReview{
 const {input:x,central:c}=result,duration=x.immersionS+x.drawdownS;
 const grid=times(duration,[x.immersionS]);const points:TemporalPoint[]=[];
 const endFraction=-Math.expm1(-c.ratePerS*c.effectiveTimeS);
 for(const t of grid){
  const fraction=clamp((t-x.immersionS)/x.drawdownS);
  const mass=c.undilutedMassG*fraction;
  const effective=Math.min(t,x.immersionS)+CLEVER_MODEL.drawdownWeight*Math.max(0,t-x.immersionS);
  const strength=clamp(-Math.expm1(-c.ratePerS*effective)/endFraction);
  const taste=t===0?null:{acidity:100*strength,bitterness:85*strength,sweetness:100*(1-0.75*strength)};
  points.push(point(t,mass,points.at(-1),taste,null));
 }
 return Object.freeze({modelId:TEMPORAL_MODEL_ID,method:"CLEVER",durationS:duration,contactWaterG:x.waterG,endpoint:Object.freeze({modelId:result.modelId,eyPercent:c.cupEyPercent,tdsFinalPercent:c.tdsPercent,tdsBeforeBypassPercent:c.cupEyPercent*x.doseG/c.undilutedMassG,beverageFinalG:c.beverageMassG}),points:Object.freeze(points),tasteBasis:"침지 용액의 상대 맛 경향 (0~100, 관능 점수 아님)",notes:Object.freeze(["침지 중 밸브 닫힘: 컵 배출 0g. 밸브 개방 후 계획 배수시간에 걸쳐 최종 희석 전 음료량을 선형 배출로 가정합니다.","맛: 침지 모델의 용출 진행률로 농도 증가 방향을 표현한 가설. 컵에서 분리 채취한 맛이 아니며 0~100 계수는 예시 가정입니다.","배수 중 균질 용액 가정, 실제 유속·밸브·여과층 저항 미검증. 바이패스는 그래프 제외."]),executionEligible:false});
}

// Read-only projection at a caller-supplied elapsed time. No local clock, timer,
// actual scale signal or session authority. Mass curves are piecewise linear;
// taste retains its original interval basis; tasteTrend is a display-only continuation.
export function projectResearchAtTime(review:TemporalReview,elapsedS:number){
 if(!Number.isFinite(elapsedS)||elapsedS<0||elapsedS>review.durationS||review.points.length<2)return null;
 const j=review.points.findIndex(p=>p.seconds>=elapsedS);
 if(j<0)return null;
 const hi=review.points[j],lo=review.points[Math.max(0,j-1)];
 const f=hi.seconds===lo.seconds?0:(elapsedS-lo.seconds)/(hi.seconds-lo.seconds);
 const lerp=(a:number,b:number)=>a+(b-a)*f;
 const exact=hi.seconds===elapsedS;
 const target=lo.targetWaterG===null||hi.targetWaterG===null?null:lerp(lo.targetWaterG,hi.targetWaterG);
 const taste=exact?hi.taste:review.method==="POUR_OVER"?hi.taste:lo.taste&&hi.taste?Object.freeze({acidity:lerp(lo.taste.acidity,hi.taste.acidity),sweetness:lerp(lo.taste.sweetness,hi.taste.sweetness),bitterness:lerp(lo.taste.bitterness,hi.taste.bitterness)}):null;
 return Object.freeze({status:"RESEARCH_PREVIEW" as const,elapsedS,targetWaterG:target,expectedCupG:lerp(lo.cupMassG,hi.cupMassG),expectedIntervalFlowGPerS:hi.cupFlowGPerS,taste,tasteTrend:projectTasteTrend(review,elapsedS),actualWaterG:null,actualCupG:null,actualStatus:"NOT_CONNECTED" as const,endpoint:review.endpoint,executionEligible:false as const});
}

// A continuous DISPLAY trend based on existing non-null model samples. Never
// overwrite the interval taste value or claim a sample from a zero-flow interval.
export function projectTasteTrend(review:TemporalReview,elapsedS:number){
 if(!Number.isFinite(elapsedS)||elapsedS<0||elapsedS>review.durationS)return null;
 const samples=review.points.filter(p=>p.taste!==null);
 if(samples.length===0)return null;
 const first=samples[0],last=samples.at(-1)!;
 const j=samples.findIndex(p=>p.seconds>=elapsedS);
 if(elapsedS<first.seconds||elapsedS===0)return null;
 if(elapsedS>last.seconds)return Object.freeze({taste:last.taste!,basis:"EDGE_HOLD" as const});
 const hi=samples[j];
 if(hi.seconds===elapsedS)return Object.freeze({taste:hi.taste!,basis:"MODEL_SAMPLE" as const});
 const lo=samples[j-1],f=(elapsedS-lo.seconds)/(hi.seconds-lo.seconds);
 const mix=(k:keyof Taste)=>lo.taste![k]+(hi.taste![k]-lo.taste![k])*f;
 return Object.freeze({taste:Object.freeze({acidity:mix("acidity"),sweetness:mix("sweetness"),bitterness:mix("bitterness")}),basis:"INTERPOLATED" as const});
}
