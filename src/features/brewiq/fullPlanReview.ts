// Non-persisted planning review. Never use this as a Host Create payload.
import {buildAnalysisDraft,type AnalysisDraft,type AnalysisSource,type BrewMethod} from "./analysisDraft";
import type {ManualRecipeInput} from "../recipes/recipeValidation";
import {convertFeima600NToStandardD,convertBaratzaEncoreToStandardD} from "../recipes/grinderDialReference";
export type GrinderChoice="unselected"|"standard_d"|"encore_original"|"feima_600n"|"c40_mk4_standard"|"c3_classic";
export const GRINDER_CHOICES:readonly {id:GrinderChoice;label:string}[]=Object.freeze([
 {id:"unselected",label:"미확정 (기존 눈금 참고)"},
 {id:"standard_d",label:"BrewMap 표준입자도 직접 입력"},
 {id:"encore_original",label:"Baratza Encore Original"},
 {id:"feima_600n",label:"FEIMA 600N"},
 {id:"c40_mk4_standard",label:"Comandante C40 MK4 Standard Clix"},
 {id:"c3_classic",label:"TIMEMORE C3 / C3 Pro Classic"}
]);
export const RATIO_PRESETS=Object.freeze([10,12,14,15,16,17]);
const C40=[[9,1],[13,5],[17,9],[21,13],[22,15],[24,17],[26,19],[33,27],[40,34]] as const;
const C3=[[7,1],[10,5],[12,9],[15,13],[16,15],[17,17],[18,19],[23,27],[28,34]] as const;
export function decimal(v:string):number|null{
 const t=v.trim();if(!/^\d+(?:\.\d+)?$/.test(t))return null;
 const n=Number(t);return Number.isFinite(n)?n:null;
}
export function ratioWater(dose:string,ratio:number):string|null{
 const d=decimal(dose);if(d===null||d<=0||!Number.isFinite(ratio)||ratio<=0)return null;
 const w=Math.round(d*ratio*10)/10;return Number.isFinite(w)&&w>0&&w<1e12?String(w):null;
}
export function currentRatio(dose:string,water:string):number|null{
 const d=decimal(dose),w=decimal(water);if(d===null||d<=0||w===null||w<=0)return null;
 const r=w/d;return Number.isFinite(r)?r:null;
}
function interpolate(n:number,anchors:readonly (readonly [number,number])[]){
 if(!Number.isInteger(n)||n<anchors[0][0]||n>anchors.at(-1)![0])return null;
 for(let i=1;i<anchors.length;i++){const [a,da]=anchors[i-1],[b,db]=anchors[i];if(n<=b)return da+(n-a)/(b-a)*(db-da);}
 return null;
}
export type GrindReview=Readonly<{choice:GrinderChoice;nativeSetting:string|null;nativeScale:string|null;rawD:number|null;standardD:number|null;profileVersion:string|null;basis:"unconfirmed"|"direct_standard"|"user_convention"|"public_starting_point"}>;
export function reviewGrind(choice:GrinderChoice,setting:string,method:BrewMethod,legacyScale:string|null=null):GrindReview{
 const raw=setting.trim();
 if(!GRINDER_CHOICES.some(x=>x.id===choice))throw Error("그라인더 종류를 확인해 주세요.");
 if(choice==="unselected"||!raw)return Object.freeze({choice,nativeSetting:raw||null,nativeScale:choice==="unselected"?legacyScale:choice==="standard_d"?null:choice,rawD:null,standardD:null,profileVersion:null,basis:"unconfirmed"});
 const n=decimal(raw);if(n===null)throw Error("그라인더 눈금은 숫자로 입력해 주세요.");
 let d:number|null=null,basis:GrindReview["basis"]="user_convention",profile:string|null="BM-D-20261203-review";
 if(choice==="standard_d"){if(Number.isInteger(n)&&n>=1&&n<=40)d=n;basis="direct_standard";profile=null;}
 if(choice==="encore_original")d=convertBaratzaEncoreToStandardD(n)?.rawD??null;
 if(choice==="feima_600n")d=convertFeima600NToStandardD(method==="CLEVER"?"chemex-clever":method==="POUR_OVER"?"hand-drip":"moka-aeropress",n)?.rawD??null;
 if(choice==="c40_mk4_standard"){d=interpolate(n,C40);basis="public_starting_point";}
 if(choice==="c3_classic"){d=interpolate(n,C3);basis="public_starting_point";}
 if(d===null||d<1||d>40)throw Error("선택한 모델·추출 방식의 지원 눈금 범위를 확인해 주세요. 범위 밖은 환산하지 않습니다.");
 return Object.freeze({choice,nativeSetting:choice==="standard_d"?null:raw,nativeScale:choice==="standard_d"?null:choice,rawD:d,standardD:Math.floor(d+0.5),profileVersion:profile,basis});
}
export type StageInput={amountG:string;pourS:string;waitS:string};
export type ReviewedStage=Readonly<{sequence:number;addedG:number;cumulativeG:number;pourS:number;waitS:number;startS:number;pourEndS:number;endS:number}>;
export type RawPlanInputs=Readonly<{doseG:string;contactWaterG:string;bypassWaterG:string;waterTempC:string;brewTimeSeconds:string;grinderSetting:string;stages:readonly StageInput[]}>;
export type PlanReview=Readonly<{rawInputs?:RawPlanInputs;analysis:AnalysisDraft;grind:GrindReview;stages:readonly ReviewedStage[];stageStatus:"not_entered"|"complete";stageTimeS:number|null;unallocatedTimeS:number|null;status:"ANALYSIS_ONLY";executionEligible:false}>;
function tenths(v:string,label:string,zeroAllowed=false){
 const n=decimal(v);if(n===null||n<0||(!zeroAllowed&&n===0)||!Number.isSafeInteger(Math.round(n*10))||Math.abs(n*10-Math.round(n*10))>1e-7)throw Error(label+"은 0.1 단위의 "+(zeroAllowed?"0 이상":"양수")+"로 입력해 주세요.");
 return Math.round(n*10);
}
export function reviewStages(input:readonly StageInput[],contactWaterG:number,plannedTimeS:number|null,method:BrewMethod){
 if(!Number.isFinite(contactWaterG)||contactWaterG<=0||(plannedTimeS!==null&&(!Number.isFinite(plannedTimeS)||plannedTimeS<0)))throw Error("접촉수량과 전체 추출시간을 확인해 주세요.");
 if(input.length===0)return {stages:Object.freeze([]) as readonly ReviewedStage[],stageStatus:"not_entered" as const,stageTimeS:null,unallocatedTimeS:null};
 if(method!=="POUR_OVER")throw Error("현재 분할 주입 계획은 푸어오버만 지원합니다.");
 if(input.length>30)throw Error("분할 주입 계획은 최대 30단계까지 검토할 수 있습니다.");
 let water=0,time=0;
 const stages=input.map((r,i)=>{
  const a=tenths(r.amountG,"단계별 물량"),p=tenths(r.pourS,"붓기 시간"),w=tenths(r.waitS,"대기 시간",true);
  const start=time;water+=a;time+=p+w;
  if(!Number.isSafeInteger(water)||!Number.isSafeInteger(time))throw Error("단계 합계를 확인해 주세요.");
  return Object.freeze({sequence:i+1,addedG:a/10,cumulativeG:water/10,pourS:p/10,waitS:w/10,startS:start/10,pourEndS:(start+p)/10,endS:time/10});
 });
 const total=tenths(String(contactWaterG),"접촉수량");
 if(water!==total)throw Error("단계별 주입량 합계와 접촉수량이 일치해야 합니다. 자동 보정하지 않습니다.");
 const planned=plannedTimeS===null?null:tenths(String(plannedTimeS),"전체 추출시간",true);
 if(planned!==null&&planned<time)throw Error("전체 추출시간은 붓기·대기 시간 합계보다 짧을 수 없습니다.");
 return {stages:Object.freeze(stages),stageStatus:"complete" as const,stageTimeS:time/10,unallocatedTimeS:planned===null?null:(planned-time)/10};
}
export function buildFullPlanReview({values,source,grinderChoice,stages,captureRaw=false}:{values:ManualRecipeInput;source:AnalysisSource;grinderChoice:GrinderChoice;stages:readonly StageInput[];captureRaw?:boolean}):PlanReview{
 const analysis=buildAnalysisDraft(values,source);
 if(analysis.waterTempC!==null&&(analysis.waterTempC<0||analysis.waterTempC>100))throw Error("수온은 0~100°C 범위에서 확인해 주세요.");
 const grind=reviewGrind(grinderChoice,values.grinderSetting,analysis.brewMethod,analysis.grinderScale);
 const rawInputs=captureRaw&&grinderChoice==="standard_d"?Object.freeze({doseG:values.doseG.trim(),contactWaterG:values.contactWaterG.trim(),bypassWaterG:values.bypassWaterG.trim(),waterTempC:values.waterTempC.trim(),brewTimeSeconds:values.brewTimeSeconds.trim(),grinderSetting:values.grinderSetting.trim(),stages:Object.freeze(stages.map(s=>Object.freeze({amountG:s.amountG.trim(),pourS:s.pourS.trim(),waitS:s.waitS.trim()})))}):undefined;
 return Object.freeze({analysis,grind,...(rawInputs?{rawInputs}:{}),...reviewStages(stages,analysis.contactWaterG,analysis.brewTimeSeconds,analysis.brewMethod),status:"ANALYSIS_ONLY",executionEligible:false});
}

// Explicit UI operation only: preserve the relative allocation and all timings,
// rounding cumulative weights in 0.1g increments. Never silently change stages.
export function redistributeStageWater(input:readonly StageInput[],contactWater:string):StageInput[]{
 if(!input.length||input.length>30)throw Error("먼저 유효한 분할 주입 계획을 입력하세요.");
 const amounts=input.map(s=>tenths(s.amountG,"단계별 물량")),total=amounts.reduce((a,b)=>a+b,0),target=tenths(contactWater,"접촉수량");
 if(!Number.isSafeInteger(total)||target<input.length)throw Error("단계별 물량을 0.1g 이상으로 배분할 수 없습니다.");
 reviewStages(input,total/10,null,"POUR_OVER");
 let oldCumulative=0,newCumulative=0;
 const next=input.map((s,i)=>{
  oldCumulative+=amounts[i];const boundary=i===input.length-1?target:Math.round(oldCumulative/total*target);
  const amount=boundary-newCumulative;newCumulative=boundary;
  if(amount<1)throw Error("비례 재배분으로 0.1g 미만 단계가 발생합니다. 직접 조정하세요.");
  return {...s,amountG:String(amount/10)};
 });
 reviewStages(next,target/10,null,"POUR_OVER");
 return next;
}
