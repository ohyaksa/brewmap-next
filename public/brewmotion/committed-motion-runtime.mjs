// Client composition only. No server URL, credentials, database writes or
// fabricated Timer projection. Production providers must be independently verified.
import {createTimerCore} from "./timer-core.mjs";
import {RendererTimerRuntimeBridge} from "./timer-runtime-bridge.mjs";
const need=(ok,code)=>{if(!ok)throw new Error(code);};
const id=x=>typeof x==="string"&&x.length>0&&x===x.trim();
const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
function sameOwner(a,b){
 if(!a||!b)return false;
 const native=Object.hasOwn(a,"owner_user_id"),legacy=Object.hasOwn(a,"owner_actor_id");
 if(native===legacy)return false;
 const field=native?"owner_user_id":"owner_actor_id",other=native?"owner_actor_id":"owner_user_id";
 return (native?typeof a[field]==="string"&&/^usr[12]_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(a[field]):id(a[field]))&&b[field]===a[field]&&!Object.hasOwn(b,other);
}
const fields=["request_id","calculation_input_snapshot_id","input_revision_no","input_hash","calculation_run_id","prediction_snapshot_id"];
function freeze(x){if(x&&typeof x==="object"){for(const v of Object.values(x))freeze(v);Object.freeze(x);}return x;}

/** Attach only to a durable Host Create receipt and a freshly authenticated
 * server read of the committed Session/Prediction pair. No local preview input.
 * The caller owns UID-change disposal, polling and durable command recovery.
 */
export async function attachCommittedMotionRuntime({receipt,requestId,inputHash,authUid,getCurrentUid,loadCommittedPair,authority,onProjection=()=>{}}={}){
 need(id(authUid)&&id(requestId)&&hash(inputHash)&&typeof getCurrentUid==="function"&&typeof loadCommittedPair==="function"&&typeof authority?.readLifecycle==="function"&&typeof authority?.commitTransition==="function"&&typeof onProjection==="function","MOTION_RUNTIME_PROVIDER_REQUIRED");
 need(receipt?.status==="COMMITTED"&&id(receipt.sessionId)&&typeof receipt.replay==="boolean"&&["OPEN","START_COMMITTED"].includes(receipt.gateStatus),"MOTION_RUNTIME_HOST_NOT_COMMITTED");
 const sessionId=receipt.sessionId;
 let closed=false;
 const scope=()=>!closed&&getCurrentUid()===authUid;
 const guard=()=>need(scope(),"MOTION_RUNTIME_SCOPE_CHANGED");
 guard();
 const loaded=await loadCommittedPair({sessionId});
 guard();
 const session=loaded?.session,prediction=loaded?.prediction,ref=session?.plan_snapshot?.calculation_result_ref;
 need(loaded?.verifiedUid===authUid&&session?.brew_session_id===sessionId&&session.session_status==="committed"&&sameOwner(session,prediction)&&prediction.prediction_status==="uncalibrated_research"&&ref?.request_id===requestId&&ref.input_hash===inputHash&&Number.isSafeInteger(ref.input_revision_no)&&ref.input_revision_no>0&&fields.every(k=>ref[k]===prediction[k]&&(k==="input_revision_no"||id(ref[k])))&&prediction.predicted_outputs?.temporal_research?.executionEligible===false,"MOTION_RUNTIME_PAIR_UNVERIFIED");
 const records=freeze(structuredClone({session,prediction}));
 const scopedAuthority={
  async readLifecycle(input){guard();const result=await authority.readLifecycle(input);guard();return result;},
  async commitTransition(input){guard();const result=await authority.commitTransition(input);guard();return result;}
 };
 const core=createTimerCore({sessionId,authority:scopedAuthority});
 const bridge=new RendererTimerRuntimeBridge({onProjection:p=>{if(scope())onProjection(p);}});
 const dispose=()=>{if(closed)return false;closed=true;bridge.dispose();core.dispose();return true;};
 try{
  const reconciliation=await core.reconcile();guard();
  need(reconciliation.status==="SERVER_CONFIRMED","MOTION_RUNTIME_TIMER_UNVERIFIED");
  need(bridge.connect({sessionId,timerCore:core,reconciliation}).connected===true,"MOTION_RUNTIME_BRIDGE_UNVERIFIED");
  guard();
  const projection=()=>scope()?bridge.projection:null;
  const command=async(type,operationId)=>{
   guard();need(["start","pause","resume","stop"].includes(type),"MOTION_RUNTIME_COMMAND_INVALID");
   const result=await core[type](operationId);guard();return result;
  };
  return Object.freeze({sessionId,records,getProjection:projection,async reconcile(){guard();const result=await core.reconcile();guard();return result;},command,dispose});
 }catch(error){dispose();throw error;}
}
