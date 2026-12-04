// Temporal research scenarios. Endpoint estimates retain their original model IDs.
// No calibrated hydraulic/sensory coefficients; relative indices are NOT evaluation scores.
import type {PlanReview} from "./fullPlanReview";
import type {estimatePourReview} from "./pourResearchEstimate";
import {CLEVER_MODEL,type predictCleverScenario} from "./cleverScenarioModel";
export const TEMPORAL_MODEL_ID="BM-TEMPORAL-SCENARIO-0.1.0";
type Taste=Readonly<{acidity:number;sweetness:number;bitterness:number}>;
export type TemporalPoint=Readonly<{seconds:number;cupMassG:number;deltaCupG:number;cupFlowGPerS:number;taste:Taste|null}>;
export type TemporalReview=Readonly<{modelId:string;method:"POUR_OVER"|"CLEVER";durationS:number;points:readonly TemporalPoint[];tasteBasis:string;notes:readonly string[];executionEligible:false}>;
const clamp=(n:number)=>Math.max(0,Math.min(1,n));
function times(duration:number,boundaries:readonly number[]){
 if(!Number.isFinite(duration)||duration<=0||duration>3600)return [];
 const step=Math.max(5,Math.ceil(duration/120));
 const s=new Set<number>([0,duration,...boundaries.filter(t=>Number.isFinite(t)&&t>=0&&t<=duration)]);
 for(let t=step;t<duration;t+=step)s.add(t);
 return [...s].sort((a,b)=>a-b);
}
function point(t:number,mass:number,prev:TemporalPoint|undefined,taste:Taste|null):TemporalPoint{
 const delta=prev?Math.max(0,mass-prev.cupMassG):0;
 return Object.freeze({seconds:t,cupMassG:mass,deltaCupG:delta,cupFlowGPerS:prev?delta/(t-prev.seconds):0,taste:taste?Object.freeze(taste):null});
}
export function pourTemporalReview(plan:PlanReview,estimate:NonNullable<ReturnType<typeof estimatePourReview>>):TemporalReview|null{
 const a=plan.analysis;
 if(a.brewMethod!=="POUR_OVER"||plan.stageStatus!=="complete"||!plan.stages.length||a.brewTimeSeconds===null||plan.stageTimeS===null||a.brewTimeSeconds<plan.stageTimeS||a.contactWaterG<=0)return null;
 const duration=a.brewTimeSeconds,lastPour=plan.stages.at(-1)!.pourEndS;
 // Five-second lag assumption, capped so completed water schedule can reach the endpoint.
 const lag=Math.min(5,Math.max(0,duration-lastPour));
 const grid=times(duration,plan.stages.flatMap(s=>[s.startS,s.pourEndS,s.endS,s.startS+lag,s.pourEndS+lag]));
 if(!grid.length)return null;
 const deficit=a.contactWaterG-estimate.beverageBeforeBypassG;
 const waterAt=(t:number)=>plan.stages.reduce((sum,s)=>sum+s.addedG*clamp((t-s.startS)/s.pourS),0);
 const points:TemporalPoint[]=[];
 for(const t of grid){
  const mass=t===duration?estimate.beverageBeforeBypassG:Math.min(estimate.beverageBeforeBypassG,Math.max(0,waterAt(t-lag)-deficit));
  const prev=points.at(-1);let taste:Taste|null=null;
  if(prev&&mass>prev.cupMassG){
   // Illustrative decreasing concentration/masking trend by fraction recovery; not chemical mass or validated scores.
   const progress=clamp((mass+prev.cupMassG)/(2*estimate.beverageBeforeBypassG));
   const strength=Math.exp(-2.5*progress);
   taste={acidity:100*strength,bitterness:85*strength,sweetness:100*(1-0.75*strength)};
  }
  points.push(point(t,mass,prev,taste));
 }
 return Object.freeze({modelId:TEMPORAL_MODEL_ID,method:"POUR_OVER",durationS:duration,points:Object.freeze(points),tasteBasis:"구간 배출액의 상대 맛 경향 (0~100, 관능 점수 아님)",notes:Object.freeze(["수량: 계획 누적 주입 − BGC 순 질량 차이, 초기 충전 및 최대 5초 지연을 가정한 단순 시나리오. 실제 배수·막힘·D5/D15는 예측하지 않습니다.","맛: 배출 구간 기준, 초기 산미·쓴맛 강도 감소와 단맛 인상 변화 가설. 0~100 계수는 예시 가정이며 논문의 실측 계수가 아닙니다.","배출 없는 구간은 맛 미표시. 바이패스는 추출액 그래프에서 제외. 시간 미배정 구간은 추가 주입을 가정하지 않습니다."]),executionEligible:false});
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
  points.push(point(t,mass,points.at(-1),taste));
 }
 return Object.freeze({modelId:TEMPORAL_MODEL_ID,method:"CLEVER",durationS:duration,points:Object.freeze(points),tasteBasis:"침지 용액의 상대 맛 경향 (0~100, 관능 점수 아님)",notes:Object.freeze(["침지 중 밸브 닫힘: 컵 배출 0g. 밸브 개방 후 계획 배수시간에 걸쳐 최종 희석 전 음료량을 선형 배출로 가정합니다.","맛: 침지 모델의 용출 진행률로 농도 증가 방향을 표현한 가설. 컵에서 분리 채취한 맛이 아니며 0~100 계수는 예시 가정입니다.","배수 중 균질 용액 가정, 실제 유속·밸브·여과층 저항 미검증. 바이패스는 그래프 제외."]),executionEligible:false});
}
