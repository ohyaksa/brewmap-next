// Candidate server-side import service. Never wire this to a browser or live
// Firebase before the trusted transaction port, identity binding and Rules are approved.
// All records read before any create. No Host Session/Timer or update/delete methods.
import {createHash} from "node:crypto";
import {assertFirestoreDocumentIdSegment} from "./user-account-actor-binding.mjs";
import {requireAccountRecordScope,accountOwnsRecord} from "./account-record-scope.mjs";
const HASH_CONTRACT="BM-HISTORICAL-CANONICAL-JSON-V1";
const sha256=s=>createHash("sha256").update(s,"utf8").digest("hex");
function fail(code){throw Error(code);}
function plain(x){return x!==null&&typeof x==="object"&&(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);}
function sortedJson(v){
 if(v===null||typeof v==="boolean"||typeof v==="string")return JSON.stringify(v);
 if(typeof v==="number"){if(!Number.isFinite(v))fail("NONFINITE_VALUE");return JSON.stringify(v);}
 if(Array.isArray(v)){
  if(Object.keys(v).length!==v.length||v.some((_,i)=>!Object.hasOwn(v,i)))fail("INVALID_ARRAY");
  return "["+v.map(sortedJson).join(",")+"]";
 }
 if(!plain(v))fail("INVALID_JSON_VALUE");
 const keys=Object.keys(v).sort();
 if(Reflect.ownKeys(v).length!==keys.length)fail("INVALID_OBJECT_KEYS");
 return "{"+keys.map(k=>JSON.stringify(k)+":"+sortedJson(v[k])).join(",")+"}";
}
export function historicalContentHash(content){return sha256(sortedJson(content));}
export function historicalRecordId(owner,documentHash,recordKey){
 assertFirestoreDocumentIdSegment(owner,"OWNER_ACTOR_INVALID");
 if(!/^[a-f0-9]{64}$/.test(documentHash)||typeof recordKey!=="string"||!recordKey||recordKey.length>256)fail("IMPORT_IDENTITY_INVALID");
 return "hbr1_"+sha256(sortedJson([HASH_CONTRACT,owner,documentHash,recordKey]));
}
const safeCopy=x=>JSON.parse(sortedJson(x));
function requireValid(validator,definition,value){
 const result=validator(definition,value);
 if(result!==true)fail("SCHEMA_INVALID:"+definition);
}
function checkEntry(e){
 if(e.source_record_key!==e.content.source_record_key)fail("SOURCE_KEY_MISMATCH");
 if(e.record_content_sha256!==historicalContentHash(e.content))fail("CONTENT_HASH_MISMATCH");
 const c=e.content;
 if(c.dose.unit!=="g"||!Number.isFinite(c.dose.value)||c.dose.value<=0)fail("DOSE_INVALID");
 for(const field of ["tds","ey"]){
  const m=c.measurements[field];
  if(m.value_origin==="not_recorded"&&m.value!==null)fail("UNAVAILABLE_VALUE_INVALID");
  if(["planned","estimated_from_d15","program_recorded_not_actual_elapsed"].includes(m.value_origin))fail("PREDICTION_IN_ACTUAL_MEASUREMENT");
 }
 for(const score of Object.values(c.sensory)){
  if(score.value!==null&&(score.value_origin!=="reported_subjective"||!Number.isFinite(score.value)||score.value<0||score.value>5||Math.abs(score.value*10-Math.round(score.value*10))>1e-8))fail("SENSORY_INVALID");
 }
 const dd=c.delayed_discharge;
 if(dd&&dd.d5_direct.value!==null&&!["reported_measured","reported_measured_provisional","reported_measured_conflict"].includes(dd.d5_direct.value_origin))fail("D5_DIRECT_ORIGIN_INVALID");
}
export function validateHistoricalPackage(pkg,validateDefinition){
 const p=safeCopy(pkg);
 if(typeof validateDefinition!=="function")fail("VALIDATOR_REQUIRED");
 requireValid(validateDefinition,"HistoricalPendingPackage",p);
 const keys=new Set(),numbers=new Set();
 let total=0;
 for(const e of p.entries){
  checkEntry(e);
  if(keys.has(e.source_record_key)||numbers.has(e.content.original_experiment_no))fail("DUPLICATE_SOURCE_RECORD");
  keys.add(e.source_record_key);numbers.add(e.content.original_experiment_no);total+=e.content.dose.value;
 }
 if(p.summary.experiments!==p.entries.length||Math.abs(total-p.summary.dose_g_total)>1e-8)fail("IMPORT_SUMMARY_MISMATCH");
 return p;
}
/**
 * Port must be trusted server-only: transaction-bound authenticated identity
 * resolution (UID -> Crosswalk -> active USER_ACCOUNT -> active Actor);
 * get/create against only historical_brew_records, create-if-absent semantics.
 * An approved production adapter is NOT included. Require explicit enablement.
 */
export function createHistoricalImportService({port,validateDefinition,enabled=false,accountNative=false}={}){
 if(enabled!==true)fail("HISTORICAL_IMPORT_DISABLED");
 if(typeof port?.runTransaction!=="function"||typeof validateDefinition!=="function")fail("TRUSTED_PORT_REQUIRED");
 async function ownerFor(tx,verifiedAuth){
  if(accountNative){if(!verifiedAuth||typeof tx?.resolveAccountRecordScope!=="function")fail("VERIFIED_AUTH_REQUIRED");return requireAccountRecordScope(await tx.resolveAccountRecordScope(verifiedAuth),verifiedAuth);}
  if(!verifiedAuth||typeof tx?.resolveActiveOwner!=="function")fail("VERIFIED_AUTH_REQUIRED");
  const identity=await tx.resolveActiveOwner(verifiedAuth);
  if(identity?.status!=="active"||identity?.actorType!=="person")fail("ACTIVE_PERSON_OWNER_REQUIRED");
  return assertFirestoreDocumentIdSegment(identity.actorId,"OWNER_ACTOR_INVALID");
 }
 const namespace=(r,scope)=>accountNative?(accountOwnsRecord(r,scope)?r.owner_user_id??r.owner_actor_id:null):r.owner_actor_id===scope&&!Object.hasOwn(r,"owner_user_id")?scope:null;
 return Object.freeze({
  async listRecords({verifiedAuth}={}){
   if(!verifiedAuth)fail("VERIFIED_AUTH_REQUIRED");
   return port.runTransaction(async tx=>{
    const owner=await ownerFor(tx,verifiedAuth);
    if(typeof tx.listHistoricalByOwner!=="function")fail("OWNER_SCOPED_QUERY_REQUIRED");
    const rows=await tx.listHistoricalByOwner(accountNative?owner.ownerUserId:owner);
    if(!Array.isArray(rows))fail("OWNER_SCOPED_QUERY_INVALID");
    const seen=new Set();
    for(const row of rows){
     requireValid(validateDefinition,"HistoricalBrewRecord",row);
     const storedOwner=namespace(row,owner);
     if(!storedOwner||row.recorded_date!==row.content.recorded_date||row.record_content_sha256!==historicalContentHash(row.content)||row.historical_brew_id!==historicalRecordId(storedOwner,row.source_document_sha256,row.content.source_record_key)||seen.has(row.historical_brew_id))fail("OWNER_SCOPE_OR_INTEGRITY_VIOLATION");
     seen.add(row.historical_brew_id);
    }
    return safeCopy(rows).sort((a,b)=>a.recorded_date.localeCompare(b.recorded_date)||a.content.original_experiment_no-b.content.original_experiment_no||a.historical_brew_id.localeCompare(b.historical_brew_id));
   });
  },
  previewPackage:args=>importOrPreview(args,false),
  importPackage:args=>importOrPreview(args,true)
 });
 async function importOrPreview({verifiedAuth,pkg}={},writeEnabled){
   if(!verifiedAuth)fail("VERIFIED_AUTH_REQUIRED");
   const p=validateHistoricalPackage(pkg,validateDefinition);
   return port.runTransaction(async tx=>{
    if(typeof tx?.[accountNative?"resolveAccountRecordScope":"resolveActiveOwner"]!=="function"||typeof tx?.getHistorical!=="function"||typeof tx?.createHistorical!=="function"||typeof tx?.serverNow!=="function")fail("TRANSACTION_PORT_INVALID");
    // verifiedAuth is supplied by trusted server, never a client-provided owner ID.
    const scope=await ownerFor(tx,verifiedAuth),owner=accountNative?scope.ownerUserId:scope;
    const importedAt=await tx.serverNow();
    if(typeof importedAt!=="string"||!Number.isFinite(Date.parse(importedAt)))fail("SERVER_TIME_INVALID");
    const create=[],skipped=[];
    for(const e of p.entries){
     const content=e.content,documentHash=p.source.sha256;
     const id=historicalRecordId(owner,documentHash,e.source_record_key);
     const record={historical_brew_id:id,[accountNative?"owner_user_id":"owner_actor_id"]:owner,access_scope:"private",record_origin:"historical_import",record_status:"historical",execution_eligible:false,source_document_sha256:documentHash,record_content_sha256:e.record_content_sha256,hash_contract:HASH_CONTRACT,recorded_date:content.recorded_date,imported_at:importedAt,linked_brew_session_id:null,content};
     requireValid(validateDefinition,"HistoricalBrewRecord",record);
     let old=await tx.getHistorical(id),existingId=id;
     if(accountNative&&scope.legacyRecordOwnerId){const legacyId=historicalRecordId(scope.legacyRecordOwnerId,documentHash,e.source_record_key),legacy=legacyId===id?null:await tx.getHistorical(legacyId);if(old&&legacy)fail("HISTORICAL_IMPORT_CONFLICT");if(legacy){old=legacy;existingId=legacyId;}}
     if(old!==null){
      requireValid(validateDefinition,"HistoricalBrewRecord",old);
      const oldOwner=namespace(old,scope);
      if(!oldOwner||old.historical_brew_id!==existingId||historicalRecordId(oldOwner,documentHash,e.source_record_key)!==existingId||old.source_document_sha256!==documentHash||old.recorded_date!==old.content.recorded_date||old.content.source_record_key!==e.source_record_key||old.record_content_sha256!==historicalContentHash(old.content)||old.record_content_sha256!==record.record_content_sha256||sortedJson(old.content)!==sortedJson(content))fail("HISTORICAL_IMPORT_CONFLICT");
      skipped.push(existingId);
     }else create.push(record);
    }
    // Entire batch preflight completes before staging creates; conflict => zero writes.
    if(writeEnabled!==true)return {mode:"READ_ONLY_PREFLIGHT",wouldCreateCount:create.length,skippedCount:skipped.length,writeCount:0};
    for(const record of create)await tx.createHistorical(record.historical_brew_id,safeCopy(record));
    return {mode:"TRANSACTIONAL_IMPORT_CANDIDATE",createdCount:create.length,skippedCount:skipped.length,recordIds:[...create.map(r=>r.historical_brew_id),...skipped]};
   });
 }
}
