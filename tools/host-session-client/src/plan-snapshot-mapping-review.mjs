// Candidate mapping, isolated review only. Not a production Host Create adapter.
// Reuse existing parameter names and FieldValue/PourEvent shapes. Do not invent
// calculation IDs, bean identities, conversion IDs or a new Snapshot collection.
export const MAPPING_REVIEW_ID="BM-PLAN-SNAPSHOT-MAPPING-REVIEW-0.1.0";
const devices=new Set(["DEV-BLUE-BOTTLE-DRIPPER","DEV-HARIO-V60-CLASSIC","DEV-KALITA-WAVE-155","DEV-KALITA-WAVE-185"]);
function need(ok,code){if(!ok)throw Error(code);}
const finite=(v,min,max)=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max;
const text=v=>typeof v==="string"&&v.length>0&&v===v.trim()&&!v.includes("/");
const tenth=(v,min=0)=>finite(v,min,1e6)&&Math.abs(v*10-Math.round(v*10))<1e-7;
const freeze=x=>{if(x&&typeof x==="object"){for(const v of Object.values(x))freeze(v);Object.freeze(x);}return x;};
const fv=(value,unit,calculated=false)=>({source:{value:calculated?null:value,status:calculated||value===null?"not_stated":"user_entered",unit,raw_text:calculated||value===null?null:String(value),evidence_refs:[]},effective:{value,status:value===null?"not_yet_recorded":calculated?"calculated":"user_override",unit,policy_id:null,...(calculated?{derivation:"water_total / dose"}:{})}});
const evValue=(value,unit,status)=>({value,unit,status:value===null?"not_yet_recorded":status,raw_text:null});
const unknown=(unit=null)=>evValue(null,unit,"not_yet_recorded");
export function reviewManualPourSnapshot({mode,confirmation,stageOrigin,plan,deviceId,selectedBeanId}={}){
 need(mode==="isolated_review","MAPPING_ISOLATED_ONLY");
 need(confirmation==="CONFIRMED_MANUAL_INPUT"&&stageOrigin==="explicit_manual","MAPPING_CONFIRMATION_REQUIRED");
 need(plan?.status==="ANALYSIS_ONLY"&&plan.executionEligible===false&&plan.analysis?.source?.kind==="manual","MAPPING_MANUAL_ONLY");
 const a=plan.analysis,g=plan.grind;
 need(a.brewMethod==="POUR_OVER"&&devices.has(deviceId)&&text(selectedBeanId),"MAPPING_DEVICE_OR_BEAN_SELECTION_REQUIRED");
 need(tenth(a.doseG,.1)&&tenth(a.contactWaterG,.1)&&a.contactWaterG>a.doseG&&
  (a.bypassWaterG===null||tenth(a.bypassWaterG))&&(a.waterTempC===null||finite(a.waterTempC,0,100))&&
  (a.brewTimeSeconds===null||tenth(a.brewTimeSeconds,.1)),"MAPPING_PARAMETERS_INVALID");
 need(g&&g.choice==="standard_d"&&Number.isInteger(g.standardD)&&finite(g.standardD,1,40),"MAPPING_DIRECT_D_ONLY");
 need(Array.isArray(plan.stages)&&plan.stages.length<=30,"MAPPING_STAGES_INVALID");
 const parameters={dose:fv(a.doseG,"g"),water_total:fv(a.contactWaterG,"g"),water_temperature:fv(a.waterTempC,"°C"),target_total_time:fv(a.brewTimeSeconds,"s"),brew_ratio:fv(a.contactWaterG/a.doseG,null,true),bypass_water:fv(a.bypassWaterG,"g"),grind:fv(g.standardD,"D")};
 let time=0,water=0;const events=[];
 function event(type,start,end,added,cum){
  const sequence=events.length+1,pour=type==="POUR";
  events.push({event_id:"manual-event-"+sequence,sequence,event_type:type,label:pour?"주입":"대기",
   timing:{start_s:evValue(start,"s","calculated"),end_s:evValue(end,"s","calculated"),duration_s:evValue(Math.round((end-start)*10)/10,"s","user_entered"),target_reached_s:pour?evValue(end,"s","calculated"):unknown("s"),time_semantics:"planned_elapsed_seconds"},
   water:{added_g:evValue(added,"g",pour?"user_entered":"calculated"),cumulative_g:evValue(cum,"g","calculated")},
   motion:{status:"not_yet_recorded"},agitation:{type:unknown(),duration_s:unknown("s"),count:unknown()},trigger_condition:unknown(),evidence_refs:[]});
 }
 for(const [i,s] of plan.stages.entries()){
  need(s.sequence===i+1&&tenth(s.addedG,.1)&&tenth(s.pourS,.1)&&tenth(s.waitS),"MAPPING_STAGE_INVALID");
  const start=time,finish=time+Math.round(s.pourS*10),end=finish+Math.round(s.waitS*10);
  water+=Math.round(s.addedG*10);
  need(s.startS===start/10&&s.pourEndS===finish/10&&s.endS===end/10&&s.cumulativeG===water/10,"MAPPING_STAGE_TAMPERED");
  event("POUR",start/10,finish/10,s.addedG,water/10);
  if(end>finish)event("WAIT",finish/10,end/10,0,water/10);
  time=end;
 }
 if(events.length){
  need(plan.stageStatus==="complete"&&water===Math.round(a.contactWaterG*10)&&plan.stageTimeS===time/10&&a.brewTimeSeconds!==null&&a.brewTimeSeconds>=time/10,"MAPPING_STAGE_TOTAL_INVALID");
  need(plan.unallocatedTimeS===(Math.round(a.brewTimeSeconds*10)-time)/10,"MAPPING_UNALLOCATED_INVALID");
 }else need(plan.stageStatus==="not_entered"&&plan.stageTimeS===null&&plan.unallocatedTimeS===null,"MAPPING_STAGE_STATUS_INVALID");
 // This is an isolated test fixture candidate, not a write authorization.
 return freeze({mappingId:MAPPING_REVIEW_ID,status:"REVIEW_ONLY",executionEligible:false,unallocatedTimeS:events.length?plan.unallocatedTimeS:null,missing:["approved_parameter_conversion","verified_catalog_and_owner_lineage","request_first_calculation_result_ref","motion_profile","production_host_configuration"],candidateSessionDraft:{brew_type:"single",device_id:deviceId,plan_snapshot:{parameters,pour_events:events,selected_bean_id:selectedBeanId}}});
}
