import type {TemporalReview} from "./temporalResearchReview";
import {basicTastePreview,type TasteReference,type TasteRoast} from "./basicTastePreview";
export const CUMULATIVE_TASTE_MODEL_ID="BM-B-TASTE-DISPLAY-0.1.0";
const keys=["acidity","sweetness","bitterness"] as const;
export type CupTaste=Readonly<Record<typeof keys[number],number>>;
export type CupTastePoint=Readonly<{seconds:number;cupG:number;taste:CupTaste|null;fractionTaste:CupTaste|null}>;
const bound=(x:number)=>Math.max(0,Math.min(5,x));
function combine(previous:CupTaste|null,mass:number,fraction:CupTaste,delta:number):CupTaste{
 if(!previous||mass<=0)return fraction;
 return Object.freeze(Object.fromEntries(keys.map(k=>[k,bound(previous[k]+delta/(mass+delta)*(fraction[k]-previous[k]))])) as Record<typeof keys[number],number>);
}
// Approximation of sensory display, NOT mass balance of actual chemical
// concentrations. No calibrated final sensory score exists in current engine.
export function buildCumulativeTaste(review:TemporalReview,roast:TasteRoast="unknown",reference?:TasteReference){
 const points:CupTastePoint[]=[];let previous:CupTaste|null=null,mass=0;
 for(const p of review.points){
  const delta=Math.max(0,p.cupMassG-mass);
  let fractionTaste:CupTaste|null=null;
  if(delta>0&&p.taste){
   const raw=p.taste;
   const source=review.method==="CLEVER"?{...raw,sweetness:raw.sweetness*Math.max(0,Math.min(1,raw.acidity/100))}:raw;
   const t=basicTastePreview(source,roast,reference?.notes);
   fractionTaste=Object.freeze({acidity:bound(t.acidity/20),sweetness:bound(t.sweetness/20),bitterness:bound(t.bitterness/20)});
   previous=combine(previous,mass,fractionTaste,delta);
  }
  points.push(Object.freeze({seconds:p.seconds,cupG:p.cupMassG,taste:p.cupMassG>0?previous:null,fractionTaste}));mass=p.cupMassG;
 }
 return Object.freeze({modelId:CUMULATIVE_TASTE_MODEL_ID,points:Object.freeze(points),finalTaste:points.at(-1)?.taste??null,executionEligible:false as const});
}
export function cumulativeTasteAt(model:ReturnType<typeof buildCumulativeTaste>,seconds:number):CupTaste|null{
 if(!Number.isFinite(seconds)||seconds<0||seconds>(model.points.at(-1)?.seconds??0))return null;
 const i=model.points.findIndex(p=>p.seconds>=seconds);if(i<0)return null;
 const hi=model.points[i];if(i===0||hi.seconds===seconds)return hi.taste;
 const lo=model.points[i-1],delta=Math.max(0,(hi.cupG-lo.cupG)*(seconds-lo.seconds)/(hi.seconds-lo.seconds));
 if(delta<=0)return lo.taste;
 if(!hi.fractionTaste)return lo.taste;
 return combine(lo.taste,lo.cupG,hi.fractionTaste,delta);
}
