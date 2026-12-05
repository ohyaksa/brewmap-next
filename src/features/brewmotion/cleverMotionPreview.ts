import {predictCleverScenario,type CleverScenario} from "../brewiq/cleverScenarioModel";
import {cleverTemporalReview,projectResearchAtTime} from "../brewiq/temporalResearchReview";
// Clock zero is AFTER the initial fill; no invented pour rate or valve actuation.
export function createCleverMotionPreview(input:CleverScenario){
 const result=predictCleverScenario(input),review=cleverTemporalReview(result);
 return Object.freeze({kind:"CLEVER_LOCAL_PREVIEW" as const,result,review,executionEligible:false as const});
}
export type CleverMotionPreview=ReturnType<typeof createCleverMotionPreview>;
export function projectCleverMotion(preview:CleverMotionPreview,seconds:number,playing:boolean){
 if(preview.kind!=="CLEVER_LOCAL_PREVIEW"||preview.executionEligible!==false)return null;
 const {result,review}=preview,p=projectResearchAtTime(review,seconds);
 if(!p)return null;
 const x=result.input,end=result.central.undilutedMassG,finished=seconds>=review.durationS;
 const phase=finished?"COMPLETE":seconds<x.immersionS?"IMMERSION":"DRAWDOWN";
 const open=phase!=="IMMERSION",running=playing&&!finished;
 const remaining=Math.max(0,1-p.expectedCupG/end);
 return Object.freeze({phase,projection:p,remainingS:Math.max(0,(phase==="IMMERSION"?x.immersionS:review.durationS)-seconds),frame:Object.freeze({enabled:true,serverTimeOnly:true,dripperType:"clever",timeSec:seconds,isRunning:running,isPouring:false,activeDrip:running&&open&&p.expectedCupG<end,cleverValveOpen:open,cleverFillFraction:remaining,waterRatio:1,currentWaterG:x.waterG,totalWaterG:x.waterG,extractedRatio:p.expectedCupG/end,extractedVolumeMl:p.expectedCupG,brewTemperatureC:x.temperatureC,flowRate:0,showSteam:false,executionEligible:false})});
}
