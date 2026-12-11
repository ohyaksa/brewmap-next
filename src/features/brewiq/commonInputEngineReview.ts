// Shared input adapter for the existing deployed research and recommendation
// engines. Isolated review only. No browser persistence or Host authority.
import {buildFullPlanReview,type StageInput} from "./fullPlanReview";
import {estimatePourReview,POUR_ESTIMATE_MODEL_ID,type EstimateDripper} from "./pourResearchEstimate";
import {pourTemporalReview,projectTasteTrend,projectResearchAtTime,TEMPORAL_MODEL_ID,LEGACY_TEMPORAL_MODEL_ID,type TemporalReview} from "./temporalResearchReview";
import {reviewRecipeCandidates,type Component} from "../recipes/recipeSimilarity";
import {buildPublicReviewCandidates} from "../recipes/recommendationCandidates";
import {LEGACY_BEAN_PROFILES} from "../recipes/originalRecipeCatalog.ts";
import {ADDITIONAL_VENDOR_BEANS} from "../recipes/additionalVendorBeans";
import {beanSearchKey} from "../recipes/preferredVendorBeans";
type ValueEnvelope=Readonly<{effective:Readonly<{value:number|null;unit:string|null}>}>;
type Event=Readonly<{sequence:number;event_type:string;timing:{start_s:{value:number};end_s:{value:number};duration_s:{value:number}};water:{added_g:{value:number};cumulative_g:{value:number}}}>;
type Part=Readonly<{bean_id:string;applied_ratio_bp:number;planned_dose_g:number}>;
type Lineage=Readonly<{brew_type:"single"|"blend";bean_id:string|null;blend_snapshot:null|{total_dose_g:number;components:readonly Part[]}}>;
type InputOwner=Readonly<{owner_actor_id:string;owner_user_id?:never}>|Readonly<{owner_user_id:string;owner_actor_id?:never}>;
export type CommonInputReview=InputOwner&Readonly<{status:"INPUT_REVIEW_ONLY";executionEligible:false;input_revision_no:number;input_hash:string;canonicalization_version:string;normalized_input:Readonly<{mapping_id:string;brew_method:string;brew_type:"single"|"blend";device_id:string;parameters:Readonly<Record<string,ValueEnvelope>>;pour_events:readonly Event[];verified_lineage:Lineage;unallocated_time_s:number|null}>}>;
const DEVICE_MAP:Readonly<Record<string,EstimateDripper>>=Object.freeze({"DEV-BLUE-BOTTLE-DRIPPER":"bluebottle","DEV-HARIO-V60-CLASSIC":"hario","DEV-KALITA-WAVE-155":"kalita","DEV-KALITA-WAVE-185":"kalita"});
// Only exact IDs from the existing isolated catalog mappers. These are review
// candidates, not a proof of seller/lot identity or authorization to publish.
const keyMap=new Map<string,string>([
 ...Object.keys(LEGACY_BEAN_PROFILES).map(k=>["legacy_bean_"+k,beanSearchKey(k)] as const),
 ...["yirgacheffe_g2",...ADDITIONAL_VENDOR_BEANS.map(p=>p.id)].map(k=>["BM-CAND-BEAN-"+k,beanSearchKey(k)] as const)
]);
function fail(code:string):never{throw Error(code);}
function inputOwner(input:CommonInputReview):InputOwner{
 const native=Object.hasOwn(input,"owner_user_id"),legacy=Object.hasOwn(input,"owner_actor_id");
 if(native===legacy)fail("ENGINE_REVIEW_INPUT_INVALID");
 if(native){if(typeof input.owner_user_id!=="string"||!/^usr[12]_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(input.owner_user_id))fail("ENGINE_REVIEW_INPUT_INVALID");return {owner_user_id:input.owner_user_id};}
 if(typeof input.owner_actor_id!=="string"||!input.owner_actor_id)fail("ENGINE_REVIEW_INPUT_INVALID");return {owner_actor_id:input.owner_actor_id};
}
function read(input:CommonInputReview){
 inputOwner(input);
 if(input.status!=="INPUT_REVIEW_ONLY"||input.executionEligible!==false||!/^[a-f0-9]{64}$/.test(input.input_hash)||!Number.isSafeInteger(input.input_revision_no)||input.input_revision_no<1||input.canonicalization_version!=="BM-CALC-INPUT-CANONICAL-REVIEW-0.1.0")fail("ENGINE_REVIEW_INPUT_INVALID");
 const n=input.normalized_input,device=DEVICE_MAP[n.device_id];
 if(n.mapping_id!=="BM-PLAN-SNAPSHOT-MAPPING-REVIEW-0.1.0"||n.brew_method!=="POUR_OVER"||!device||n.brew_type!==n.verified_lineage.brew_type)fail("ENGINE_REVIEW_SCOPE_UNSUPPORTED");
 const p=n.parameters;
 function value(k:string,unit:string|null,required=false){
  const f=p[k]?.effective;
  if(!f||f.unit!==unit||(f.value===null?required:typeof f.value!=="number"||!Number.isFinite(f.value)))fail("ENGINE_REVIEW_PARAMETER_INVALID:"+k);
  return f.value;
 }
 const dose=value("dose","g",true)!,water=value("water_total","g",true)!,ratio=value("brew_ratio",null,true)!;
 const temp=value("water_temperature","°C"),time=value("target_total_time","s"),bypass=value("bypass_water","g"),d=value("grind","D",true)!;
 if(dose<=0||water<=dose||ratio!==water/dose||!Number.isInteger(d)||d<1||d>40)fail("ENGINE_REVIEW_PARAMETER_INVALID");
 const stages:StageInput[]=[];
 let cursor=0,cumulative=0;
 const events=n.pour_events;
 for(let i=0;i<events.length;i++){
  const e=events[i],p=e.timing;
  if(e.sequence!==i+1||e.event_type!=="POUR"||p.start_s.value!==cursor||!(p.end_s.value>cursor)||Math.abs(p.end_s.value-cursor-p.duration_s.value)>1e-7||!(e.water.added_g.value>0))fail("ENGINE_REVIEW_EVENT_INVALID");
  cumulative=Math.round((cumulative+e.water.added_g.value)*10)/10;
  if(e.water.cumulative_g.value!==cumulative)fail("ENGINE_REVIEW_EVENT_INVALID");
  cursor=p.end_s.value;let wait=0;
  const next=events[i+1];
  if(next?.event_type==="WAIT"){
   const q=next.timing;
   if(next.sequence!==i+2||q.start_s.value!==cursor||!(q.end_s.value>cursor)||Math.abs(q.end_s.value-cursor-q.duration_s.value)>1e-7||next.water.added_g.value!==0||next.water.cumulative_g.value!==cumulative)fail("ENGINE_REVIEW_EVENT_INVALID");
   wait=q.duration_s.value;cursor=q.end_s.value;i++;
  }
  stages.push({amountG:String(e.water.added_g.value),pourS:String(p.duration_s.value),waitS:String(wait)});
 }
 const str=(v:number|null)=>v===null?"":String(v);
 const plan=buildFullPlanReview({values:{brewMethod:"POUR_OVER",doseG:str(dose),contactWaterG:str(water),bypassWaterG:str(bypass),waterTempC:str(temp),brewTimeSeconds:str(time),grinderSetting:str(d),grinderScale:"",equipmentNote:""},source:{kind:"manual"},grinderChoice:"standard_d",stages});
 if(plan.unallocatedTimeS!==n.unallocated_time_s)fail("ENGINE_REVIEW_TIME_MISMATCH");
 const l=n.verified_lineage;
 const parts=l.brew_type==="single"&&l.bean_id&&l.blend_snapshot===null?[{bean_id:l.bean_id,applied_ratio_bp:10000,planned_dose_g:dose}]:l.brew_type==="blend"&&l.bean_id===null&&l.blend_snapshot?.total_dose_g===dose?l.blend_snapshot.components:fail("ENGINE_REVIEW_LINEAGE_INVALID");
 // Multiple purchases of the same bean are distinct lineage but one recipe
 // composition key. Unknown physical IDs remain opaque, never name-matched.
 const grouped=new Map<string,number>();
 for(const part of parts){
  if(!part.bean_id||!Number.isSafeInteger(part.applied_ratio_bp)||part.applied_ratio_bp<=0||!Number.isFinite(part.planned_dose_g)||part.planned_dose_g<=0)fail("ENGINE_REVIEW_LINEAGE_INVALID");
  const key=keyMap.get(part.bean_id)??("unmapped:"+part.bean_id);
  grouped.set(key,(grouped.get(key)??0)+part.applied_ratio_bp);
 }
 if(parts.length<1||parts.length>3||parts.reduce((s,p)=>s+p.applied_ratio_bp,0)!==10000||Math.abs(parts.reduce((s,p)=>s+p.planned_dose_g,0)-dose)>1e-7)fail("ENGINE_REVIEW_LINEAGE_INVALID");
 const components:Component[]=[...grouped].map(([beanKey,ratioBp])=>({beanKey,ratioBp}));
 return {plan,device,dose,ratio,components};
}
function wrap(input:CommonInputReview,kind:"recommendation"|"prediction",engine_version:string,result:unknown){
 return Object.freeze({status:"REVIEW_ONLY" as const,executionEligible:false as const,kind,engine_version,...inputOwner(input),input_revision_no:input.input_revision_no,input_hash:input.input_hash,result});
}
export function recommendCommonInput(input:CommonInputReview){
 const {device,dose,ratio,components}=read(input);
 const result=reviewRecipeCandidates({deviceFamily:device,doseG:dose,ratio,components},buildPublicReviewCandidates());
 // Limit payload to review shortlist. Preserve source identity and policy;
 // no personal history or private recipes queried by this adapter.
 return wrap(input,"recommendation",result.rankingPolicy,{...result,ranked:result.ranked.slice(0,10),review:result.review.map(r=>({candidateId:r.candidate.id,reasons:r.match.reasons})),scope:"PUBLIC_REFERENCE_ONLY",unmappedBeanKeys:components.filter(c=>c.beanKey.startsWith("unmapped:")).map(c=>c.beanKey)});
}
export function predictCommonInput(input:CommonInputReview){
 const {plan,device}=read(input);
 const estimate=estimatePourReview(plan,device);
 const temporal=estimate?pourTemporalReview(plan,estimate):null;
 return wrap(input,"prediction",POUR_ESTIMATE_MODEL_ID,{estimate,temporal,trend:temporal?temporal.points.map(p=>({seconds:p.seconds,trend:projectTasteTrend(temporal,p.seconds)})):null,scope:"MANUAL_DIRECT_D_RESEARCH",blendSpecificCorrectionApplied:false});
}


// Pure read-only projection for a caller that has already verified committed
// Session and Prediction records. Does not grant Host or Timer authority.
type ConfirmedPlanRef=Readonly<{request_id:string;calculation_input_snapshot_id:string;input_revision_no:number;input_hash:string;calculation_run_id:string;prediction_snapshot_id:string}>;
type ConfirmedSession=InputOwner&Readonly<{brew_session_id:string;plan_snapshot:{calculation_result_ref:ConfirmedPlanRef}}>;
type StoredResearchPrediction=ConfirmedPlanRef&InputOwner&Readonly<{prediction_status:string;predicted_outputs:{temporal_research:TemporalReview|null}}>;
type RuntimeProjection=Readonly<{sessionId:string;status:string;verification:string;elapsedMs:number|null;runtimeToken:number;lastSequence:number}>;
function sameStoredOwner(a:InputOwner,b:InputOwner){
 if(!a||!b)return false;
 const native=Object.hasOwn(a,"owner_user_id"),legacy=Object.hasOwn(a,"owner_actor_id");
 if(native===legacy)return false;
 return native?typeof a.owner_user_id==="string"&&/^usr[12]_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(a.owner_user_id)&&a.owner_user_id===b.owner_user_id&&!Object.hasOwn(b,"owner_actor_id"):typeof a.owner_actor_id==="string"&&!!a.owner_actor_id&&a.owner_actor_id===b.owner_actor_id&&!Object.hasOwn(b,"owner_user_id");
}
export function projectConfirmedResearch(session:ConfirmedSession,prediction:StoredResearchPrediction,runtime:RuntimeProjection|null){
 const ref=session?.plan_snapshot?.calculation_result_ref;
 if(!ref||!prediction||!runtime||!session.brew_session_id||!sameStoredOwner(session,prediction)||runtime.sessionId!==session.brew_session_id||runtime.verification!=="SERVER_CONFIRMED"||!["RUNNING","PAUSED","STOPPED"].includes(runtime.status)||!Number.isSafeInteger(runtime.elapsedMs)||runtime.elapsedMs===null||runtime.elapsedMs<0||!Number.isSafeInteger(runtime.runtimeToken)||runtime.runtimeToken<1||!Number.isSafeInteger(runtime.lastSequence)||runtime.lastSequence<1||prediction.prediction_status!=="uncalibrated_research")return null;
 for(const k of ["request_id","calculation_input_snapshot_id","input_revision_no","input_hash","calculation_run_id","prediction_snapshot_id"] as const){if(ref[k]==null||ref[k]!==prediction[k])return null;}
 const review=prediction.predicted_outputs?.temporal_research;
 if(!review||![TEMPORAL_MODEL_ID,LEGACY_TEMPORAL_MODEL_ID].includes(review.modelId)||review.executionEligible!==false||!Number.isFinite(review.durationS)||review.durationS<=0)return null;
 const elapsedS=runtime.elapsedMs/1000;
 const research=projectResearchAtTime(review,Math.min(elapsedS,review.durationS));
 if(!research)return null;
 return Object.freeze({status:"SERVER_TIME_RESEARCH_PROJECTION" as const,sessionId:session.brew_session_id,inputHash:ref.input_hash,runtimeToken:runtime.runtimeToken,elapsedS,withinPlan:elapsedS<=review.durationS,planElapsedS:research.elapsedS,expected:research,executionEligible:false as const});
}


// Frame adapter for committed, server-verified records only. Visual geometry
// is a qualitative illustration, not a reconstructed physical pour trajectory.
type RendererSession=ConfirmedSession&Readonly<{device_id:string;session_status:string;plan_snapshot:ConfirmedSession["plan_snapshot"]&{parameters:Readonly<Record<string,ValueEnvelope>>;pour_events:readonly Event[]}}>;
const RENDER_DRIPPERS=Object.freeze({"DEV-BLUE-BOTTLE-DRIPPER":"blueBottle","DEV-HARIO-V60-CLASSIC":"v60","DEV-KALITA-WAVE-155":"kalita","DEV-KALITA-WAVE-185":"kalita"} as const);
export function projectConfirmedRendererFrame(session:RendererSession,prediction:StoredResearchPrediction,runtime:RuntimeProjection|null){
 const projection=projectConfirmedResearch(session,prediction,runtime);
 if(!projection||!runtime||session.session_status!=="committed"||!Object.hasOwn(RENDER_DRIPPERS,session.device_id))return null;
 const dripper=RENDER_DRIPPERS[session.device_id as keyof typeof RENDER_DRIPPERS];
 const plan=session.plan_snapshot,params=plan.parameters,review=prediction.predicted_outputs.temporal_research!;
 const water=params?.water_total?.effective.value,temp=params?.water_temperature?.effective.value,duration=params?.target_total_time?.effective.value;
 const dose=params?.dose?.effective.value;
 if(params?.water_total?.effective.unit!=="g"||params?.water_temperature?.effective.unit!=="°C"||params?.target_total_time?.effective.unit!=="s"||params?.dose?.effective.unit!=="g"||typeof water!=="number"||!Number.isFinite(water)||water<=0||typeof dose!=="number"||!Number.isFinite(dose)||dose<=0||typeof temp!=="number"||!Number.isFinite(temp)||temp<=0||temp>100||duration!==review.durationS||water!==review.contactWaterG||review.method!=="POUR_OVER"||!Array.isArray(plan.pour_events)||!plan.pour_events.length||plan.pour_events.length>60)return null;
 let time=0,amount=0,plannedWater=0,active:Event|null=null;
 for(const [j,e] of plan.pour_events.entries()){
  const start=e.timing.start_s.value,end=e.timing.end_s.value,dt=e.timing.duration_s.value,added=e.water.added_g.value;
  if(e.sequence!==j+1||!["POUR","WAIT"].includes(e.event_type)||![start,end,dt,added,e.water.cumulative_g.value].every(Number.isFinite)||start!==time||end<=start||end>review.durationS||Math.abs(end-start-dt)>1e-7||added<0||(e.event_type==="POUR"?added<=0:added!==0))return null;
  amount=Math.round((amount+added)*10)/10;if(amount!==e.water.cumulative_g.value)return null;
  const t=projection.planElapsedS;
  if(e.event_type==="POUR")plannedWater+=added*Math.max(0,Math.min(1,(t-start)/dt));
  if(start<=t&&t<end)active=e;
  time=end;
 }
 if(amount!==water||projection.expected.targetWaterG===null||Math.abs(plannedWater-projection.expected.targetWaterG)>1e-6)return null;
 const endMass=review.points.at(-1)?.cupMassG,cup=projection.expected.expectedCupG;
 if(typeof endMass!=="number"||!Number.isFinite(endMass)||endMass<=0||!Number.isFinite(cup)||cup<0||cup>endMass+1e-7)return null;
 const running=runtime.status==="RUNNING"&&projection.elapsedS<review.durationS;
 const pouring=running&&active?.event_type==="POUR";
 const flow=pouring?active!.water.added_g.value/active!.timing.duration_s.value:0;
 if(!Number.isFinite(flow)||flow>20)return null; // renderer supported range
 return Object.freeze({enabled:true,serverTimeOnly:true,sessionId:session.brew_session_id,inputHash:projection.inputHash,runtimeToken:projection.runtimeToken,dripperType:dripper,timeSec:projection.planElapsedS,isRunning:running,isPouring:pouring,waterRatio:Math.max(0,Math.min(1,plannedWater/water)),extractedRatio:Math.max(0,Math.min(1,cup/endMass)),currentWaterG:plannedWater,totalWaterG:water,slurryGrams:Math.max(0,plannedWater-cup-(water-endMass)),brewTemperatureC:temp,extractedVolumeMl:cup,activeDrip:running&&projection.expected.expectedIntervalFlowGPerS>0,flowRate:flow,flowMin:flow,flowMax:flow,impactPoint:[0,0],dropHeightCm:4,agitation:0,impactStrength:pouring?0.8:0,showSteam:false,showGuides:false,cutaway:false,thermalMode:false,concentrationRatio:0.4,motionBasis:"VISUAL_ONLY_CENTER_STREAM",volumeBasis:"VISUAL_APPROX_1G_PER_ML",executionEligible:false});
}
