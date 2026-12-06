// One-time operator bootstrap service. Separate credentials; disabled by default.
import {createCloudflareFirebaseAuth} from "../../timer-authority/src/cloudflare-worker-auth.mjs";
import {createFirestoreRestTransactionClient} from "./firestore-rest-transaction-client.mjs";
import {createGoogleAdoptionTransaction} from "./google-adoption-transaction.mjs";
import {normalizeNewLoginId} from "./identity-credential-policy-v2.mjs";
import {assertFirebaseAuthUidDocumentId,assertProvisioningRequestId} from "./user-account-actor-binding.mjs";
const PROJECT="brewmap-next",ORIGIN="https://ohyaksa.github.io";
const json=(status,body,cors={})=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff",...cors}});
const reviews=["BM_BOOTSTRAP_CONTRACT_REVIEWED","BM_BOOTSTRAP_IAM_REVIEWED","BM_BOOTSTRAP_KEY_RECOVERY_REVIEWED"];
// Fixed vocabulary only: never return/log upstream messages, paths, tokens or keys.
const stages={beginTransaction:"TRANSACTION_BEGIN",batchGet:"DOCUMENT_READ",runQuery:"DUPLICATE_QUERY",commit:"TRANSACTION_COMMIT",rollback:"TRANSACTION_ROLLBACK"};
const safeCodes=new Set(["FIRESTORE_ACCESS_DENIED","FIRESTORE_FREE_QUOTA_EXCEEDED","FIRESTORE_TRANSACTION_ABORTED","FIRESTORE_DOCUMENT_NOT_FOUND","FIRESTORE_REST_FAILURE","FIRESTORE_OAUTH_TOKEN_REQUEST_FAILED","FIRESTORE_OAUTH_TOKEN_RESPONSE_INVALID","SERVICE_ACCOUNT_PRIVATE_KEY_INVALID"]);
function safeFailure(error){
 if(safeCodes.has(error?.code))return error.code;
 if(error?.message==="IDENTITY_CONFLICT")return "IDENTITY_CONFLICT";
 if(["DOCUMENT_MISMATCH","QUERY_MISMATCH","FIRESTORE_BATCH_GET_RESPONSE_INVALID","FIRESTORE_QUERY_RESPONSE_INVALID","FIRESTORE_REST_RESPONSE_NOT_JSON","FIRESTORE_TRANSACTION_ID_MISSING"].includes(error?.message))return "RESPONSE_INVALID";
 return "UNCLASSIFIED";
}
function parseIntent(env){
 const value=JSON.parse(env.BM_BOOTSTRAP_OPERATOR_INTENT);
 if(Object.keys(value).sort().join(",")!=="canonicalUserId,requestId,uid")throw Error("INTENT");
 const uid=assertFirebaseAuthUidDocumentId(value.uid),canonicalUserId=normalizeNewLoginId(value.canonicalUserId),requestId=assertProvisioningRequestId(value.requestId);
 if(canonicalUserId!==value.canonicalUserId)throw Error("INTENT");
 return Object.freeze({uid,canonicalUserId,requestId,authorized:true});
}
function parseKey(value){
 if(typeof value!=="string"||! /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(value)||value.length!==43)throw Error("KEY");
 return Uint8Array.from(atob(value.replace(/-/g,"+").replace(/_/g,"/")+"="),c=>c.charCodeAt(0));
}
// An incoming HTTP POST may represent zero bytes with a non-null stream.
 // Never buffer or accept client payloads; reject even a single byte, and bound empty chunks.
async function hasNoPayload(request){
 if(request.body===null)return true;
 const length=request.headers.get("content-length");
 if(length!==null&&length!=="0")return false;
 let reader;
 try{
  reader=request.body.getReader();
  for(let i=0;i<4;i++){
   const {done,value}=await reader.read();
   if(done)return true;
   if(value?.byteLength!==0)return false;
  }
  return false;
 }catch{return false;}
 finally{
  if(reader){void reader.cancel().catch(()=>{});reader.releaseLock();}
 }
}
export function createFirstAccountBootstrap({fetchImpl=globalThis.fetch,createAuth=createCloudflareFirebaseAuth,createTransaction=createGoogleAdoptionTransaction,now=()=>Date.now()}={}){
 return async(request,env={})=>{
  const url=new URL(request.url);
  const preflight=url.pathname==="/v1/bootstrap/preflight";
  if((!preflight&&url.pathname!=="/v1/bootstrap/existing-google")||url.search)return json(404,{status:"NOT_FOUND"});
  if(request.headers.get("origin")!==ORIGIN||env.BREWMAP_ALLOWED_ORIGIN!==ORIGIN)return json(403,{status:"DENIED"});
  const cors={"access-control-allow-origin":ORIGIN,"access-control-allow-methods":"POST, OPTIONS","access-control-allow-headers":"Authorization","vary":"Origin"};
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  if(request.method!=="POST")return json(405,{status:"DENIED"},cors);
  const modeAllowed=preflight
   ?env.BM_BOOTSTRAP_ENABLED==="false"&&env.BM_BOOTSTRAP_PREFLIGHT_ENABLED==="true"
   :env.BM_BOOTSTRAP_ENABLED==="true"&&env.BM_BOOTSTRAP_PREFLIGHT_ENABLED!=="true";
  if(env.FIREBASE_PROJECT_ID!==PROJECT||!modeAllowed||!reviews.every(k=>env[k]==="true")||!env.BM_BOOTSTRAP_SERVICE_ACCOUNT_EMAIL||!env.BM_BOOTSTRAP_SERVICE_ACCOUNT_PRIVATE_KEY||!env.FIREBASE_WEB_API_KEY)return json(503,{status:"BOOTSTRAP_DISABLED"},cors);
  let intent,keyBytes;
  try{intent=parseIntent(env);keyBytes=parseKey(env.BM_BOOTSTRAP_HMAC_KEY);}catch{return json(503,{status:"BOOTSTRAP_NOT_CONFIGURED"},cors);}
  // The browser cannot specify a UID, canonical ID, request ID or Actor.
  if(!await hasNoPayload(request))return json(400,{status:"BODY_NOT_ALLOWED"},cors);
  const token=/^Bearer ([A-Za-z0-9._-]{1,16384})$/.exec(request.headers.get("authorization")??"")?.[1];
  if(!token)return json(401,{status:"DENIED"},cors);
  let auth,verified;
  try{
   auth=createAuth({projectId:PROJECT,serviceAccountEmail:env.BM_BOOTSTRAP_SERVICE_ACCOUNT_EMAIL,serviceAccountPrivateKey:env.BM_BOOTSTRAP_SERVICE_ACCOUNT_PRIVATE_KEY.trim(),fetchImpl,now});
   verified=await auth.verifyFirebaseIdToken(token);
   const authTime=verified.claims?.auth_time,clock=Math.floor(now()/1000);
   if(verified.uid!==intent.uid||verified.claims?.firebase?.sign_in_provider!=="google.com"||!Number.isSafeInteger(authTime)||authTime>clock+30||clock-authTime>600)throw Error("REAUTH");
   const res=await fetchImpl("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key="+encodeURIComponent(env.FIREBASE_WEB_API_KEY.trim()),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({idToken:token}),redirect:"error"});
   if(!res.ok)throw Error("LOOKUP");
   const data=await res.json(),u=data?.users?.length===1?data.users[0]:null;
   if(!u||u.localId!==intent.uid||u.disabled===true||typeof u.validSince!=="string"||!/^[0-9]+$/.test(u.validSince)||!Number.isSafeInteger(Number(u.validSince))||authTime<Number(u.validSince)||!u.providerUserInfo?.some(p=>p.providerId==="google.com"))throw Error("ACCOUNT");
  }catch{return json(403,{status:"GOOGLE_REAUTH_REQUIRED"},cors);}
  let phase="IDENTITY_PREPARE",failedPhase=null;
  try{
   const client=createFirestoreRestTransactionClient({projectId:PROJECT,getAccessToken:async()=>{
    try{return await auth.getFirestoreAccessToken();}catch(error){if(!failedPhase)failedPhase="SERVICE_ACCOUNT_OAUTH";throw error;}
   },fetchImpl:async(url,init)=>{
    const u=new URL(url);
    if(u.origin!=="https://firestore.googleapis.com"||!u.pathname.startsWith("/v1/projects/"+PROJECT+"/databases/"))throw Error("TARGET");
    const stage=stages[u.pathname.split(":").at(-1)];
    if(!stage)throw Error("TARGET");
    // Rollback after a failed operation must not erase its original phase.
    if(stage!=="TRANSACTION_ROLLBACK"){phase=stage;failedPhase=null;}
    try{
     const response=await fetchImpl(url,{...init,redirect:"error"});
     if(!response.ok&&!failedPhase)failedPhase=stage;
     return response;
    }catch(error){if(!failedPhase)failedPhase=stage;throw error;}
   }});
   const service=createTransaction({client,projectId:PROJECT,keyBytes,now:()=>new Date(now())});
   const input={principal:{uid:verified.uid,signInProvider:"google.com",liveAccountVerified:true,disabled:false},adminIntent:intent};
   if(preflight){
    const result=await service.preflight(input);
    if(result.committed!==false||!["READY","REPLAY"].includes(result.status))throw Error("RESULT");
    return json(200,{status:result.status==="READY"?"PREFLIGHT_READY":"PREFLIGHT_EXISTING",writePerformed:false,actorProofRequired:true},cors);
   }
   const result=await service.adopt(input);
   if(!["CREATED","REPLAY"].includes(result.status))throw Error("RESULT");
   return json(200,{status:result.status,actorProofRequired:true},cors);
  }catch(error){
   // Only a verified matching Google principal reaches this branch.
   return json(409,{status:"REGISTRATION_UNVERIFIED_RETRY_SAME_REQUEST",phase:error?.message==="IDENTITY_CONFLICT"?"DUPLICATE_QUERY":failedPhase??phase,reason:safeFailure(error)},cors);
  }
 };
}
export default {fetch:createFirstAccountBootstrap()};
