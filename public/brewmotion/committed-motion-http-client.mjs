// Browser transport for the reviewed server routes; no credentials in URLs,
// no fallback to preview or browser time, and no automatic command retries.
export function createCommittedMotionHttpClient({baseUrl,authUid,getCurrentUid,getIdToken,fetchImpl=globalThis.fetch}={}){
 const base=new URL(baseUrl);
 if(base.protocol!=="https:"||base.username||base.password||base.search||base.hash||base.pathname!=="/")throw Error("MOTION_HTTP_BASE_INVALID");
 if(typeof authUid!=="string"||!authUid||typeof getCurrentUid!=="function"||typeof getIdToken!=="function"||typeof fetchImpl!=="function")throw Error("MOTION_HTTP_PROVIDER_REQUIRED");
 const guard=()=>{if(getCurrentUid()!==authUid)throw Error("MOTION_HTTP_SCOPE_CHANGED");};
 function path(sessionId,tail){
  if(typeof sessionId!=="string"||!sessionId||sessionId==="."||sessionId===".."||sessionId.includes("/")||new TextEncoder().encode(sessionId).length>1500)throw Error("MOTION_HTTP_SESSION_INVALID");
  return "/v1/brew-sessions/"+encodeURIComponent(sessionId)+"/"+tail;
 }
 async function send(route,body){
  guard();const token=await getIdToken();guard();
  if(typeof token!=="string"||!token.trim())throw Error("MOTION_HTTP_AUTH_REQUIRED");
  const response=await fetchImpl(new URL(route,base).href,{method:body===undefined?"GET":"POST",headers:{authorization:"Bearer "+token,accept:"application/json",...(body===undefined?{}:{"content-type":"application/json"})},credentials:"omit",cache:"no-store",redirect:"error",...(body===undefined?{}:{body:JSON.stringify(body)})});
  guard();
  if(!response.ok)throw Error("MOTION_HTTP_UNVERIFIED");
  const result=await response.json();guard();return result;
 }
 return Object.freeze({
  async loadCommittedPair({sessionId}){const p=await send(path(sessionId,"motion"));if(p?.status!=="VERIFIED"||p.verifiedUid!==authUid||p.session?.brew_session_id!==sessionId)throw Error("MOTION_HTTP_PAIR_UNVERIFIED");return p;},
  async readLifecycle({sessionId}){const p=await send(path(sessionId,"timer"));if(p?.verification!=="SERVER_CONFIRMED"||p.sessionId!==sessionId)throw Error("MOTION_HTTP_TIMER_UNVERIFIED");return p;},
  async commitTransition({sessionId,command,operationId,expectedSequence}){if(!["START","PAUSE","RESUME","STOP"].includes(command)||typeof operationId!=="string"||!operationId||!Number.isSafeInteger(expectedSequence)||expectedSequence<0)throw Error("MOTION_HTTP_COMMAND_INVALID");const p=await send(path(sessionId,"timer"),{command,operationId,expectedSequence});if(p?.verification!=="SERVER_CONFIRMED"||p.sessionId!==sessionId||p.command!==command||p.operationId!==operationId||p.expectedSequence!==expectedSequence)throw Error("MOTION_HTTP_TIMER_UNVERIFIED");return p;}
 });
}
