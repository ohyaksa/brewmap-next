// Read-only candidate for the server-side committed Motion provider.
import {assertBrewSessionDocumentId} from "./brew-session-document-locator.mjs";
import {assertFirebaseAuthUidDocumentId,assertFirestoreDocumentIdSegment} from "../../database/src/user-account-actor-binding.mjs";
import {createFirestoreRestHostSessionGateTransactionPort} from "./firestore-rest-timer-persistence.mjs";
import {verifyHostSessionGate} from "./host-session-gate.mjs";
import {requireAccountRecordScope,accountOwnsRecord} from "../../database/src/account-record-scope.mjs";
import {sameCalculationOwner} from "../../database/src/calculation-record-owner.mjs";
import {cancelFingerprint,verifiedCancelResult} from "../../host-session-authority/src/host-session-authority.mjs";
const need=(v,c)=>{if(!v)throw Error(c);};
const refs=["request_id","calculation_input_snapshot_id","input_revision_no","input_hash","calculation_run_id","recommendation_snapshot_id","prediction_snapshot_id"];
function decode(v){
 need(v&&typeof v==="object"&&Object.keys(v).length===1,"MOTION_STORED_VALUE_INVALID");
 if(typeof v.stringValue==="string")return v.stringValue;
 if(typeof v.timestampValue==="string"&&Number.isFinite(Date.parse(v.timestampValue)))return v.timestampValue;
 if(typeof v.booleanValue==="boolean")return v.booleanValue;
 if(Object.hasOwn(v,"nullValue")&&(v.nullValue===null||v.nullValue==="NULL_VALUE"))return null;
 if(typeof v.integerValue==="string"&&/^-?\d+$/.test(v.integerValue)&&Number.isSafeInteger(Number(v.integerValue)))return Number(v.integerValue);
 if(typeof v.doubleValue==="number"&&Number.isFinite(v.doubleValue))return v.doubleValue;
 if(v.arrayValue&&Array.isArray(v.arrayValue.values??[]))return (v.arrayValue.values??[]).map(decode);
 if(v.mapValue)return fields(v.mapValue.fields??{});
 throw Error("MOTION_STORED_VALUE_INVALID");
}
function fields(f){need(f&&typeof f==="object"&&!Array.isArray(f),"MOTION_STORED_FIELDS_INVALID");return Object.fromEntries(Object.entries(f).map(([k,v])=>[k,decode(v)]));}
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
export function createCommittedMotionPairReader({client,projectId,resolveOwnerActorInTransaction,resolveAccountRecordScopeInTransaction,validateDefinition}={}){
 need(typeof client?.runTransaction==="function"&&(typeof resolveOwnerActorInTransaction==="function"||typeof resolveAccountRecordScopeInTransaction==="function")&&typeof validateDefinition==="function"&&["brewmap-next","demo-brewmap-next"].includes(projectId),"MOTION_READ_PROVIDER_REQUIRED");
 const prefix="projects/"+projectId+"/databases/(default)/documents/";
 return async function read({verifiedUid,sessionId}={}){
  const uid=assertFirebaseAuthUidDocumentId(verifiedUid),sid=assertBrewSessionDocumentId(sessionId);
  const result=await client.runTransaction(async tx=>{
   const account=typeof resolveAccountRecordScopeInTransaction==="function"?requireAccountRecordScope(await resolveAccountRecordScopeInTransaction({tx,authUid:uid}),uid):null;
   const owner=account??await resolveOwnerActorInTransaction({tx,authUid:uid,requirePersonActor:true});
   need(account||owner?.authUid===uid&&owner.lifecycleStatus==="ACTIVE"&&owner.identityMappingVerified===true&&owner.actorOwnershipVerified===true&&owner.actorStatusVerified===true&&owner.oneToOneVerified===true,"MOTION_READ_FORBIDDEN");
   const actor=account?null:assertFirestoreDocumentIdSegment(owner.ownerActorId);
   async function load(path){
    const doc=await tx.getDocument({documentPath:path});
    need(doc?.name===prefix+path,"MOTION_READ_FORBIDDEN");
    return fields(doc.fields);
   }
   const s=await load("brew_sessions/"+sid);
   need(s.brew_session_id===sid&&(account?accountOwnsRecord(s,account,{requirePrivate:false}):sameCalculationOwner(s,{field:"owner_actor_id",owner:actor}))&&s.session_status==="committed","MOTION_READ_FORBIDDEN");
   const ownerRef=Object.hasOwn(s,"owner_user_id")?{field:"owner_user_id",owner:s.owner_user_id}:{field:"owner_actor_id",owner:s.owner_actor_id};
   const ref=s.plan_snapshot?.calculation_result_ref;
   need(ref&&refs.every(k=>k==="input_revision_no"?Number.isSafeInteger(ref[k])&&ref[k]>0:k==="input_hash"?hash(ref[k]):id(ref[k])),"MOTION_READ_REFERENCE_INVALID");
   const p=await load("prediction_snapshots/"+ref.prediction_snapshot_id);
   need(sameCalculationOwner(p,ownerRef)&&p.prediction_status==="uncalibrated_research"&&refs.every(k=>ref[k]===p[k])&&p.predicted_outputs?.temporal_research?.executionEligible===false,"MOTION_READ_REFERENCE_INVALID");
   need(validateDefinition("BrewSession",s)===true&&validateDefinition("PredictionSnapshot",p)===true,"MOTION_READ_SCHEMA_INVALID");
   return {verifiedUid:uid,session:s,prediction:p};
  });
  need(result.commit===null,"MOTION_READ_UNEXPECTED_WRITE");
  return result.result;
 };
}

/** Minimal owner-scoped Gate status: no write, no Actor ID or winning operation exposed. */
export function createCommittedGateReader({client,projectId,resolveOwnerActorInTransaction,resolveAccountRecordScopeInTransaction,validateDefinition}={}){
 need(typeof client?.runTransaction==="function"&&(typeof resolveOwnerActorInTransaction==="function"||typeof resolveAccountRecordScopeInTransaction==="function")&&typeof validateDefinition==="function"&&["brewmap-next","demo-brewmap-next"].includes(projectId),"GATE_READ_PROVIDER_REQUIRED");
 const prefix="projects/"+projectId+"/databases/(default)/documents/";
 const port=createFirestoreRestHostSessionGateTransactionPort({projectId});
 return async function read({verifiedUid,sessionId}={}){
  const uid=assertFirebaseAuthUidDocumentId(verifiedUid),sid=assertBrewSessionDocumentId(sessionId);
  const result=await client.runTransaction(async tx=>{
   const account=typeof resolveAccountRecordScopeInTransaction==="function"?requireAccountRecordScope(await resolveAccountRecordScopeInTransaction({tx,authUid:uid}),uid):null;
   const owner=account??await resolveOwnerActorInTransaction({tx,authUid:uid,requirePersonActor:true});
   need(account||owner?.authUid===uid&&owner.lifecycleStatus==="ACTIVE"&&owner.identityMappingVerified===true&&owner.actorOwnershipVerified===true&&owner.actorStatusVerified===true&&owner.oneToOneVerified===true,"GATE_READ_FORBIDDEN");
   const actor=account?null:assertFirestoreDocumentIdSegment(owner.ownerActorId);
   const path="brew_sessions/"+sid,doc=await tx.getDocument({documentPath:path});
   need(doc?.name===prefix+path,"GATE_READ_FORBIDDEN");
   const session=fields(doc.fields),ref=session.plan_snapshot?.calculation_result_ref;
   need(session.brew_session_id===sid&&(account?accountOwnsRecord(session,account,{requirePrivate:false}):sameCalculationOwner(session,{field:"owner_actor_id",owner:actor}))&&session.session_status==="committed"&&hash(ref?.input_hash)&&validateDefinition("BrewSession",session)===true,"GATE_READ_FORBIDDEN");
   const ownerField=Object.hasOwn(session,"owner_user_id")?"owner_user_id":"owner_actor_id",ownerScopeId=session[ownerField];
   const gatePath=path+"/host_session_gate/current";
   const readonly={async getDocument({documentPath}){need(documentPath===gatePath,"GATE_READ_PATH_FORBIDDEN");const g=await tx.getDocument({documentPath});need(g?.name===prefix+gatePath,"GATE_READ_UNAVAILABLE");return g;},stageWrite(){throw Error("GATE_READ_ONLY");}};
   const gate=verifyHostSessionGate({gate:await port.readHostSessionGate({transaction:readonly,sessionId:sid,sessionDocumentId:sid,ownerScopeId,ownerField}),ownerScopeId,sessionId:sid});
   if(gate.status==="CANCEL_COMMITTED"){
    const expected={sessionId:sid,operationId:gate.winningOperationId,reason:"USER_CANCELLED"};
    const receipt=verifiedCancelResult(gate.result,expected);
    need(receipt.committedAtMs===gate.committedAtMs&&cancelFingerprint(expected)===gate.requestFingerprint,"GATE_READ_CANCEL_UNVERIFIED");
   }
   return {sessionId:sid,inputHash:ref.input_hash,gateStatus:gate.status};
  });
  need(result.commit===null,"GATE_READ_UNEXPECTED_WRITE");
  return result.result;
 };
}
