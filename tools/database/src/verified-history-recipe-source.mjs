// Historical sources remain immutable, private, non-executable records.
// Only exact recorded label/quantity matches are admitted as a new plan's
// provenance. Local review links and aliases are not server authority.
import {historicalContentHash,historicalRecordId} from "./historical-brew-import-rc2.mjs";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {requireAccountRecordScope,accountOwnsRecord} from "./account-record-scope.mjs";
const need=(v,c="RECIPE_HISTORY_SOURCE_INVALID")=>{if(!v)throw Error(c);};
const hash=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const mass=m=>m?.unit==="g"&&typeof m.value==="number"&&Number.isFinite(m.value)&&m.value>0&&["recorded","reported_measured","reported_actual","reported_execution"].includes(m.value_origin);
export async function historicalRecipeProof({tx,owner,accountOwner,candidateId,family}){
 const account=accountOwner===undefined?null:requireAccountRecordScope(accountOwner);
 if(account)need(owner===undefined,"RECIPE_HISTORY_SOURCE_FORBIDDEN");
 need(typeof candidateId==="string"&&/^history:hbr1_[a-f0-9]{64}$/.test(candidateId));
 const recordId=candidateId.slice(8),r=await tx.get("historical_brew_records",recordId);
 need(r?.access_scope==="private"&&(account?accountOwnsRecord(r,account):r.owner_actor_id===owner&&!Object.hasOwn(r,"owner_user_id")),"RECIPE_HISTORY_SOURCE_FORBIDDEN");
 const namespace=account?r.owner_user_id??r.owner_actor_id:owner;
 const c=r.content;
 need(c&&r.historical_brew_id===recordId&&r.record_origin==="historical_import"&&r.record_status==="historical"&&r.execution_eligible===false&&r.linked_brew_session_id===null&&r.hash_contract==="BM-HISTORICAL-CANONICAL-JSON-V1"&&hash(r.source_document_sha256)&&hash(r.record_content_sha256)&&r.recorded_date===c.recorded_date&&historicalContentHash(c)===r.record_content_sha256&&historicalRecordId(namespace,r.source_document_sha256,c.source_record_key)===recordId,"RECIPE_HISTORY_INTEGRITY_INVALID");
 const device=({"Blue Bottle":"bluebottle","HARIO V60":"hario","HARIO V60 플라스틱":"hario"})[c.device_label_raw];
 need(device&&device===family&&mass(c.dose)&&mass(c.water),"RECIPE_HISTORY_CONDITION_UNVERIFIED");
 const d=c.dose.value,k=c.components_recorded?.koke_g,co=c.components_recorded?.colombia_g;
 let parts;
 if(c.bean_label_raw==="코케 허니"&&k===d&&co===null)parts=[{beanKey:"legacy:ethiopia_koke_honey",ratioBp:10000}];
 else if(c.bean_label_raw==="코케 허니 + 콜롬비아 슈프리모"&&typeof k==="number"&&typeof co==="number"&&Number.isFinite(k)&&Number.isFinite(co)&&k>0&&co>0&&Math.abs(k+co-d)<1e-8){
  const bp=Math.round(k/d*10000);need(bp>0&&bp<10000);parts=[{beanKey:"legacy:ethiopia_koke_honey",ratioBp:bp},{beanKey:"recorded:colombia_supremo",ratioBp:10000-bp}];
 }else throw Error("RECIPE_HISTORY_COMPOSITION_UNVERIFIED");
 return {contract:"BM-VERIFIED-RECIPE-SOURCE-1",kind:"recommended_private_history",candidate_id:candidateId,historical_brew_id:recordId,device_family:device,original_name:c.bean_label_raw,original_dose_g:d,original_reference_water_g:c.water.value,original_water_basis:c.water.value_origin,original_components:parts,source_revision:r.record_content_sha256,source_document_sha256:r.source_document_sha256,reference_scope:"recorded_label_reference_only",ranking_status:"not_server_verified"};
}
export function checkHistoricalReference(ref,p){
 need(ref.sourceRevision===p.source_revision&&ref.deviceFamily===p.device_family&&ref.name===p.original_name&&ref.originalDoseG===p.original_dose_g&&ref.originalWater?.value===p.original_reference_water_g&&ref.originalWater.unit==="g"&&ref.originalWater.basis===p.original_water_basis&&ref.originalBeanScope==="exact"&&Array.isArray(ref.originalComponents)&&canonicalJson(ref.originalComponents)===canonicalJson(p.original_components),"RECIPE_SOURCE_REFERENCE_MISMATCH");
}
