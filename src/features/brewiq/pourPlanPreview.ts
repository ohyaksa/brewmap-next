import {decimal,reviewStages,type StageInput,type PlanReview} from "./fullPlanReview";
import type {BrewMethod} from "./analysisDraft";

// Explicitly selected personal reference, not an official recipe or motion default.
export const PERSONAL_POUR_REFERENCE_ID="BM-PERSONAL-4-POUR-20261124-V1";
function toTenths(value:string,label:string){
 const n=decimal(value);
 if(n===null||n<=0||!Number.isSafeInteger(Math.round(n*10))||Math.abs(n*10-Math.round(n*10))>1e-7)throw Error(label+"은 0.1g 단위의 양수여야 합니다.");
 return Math.round(n*10);
}
export function createPersonalPourReference(dose:string,water:string,totalTime:string,method:BrewMethod){
 if(method!=="POUR_OVER")throw Error("개인 4단계 참고 계획은 푸어오버 전용입니다.");
 const dose10=toTenths(dose,"원두량"),water10=toTenths(water,"접촉수량");
 const bloom=dose10*2;
 if(!Number.isSafeInteger(bloom)||water10-bloom<3)throw Error("뜸 물량과 나머지 3회 주입량을 확보할 수 없습니다.");
 const rest=water10-bloom,q=Math.floor(rest/3),r=rest%3;
 const amounts=[bloom,...Array.from({length:3},(_,i)=>q+(i<r?1:0))];
 const stages:readonly StageInput[]=Object.freeze(amounts.map((a,i)=>Object.freeze({amountG:String(a/10),pourS:i===0?"10":"15",waitS:i===0?"10":"25"})));
 const brewTimeSeconds=totalTime.trim()||"150";
 const time=decimal(brewTimeSeconds);
 if(time===null)throw Error("전체 추출시간을 확인해 주세요.");
 reviewStages(stages,water10/10,time,method);
 return Object.freeze({policyId:PERSONAL_POUR_REFERENCE_ID,stages,brewTimeSeconds,executionEligible:false as const});
}
export function buildPourPlanPreview(plan:PlanReview){
 if(plan.analysis.brewMethod!=="POUR_OVER"||plan.stageStatus!=="complete")return null;
 const rows=plan.stages.map(s=>Object.freeze({...s,averageFlowGPerS:s.addedG/s.pourS}));
 const points:Readonly<{seconds:number;waterG:number}>[]=[Object.freeze({seconds:0,waterG:0})];
 for(const s of rows){
  points.push(Object.freeze({seconds:s.pourEndS,waterG:s.cumulativeG}));
  if(s.endS>s.pourEndS)points.push(Object.freeze({seconds:s.endS,waterG:s.cumulativeG}));
 }
 // Unallocated time is not a defined pour/wait instruction.
 return Object.freeze({rows:Object.freeze(rows),points:Object.freeze(points),scheduledSeconds:plan.stageTimeS!,unallocatedSeconds:plan.unallocatedTimeS,totalG:plan.analysis.contactWaterG,executionEligible:false as const});
}
