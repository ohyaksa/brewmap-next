// Initial result submission only. Separate append-only child records preserve
// the exact committed BrewSession and Prediction needed for Host replay.
import {createHash} from "node:crypto";
import {normalizeStageObservations,verifyStagePlanCount,stageObservationRecord} from "./actual-stage-observations.mjs";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {validateNewRecordRc3} from "./bm-sdb-rc3-business-validator.mjs";
import {createFirestoreRestTimerPersistence} from "../../timer-authority/src/firestore-rest-timer-persistence.mjs";
import {requireAccountRecordScope,accountOwnsRecord} from "./account-record-scope.mjs";
import {sameCalculationOwner} from "./calculation-record-owner.mjs";
const PROJECT="brewmap-next";
const need=(ok,c)=>{if(!ok)throw Error(c);};
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const hash=x=>createHash("sha256").update(canonicalJson(x),"utf8").digest("hex");
const scoreKeys=["acidity","sweetness","bitterness","body","balance","overall_rating"];
const keys=["doseG","contactWaterG","bypassWaterG","beverageG","tdsPercent","scores","memo"];
const exact=(x,ks)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const valid=(x,max,positive=false)=>x===null||typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=max&&(!positive||x>0);
export function normalizeActualResult(input){
 need((exact(input,keys)||exact(input,[...keys,"stageObservations"]))&&exact(input.scores,scoreKeys)&&typeof input.memo==="string"&&input.memo.length<=2000,"RESULT_INPUT_INVALID");
 const {doseG,contactWaterG,bypassWaterG,beverageG,tdsPercent}=input;
 need(valid(doseG,10000,true)&&valid(contactWaterG,100000,true)&&valid(bypassWaterG,100000)&&valid(beverageG,100000,true)&&valid(tdsPercent,100),"RESULT_MEASUREMENT_INVALID");
 need(scoreKeys.every(k=>valid(input.scores[k],5)&& (input.scores[k]===null||Math.abs(input.scores[k]*10-Math.round(input.scores[k]*10))<1e-8)),"RESULT_SENSORY_INVALID");
 const eyPercent=doseG!==null&&beverageG!==null&&tdsPercent!==null?tdsPercent*beverageG/doseG:null;
 need(eyPercent===null||Number.isFinite(eyPercent)&&eyPercent<=100,"RESULT_EY_INVALID");
 return {...structuredClone(input),memo:input.memo.trim(),eyPercent,...(Object.hasOwn(input,"stageObservations")?{stageObservations:normalizeStageObservations(input.stageObservations)}:{})};
}
function encode(v){
 if(v===null)return {nullValue:null};
 if(typeof v==="string")return {stringValue:v};
 if(typeof v==="boolean")return {booleanValue:v};
 if(typeof v==="number"&&Number.isFinite(v))return Number.isSafeInteger(v)?{integerValue:String(v)}:{doubleValue:v};
 if(Array.isArray(v))return {arrayValue:{values:v.map(encode)}};
 if(v&&typeof v==="object")return {mapValue:{fields:fields(v,encode)}};
 throw Error("RESULT_VALUE_INVALID");
}
function fields(f,fn){need(f&&typeof f==="object"&&!Array.isArray(f),"RESULT_FIELDS_INVALID");return Object.fromEntries(Object.entries(f).map(([k,v])=>[k,fn(v)]));}
function decode(v){
 need(v&&typeof v==="object"&&Object.keys(v).length===1,"RESULT_STORED_VALUE_INVALID");
 if(typeof v.stringValue==="string")return v.stringValue;
 if(typeof v.timestampValue==="string"&&Number.isFinite(Date.parse(v.timestampValue)))return v.timestampValue;
 if(typeof v.booleanValue==="boolean")return v.booleanValue;
 if(Object.hasOwn(v,"nullValue")&&(v.nullValue===null||v.nullValue==="NULL_VALUE"))return null;
 if(typeof v.integerValue==="string"&&/^-?\d+$/.test(v.integerValue)&&Number.isSafeInteger(Number(v.integerValue)))return Number(v.integerValue);
 if(typeof v.doubleValue==="number"&&Number.isFinite(v.doubleValue))return v.doubleValue;
 if(v.arrayValue&&Array.isArray(v.arrayValue.values??[]))return (v.arrayValue.values??[]).map(decode);
 if(v.mapValue)return fields(v.mapValue.fields??{},decode);
 throw Error("RESULT_STORED_VALUE_INVALID");
}
function metric(p,key,unit){
 const rows=p.predicted_outputs?.metrics?.filter(m=>m.metric_id===key)??[];
 return rows.length===1&&rows[0].unit===unit&&rows[0].value_state==="estimated"&&typeof rows[0].value==="number"&&Number.isFinite(rows[0].value)?rows[0].value:null;
}
export function compareActualToPrediction(a,p){
 return [["EY","%",a.eyPercent,"estimated_ey"],["TDS","%",a.tdsPercent,"estimated_tds_final"],["BEVERAGE","g",a.beverageG,"estimated_cup_mass_final"]].map(([key,unit,actual,metricId])=>{
  const predicted=metric(p,metricId,unit);
  return {key,unit,actual,predicted,difference:actual!==null&&predicted!==null?actual-predicted:null};
 });
}
export function createActualResultWriter({client,projectId,enabled=false,approval,getAuthenticatedUid,resolveOwnerActorInTransaction,resolveAccountRecordScopeInTransaction,validateDefinition,now=()=>Date.now()}={}){
 need(enabled===true&&projectId===PROJECT&&approval?.projectId===PROJECT&&approval.rootMappingReviewed===true&&approval.iamReviewed===true&&approval.rulesReviewed===true&&approval.recoveryReviewed===true,"RESULT_WRITER_DISABLED");
 return buildActualResultWriter({client,projectId,getAuthenticatedUid,resolveOwnerActorInTransaction,resolveAccountRecordScopeInTransaction,validateDefinition,now,predictionPath:id=>"prediction_snapshots/"+id});
}
// Separate test-only construction. The existing catalog emulator context
// restricts the REST client to a loopback demo project and its fixture namespace.
export function createIsolatedActualResultWriter({mode,context,projectId,getAuthenticatedUid,resolveOwnerActorInTransaction,resolveAccountRecordScopeInTransaction,validateDefinition,now=()=>Date.now()}={}){
 need(mode==="isolated_test"&&projectId==="demo-brewmap-next"&&typeof context?.documentPath==="function"&&typeof context?.readTransaction==="function","RESULT_WRITER_ISOLATED_DISABLED");
 const predictionPath=id=>{
  const path=context.documentPath("prediction_snapshots",id);
  need(/^catalog_emulator_runs\/[-A-Za-z0-9_]{1,200}\/prediction_snapshots\/[-A-Za-z0-9_]{1,150}$/.test(path)&&path.endsWith("/"+id),"RESULT_WRITER_ISOLATED_PATH_INVALID");
  return path;
 };
 return buildActualResultWriter({client:context.client,projectId,getAuthenticatedUid,resolveOwnerActorInTransaction,resolveAccountRecordScopeInTransaction,validateDefinition,now,predictionPath});
}
function buildActualResultWriter({client,projectId,getAuthenticatedUid,resolveOwnerActorInTransaction,resolveAccountRecordScopeInTransaction,validateDefinition,now,predictionPath}){
 const prefix="projects/"+projectId+"/databases/(default)/documents/";
 need(typeof client?.runTransaction==="function"&&typeof getAuthenticatedUid==="function"&&(typeof resolveOwnerActorInTransaction==="function"||typeof resolveAccountRecordScopeInTransaction==="function")&&typeof validateDefinition==="function"&&typeof now==="function","RESULT_WRITER_DEPENDENCY_REQUIRED");
 const timer=createFirestoreRestTimerPersistence({client,projectId,getAuthenticatedUid,resolveOwnerActorInTransaction,resolveAccountRecordScopeInTransaction,now});
 return Object.freeze({async save({sessionId,inputHash,input}={}){
  need(id(sessionId)&&typeof inputHash==="string"&&/^[a-f0-9]{64}$/.test(inputHash),"RESULT_SESSION_INVALID");
  const a=normalizeActualResult(input),uid=await getAuthenticatedUid();
  const run=await client.runTransaction(async tx=>{
   const account=typeof resolveAccountRecordScopeInTransaction==="function"?requireAccountRecordScope(await resolveAccountRecordScopeInTransaction({tx,authUid:uid}),uid):null;
   const identity=account??await resolveOwnerActorInTransaction({tx,authUid:uid,requirePersonActor:true});
   const authenticatedOwner=account?account.ownerUserId:identity?.ownerActorId;
   need(account||id(authenticatedOwner)&&identity.authUid===uid&&identity.lifecycleStatus==="ACTIVE"&&identity.identityMappingVerified===true&&identity.actorOwnershipVerified===true&&identity.oneToOneVerified===true&&identity.actorStatusVerified===true,"RESULT_OWNER_UNVERIFIED");
   const stopped=await timer.readStoppedSessionInTransaction(tx,{ownerId:authenticatedOwner,sessionId});
   const s=stopped.session,ref=s.plan_snapshot?.calculation_result_ref,nativeSession=Object.hasOwn(s,"owner_user_id");
   const owner=nativeSession?stopped.ownerUserId:stopped.ownerActorId,ownerRef={field:nativeSession?"owner_user_id":"owner_actor_id",owner};
   need(id(owner)&&sameCalculationOwner(s,ownerRef)&&(account?accountOwnsRecord(s,account,{requirePrivate:false}):owner===authenticatedOwner&&!nativeSession)&&s.session_status==="committed"&&ref?.input_hash===inputHash&&id(ref.prediction_snapshot_id)&&validateDefinition("BrewSession",s),"RESULT_SESSION_UNVERIFIED");
   if(a.stageObservations)verifyStagePlanCount(a.stageObservations,s.plan_snapshot.pour_events);
   async function get(path){
    const d=await tx.getDocument({documentPath:path});if(d===null)return null;
    need(d.name===prefix+path,"RESULT_DOCUMENT_MISMATCH");return fields(d.fields,decode);
   }
   const p=await get(predictionPath(ref.prediction_snapshot_id));
   need(p&&sameCalculationOwner(p,ownerRef)&&p.prediction_status==="uncalibrated_research"&&["request_id","calculation_input_snapshot_id","input_revision_no","input_hash","calculation_run_id","recommendation_snapshot_id","prediction_snapshot_id"].every(k=>ref[k]!==undefined&&p[k]===ref[k])&&validateDefinition("PredictionSnapshot",p),"RESULT_PREDICTION_UNVERIFIED");
   const key=hash({owner,sessionId}),measurementId="BM-MEAS-"+key,evaluationId="BM-EVAL-"+key;
   const mp="extraction_measurements/"+measurementId,ep="tasting_evaluations/"+evaluationId;
   const m0=await get(mp),e0=await get(ep),createdAt=m0?.created_at??new Date(now()).toISOString();
   // Keep old child IDs (including legacy-session hashes). Exact legacy replay
   // retains the old shape; every new account result has explicit owner_user_id.
   const nativeResult=!!account&&(nativeSession||(!m0&&!e0)||Object.hasOwn(m0??{},"owner_user_id")||Object.hasOwn(e0??{},"owner_user_id"));
   const hasEvaluation=Object.values(a.scores).some(x=>x!==null)||a.memo!=="";
   const m=(value,unit,method,basis)=>({value,unit,status:value===null?"not_measured":"measured",method:value===null?"unknown":method,basis});
   const inputs=["dose","beverage_mass","tds"].map(k=>measurementId+"#measurements."+k);
   const measurements={dose:m(a.doseG,"g","scale","actual_dry_dose"),water_total:m(a.contactWaterG,"g","scale","contact_water"),bypass_water:m(a.bypassWaterG,"g","scale","bypass_water"),beverage_mass:m(a.beverageG,"g","scale","final_beverage"),tds:m(a.tdsPercent,"%","refractometer","final_beverage"),ey:{value:a.eyPercent,unit:"%",status:a.eyPercent===null?"not_measured":"calculated",method:a.eyPercent===null?"unknown":"mass_balance",basis:"final_beverage",...(a.eyPercent===null?{}:{formula_version:"BM-EY-MASS-BALANCE-0.1.0",input_measurement_refs:inputs})}};
   const measurement={measurement_id:measurementId,brew_session_id:sessionId,...(nativeResult?{owner_user_id:account.ownerUserId}:{}),measurements,created_at:createdAt,measurement_protocol:{basis:"FINAL_BEVERAGE",reported_by:"user",result_input_hash:hash(a),calculation_input_hash:inputHash,stop_sequence:stopped.terminal.sequence,stop_elapsed_ms:stopped.terminal.elapsedMs,evaluation_id:hasEvaluation?evaluationId:null,...(a.stageObservations?{stage_observations:stageObservationRecord(a.stageObservations)}:{})}};
   const evaluation=hasEvaluation?{evaluation_id:evaluationId,brew_session_id:sessionId,...(nativeResult?{owner_user_id:account.ownerUserId}:{evaluator_id:owner}),evaluation_status:"recorded",fields:{...Object.fromEntries(scoreKeys.map(k=>[k,{value:a.scores[k],status:a.scores[k]===null?"not_recorded":"user_entered"}])),memo:{value:a.memo||null,status:a.memo?"user_entered":"not_recorded"}},created_at:createdAt}:null;
   const ctx={...(nativeResult?{ownerUserId:account.ownerUserId,legacyRecordOwnerId:account.legacyRecordOwnerId}:{ownerActorId:owner}),resolve:(c,i)=>c==="brew_sessions"&&i===sessionId?s:null};
   need(validateDefinition("ExtractionMeasurement",measurement)&&validateNewRecordRc3("extraction_measurements",measurement,ctx).length===0&&(!evaluation||validateDefinition("TastingEvaluation",evaluation)&&validateNewRecordRc3("tasting_evaluations",evaluation,ctx).length===0),"RESULT_SCHEMA_INVALID");
   const replay=m0!==null||e0!==null;
   if(replay)need(m0&&canonicalJson(m0)===canonicalJson(measurement)&&canonicalJson(e0)===canonicalJson(evaluation),"RESULT_EXISTING_CONFLICT");
   need(await getAuthenticatedUid()===uid,"RESULT_AUTH_SCOPE_CHANGED");
   if(!replay){
    for(const [path,record] of [[mp,measurement],[ep,evaluation]])if(record)tx.stageWrite({update:{name:prefix+path,fields:fields(record,encode)},currentDocument:{exists:false}});
   }
   return {status:"RESULT_COMMITTED",sessionId,inputHash,measurementId,evaluationId:evaluation?.evaluation_id??null,replay,...(a.stageObservations?{stageObservations:a.stageObservations}:{}),comparison:compareActualToPrediction(a,p)};
  });
  return run.result;
 }});
}
