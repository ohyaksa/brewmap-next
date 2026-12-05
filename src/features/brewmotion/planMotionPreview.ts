import type {TasteReference} from "../brewiq/basicTastePreview";
// Explicit non-persisted plan visualization. Never creates a Session, a
// SERVER_CONFIRMED projection, actual observation, or execution authorization.
import type {Component} from "../recipes/recipeSimilarity";
import type {PlanReview} from "../brewiq/fullPlanReview";
import {estimatePourReview,type EstimateDripper} from "../brewiq/pourResearchEstimate";
import {pourTemporalReview,projectResearchAtTime,type TemporalReview} from "../brewiq/temporalResearchReview";
const drippers={bluebottle:"blueBottle",hario:"v60",kalita:"kalita"} as const;
export type MotionPreview=Readonly<{kind:"LOCAL_PLAN_PREVIEW";executionEligible:false;dripper:"blueBottle"|"v60"|"kalita";plan:PlanReview;review:TemporalReview;tasteReference?:TasteReference}>;
function freeze<T>(x:T):T{if(x&&typeof x==="object"&&!Object.isFrozen(x)){for(const v of Object.values(x))freeze(v);Object.freeze(x);}return x;}
export function createMotionPreview(plan:PlanReview,device:EstimateDripper|"",localReviewComponents?:readonly Component[],tasteReference?:TasteReference):MotionPreview|null{
 if(!device||!Object.hasOwn(drippers,device)||plan.status!=="ANALYSIS_ONLY"||plan.executionEligible!==false||plan.analysis.brewMethod!=="POUR_OVER"||plan.stageStatus!=="complete"||!plan.stages.length||plan.analysis.waterTempC===null||plan.analysis.waterTempC<=0||plan.stages.some(s=>s.addedG/s.pourS>20))return null;
 const estimate=estimatePourReview(plan,device,localReviewComponents),review=estimate?pourTemporalReview(plan,estimate):null;
 if(!review)return null;
 return freeze(structuredClone({kind:"LOCAL_PLAN_PREVIEW" as const,executionEligible:false as const,dripper:drippers[device],plan,review,...(tasteReference?{tasteReference}:{})}));
}
export function projectMotionPreview(preview:MotionPreview,seconds:number,playing:boolean){
 if(preview.kind!=="LOCAL_PLAN_PREVIEW"||preview.executionEligible!==false||!Number.isFinite(seconds)||seconds<0||seconds>preview.review.durationS)return null;
 const {review,plan}=preview,p=projectResearchAtTime(review,seconds);
 if(!p||p.targetWaterG===null)return null;
 const end=review.points.at(-1)!.cupMassG;
 if(!Number.isFinite(end)||end<=0)return null;
 const stage=plan.stages.find(s=>s.startS<=seconds&&seconds<s.endS);
 const phase=seconds>=review.durationS?"COMPLETE":!stage?"UNALLOCATED":seconds<stage.pourEndS?"POUR":"WAIT";
 const running=playing&&seconds<review.durationS,pouring=running&&phase==="POUR";
 const flow=stage&&phase==="POUR"?stage.addedG/stage.pourS:0;
 return freeze({phase,stage:stage?.sequence??null,projection:p,frame:{enabled:true,serverTimeOnly:true,timeSec:seconds,dripperType:preview.dripper,isRunning:running,isPouring:pouring,activeDrip:running&&p.expectedIntervalFlowGPerS>0,waterRatio:p.targetWaterG/review.contactWaterG,extractedRatio:p.expectedCupG/end,currentWaterG:p.targetWaterG,totalWaterG:review.contactWaterG,slurryGrams:Math.max(0,p.targetWaterG-p.expectedCupG-(review.contactWaterG-end)),brewTemperatureC:plan.analysis.waterTempC,extractedVolumeMl:p.expectedCupG,flowRate:pouring?flow:0,flowMin:pouring?flow:0,flowMax:pouring?flow:0,impactPoint:[0,0],dropHeightCm:4,agitation:0,impactStrength:pouring?0.8:0,showSteam:false,showGuides:false,cutaway:false,thermalMode:false,concentrationRatio:.4,motionBasis:"VISUAL_ONLY_CENTER_STREAM",volumeBasis:"VISUAL_APPROX_1G_PER_ML",executionEligible:false}});
}
