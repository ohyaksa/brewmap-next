import type {MotionPreview} from "./planMotionPreview";
import {projectMotionPreview} from "./planMotionPreview";
type Projection=NonNullable<ReturnType<typeof projectMotionPreview>>;
export const guideTime=(s:number)=>Math.floor(Math.max(0,s)/60)+":"+String(Math.floor(Math.max(0,s)%60)).padStart(2,"0");
export function guidePresentation(preview:MotionPreview,current:Projection,seconds:number){
 const stage=preview.plan.stages.find(s=>s.sequence===current.stage);
 const next=stage?preview.plan.stages.find(s=>s.sequence===stage.sequence+1):undefined;
 const remaining=Math.max(0,current.phase==="POUR"&&stage?stage.pourEndS-seconds:current.phase==="WAIT"&&stage?stage.endS-seconds:preview.review.durationS-seconds);
 const target=current.projection.targetWaterG??0,total=preview.review.contactWaterG;
 const phaseLabel=current.phase==="POUR"?current.stage+"단계 물 붓기":current.phase==="WAIT"?current.stage+"단계 대기":current.phase==="COMPLETE"?"안내 완료":"마지막 배출 대기";
 const nextLabel=current.phase==="POUR"&&stage&&stage.waitS>0?"다음: "+stage.waitS+"초 대기":next?"다음: "+next.sequence+"단계 "+next.addedG+"g 붓기":current.phase==="COMPLETE"?"직접 추출 여부를 확인해 주세요.":current.phase==="UNALLOCATED"?"다음: 안내 완료":preview.review.durationS>(stage?.endS??seconds)?"다음: 마지막 배출 대기":"다음: 안내 완료";
 const cue=current.phase==="POUR"&&stage?phaseLabel+". "+stage.addedG+"그램, "+stage.pourS+"초 동안 부으세요.":current.phase==="WAIT"&&stage?stage.waitS+"초 대기하세요.":current.phase==="COMPLETE"?"추출 안내가 끝났습니다.":"추가 물 붓기 없이 배출을 기다리세요.";
 return {stage,phaseLabel,nextLabel,remaining,target,endTarget:stage?.cumulativeG??total,total,progress:Math.max(0,Math.min(100,100*seconds/preview.review.durationS)),waterProgress:Math.max(0,Math.min(100,100*target/total)),cue,cueKey:current.phase+":"+(current.stage??0)};
}
// Presentation-only bed settling. No physical height, actual mass, or extraction
// prediction is inferred from these dimensionless animation parameters.
export function guideVisualFrame(current:Projection,preview:MotionPreview,seconds:number){
 const s=preview.plan.stages.find(x=>x.sequence===current.stage);
 const wet=current.frame.currentWaterG>0;
 const pouring=current.phase==="POUR";
 const t=current.phase==="WAIT"&&s?Math.max(0,seconds-s.pourEndS):current.phase==="UNALLOCATED"?Math.max(0,seconds-(preview.plan.stages.at(-1)?.endS??seconds)):current.phase==="COMPLETE"?8:0;
 const settling=Math.min(1,t/6.5),ease=settling*settling*(3-2*settling);
 const dome=wet?(pouring?1:1-ease):0;
 return {...current.frame,agitation:wet?(pouring?2.4:1.2*(1-ease)):0,
  bedShape:{dome,crater:wet?1-dome:1,phase:!wet?"PRE_POUR":pouring?"POUR":ease>=1?"DRAINED":"DRAIN"},
  // 0..18 is an illustrative renderer input, not estimated retained liquid.
  slurryGrams:wet?(pouring?Math.min(18,current.frame.waterRatio*55):Math.min(18,current.frame.waterRatio*55)*(1-ease)):0,
  showSteam:wet&&current.frame.isRunning&&current.phase!=="COMPLETE"&&preview.plan.analysis.waterTempC!==null&&preview.plan.analysis.waterTempC>=85,
  motionBasis:"VISUAL_ONLY_CENTER_STREAM_AND_BED_SETTLING" as const};
}
