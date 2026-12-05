// Local research observations, not server BrewSessions or validated model artifacts.
import type {MotionPreview} from "../brewmotion/planMotionPreview";
import {reviewActualInput,type ActualInput} from "../brewmotion/actualResultDraft";
export type CalibrationPlan=Readonly<{modelId:string;beanKey:string;device:string;grinder:string;native:string|null;standardD:number|null;doseG:number;waterG:number;bypassG:number|null;tempC:number|null;timeS:number;stages:readonly {amountG:number;pourS:number;waitS:number}[];prediction:{ey:number;tds:number|null;cup:number|null}}>;
export type LocalObservation=Readonly<{version:1;id:string;at:string;plan:CalibrationPlan;actual:ActualInput;conditionsConfirmed:boolean;protocol:string}>;
const finite=(x:unknown,min:number,max:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=min&&x<=max;
const nullable=(x:unknown,min:number,max:number)=>x===null||finite(x,min,max);
const idOk=(x:unknown):x is string=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,100}$/.test(x);
export function calibrationPlan(preview:MotionPreview,beanKey:string):CalibrationPlan{
 if(preview.executionEligible!==false||preview.kind!=="LOCAL_PLAN_PREVIEW")throw Error("연구 계획이 아닙니다.");
 const a=preview.plan.analysis,g=preview.plan.grind,e=preview.review.endpoint;
 return {modelId:e.modelId,beanKey,device:preview.dripper,grinder:g.choice,native:g.nativeSetting,standardD:g.standardD,doseG:a.doseG,waterG:a.contactWaterG,bypassG:a.bypassWaterG,tempC:a.waterTempC,timeS:preview.review.durationS,stages:preview.plan.stages.map(s=>({amountG:s.addedG,pourS:s.pourS,waitS:s.waitS})),prediction:{ey:e.eyPercent,tds:e.tdsFinalPercent,cup:e.beverageFinalG}};
}
export function validateObservation(v:unknown):LocalObservation{
 const x=v as LocalObservation,p=x?.plan;
 if(!x||x.version!==1||!idOk(x.id)||typeof x.at!=="string"||!Number.isFinite(Date.parse(x.at))||!p||typeof p.modelId!=="string"||!p.modelId||typeof p.beanKey!=="string"||!p.beanKey||p.beanKey.length>512||!["blueBottle","v60","kalita"].includes(p.device)||typeof p.grinder!=="string"||!(p.native===null||typeof p.native==="string")||!nullable(p.standardD,1,40)||!finite(p.doseG,.1,10000)||!finite(p.waterG,.1,100000)||!nullable(p.bypassG,0,100000)||!nullable(p.tempC,0,100)||!finite(p.timeS,.1,3600)||!Array.isArray(p.stages)||!p.stages.length||p.stages.length>30||p.stages.some(s=>!finite(s.amountG,.1,100000)||!finite(s.pourS,.1,3600)||!finite(s.waitS,0,3600))||Math.abs(p.stages.reduce((n,s)=>n+s.amountG,0)-p.waterG)>1e-6||p.stages.reduce((n,s)=>n+s.pourS+s.waitS,0)>p.timeS+1e-6||!p.prediction||!finite(p.prediction.ey,0,100)||!nullable(p.prediction.tds,0,100)||!nullable(p.prediction.cup,.1,100000)||typeof x.conditionsConfirmed!=="boolean"||typeof x.protocol!=="string"||x.protocol.length>300)throw Error("연구 기록 형식 오류");
 if(p.prediction.tds!==null&&p.prediction.cup!==null&&Math.abs(p.prediction.tds*p.prediction.cup/p.doseG-p.prediction.ey)>1e-6)throw Error("예측 질량수지 불일치");
 const a=reviewActualInput(x.actual);
 if(a.beverageG===null&&a.tdsPercent===null)throw Error("실제 음료량 또는 TDS를 입력하세요.");
 return x;
}
const prefix=(uid:string)=>{if(!uid)throw Error("로그인 필요");return "brewmap.calibration-local.v1:"+encodeURIComponent(uid)+":";};
export function saveLocalObservation(uid:string,row:LocalObservation,storage:Pick<Storage,"getItem"|"setItem">){
 validateObservation(row);
 const key=prefix(uid)+row.id,old=storage.getItem(key);
 if(old!==null){const prev=validateObservation(JSON.parse(old));if(JSON.stringify({...prev,at:""})!==JSON.stringify({...row,at:""}))throw Error("이미 기록한 안내입니다. 새 추출로 새 기록을 작성하세요.");return false;}
 storage.setItem(key,JSON.stringify(row));return true;
}
export function readLocalObservations(uid:string,storage:Pick<Storage,"length"|"key"|"getItem">){
 const records:LocalObservation[]=[];let invalid=0;const root=prefix(uid);
 for(let i=0;i<storage.length;i++){const key=storage.key(i);if(!key?.startsWith(root))continue;try{const r=validateObservation(JSON.parse(storage.getItem(key)??"null"));if(key!==root+r.id)throw Error("ID");records.push(r);}catch{invalid++;}}
 return {records:records.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)||a.id.localeCompare(b.id)),invalid};
}
export function observationComparison(row:LocalObservation){
 const r=validateObservation(row),a=reviewActualInput(r.actual),p=r.plan;
 const matched=r.conditionsConfirmed&&p.standardD!==null&&p.tempC!==null&&p.bypassG!==null&&a.doseG===p.doseG&&a.contactWaterG===p.waterG&&a.bypassWaterG===p.bypassG;
 const metrics=[{key:"cup" as const,actual:a.beverageG,predicted:p.prediction.cup,unit:"g"},{key:"tds" as const,actual:a.tdsPercent,predicted:p.prediction.tds,unit:"%p"},{key:"ey" as const,actual:a.eyPercent,predicted:p.prediction.ey,unit:"%p"}].map(x=>({...x,error:x.actual===null||x.predicted===null?null:x.actual-x.predicted}));
 return {matched,metrics,eligibleEY:matched&&r.protocol.trim().length>0&&a.tdsPercent!==null&&a.beverageG!==null&&a.eyPercent!==null&&a.eyPercent>0};
}
function stats(errors:number[]){
 const n=errors.length;if(!n)return null;
 const abs=errors.map(Math.abs).sort((a,b)=>a-b);
 return {n,bias:errors.reduce((s,v)=>s+v,0)/n,mae:abs.reduce((s,v)=>s+v,0)/n,rmse:Math.sqrt(errors.reduce((s,v)=>s+v*v,0)/n),p90:abs[Math.ceil(.9*n)-1]};
}
// Exact-plan repeat groups, chronological holdout, no cross-method or cross-device fit.
// Small sample thresholds are research gates, not statistical validation.
export function reviewCalibration(records:readonly LocalObservation[]){
 const seen=new Set<string>(),groups=new Map<string,{plan:CalibrationPlan;rows:{id:string;at:string;error:number}[]}>();
 const errors:{cup:number[];tds:number[];ey:number[]}={cup:[],tds:[],ey:[]};
 let unmatched=0,eligibleEY=0;
 for(const r of [...records].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)||a.id.localeCompare(b.id))){
  if(seen.has(r.id))continue;seen.add(r.id);
  const c=observationComparison(r);if(!c.matched){unmatched++;continue;}
  for(const m of c.metrics)if(m.error!==null&&(m.key==="cup"||c.eligibleEY))errors[m.key].push(m.error);
  if(!c.eligibleEY)continue;eligibleEY++;
  const ey=c.metrics.find(m=>m.key==="ey")!.error!;
  const p=r.plan,key=JSON.stringify([p.modelId,p.beanKey,p.device,p.grinder,p.native,p.standardD,p.doseG,p.waterG,p.bypassG,p.tempC,p.timeS,p.stages.map(s=>[s.amountG,s.pourS,s.waitS]),p.prediction.ey,p.prediction.tds,p.prediction.cup,r.protocol.trim()]);
  const g=groups.get(key)??{plan:p,rows:[]};g.rows.push({id:r.id,at:r.at,error:ey});groups.set(key,g);
 }
 const repeatGroups=[...groups.values()].map(g=>{
  const n=g.rows.length,split=Math.max(5,Math.floor(n*.7));
  if(n-split<3)return {plan:g.plan,n,train:0,holdout:0,biasCandidate:null,before:null,after:null,improved:false};
  const train=g.rows.slice(0,split),holdout=g.rows.slice(split),biasCandidate=stats(train.map(x=>x.error))!.bias;
  const before=stats(holdout.map(x=>x.error))!,after=stats(holdout.map(x=>x.error-biasCandidate))!;
  return {plan:g.plan,n,train:train.length,holdout:holdout.length,biasCandidate,before,after,improved:after.mae<before.mae&&after.rmse<before.rmse};
 });
 return {total:seen.size,unmatched,eligibleEY,metrics:{cup:stats(errors.cup),tds:stats(errors.tds),ey:stats(errors.ey)},repeatGroups,status:"RESEARCH_ONLY" as const};
}
