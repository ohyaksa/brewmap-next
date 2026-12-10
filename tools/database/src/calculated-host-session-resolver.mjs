// Trusted read-only mapping for the existing HostSessionAuthority writer.
// Host calls this inside its own real REST transaction. No second writer.
import {createHash} from "node:crypto";
import {canonicalJson,cloneJsonValue} from "../../brewiq/recipe-value.js";
import {hashNormalizedInput,INPUT_CANONICALIZATION_VERSION} from "./calculation-input-review.mjs";
import {reverifyRecipeSource} from "./verified-recipe-source.mjs";
import {verifiedSourceProvenance} from "./calculation-admission-writer.mjs";
import {RESULT_ENGINE_VERSION,METRIC_VERSION} from "./calculation-result-writer.mjs";
import {resolvePurchaseBrewLineageInTransaction} from "./purchase-brew-lineage.mjs";
import {createBrewSessionDraftMapper} from "../../timer-authority/src/brew-session-mapper.mjs";
import {requireAccountRecordScope,accountOwnsRecord,accountMayReadScopedRecord} from "./account-record-scope.mjs";
import {calculationRecordOwner,sameCalculationOwner} from "./calculation-record-owner.mjs";
const R="brewiq_calculation_requests",I="brewiq_calculation_input_snapshots",U="brewiq_calculation_runs",A="recommendation_snapshots",P="prediction_snapshots";
const need=(ok,c)=>{if(!ok)throw Error(c);};
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const sha=x=>createHash("sha256").update(canonicalJson(x),"utf8").digest("hex");
const copy=x=>cloneJsonValue(x,"calculated host record");
function buildCalculatedHostResolver({context,validateItem,now,serverCandidate=false,accountNativeSessions=false}){
 need(typeof context?.readTransaction==="function"&&typeof validateItem==="function"&&typeof now==="function","CALCULATED_HOST_DISABLED");
 return async function resolve({transaction,sessionId,ownerActorId,accountOwner,sessionDraft,existingRecord}){
  const account=accountOwner===undefined?null:requireAccountRecordScope(accountOwner);
  need(id(sessionId)&&(account?accountNativeSessions&&ownerActorId===undefined:id(ownerActorId))&&sessionDraft&&Object.keys(sessionDraft).length===1&&id(sessionDraft.calculation_request_id),"CALCULATED_HOST_INPUT_INVALID");
  const authority=account?{accountOwner:account,owner:account.ownerUserId,field:"owner_user_id"}:{owner:ownerActorId,field:"owner_actor_id"};
  const tx=context.readTransaction(transaction,ownerActorId,account),requestId=sessionDraft.calculation_request_id;
  const r=await tx.get(R,requestId),ownerRef=calculationRecordOwner(r,authority);
  need(r?.request_id===requestId&&ownerRef&&r.admission_status==="committed"&&id(r.calculation_input_snapshot_id),"CALCULATED_HOST_REQUEST_FORBIDDEN");
  // A new account-owned session requires a matching account-owned calculation.
  // Preserve exact legacy session replay; never rewrite its existing owner.
  let sessionOwner=account?{field:"owner_user_id",owner:account.ownerUserId}:ownerRef;
  if(existingRecord){
   const existingOwner=calculationRecordOwner(existingRecord,authority);
   need(existingRecord.brew_session_id===sessionId&&existingOwner,"CALCULATED_HOST_SESSION_OWNER_MISMATCH");sessionOwner=existingOwner;
  }
  need(sessionOwner.field===ownerRef.field&&sessionOwner.owner===ownerRef.owner,"CALCULATED_HOST_ACCOUNT_REVISION_REQUIRED");
  const i=await tx.get(I,r.calculation_input_snapshot_id);
  need(i?.request_id===requestId&&sameCalculationOwner(i,ownerRef)&&i.calculation_input_snapshot_id===r.calculation_input_snapshot_id&&i.canonicalization_version===INPUT_CANONICALIZATION_VERSION&&Number.isSafeInteger(i.input_revision_no)&&i.input_revision_no>=1&&hashNormalizedInput(i.normalized_input)===i.input_hash,"CALCULATED_HOST_INPUT_MISMATCH");
  need(await tx.get(R,"BM-CREQ-"+sha({owner:ownerRef.owner,first_operation:null,previous_request:requestId}))===null,"CALCULATED_HOST_STALE_REVISION");
  const k=sha({owner:ownerRef.owner,requestId,engine:RESULT_ENGINE_VERSION}),runId="BM-CRUN-"+k,recId="BM-REC-"+k,predId="BM-PRED-"+k;
  const u=await tx.get(U,runId),a=await tx.get(A,recId),p=await tx.get(P,predId);
  const ref={request_id:requestId,calculation_input_snapshot_id:i.calculation_input_snapshot_id,input_revision_no:i.input_revision_no,input_hash:i.input_hash,calculation_run_id:runId};
  const pair=x=>sameCalculationOwner(x,ownerRef)&&Object.entries(ref).every(([key,value])=>x[key]===value);
  need(pair(u)&&pair(a)&&pair(p)&&u.execution_status==="completed"&&u.engine_version===RESULT_ENGINE_VERSION&&a.recommendation_snapshot_id===recId&&p.prediction_snapshot_id===predId&&p.recommendation_snapshot_id===recId&&p.prediction_status==="uncalibrated_research"&&p.model_version==="BM-POUR-RESEARCH-0.1.0"&&p.predicted_outputs?.metrics?.some(m=>m.metric_id==="estimated_ey"&&m.metric_contract_version===METRIC_VERSION&&m.value_state==="estimated"&&typeof m.value==="number"),"CALCULATED_HOST_RESULT_UNAVAILABLE");
  for(const [c,x] of [[R,r],[I,i],[U,u],[A,a],[P,p]])need(validateItem(c,x)===true,"CALCULATED_HOST_SCHEMA_INVALID:"+c);
  verifiedSourceProvenance(i);
  const n=i.normalized_input,l=n.verified_lineage;
  if(serverCandidate)need(p.predicted_outputs?.temporal_research?.executionEligible===false&&Array.isArray(p.predicted_outputs.temporal_research.points)&&p.predicted_outputs.temporal_research.points.length>=2&&Array.isArray(n.pour_events)&&n.pour_events.length>0&&n.pour_events.length<=60&&n.pour_events.every(e=>e.event_type==="WAIT"||e.event_type==="POUR"&&Number.isFinite(e.water?.added_g?.value)&&e.timing?.duration_s?.value>0&&e.water.added_g.value/e.timing.duration_s.value<=20)&&n.parameters?.water_temperature?.effective?.value>0,"CALCULATED_HOST_MOTION_PLAN_UNAVAILABLE");
  need(n.mapping_id==="BM-PLAN-SNAPSHOT-MAPPING-REVIEW-0.1.0"&&n.brew_method==="POUR_OVER"&&n.brew_type===l?.brew_type&&["single","blend"].includes(l.brew_type)&&id(n.device_id),"CALCULATED_HOST_SCOPE_INVALID");
  const device=await tx.get("brewing_devices",n.device_id);
  need(device?.device_id===n.device_id&&device.status==="active"&&n.device_status==="active","CALCULATED_HOST_DEVICE_NOT_ACTIVE");
  const dose=n.parameters.dose.effective.value;
  const components=l.brew_type==="single"?[{componentId:"single",beanId:l.bean_id,purchaseRecordId:l.purchase_record_id,lotId:l.coffee_lot_id,ratioBp:10000,doseG:dose}]:l.blend_snapshot.components.map(c=>({componentId:c.component_id,beanId:c.bean_id,purchaseRecordId:c.purchase_record_id,lotId:c.coffee_lot_id,ratioBp:c.applied_ratio_bp,doseG:c.planned_dose_g}));
  const verified=await resolvePurchaseBrewLineageInTransaction({tx,...(account?{accountOwner:account}:{ownerActorId}),selection:{brewType:l.brew_type,totalDoseG:dose,components}});
  need(canonicalJson(verified)===canonicalJson(l),"CALCULATED_HOST_LINEAGE_CHANGED");
  const recipeSource=n.verified_recipe_source===undefined?null:await reverifyRecipeSource({tx,...(account?{accountOwner:account}:{owner:ownerActorId}),stored:n.verified_recipe_source,deviceId:n.device_id});
  const snapshot=copy({...(recipeSource?{verified_recipe_source:recipeSource,...(recipeSource.recipe_version_id?{recipe_version_ref:recipeSource.recipe_version_id}:{})}:{}),parameters:n.parameters,pour_events:n.pour_events,calculation_result_ref:{...ref,recommendation_snapshot_id:recId,prediction_snapshot_id:predId,candidate_id:null},...(l.brew_type==="single"?{selected_bean_id:verified.bean_id}:{blend_snapshot:verified.blend_snapshot})});
  // Existing mapped record is compared by the established Host replay gate.
  // Reuse only its server-created timestamp for a same-owner replay.
  const timestamp=existingRecord?.brew_session_id===sessionId&&sameCalculationOwner(existingRecord,sessionOwner)?Date.parse(existingRecord.created_at):now();
  const record=createBrewSessionDraftMapper({now:()=>timestamp})({sessionId,...(sessionOwner.field==="owner_user_id"?{ownerUserId:sessionOwner.owner}:{ownerActorId:sessionOwner.owner}),sessionDraft:{brew_type:l.brew_type,device_id:n.device_id,plan_snapshot:snapshot}});
  if(recipeSource?.recipe_version_id)record.recipe_version_id=recipeSource.recipe_version_id;
  if(l.brew_type==="single")Object.assign(record,{bean_id:verified.bean_id,coffee_lot_id:verified.coffee_lot_id,purchase_record_id:verified.purchase_record_id});
  need(validateItem("brew_sessions",record)===true,"CALCULATED_HOST_SCHEMA_INVALID:brew_sessions");
  return record;
 };
}

export function createIsolatedCalculatedHostResolver({mode,context,validateItem,now=()=>Date.now(),accountNativeSessions=false}={}){
 need(mode==="isolated_test","CALCULATED_HOST_DISABLED");
 return buildCalculatedHostResolver({context,validateItem,now,accountNativeSessions});
}
const serverResolvers=new WeakSet();
const rootFields=Object.freeze({[R]:"request_id",[I]:"calculation_input_snapshot_id",[U]:"calculation_run_id",[A]:"recommendation_snapshot_id",[P]:"prediction_snapshot_id",bean_masters:"bean_id",purchase_records:"purchase_record_id",coffee_lots:"coffee_lot_id",brewing_devices:"device_id",recipes:"recipe_id",recipe_versions:"recipe_version_id",historical_brew_records:"historical_brew_id"});
function decode(v){
 need(v&&typeof v==="object"&&Object.keys(v).length===1,"CALCULATED_HOST_STORED_INVALID");
 if(typeof v.stringValue==="string")return v.stringValue;
 if(typeof v.timestampValue==="string"&&Number.isFinite(Date.parse(v.timestampValue)))return v.timestampValue;
 if(typeof v.booleanValue==="boolean")return v.booleanValue;
 if(Object.hasOwn(v,"nullValue")&&(v.nullValue===null||v.nullValue==="NULL_VALUE"))return null;
 if(typeof v.integerValue==="string"&&/^-?\d+$/.test(v.integerValue)&&Number.isSafeInteger(Number(v.integerValue)))return Number(v.integerValue);
 if(typeof v.doubleValue==="number"&&Number.isFinite(v.doubleValue))return v.doubleValue;
 if(v.arrayValue&&Array.isArray(v.arrayValue.values??[]))return (v.arrayValue.values??[]).map(decode);
 if(v.mapValue)return decodeFields(v.mapValue.fields??{});
 throw Error("CALCULATED_HOST_STORED_INVALID");
}
function decodeFields(f){need(f&&typeof f==="object"&&!Array.isArray(f),"CALCULATED_HOST_STORED_INVALID");return Object.fromEntries(Object.entries(f).map(([k,v])=>[k,decode(v)]));}
// Server configuration assertions are not evidence of live approval. No writes here.
export function createServerCalculatedHostResolver({projectId,enabled=false,approval,validateItem,now=()=>Date.now(),accountNativeSessions=false}={}){
 need(enabled===true&&projectId==="brewmap-next"&&approval?.projectId===projectId&&approval.rootMappingReviewed===true&&approval.iamReviewed===true&&approval.rulesReviewed===true&&approval.recoveryReviewed===true&&approval.hostGateReviewed===true,"CALCULATED_HOST_SERVER_DISABLED");
 const prefix="projects/"+projectId+"/databases/(default)/documents/";
 const context={readTransaction(transaction,ownerActorId,account){
  need(typeof transaction?.getDocument==="function"&&(account?accountNativeSessions&&ownerActorId===undefined:id(ownerActorId)),"CALCULATED_HOST_TRANSACTION_REQUIRED");
  return Object.freeze({async get(c,i){
   need(Object.hasOwn(rootFields,c)&&id(i),"CALCULATED_HOST_PATH_FORBIDDEN");
   const path=c+"/"+i,d=await transaction.getDocument({documentPath:path});
   if(d===null)return null;
   need(d.name===prefix+path,"CALCULATED_HOST_DOCUMENT_MISMATCH");
   const record=decodeFields(d.fields);need(record[rootFields[c]]===i,"CALCULATED_HOST_ID_MISMATCH");
   if([R,I,U,A,P].includes(c))need(account?accountOwnsRecord(record,account,{requirePrivate:false}):record.owner_actor_id===ownerActorId,"CALCULATED_HOST_OWNER_MISMATCH");
   if(c==="recipes"||c==="historical_brew_records")need(account?accountOwnsRecord(record,account):record.access_scope==="private"&&record.owner_actor_id===ownerActorId,"CALCULATED_HOST_OWNER_MISMATCH");
   if(c==="purchase_records")need(account?accountOwnsRecord(record,account,{legacyField:"purchaser_actor_id",requirePrivate:false}):record.purchaser_actor_id===ownerActorId,"CALCULATED_HOST_OWNER_MISMATCH");
   if(c==="bean_masters"||c==="coffee_lots")need(account?accountMayReadScopedRecord(record,account):(record.access_scope==="catalog"&&record.owner_actor_id==null)||(record.access_scope==="private"&&record.owner_actor_id===ownerActorId),"CALCULATED_HOST_OWNER_MISMATCH");
   return record;
  }});
 }};
 const resolver=buildCalculatedHostResolver({context,validateItem,now,serverCandidate:true,accountNativeSessions});
 serverResolvers.add(resolver);return resolver;
}
export function isServerCalculatedHostResolver(resolver){return serverResolvers.has(resolver);}
