// One UID-scoped execution journal. Caller must supply an exclusive lock and
// durable store. All IDs and exact requests survive uncertain HTTP outcomes.
import {createHostSessionHttpClient} from "./host-session-http-client.mjs";
import {createHostSessionIdIssuer} from "./host-session-id-issuer.mjs";
const need=(v,c)=>{if(!v)throw Error(c);};
const id=v=>typeof v==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(v);
const hash=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
export function createCalculatedBrewStart({baseUrl,authUid,getCurrentUid,getIdToken,store,withLock,fetchImpl=globalThis.fetch,cryptoProvider=globalThis.crypto}={}){
 const base=new URL(baseUrl);
 need(base.protocol==="https:"&&!base.username&&!base.password&&!base.search&&!base.hash&&base.pathname==="/"&&id(authUid)&&typeof getCurrentUid==="function"&&typeof getIdToken==="function"&&typeof store?.load==="function"&&typeof store?.save==="function"&&typeof withLock==="function","BREW_START_PROVIDER_REQUIRED");
 const guard=()=>need(getCurrentUid()===authUid,"BREW_START_SCOPE_CHANGED");
 const issuer=createHostSessionIdIssuer({cryptoProvider});
 const token=async()=>{guard();const v=await getIdToken();guard();return v;};
 const host=createHostSessionHttpClient({baseUrl:base.origin,getIdToken:token,fetchImpl:async(...args)=>{guard();const v=await fetchImpl(...args);guard();return v;}});
 async function persist(journal){guard();await store.save(structuredClone(journal));guard();}
 async function read(){guard();const j=await store.load();guard();if(j!==null)need(j.uid===authUid&&["PREPARED","CALCULATED","COMMITTED"].includes(j.phase)&&id(j.ids?.sessionId)&&id(j.ids?.operationId)&&id(j.calculation?.operationId),"BREW_START_JOURNAL_INVALID");return j;}
 async function calculate(j){
  const t=await token();need(typeof t==="string"&&t.trim(),"BREW_START_AUTH_REQUIRED");
  const response=await fetchImpl(base.origin+"/v1/brewiq/calculations",{method:"POST",headers:{authorization:"Bearer "+t,"content-type":"application/json",accept:"application/json"},cache:"no-store",credentials:"omit",redirect:"error",body:JSON.stringify(j.calculation)});
  guard();need(response.ok,"BREW_START_CALC_UNVERIFIED");const v=await response.json();guard();
  const ref=v?.calculationResultRef,p=v?.prediction;
  need(v?.status==="COMMITTED_SERVER_CANDIDATE"&&v.executionEligible===false&&id(ref?.request_id)&&hash(ref.input_hash)&&p?.prediction_status==="uncalibrated_research"&&["request_id","calculation_input_snapshot_id","input_revision_no","input_hash","calculation_run_id","recommendation_snapshot_id","prediction_snapshot_id"].every(k=>ref[k]!==undefined&&ref[k]===p[k])&&p.predicted_outputs?.temporal_research?.executionEligible===false,"BREW_START_CALC_UNVERIFIED");
  return {...j,phase:"CALCULATED",ref};
 }
 async function advance(j){
  if(j.phase==="PREPARED"){j=await calculate(j);await persist(j);}
  if(j.phase==="CALCULATED"){
   const receipt=await host.createBrewSession({...j.ids,sessionDraft:{calculation_request_id:j.ref.request_id}});
   guard();j={...j,phase:"COMMITTED",receipt};await persist(j);
  }
  need(j.receipt?.status==="COMMITTED"&&j.receipt.sessionId===j.ids.sessionId&&["OPEN","START_COMMITTED"].includes(j.receipt.gateStatus),"BREW_START_HOST_UNVERIFIED");
  return Object.freeze({receipt:j.receipt,requestId:j.ref.request_id,inputHash:j.ref.input_hash});
 }
 return Object.freeze({
  start(request){return withLock(async()=>{
   guard();need(await read()===null,"BREW_START_RECOVERY_REQUIRED");
   const ids=issuer.generate(),calculation={request:structuredClone(request),operationId:"calc_"+cryptoProvider.randomUUID(),previousRequestId:null};
   const journal={uid:authUid,phase:"PREPARED",ids,calculation};await persist(journal);return advance(journal);
  });},
  resume(){return withLock(async()=>{const j=await read();need(j!==null,"BREW_START_NO_RECOVERY");return advance(j);});},
  async hasPending(){return withLock(async()=>await read()!==null);},
  releaseAfterResult(result){return withLock(async()=>{const j=await read();need(result?.status==="RESULT_COMMITTED"&&id(result.measurementId)&&id(result.sessionId)&&hash(result.inputHash),"BREW_START_RESULT_UNVERIFIED");if(j===null)return false;need(j.phase==="COMMITTED"&&j.ids.sessionId===result.sessionId&&j.ref.input_hash===result.inputHash,"BREW_START_RESULT_MISMATCH");await persist(null);return true;});}
 });
}
