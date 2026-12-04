// Trusted read-only mapping for the existing HostSessionAuthority writer.
// Host calls this inside its own real REST transaction. No second writer.
import {createHash} from "node:crypto";
import {canonicalJson,cloneJsonValue} from "../../brewiq/recipe-value.js";
import {hashNormalizedInput,INPUT_CANONICALIZATION_VERSION} from "./calculation-input-review.mjs";
import {RESULT_ENGINE_VERSION,METRIC_VERSION} from "./calculation-result-writer.mjs";
import {resolvePurchaseBrewLineageInTransaction} from "./purchase-brew-lineage.mjs";
import {createBrewSessionDraftMapper} from "../../timer-authority/src/brew-session-mapper.mjs";
const R="brewiq_calculation_requests",I="brewiq_calculation_input_snapshots",U="brewiq_calculation_runs",A="recommendation_snapshots",P="prediction_snapshots";
const need=(ok,c)=>{if(!ok)throw Error(c);};
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const sha=x=>createHash("sha256").update(canonicalJson(x),"utf8").digest("hex");
const copy=x=>cloneJsonValue(x,"calculated host record");
export function createIsolatedCalculatedHostResolver({mode,context,validateItem,now=()=>Date.now()}={}){
 need(mode==="isolated_test"&&typeof context?.readTransaction==="function"&&typeof validateItem==="function"&&typeof now==="function","CALCULATED_HOST_DISABLED");
 return async function resolve({transaction,sessionId,ownerActorId,sessionDraft,existingRecord}){
  need(id(sessionId)&&id(ownerActorId)&&sessionDraft&&Object.keys(sessionDraft).length===1&&id(sessionDraft.calculation_request_id),"CALCULATED_HOST_INPUT_INVALID");
  const tx=context.readTransaction(transaction),requestId=sessionDraft.calculation_request_id;
  const r=await tx.get(R,requestId);
  need(r?.request_id===requestId&&r.owner_actor_id===ownerActorId&&r.admission_status==="committed"&&id(r.calculation_input_snapshot_id),"CALCULATED_HOST_REQUEST_FORBIDDEN");
  const i=await tx.get(I,r.calculation_input_snapshot_id);
  need(i?.request_id===requestId&&i.owner_actor_id===ownerActorId&&i.calculation_input_snapshot_id===r.calculation_input_snapshot_id&&i.canonicalization_version===INPUT_CANONICALIZATION_VERSION&&Number.isSafeInteger(i.input_revision_no)&&i.input_revision_no>=1&&hashNormalizedInput(i.normalized_input)===i.input_hash,"CALCULATED_HOST_INPUT_MISMATCH");
  need(await tx.get(R,"BM-CREQ-"+sha({owner:ownerActorId,first_operation:null,previous_request:requestId}))===null,"CALCULATED_HOST_STALE_REVISION");
  const k=sha({owner:ownerActorId,requestId,engine:RESULT_ENGINE_VERSION}),runId="BM-CRUN-"+k,recId="BM-REC-"+k,predId="BM-PRED-"+k;
  const u=await tx.get(U,runId),a=await tx.get(A,recId),p=await tx.get(P,predId);
  const ref={request_id:requestId,calculation_input_snapshot_id:i.calculation_input_snapshot_id,input_revision_no:i.input_revision_no,input_hash:i.input_hash,calculation_run_id:runId};
  const pair=x=>x&&x.owner_actor_id===ownerActorId&&Object.entries(ref).every(([key,value])=>x[key]===value);
  need(pair(u)&&pair(a)&&pair(p)&&u.execution_status==="completed"&&u.engine_version===RESULT_ENGINE_VERSION&&a.recommendation_snapshot_id===recId&&p.prediction_snapshot_id===predId&&p.recommendation_snapshot_id===recId&&p.prediction_status==="uncalibrated_research"&&p.model_version==="BM-POUR-RESEARCH-0.1.0"&&p.predicted_outputs?.metrics?.some(m=>m.metric_id==="estimated_ey"&&m.metric_contract_version===METRIC_VERSION&&m.value_state==="estimated"&&typeof m.value==="number"),"CALCULATED_HOST_RESULT_UNAVAILABLE");
  for(const [c,x] of [[R,r],[I,i],[U,u],[A,a],[P,p]])need(validateItem(c,x)===true,"CALCULATED_HOST_SCHEMA_INVALID:"+c);
  const n=i.normalized_input,l=n.verified_lineage;
  need(n.mapping_id==="BM-PLAN-SNAPSHOT-MAPPING-REVIEW-0.1.0"&&n.brew_method==="POUR_OVER"&&n.brew_type===l?.brew_type&&["single","blend"].includes(l.brew_type)&&id(n.device_id),"CALCULATED_HOST_SCOPE_INVALID");
  const device=await tx.get("brewing_devices",n.device_id);
  need(device?.device_id===n.device_id&&device.status==="active"&&n.device_status==="active","CALCULATED_HOST_DEVICE_NOT_ACTIVE");
  const dose=n.parameters.dose.effective.value;
  const components=l.brew_type==="single"?[{componentId:"single",beanId:l.bean_id,purchaseRecordId:l.purchase_record_id,lotId:l.coffee_lot_id,ratioBp:10000,doseG:dose}]:l.blend_snapshot.components.map(c=>({componentId:c.component_id,beanId:c.bean_id,purchaseRecordId:c.purchase_record_id,lotId:c.coffee_lot_id,ratioBp:c.applied_ratio_bp,doseG:c.planned_dose_g}));
  const verified=await resolvePurchaseBrewLineageInTransaction({tx,ownerActorId,selection:{brewType:l.brew_type,totalDoseG:dose,components}});
  need(canonicalJson(verified)===canonicalJson(l),"CALCULATED_HOST_LINEAGE_CHANGED");
  const snapshot=copy({parameters:n.parameters,pour_events:n.pour_events,calculation_result_ref:{...ref,recommendation_snapshot_id:recId,prediction_snapshot_id:predId,candidate_id:null},...(l.brew_type==="single"?{selected_bean_id:verified.bean_id}:{blend_snapshot:verified.blend_snapshot})});
  // Existing mapped record is compared by the established Host replay gate.
  // Reuse only its server-created timestamp for a same-owner replay.
  const timestamp=existingRecord?.brew_session_id===sessionId&&existingRecord.owner_actor_id===ownerActorId?Date.parse(existingRecord.created_at):now();
  const record=createBrewSessionDraftMapper({now:()=>timestamp})({sessionId,ownerActorId,sessionDraft:{brew_type:l.brew_type,device_id:n.device_id,plan_snapshot:snapshot}});
  if(l.brew_type==="single")Object.assign(record,{bean_id:verified.bean_id,coffee_lot_id:verified.coffee_lot_id,purchase_record_id:verified.purchase_record_id});
  need(validateItem("brew_sessions",record)===true,"CALCULATED_HOST_SCHEMA_INVALID:brew_sessions");
  return record;
 };
}
