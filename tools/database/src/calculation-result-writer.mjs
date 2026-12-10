// Completed run + recommendation + prediction, isolated emulator only.
// Adapters are injected trusted server-side code, never client output payloads.
import {createHash} from "node:crypto";
import {isCalculationServerCandidate} from "./calculation-server-candidate.mjs";
import {canonicalJson,cloneJsonValue,deepFreeze} from "../../brewiq/recipe-value.js";
import {hashNormalizedInput,INPUT_CANONICALIZATION_VERSION} from "./calculation-input-review.mjs";
import {verifiedSourceProvenance} from "./calculation-admission-writer.mjs";
import {validateNewRecordRc3} from "./bm-sdb-rc3-business-validator.mjs";
import {hasCalculationIdentity,resolveCalculationIdentity,calculationRecordOwner,sameCalculationOwner,ownerFields} from "./calculation-record-owner.mjs";
const R="brewiq_calculation_requests",I="brewiq_calculation_input_snapshots",U="brewiq_calculation_runs",A="recommendation_snapshots",P="prediction_snapshots";
export const RESULT_ENGINE_VERSION="BM-COMMON-RESEARCH-RUN-0.1.0";
export const METRIC_VERSION="BM-UNCALIBRATED-METRICS-0.1.0";
const REC="BRI-0.1.0-review",PRED="BM-POUR-RESEARCH-0.1.0",TEMPORAL="BM-TEMPORAL-SCENARIO-0.4.0";
const need=(v,c)=>{if(!v)throw Error(c);};
const id=v=>typeof v==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(v);
const finite=v=>typeof v==="number"&&Number.isFinite(v);
const near=(a,b)=>finite(a)&&finite(b)&&Math.abs(a-b)<=1e-7*Math.max(1,Math.abs(a),Math.abs(b));
const sha=x=>createHash("sha256").update(canonicalJson(x),"utf8").digest("hex");
const copy=x=>cloneJsonValue(x,"calculation result");
const keys=["request_id","calculation_input_snapshot_id","input_revision_no","input_hash","calculation_run_id"];
const matches=(r,p)=>r&&keys.every(k=>r[k]===p[k])&&canonicalJson(ownerFields(r))===canonicalJson(ownerFields(p));
function output(raw,kind,version,input){
 const o=copy(raw);
 need(o?.status==="REVIEW_ONLY"&&o.executionEligible===false&&o.kind===kind&&o.engine_version===version&&canonicalJson(ownerFields(o))===canonicalJson(ownerFields(input))&&o.input_hash===input.input_hash&&o.input_revision_no===input.input_revision_no&&o.result&&typeof o.result==="object","CALC_RESULT_ADAPTER_MISMATCH");
 return o.result;
}
function makeMetrics(result,input){
 need(result.scope==="MANUAL_DIRECT_D_RESEARCH"&&result.blendSpecificCorrectionApplied===false,"CALC_RESULT_MODEL_SCOPE");
 const e=result.estimate,t=result.temporal,trend=result.trend;
 const dose=input.normalized_input.parameters.dose.effective.value,water=input.normalized_input.parameters.water_total.effective.value,bypass=input.normalized_input.parameters.bypass_water.effective.value;
 if(e!==null){
  need(e?.status==="UNCALIBRATED_ESTIMATE"&&e.executionEligible===false&&e.modelId===PRED&&["EMPIRICAL_CANDIDATE","FIXED_REFERENCE"].includes(e.eyBasis)&&finite(e.eyPercent)&&e.eyPercent>0&&e.eyPercent<=100&&finite(e.bgcK)&&e.bgcK>0&&e.beverageBeforeBypassG>0&&near(e.beverageBeforeBypassG,water-dose*e.bgcK)&&near(e.solidsG,dose*e.eyPercent/100)&&near(e.tdsBeforeBypassPercent,100*e.solidsG/e.beverageBeforeBypassG)&&e.tdsBeforeBypassPercent<=100,"CALC_RESULT_MASS_BALANCE");
  need(bypass===null?e.beverageFinalG===null&&e.tdsFinalPercent===null:near(e.beverageFinalG,e.beverageBeforeBypassG+bypass)&&near(e.tdsFinalPercent,100*e.solidsG/e.beverageFinalG),"CALC_RESULT_BYPASS_MISMATCH");
 }else need(t===null&&trend===null,"CALC_RESULT_TEMPORAL_WITHOUT_ENDPOINT");
 if(t!==null){
  need(e!==null&&[TEMPORAL,"BM-TEMPORAL-SCENARIO-0.3.0"].includes(t.modelId)&&t.executionEligible===false&&t.method==="POUR_OVER"&&Array.isArray(t.points)&&t.points.length>=2&&t.points.length<=500&&Array.isArray(trend)&&trend.length===t.points.length&&near(t.durationS,input.normalized_input.parameters.target_total_time.effective.value),"CALC_RESULT_TEMPORAL_INVALID");
  need(t.points[0].seconds===0&&t.points[0].cupMassG===0&&near(t.points.at(-1).seconds,t.durationS)&&near(t.points.at(-1).cupMassG,e.beverageBeforeBypassG)&&near(t.points.at(-1).targetWaterG,water),"CALC_RESULT_TEMPORAL_ENDPOINT");
  const taste=v=>v===null||v&&["acidity","sweetness","bitterness"].every(k=>finite(v[k])&&v[k]>=0&&v[k]<=100);
  for(let j=0;j<t.points.length;j++){
   const p=t.points[j],prev=t.points[j-1],tr=trend[j];
   need(finite(p.seconds)&&finite(p.cupMassG)&&p.cupMassG>=0&&finite(p.targetWaterG)&&p.targetWaterG>=0&&p.targetWaterG<=water+1e-7&&taste(p.taste)&&tr.seconds===p.seconds&&(tr.trend===null||["MODEL_SAMPLE","INTERPOLATED","EDGE_HOLD"].includes(tr.trend.basis)&&taste(tr.trend.taste)),"CALC_RESULT_TEMPORAL_POINT");
   if(prev)need(p.seconds>prev.seconds&&p.cupMassG>=prev.cupMassG-1e-7&&p.targetWaterG>=prev.targetWaterG-1e-7&&near(p.deltaCupG,Math.max(0,p.cupMassG-prev.cupMassG))&&near(p.cupFlowGPerS,p.deltaCupG/(p.seconds-prev.seconds)),"CALC_RESULT_TEMPORAL_POINT");
  }
 }else need(trend===null,"CALC_RESULT_TREND_WITHOUT_TEMPORAL");
 const entries=[["estimated_ey",e?.eyPercent??null,"%"],["estimated_tds_before_bypass",e?.tdsBeforeBypassPercent??null,"%"],["estimated_tds_final",e?.tdsFinalPercent??null,"%"],["estimated_cup_mass_before_bypass",e?.beverageBeforeBypassG??null,"g"],["estimated_cup_mass_final",e?.beverageFinalG??null,"g"]];
 return entries.map(([metric_id,value,unit])=>({metric_id,metric_contract_version:METRIC_VERSION,value,unit,value_state:value===null?"unavailable":"estimated",computation_outcome:value===null?"not_computed":"computed",validation_outcome:"uncalibrated_research",reason:value===null?"missing_input_or_model_unavailable":"research_estimate_not_measured",formula_version:PRED,engine_version:RESULT_ENGINE_VERSION,candidate_id:null}));
}
export function createCalculationResultWriter({mode,port,authenticatedIdentity,validateItem,recommendationReview,predictionReview,now=()=>new Date()}={}){
 need((mode==="isolated_test"||(mode==="server_candidate"&&isCalculationServerCandidate(port,authenticatedIdentity,validateItem)))&&typeof port?.runTransaction==="function"&&typeof authenticatedIdentity?.verifiedUid==="function"&&hasCalculationIdentity(authenticatedIdentity)&&typeof validateItem==="function"&&typeof recommendationReview==="function"&&typeof predictionReview==="function"&&typeof now==="function","CALC_RESULT_DISABLED");
 function checkRecord(c,r){need(validateItem(c,r)===true,"CALC_RESULT_SCHEMA_INVALID:"+c);}
 async function load(tx,uid,requestId,{historical=false,verifiedAuthority}={}){
  const authority=verifiedAuthority??await resolveCalculationIdentity(authenticatedIdentity,tx,uid);
  const r=await tx.get(R,requestId),ref=calculationRecordOwner(r,authority);
  need(r?.request_id===requestId&&ref&&r.admission_status==="committed"&&id(r.calculation_input_snapshot_id),"CALC_RESULT_REQUEST_FORBIDDEN");
  const owner=ref.owner;
  const i=await tx.get(I,r.calculation_input_snapshot_id);
  need(i?.request_id===requestId&&i.calculation_input_snapshot_id===r.calculation_input_snapshot_id&&sameCalculationOwner(i,ref)&&i.canonicalization_version===INPUT_CANONICALIZATION_VERSION&&Number.isSafeInteger(i.input_revision_no)&&i.input_revision_no>=1&&hashNormalizedInput(i.normalized_input)===i.input_hash&&canonicalJson(r.requested_outputs)===canonicalJson(["recommendation","prediction"]),"CALC_RESULT_INPUT_INVALID");
  checkRecord(R,r);checkRecord(I,i);verifiedSourceProvenance(i);
  const successor="BM-CREQ-"+sha({owner,first_operation:null,previous_request:requestId});
  if(!historical)need(await tx.get(R,successor)===null,"CALC_RESULT_STALE_REVISION");
  const key=sha({owner,requestId,engine:RESULT_ENGINE_VERSION});
  const pair={request_id:requestId,calculation_input_snapshot_id:i.calculation_input_snapshot_id,input_revision_no:i.input_revision_no,input_hash:i.input_hash,calculation_run_id:"BM-CRUN-"+key,[ref.field]:owner};
  const ids={run:pair.calculation_run_id,recommendation:"BM-REC-"+key,prediction:"BM-PRED-"+key};
  const u=await tx.get(U,ids.run),a=await tx.get(A,ids.recommendation),p=await tx.get(P,ids.prediction);
  let existing=null;
  if(u||a||p){
   need(matches(u,pair)&&matches(a,pair)&&matches(p,pair)&&u.execution_status==="completed"&&u.engine_version===RESULT_ENGINE_VERSION&&a.recommendation_snapshot_id===ids.recommendation&&p.prediction_snapshot_id===ids.prediction&&p.recommendation_snapshot_id===ids.recommendation,"CALC_RESULT_PARTIAL_OR_MISMATCH");
   checkRecord(U,u);checkRecord(A,a);checkRecord(P,p);
   existing={run:u,recommendation:a,prediction:p};
  }
  return {r,i,pair,ids,existing,legacyIncomplete:!!authority.accountOwner&&ref.field==="owner_actor_id"&&!existing};
 }
 function response(records,replay){
  const {run,recommendation,prediction}=records;
  const ref=Object.fromEntries(keys.map(k=>[k,run[k]]));
  return deepFreeze(copy({status:mode==="server_candidate"?"COMMITTED_SERVER_CANDIDATE":"COMMITTED_ISOLATED",executionEligible:false,replay,...records,calculationResultRef:{...ref,recommendation_snapshot_id:recommendation.recommendation_snapshot_id,prediction_snapshot_id:prediction.prediction_snapshot_id,candidate_id:null}}));
 }
 return Object.freeze({async history({cursor=null}={}){
  need(cursor===null||id(cursor),"CALC_HISTORY_CURSOR_INVALID");
  const uid=await authenticatedIdentity.verifiedUid();
  return port.runTransaction(async tx=>{
   const authority=await resolveCalculationIdentity(authenticatedIdentity,tx,uid);
   need(typeof tx.listRequestIds==="function","CALC_HISTORY_OWNER_UNVERIFIED");
   const ids=await tx.listRequestIds(cursor);
   need(Array.isArray(ids)&&ids.length<=21&&ids.every(id)&&new Set(ids).size===ids.length,"CALC_HISTORY_LIST_INVALID");
   const records=[];
   for(const requestId of ids.slice(0,20)){
    const v=await load(tx,uid,requestId,{historical:true,verifiedAuthority:authority});
    if(!v.existing)continue; // admitted but unfinished is not a prediction
    const {prediction:p}=v.existing,n=v.i.normalized_input,e=p.predicted_outputs?.research_estimate;
    const out=p.predicted_outputs;
    const metrics=makeMetrics({scope:"MANUAL_DIRECT_D_RESEARCH",blendSpecificCorrectionApplied:false,estimate:e,temporal:out.temporal_research,trend:out.taste_trend},v.i);
    need(p.model_version===PRED&&p.engine_version===RESULT_ENGINE_VERSION&&p.prediction_status===(e===null?"unavailable":"uncalibrated_research")&&canonicalJson(metrics)===canonicalJson(out.metrics),"CALC_HISTORY_METRIC_UNVERIFIED");
    const endpoint=out.taste_trend?.at(-1)?.trend??null;
    const taste=endpoint?.taste??null;
    const values=Object.fromEntries(Object.entries(n.parameters).map(([k,f])=>[k,f.effective.value]));
    const ref=response(v.existing,true).calculationResultRef;
    const l=n.verified_lineage,source=verifiedSourceProvenance(v.i);
    records.push({requestId,inputHash:v.i.input_hash,revision:v.i.input_revision_no,createdAt:v.r.created_at,modelVersion:p.model_version,engineVersion:p.engine_version,reference:ref,executionEligible:false,deviceId:n.device_id,brewType:n.brew_type,beanId:l.bean_id,components:l.blend_snapshot?.components?.map(c=>({beanId:c.bean_id,ratioBp:c.applied_ratio_bp,doseG:c.planned_dose_g}))??[],parameters:values,pourEvents:n.pour_events,provenance:source?{capture_status:source.capture_status,grinder:source.grinder,originalGrinderSetting:source.grinder.choice==="standard_d"?null:source.raw_values.grinderSetting,...(source.capture_status==="captured_form_values"?{rawInput:{...source.raw_values,stages:source.raw_stages}}:{})}:null,canRestore:n.brew_type==="single"&&id(l.bean_id)&&l.purchase_record_id===null&&l.coffee_lot_id===null&&n.pour_events.length>0,prediction:{ey:e?.eyPercent??null,tds:e?.tdsFinalPercent??null,cupG:e?.beverageFinalG??null,status:p.prediction_status,basis:e?.eyBasis??null,taste:taste?{acidity:taste.acidity,sweetness:taste.sweetness,bitterness:taste.bitterness,basis:endpoint.basis}:null}});
   }
   return deepFreeze(copy({status:"VERIFIED_HISTORY",executionEligible:false,records,nextCursor:ids.length>20?ids[19]:null}));
  });
 },async execute(requestId){
  need(id(requestId),"CALC_RESULT_REQUEST_ID_INVALID");
  const uid=await authenticatedIdentity.verifiedUid();
  const initial=await port.runTransaction(tx=>load(tx,uid,requestId));
  if(initial.existing)return response(initial.existing,true);
  // Do not create new Actor-owned records. An unfinished historical request
  // can be resumed by admitting its account-owned successor revision.
  need(!initial.legacyIncomplete,"CALC_LEGACY_REVISION_REQUIRED");
  const i=initial.i;
  const input=deepFreeze(copy({status:"INPUT_REVIEW_ONLY",executionEligible:false,...ownerFields(i),input_revision_no:i.input_revision_no,input_hash:i.input_hash,canonicalization_version:i.canonicalization_version,normalized_input:i.normalized_input}));
  const createdAt=new Date(now()).toISOString();
  const rec=output(await recommendationReview(input),"recommendation",REC,input);
  const pred=output(await predictionReview(input),"prediction",PRED,input);
  need(rec.mode==="REVIEW_ONLY"&&rec.rankingPolicy===REC&&rec.similarityPolicy==="SIM-0.1.0-review"&&rec.scope==="PUBLIC_REFERENCE_ONLY"&&Array.isArray(rec.ranked)&&rec.ranked.length<=10,"CALC_RESULT_RECOMMENDATION_SCOPE");
  const idsSeen=new Set();for(const row of rec.ranked){need(typeof row.candidate?.id==="string"&&!idsSeen.has(row.candidate.id)&&row.candidate.kind==="public_reference"&&row.match?.eligible===true&&row.score?.policyVersion===REC,"CALC_RESULT_RECOMMENDATION_INVALID");idsSeen.add(row.candidate.id);}
  const metrics=makeMetrics(pred,input),finishedAt=new Date(now()).toISOString();
  need(finishedAt>=createdAt,"CALC_RESULT_CLOCK_INVALID");
  const pair=initial.pair,ids=initial.ids;
  const context={calculation_input_snapshot_id:i.calculation_input_snapshot_id,input_hash:i.input_hash,input_revision_no:i.input_revision_no};
  const run={...pair,execution_status:"completed",engine_version:RESULT_ENGINE_VERSION,created_at:createdAt,finished_at:finishedAt};
  const recommendation={...pair,recommendation_snapshot_id:ids.recommendation,created_at:finishedAt,target_context:context,recommendations:rec.ranked,engine_version:REC,input_refs:[i.calculation_input_snapshot_id],status:"research_review_only",notes:"Public reference only; no execution authorization",review_metadata:{similarity_policy:rec.similarityPolicy,scope:rec.scope,unmapped_bean_keys:rec.unmappedBeanKeys??[]}};
  const prediction={...pair,prediction_snapshot_id:ids.prediction,recommendation_snapshot_id:ids.recommendation,created_at:finishedAt,input_context:context,predicted_outputs:{metrics,research_estimate:pred.estimate,temporal_research:pred.temporal,taste_trend:pred.trend},engine_version:RESULT_ENGINE_VERSION,model_version:PRED,prediction_status:pred.estimate===null?"unavailable":"uncalibrated_research",brew_session_id:null,actual_comparison_ref:null};
  for(const [c,r] of [[U,run],[A,recommendation],[P,prediction]])checkRecord(c,r);
  const business={...(Object.hasOwn(pair,"owner_user_id")?{ownerUserId:pair.owner_user_id}:{ownerActorId:pair.owner_actor_id}),calculationPair:pair,approvedMetric:m=>metrics.some(x=>canonicalJson(x)===canonicalJson(m))};
  need(validateNewRecordRc3(A,recommendation,business).length===0&&validateNewRecordRc3(P,prediction,business).length===0,"CALC_RESULT_BUSINESS_INVALID");
  need(await authenticatedIdentity.verifiedUid()===uid,"CALC_RESULT_AUTH_CHANGED");
  return port.runTransaction(async tx=>{
   const current=await load(tx,uid,requestId);
   need(canonicalJson(current.r)===canonicalJson(initial.r)&&canonicalJson(current.i)===canonicalJson(initial.i),"CALC_RESULT_INPUT_CHANGED");
   if(current.existing)return response(current.existing,true);
   await tx.create(U,ids.run,run);await tx.create(A,ids.recommendation,recommendation);await tx.create(P,ids.prediction,prediction);
   return response({run,recommendation,prediction},false);
  });
 }});
}
