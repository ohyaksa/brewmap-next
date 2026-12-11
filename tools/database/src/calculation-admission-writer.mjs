// DEC-07 request-first admission, isolated Auth/Firestore Emulator only.
// Request + immutable input created in one transaction. No result/Host writes.
import {createHash} from "node:crypto";
import {isCalculationServerCandidate} from "./calculation-server-candidate.mjs";
import {hasCalculationIdentity,resolveCalculationIdentity,calculationRecordOwner,sameCalculationOwner} from "./calculation-record-owner.mjs";
import {canonicalJson,cloneJsonValue,deepFreeze} from "../../brewiq/recipe-value.js";
import {reviewPlanLineageInTransaction} from "./authenticated-plan-lineage-review.mjs";
import {assertConfirmedGrinder,verifiedGrinderConversion} from "../../host-session-client/src/verified-grinder-conversion.mjs";
import {buildInput,hashNormalizedInput,INPUT_CANONICALIZATION_VERSION} from "./calculation-input-review.mjs";
const R="brewiq_calculation_requests",I="brewiq_calculation_input_snapshots";
const require=(ok,code)=>{if(!ok)throw Error(code);};
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const sha=x=>createHash("sha256").update(canonicalJson(x),"utf8").digest("hex");
const copy=x=>cloneJsonValue(x,"admission input");
// Only numeric form fields are admitted as original text. No arbitrary notes,
// account data, credentials, or client-selected conversion policy is persisted.
function provenance(plan,input){
 const n=input.normalized_input,p=n.parameters;
 const names={doseG:"dose",contactWaterG:"water_total",bypassWaterG:"bypass_water",waterTempC:"water_temperature",brewTimeSeconds:"target_total_time",grinderSetting:"grind"};
 const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
 const raw=plan.rawInput,keys=[...Object.keys(names),"stages"];
 const numberText=v=>v===null?"":String(v);
 function checked(text,value){
  require(typeof text==="string"&&text.length<=40&&(text.trim()===""?value===null:/^\d+(?:\.\d+)?$/.test(text.trim())&&Number(text)===value),"CALC_SOURCE_INPUT_MISMATCH");
  return text;
 }
 const converted=assertConfirmedGrinder(plan);
 const captured=raw!==undefined;
 if(captured)require(exact(raw,keys)&&Array.isArray(raw.stages)&&raw.stages.length===plan.stages.length,"CALC_SOURCE_INPUT_INVALID");
 const values=Object.fromEntries(Object.entries(names).map(([k,v])=>[k,captured?checked(raw[k],k==="grinderSetting"&&converted?Number(converted.nativeSetting):p[v].effective.value):numberText(p[v].effective.value)]));
 const stages=plan.stages.map((row,j)=>{
  const expected={amountG:row.addedG,pourS:row.pourS,waitS:row.waitS};
  if(captured)require(exact(raw.stages[j],Object.keys(expected)),"CALC_SOURCE_STAGE_INVALID");
  return Object.fromEntries(Object.entries(expected).map(([k,v])=>[k,captured?checked(raw.stages[j][k],v):numberText(v)]));
 });
 const body={version:"BM-CALC-SOURCE-0.1.0",capture_status:captured?"captured_form_values":"reconstructed_normalized_values",input_hash:input.input_hash,raw_values:values,raw_stages:stages,units:{doseG:"g",contactWaterG:"g",bypassWaterG:"g",waterTempC:"°C",brewTimeSeconds:"s",grinderSetting:converted?converted.nativeScale:"D",amountG:"g",pourS:"s",waitS:"s"},grinder:converted?{choice:converted.choice,native_setting:converted.nativeSetting,native_scale:converted.nativeScale,raw_d:converted.rawD,standard_d:converted.standardD,conversion_basis:converted.basis,conversion_policy_version:converted.profileVersion,confirmation:"confirmed_standard_d"}:{choice:"standard_d",standard_d:p.grind.effective.value,conversion_basis:"direct_standard",conversion_policy_version:null},mapping_id:n.mapping_id,ratio_derivation:"water_total / dose"};
 return {...body,source_digest:sha(body)};
}
export function verifiedSourceProvenance(input){
 const p=input.source_input?.provenance;
 if(p===undefined)return null;
 require(p&&p.version==="BM-CALC-SOURCE-0.1.0"&&["captured_form_values","reconstructed_normalized_values"].includes(p.capture_status)&&p.input_hash===input.input_hash,"CALC_SOURCE_PROVENANCE_INVALID");
 const {source_digest,...body}=p;
 require(typeof source_digest==="string"&&source_digest===sha(body),"CALC_SOURCE_DIGEST_INVALID");
 // A checksum alone cannot prove agreement with normalized data: reconstruct
 // the exact allowlisted provenance from the committed snapshot and compare it.
 const n=input.normalized_input,stages=[];
 for(const e of n.pour_events){
  const amount=e.water.added_g.value,duration=e.timing.duration_s.value;
  if(e.event_type==="POUR")stages.push({addedG:amount,pourS:duration,waitS:0});
  else if(e.event_type==="WAIT"&&stages.length&&stages.at(-1).waitS===0&&amount===0)stages.at(-1).waitS=duration;
  else throw Error("CALC_SOURCE_STAGE_INVALID");
 }
 const direct=p.grinder?.choice==="standard_d";
 const setting=p.raw_values?.grinderSetting;
 const grind=direct?{choice:"standard_d",standardD:n.parameters.grind.effective.value}:verifiedGrinderConversion(p.grinder?.choice,setting,n.brew_method);
 require(grind.standardD===n.parameters.grind.effective.value,"CALC_SOURCE_CONVERSION_INVALID");
 require(direct||p.capture_status==="captured_form_values","CALC_SOURCE_PROVENANCE_INVALID");
 const expected=provenance({stages,grind,analysis:{source:{kind:"manual"},brewMethod:n.brew_method,grinderSetting:setting},...(direct?{}:{standardDConfirmed:true}),...(p.capture_status==="captured_form_values"?{rawInput:{...p.raw_values,stages:p.raw_stages}}:{})},input);
 require(canonicalJson(expected)===canonicalJson(p),"CALC_SOURCE_PROVENANCE_MISMATCH");
 return p;
}
function sameSource(existing,expected){
 if(existing?.provenance===undefined)return canonicalJson(existing)===canonicalJson({operation_id:expected.operation_id,previous_request_id:expected.previous_request_id});
 return canonicalJson(existing)===canonicalJson(expected);
}
function verifyPair(r,i,ref){
 require(r&&i&&sameCalculationOwner(r,ref)&&sameCalculationOwner(i,ref)&&r.admission_status==="committed"&&r.request_id===i.request_id&&r.calculation_input_snapshot_id===i.calculation_input_snapshot_id&&i.canonicalization_version===INPUT_CANONICALIZATION_VERSION&&Number.isSafeInteger(i.input_revision_no)&&i.input_revision_no>=1&&hashNormalizedInput(i.normalized_input)===i.input_hash,"CALC_ADMISSION_PAIR_INVALID");
 verifiedSourceProvenance(i);
}
export function createCalculationAdmissionWriter({mode,port,authenticatedIdentity,validateItem,now=()=>new Date()}={}){
 require((mode==="isolated_test"||(mode==="server_candidate"&&isCalculationServerCandidate(port,authenticatedIdentity,validateItem)))&&typeof port?.runTransaction==="function"&&typeof authenticatedIdentity?.verifiedUid==="function"&&hasCalculationIdentity(authenticatedIdentity)&&typeof validateItem==="function"&&typeof now==="function","CALC_ADMISSION_DISABLED");
 return Object.freeze({async admit(request,{operationId,previousRequestId=null}={}){
  require(id(operationId)&&(previousRequestId===null||id(previousRequestId)),"CALC_ADMISSION_ID_INVALID");
  const safe=copy(request),uid=await authenticatedIdentity.verifiedUid(),createdAt=new Date(now()).toISOString();
  return port.runTransaction(async tx=>{
   const authority=await resolveCalculationIdentity(authenticatedIdentity,tx,uid),owner=authority.owner;
   let revision=1,namespace=owner;
   if(previousRequestId!==null){
    const previous=await tx.get(R,previousRequestId),ref=calculationRecordOwner(previous,authority);
    require(previous?.request_id===previousRequestId&&ref&&id(previous.calculation_input_snapshot_id),"CALC_ADMISSION_PREVIOUS_FORBIDDEN");
    const prevInput=await tx.get(I,previous.calculation_input_snapshot_id);
    verifyPair(previous,prevInput,ref);
    revision=prevInput.input_revision_no+1;namespace=ref.owner;
    require(Number.isSafeInteger(revision),"CALC_ADMISSION_REVISION_INVALID");
   }
   // Keep the predecessor's existing successor namespace even when its new
   // revision is account-owned. For first requests check both namespaces.
   const slot=ns=>sha({owner:ns,first_operation:previousRequestId===null?operationId:null,previous_request:previousRequestId});
   const key=slot(namespace),requestId="BM-CREQ-"+key,inputId="BM-CIN-"+key;
   const lineage=await reviewPlanLineageInTransaction({tx,...(authority.accountOwner?{accountOwner:authority.accountOwner}:{actor:authority.actor}),input:safe});
   const input=buildInput(lineage,revision);
   const requestRecord={request_id:requestId,[authority.field]:owner,calculation_input_snapshot_id:inputId,requested_outputs:["recommendation","prediction"],created_at:createdAt,admission_status:"committed"};
   const inputRecord={request_id:requestId,[authority.field]:owner,calculation_input_snapshot_id:inputId,input_revision_no:revision,input_hash:input.input_hash,canonicalization_version:input.canonicalization_version,normalized_input:input.normalized_input,source_input:{operation_id:operationId,previous_request_id:previousRequestId,provenance:provenance(lineage.verifiedRecipeSource?{...safe.plan,analysis:{...safe.plan.analysis,source:{kind:"manual"}}}:safe.plan,input)},created_at:createdAt};
   let existingR=await tx.get(R,requestId),existingI=await tx.get(I,inputId),expectedR=requestId,expectedI=inputId;
   const legacy=authority.accountOwner?.legacyRecordOwnerId;
   if(previousRequestId===null&&legacy&&legacy!==namespace){
    const oldKey=slot(legacy),oldR="BM-CREQ-"+oldKey,oldI="BM-CIN-"+oldKey;
    const priorR=await tx.get(R,oldR),priorI=await tx.get(I,oldI);
    require(!(existingR||existingI)||!(priorR||priorI),"CALC_ADMISSION_REPLAY_CONFLICT");
    if(priorR||priorI){existingR=priorR;existingI=priorI;expectedR=oldR;expectedI=oldI;}
   }
   if(existingR||existingI){
    const ref=calculationRecordOwner(existingR,authority);
    require(ref,"CALC_ADMISSION_PAIR_INVALID");verifyPair(existingR,existingI,ref);
    require(existingR.request_id===expectedR&&existingI.calculation_input_snapshot_id===expectedI&&existingI.input_hash===inputRecord.input_hash&&existingI.input_revision_no===revision&&sameSource(existingI.source_input,inputRecord.source_input)&&canonicalJson(existingR.requested_outputs)===canonicalJson(requestRecord.requested_outputs),"CALC_ADMISSION_REPLAY_CONFLICT");
    return deepFreeze({status:mode==="server_candidate"?"COMMITTED_SERVER_CANDIDATE":"COMMITTED_ISOLATED",executionEligible:false,replay:true,request:copy(existingR),input:copy(existingI)});
   }
   require(validateItem(R,requestRecord)===true&&validateItem(I,inputRecord)===true,"CALC_ADMISSION_SCHEMA_INVALID");
   await tx.create(R,requestId,requestRecord);await tx.create(I,inputId,inputRecord);
   return deepFreeze({status:mode==="server_candidate"?"COMMITTED_SERVER_CANDIDATE":"COMMITTED_ISOLATED",executionEligible:false,replay:false,request:copy(requestRecord),input:copy(inputRecord)});
  });
 }});
}
