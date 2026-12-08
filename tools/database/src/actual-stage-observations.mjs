// Numeric, user-reported observations only. No planned values may enter this record.
const need=(ok)=>{if(!ok)throw Error("RESULT_STAGE_INVALID");};
const exact=(x,ks)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const valid=(v,max,positive=false)=>v===null||typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=max&&(!positive||v>0)&&Math.abs(v*10-Math.round(v*10))<1e-7;
export function normalizeStageObservations(rows){
 need(Array.isArray(rows)&&rows.length>0&&rows.length<=30);
 const result=rows.map((r,i)=>{
  need(exact(r,["sequence","amountG","pourS","waitS"])&&r.sequence===i+1&&valid(r.amountG,100000)&&valid(r.pourS,3600,true)&&valid(r.waitS,3600));
  return {sequence:r.sequence,amountG:r.amountG,pourS:r.pourS,waitS:r.waitS};
 });
 need(result.some(r=>r.amountG!==null||r.pourS!==null||r.waitS!==null));
 return result;
}
export function verifyStagePlanCount(rows,events){
 need(Array.isArray(events)&&events.length>0&&events.length<=60);
 let count=0;
 for(let i=0;i<events.length;i++){
  const e=events[i];need(e?.sequence===i+1&&e.event_type==="POUR"&&Number.isFinite(e.water?.added_g?.value)&&e.water.added_g.value>0&&Number.isFinite(e.timing?.duration_s?.value)&&e.timing.duration_s.value>0);count++;
  const n=events[i+1];if(n?.event_type==="WAIT"){need(n.sequence===i+2&&n.water?.added_g?.value===0&&Number.isFinite(n.timing?.duration_s?.value)&&n.timing.duration_s.value>0);i++;}
 }
 need(count===rows.length);
}
export function stageObservationRecord(rows){
 const normalized=normalizeStageObservations(rows);
 let g=0,t=0,completeG=true,completeT=true;
 const observations=normalized.map(r=>{
  if(r.amountG===null)completeG=false;else g+=Math.round(r.amountG*10);
  if(r.pourS===null||r.waitS===null)completeT=false;else t+=Math.round(r.pourS*10)+Math.round(r.waitS*10);
  return {...r,cumulativeG:completeG?g/10:null,averageFlowGPerS:r.amountG===null||r.pourS===null?null:r.amountG/r.pourS};
 });
 return {version:"BM-ACTUAL-STAGES-1",origin:"MANUAL_REPORTED",rows:observations,totalG:completeG?g/10:null,totalS:completeT?t/10:null};
}
