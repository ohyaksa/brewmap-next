import {runtimeOwnerVerification} from "./runtime-owner-verification.mjs";
// Candidate Cloudflare Worker route; intentionally not an activated entrypoint.
import {createCloudflareFirebaseAuth} from "../../timer-authority/src/cloudflare-worker-auth.mjs";
import {createCalculationServerService} from "./calculation-server-service.mjs";
const PROJECT="brewmap-next",MAX=32768;
const json=(status,body,cors={})=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer",...cors}});
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const need=(ok,c)=>{if(!ok)throw Error(c);};
async function body(request){
 need((request.headers.get("content-type")??"").split(";")[0].trim().toLowerCase()==="application/json","CALC_HTTP_BODY_INVALID");
 const len=request.headers.get("content-length");
 need(len===null||(/^\d+$/.test(len)&&Number(len)<=MAX),"CALC_HTTP_BODY_TOO_LARGE");
 need(request.body,"CALC_HTTP_BODY_INVALID");
 const reader=request.body.getReader();let size=0;const chunks=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX){await reader.cancel();throw Error("CALC_HTTP_BODY_TOO_LARGE");}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let at=0;for(const v of chunks){bytes.set(v,at);at+=v.byteLength;}
 const v=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
 need(v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===3&&["request","operationId","previousRequestId"].every(k=>Object.hasOwn(v,k))&&id(v.operationId)&&(v.previousRequestId===null||id(v.previousRequestId))&&v.request&&typeof v.request==="object"&&!Array.isArray(v.request),"CALC_HTTP_BODY_INVALID");
 return v;
}
export function createCalculationServerWorker({validateDefinition,recommendationReview,predictionReview,fetchImpl=globalThis.fetch,createAuth=createCloudflareFirebaseAuth,createService=createCalculationServerService,accountNativeCalculations=false,now=()=>Date.now()}={}){
 need([validateDefinition,recommendationReview,predictionReview,fetchImpl,createAuth,createService,now].every(v=>typeof v==="function"),"CALC_HTTP_DEPENDENCY_REQUIRED");
 let auth=null,key=null;
 return async function handle(request,env={}){
  const origin=request.headers.get("origin");
  if(origin&&origin!==env.BREWMAP_ALLOWED_ORIGIN)return json(403,{status:"UNVERIFIED"});
  const cors=origin?{"access-control-allow-origin":origin,"access-control-allow-methods":"GET, POST, OPTIONS","access-control-allow-headers":"Authorization, Content-Type","vary":"Origin"}:{};
  const url=new URL(request.url);
  const history=url.pathname==="/v1/brewiq/calculations/history";
  const cursor=url.searchParams.get("cursor");
  if(history?([...url.searchParams.keys()].some(k=>k!=="cursor")||url.searchParams.getAll("cursor").length>1||(cursor!==null&&!id(cursor))):(url.pathname!=="/v1/brewiq/calculations"||url.search))return json(404,{status:"UNVERIFIED"},cors);
  if(request.method==="OPTIONS")return origin?new Response(null,{status:204,headers:cors}):json(403,{status:"UNVERIFIED"},cors);
  if(request.method!==(history?"GET":"POST"))return json(405,{status:"UNVERIFIED"},cors);
  if(env.FIREBASE_PROJECT_ID!==PROJECT||!["BM_CALC_ENABLED","BM_CALC_ROOT_MAPPING_REVIEWED","BM_CALC_IAM_REVIEWED","BM_CALC_RULES_REVIEWED","BM_CALC_RECOVERY_REVIEWED"].every(k=>env[k]==="true")||!env.FIRESTORE_SERVICE_ACCOUNT_EMAIL||!env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY||!env.FIREBASE_WEB_API_KEY)return json(503,{status:"UNVERIFIED",error:"CALCULATION_DISABLED"},cors);
  if(history&&!(env.BM_CALC_HISTORY_ENABLED==="true"&&env.BM_CALC_HISTORY_REVIEWED==="true"))return json(503,{status:"UNVERIFIED",error:"CALC_HISTORY_DISABLED"},cors);
  const token=/^Bearer ([A-Za-z0-9._-]{1,16384})$/.exec(request.headers.get("authorization")??"")?.[1];
  if(!token)return json(401,{status:"UNVERIFIED"},cors);
  let verified;
  try{
   const next=[env.FIRESTORE_SERVICE_ACCOUNT_EMAIL,env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY].join("\0");
   if(!auth||key!==next){auth=createAuth({projectId:PROJECT,serviceAccountEmail:env.FIRESTORE_SERVICE_ACCOUNT_EMAIL,serviceAccountPrivateKey:env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY,fetchImpl,now});key=next;}
   const localAuth=auth;
   verified=await localAuth.verifyFirebaseIdToken(token);
   const reply=await fetchImpl("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key="+encodeURIComponent(env.FIREBASE_WEB_API_KEY),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({idToken:token}),redirect:"error"});
   need(reply.ok,"AUTH_LOOKUP_FAILED");
   const data=await reply.json(),u=data?.users?.length===1?data.users[0]:null;
   need(u&&u.localId===verified.uid&&u.disabled!==true&&typeof u.validSince==="string"&&/^\d+$/.test(u.validSince)&&Number.isSafeInteger(Number(u.validSince))&&Number.isSafeInteger(verified.claims?.auth_time)&&verified.claims.auth_time>=Number(u.validSince),"AUTH_STATE_UNVERIFIED");
   verified={uid:verified.uid,getAccessToken:localAuth.getFirestoreAccessToken};
  }catch{return json(401,{status:"UNVERIFIED"},cors);}
  let input;try{if(!history)input=await body(request);}catch(e){return json(e?.message==="CALC_HTTP_BODY_TOO_LARGE"?413:400,{status:"UNVERIFIED",error:"INVALID_REQUEST"},cors);}
  try{
   const service=createService({...runtimeOwnerVerification(env),projectId:PROJECT,enabled:true,readOnly:history,accountNativeCalculations,approval:{projectId:PROJECT,rootMappingReviewed:true,iamReviewed:true,rulesReviewed:true,recoveryReviewed:true},getAccessToken:verified.getAccessToken,verifyCurrentUid:async()=>verified.uid,validateDefinition,recommendationReview,predictionReview,fetchImpl,now:()=>new Date(now())});
   if(history){const out=await service.history(cursor);need(out?.status==="VERIFIED_HISTORY"&&out.executionEligible===false,"CALC_HISTORY_UNVERIFIED");return json(200,out,cors);}
   const out=await service.calculate(input.request,{operationId:input.operationId,previousRequestId:input.previousRequestId});
   need(out?.status==="COMMITTED_SERVER_CANDIDATE"&&out.executionEligible===false&&out.result?.calculationResultRef?.request_id===out.admission?.request?.request_id,"CALC_HTTP_RESULT_UNVERIFIED");
   return json(200,{status:out.status,executionEligible:false,calculationResultRef:out.result.calculationResultRef,prediction:out.result.prediction,recommendation:out.result.recommendation},cors);
  }catch{return json(503,{status:"UNVERIFIED",error:"CALCULATION_UNAVAILABLE"},cors);}
 };
}
