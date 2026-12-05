// Explicit hand-recorded measurements; never copy plan or model values.
export type StagePlan=Readonly<{sequence:number;plannedG:number;plannedPourS:number;plannedWaitS:number}>;
export type StageActualInput={sequence:number;amountG:string;pourS:string;waitS:string};
type PlanEvent=Readonly<{sequence:number;event_type:string;timing:{duration_s:{value:number}};water:{added_g:{value:number}}}>;
export function stagePlansFromEvents(events:readonly PlanEvent[]):StagePlan[]{
 const rows:StagePlan[]=[];
 for(let i=0;i<events.length;i++){
  const e=events[i],p=e?.timing?.duration_s?.value,g=e?.water?.added_g?.value;
  if(e.sequence!==i+1||e.event_type!=="POUR"||!Number.isFinite(p)||p<=0||!Number.isFinite(g)||g<=0)throw Error("단계 계획을 확인하지 못했습니다.");
  let wait=0;const n=events[i+1];
  if(n?.event_type==="WAIT"){wait=n.timing.duration_s.value;if(n.sequence!==i+2||!Number.isFinite(wait)||wait<=0||n.water.added_g.value!==0)throw Error("대기 계획을 확인하지 못했습니다.");i++;}
  rows.push({sequence:rows.length+1,plannedG:g,plannedPourS:p,plannedWaitS:wait});
 }
 if(!rows.length||rows.length>30)throw Error("단계 수를 확인하지 못했습니다.");
 return rows;
}
export const emptyStageActual=(plans:readonly StagePlan[])=>plans.map(p=>({sequence:p.sequence,amountG:"",pourS:"",waitS:""}));
function parse(raw:string,max:number,positive=false){
 if(typeof raw!=="string")throw Error("측정값 형식 오류");
 if(!raw.trim())return null;
 if(!/^\d+(?:\.\d)?$/.test(raw.trim()))throw Error("실측 단계는 0.1 단위 숫자로 입력하세요.");
 const n=Number(raw);
 if(!Number.isFinite(n)||n<0||n>max||positive&&n===0)throw Error("실측 단계 값의 범위를 확인하세요.");
 return n;
}
export function reviewActualStages(plans:readonly StagePlan[],input:readonly StageActualInput[]){
 if(!Array.isArray(plans)||!plans.length||plans.length>30||plans.some((p,i)=>p.sequence!==i+1||![p.plannedG,p.plannedPourS,p.plannedWaitS].every(Number.isFinite)||p.plannedG<=0||p.plannedPourS<=0||p.plannedWaitS<0)||!Array.isArray(input)||input.length!==plans.length)throw Error("단계 수 또는 계획 불일치");
 let sumG=0,sumS=0,completeG=true,completeS=true;
 const rows=input.map((r,i)=>{
  if(r.sequence!==plans[i].sequence)throw Error("단계 순서 불일치");
  const amountG=parse(r.amountG,100000),pourS=parse(r.pourS,3600,true),waitS=parse(r.waitS,3600);
  if(amountG===null)completeG=false;else sumG+=Math.round(amountG*10);
  if(pourS===null||waitS===null)completeS=false;else sumS+=Math.round(pourS*10)+Math.round(waitS*10);
  return {sequence:r.sequence,amountG,pourS,waitS,cumulativeG:completeG?sumG/10:null,averageFlowGPerS:amountG===null||pourS===null?null:amountG/pourS};
 });
 return {rows,totalG:completeG?sumG/10:null,totalS:completeS?sumS/10:null,hasActual:rows.some(r=>r.amountG!==null||r.pourS!==null||r.waitS!==null),origin:"MANUAL_REPORTED" as const,saveStatus:"DEVICE_ONLY" as const};
}

export type DeviceStageRecord=Readonly<{sessionId:string;inputHash:string;recordedAt:string;plans:readonly StagePlan[];input:readonly StageActualInput[];review:ReturnType<typeof reviewActualStages>}>;
export function readDeviceStageObservations(uid:string,storage:Pick<Storage,"length"|"key"|"getItem">){
 const prefix="brewmap.runtime.v1:"+encodeURIComponent(uid)+":stage-observation:",records:DeviceStageRecord[]=[];
 let invalid=0;if(!uid)return {records,invalid};
 for(let i=0;i<storage.length;i++){
  const key=storage.key(i);if(!key?.startsWith(prefix))continue;
  try{
   const sid=key.slice(prefix.length),v=JSON.parse(storage.getItem(key)??"null");
   if(!v||!/^[-A-Za-z0-9_]{1,150}$/.test(sid)||v.sessionId!==sid||typeof v.inputHash!=="string"||!/^[a-f0-9]{64}$/.test(v.inputHash)||typeof v.recordedAt!=="string"||!Number.isFinite(Date.parse(v.recordedAt)))throw Error("RECORD_INVALID");
   const review=reviewActualStages(v.plans,v.input);if(!review.hasActual)throw Error("NO_ACTUAL");
   records.push({sessionId:sid,inputHash:v.inputHash,recordedAt:v.recordedAt,plans:v.plans,input:v.input,review});
  }catch{invalid++;}
 }
 records.sort((a,b)=>b.recordedAt.localeCompare(a.recordedAt)||a.sessionId.localeCompare(b.sessionId));
 return {records,invalid};
}
