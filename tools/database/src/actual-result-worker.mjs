import {runtimeOwnerVerification} from "./runtime-owner-verification.mjs";
import {createCloudflareFirebaseAuth} from "../../timer-authority/src/cloudflare-worker-auth.mjs";
import {createFirestoreRestTransactionClient} from "./firestore-rest-transaction-client.mjs";
import {createUserAccountActorBindingAdapter} from "./user-account-actor-binding.mjs";
import {createActualResultWriter} from "./actual-result-writer.mjs";
const PROJECT="brewmap-next",ORIGIN="https://firestore.googleapis.com",MAX=16384;
const flags=["BM_RESULT_ENABLED","BM_RESULT_ROOT_MAPPING_REVIEWED","BM_RESULT_IAM_REVIEWED","BM_RESULT_RULES_REVIEWED","BM_RESULT_RECOVERY_REVIEWED"];
const need=(v,c)=>{if(!v)throw Error(c);};
const json=(status,body,cors={})=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer",...cors}});
async function readBody(req){
 need((req.headers.get("content-type")??"").split(";")[0].trim().toLowerCase()==="application/json"&&req.body,"RESULT_HTTP_BODY_INVALID");
 const len=req.headers.get("content-length");
 need(len===null||/^\d+$/.test(len)&&Number(len)<=MAX,"RESULT_HTTP_TOO_LARGE");
 const reader=req.body.getReader();let size=0;const chunks=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX){await reader.cancel();throw Error("RESULT_HTTP_TOO_LARGE");}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let at=0;for(const v of chunks){bytes.set(v,at);at+=v.byteLength;}
 const body=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
 need(body&&typeof body==="object"&&!Array.isArray(body)&&Object.keys(body).length===2&&Object.hasOwn(body,"inputHash")&&Object.hasOwn(body,"input"),"RESULT_HTTP_BODY_INVALID");
 return body;
}
export function createActualResultWorker({validateDefinition,fetchImpl=globalThis.fetch,createAuth=createCloudflareFirebaseAuth,createWriter=createActualResultWriter,accountNativeResults=false,now=()=>Date.now()}={}){
 need([validateDefinition,fetchImpl,createAuth,createWriter,now].every(x=>typeof x==="function"),"RESULT_HTTP_DEPENDENCY_REQUIRED");
 let cachedAuth=null,cachedKey=null;
 return async(request,env={})=>{
  const origin=request.headers.get("origin");
  if(origin&&origin!==env.BREWMAP_ALLOWED_ORIGIN)return json(403,{status:"UNVERIFIED"});
  const cors=origin?{"access-control-allow-origin":origin,"access-control-allow-methods":"POST, OPTIONS","access-control-allow-headers":"Authorization, Content-Type","vary":"Origin"}:{};
  const url=new URL(request.url),match=/^\/v1\/brew-sessions\/([-A-Za-z0-9_]{1,150})\/results$/.exec(url.pathname);
  if(!match||url.search)return json(404,{status:"UNVERIFIED"},cors);
  if(request.method==="OPTIONS")return origin?new Response(null,{status:204,headers:cors}):json(403,{status:"UNVERIFIED"},cors);
  if(request.method!=="POST")return json(405,{status:"UNVERIFIED"},cors);
  if(env.FIREBASE_PROJECT_ID!==PROJECT||!flags.every(k=>env[k]==="true")||!env.FIRESTORE_SERVICE_ACCOUNT_EMAIL||!env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY||!env.FIREBASE_WEB_API_KEY||env.FIRESTORE_API_ROOT||env.FIRESTORE_DATABASE_ID&&env.FIRESTORE_DATABASE_ID!=="(default)")return json(503,{status:"UNVERIFIED",error:"RESULT_DISABLED"},cors);
  const token=/^Bearer ([A-Za-z0-9._-]{1,16384})$/.exec(request.headers.get("authorization")??"")?.[1];
  if(!token)return json(401,{status:"UNVERIFIED"},cors);
  let uid,auth;
  try{
   const key=[env.FIRESTORE_SERVICE_ACCOUNT_EMAIL,env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY].join("\0");
   if(!cachedAuth||cachedKey!==key){cachedAuth=createAuth({projectId:PROJECT,serviceAccountEmail:env.FIRESTORE_SERVICE_ACCOUNT_EMAIL,serviceAccountPrivateKey:env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY,fetchImpl,now});cachedKey=key;}
   auth=cachedAuth;const verified=await auth.verifyFirebaseIdToken(token);
   const reply=await fetchImpl("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key="+encodeURIComponent(env.FIREBASE_WEB_API_KEY),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({idToken:token}),redirect:"error"});
   need(reply.ok,"RESULT_AUTH_LOOKUP_FAILED");const data=await reply.json(),u=data?.users?.length===1?data.users[0]:null;
   need(u&&u.localId===verified.uid&&u.disabled!==true&&typeof u.validSince==="string"&&/^\d+$/.test(u.validSince)&&Number.isSafeInteger(Number(u.validSince))&&Number.isSafeInteger(verified.claims?.auth_time)&&verified.claims.auth_time>=Number(u.validSince),"RESULT_AUTH_UNVERIFIED");
   uid=verified.uid;
  }catch{return json(401,{status:"UNVERIFIED"},cors);}
  let body;try{body=await readBody(request);}catch(e){return json(e?.message==="RESULT_HTTP_TOO_LARGE"?413:400,{status:"UNVERIFIED",error:"INVALID_REQUEST"},cors);}
  try{
   const client=createFirestoreRestTransactionClient({projectId:PROJECT,apiRoot:ORIGIN+"/v1",getAccessToken:auth.getFirestoreAccessToken,maxAttempts:1,fetchImpl:async(url,init)=>{
    const u=new URL(url);need(u.origin===ORIGIN&&u.pathname.startsWith("/v1/projects/"+PROJECT+"/databases/"),"RESULT_TARGET_FORBIDDEN");return fetchImpl(url,{...init,redirect:"error"});
   }});
   const binding=createUserAccountActorBindingAdapter({...runtimeOwnerVerification(env),transactionClient:client,writeMode:"disabled",locators:{userAccountsByActorIdQuery:({actorId})=>({collectionId:"user_accounts",structuredQuery:{from:[{collectionId:"user_accounts"}],where:{fieldFilter:{field:{fieldPath:"actor_id"},op:"EQUAL",value:{stringValue:actorId}}}}})},mappers:{
    userAccountFromDocument:d=>({ownerUserId:d.fields?.owner_user_id?.stringValue,canonicalUserId:d.fields?.canonical_user_id?.stringValue,authUid:d.fields?.auth_uid?.stringValue,actorId:d.fields?.actor_id?.stringValue??null,lifecycleStatus:d.fields?.account_lifecycle_status?.stringValue}),
    actorMasterFromDocument:d=>({actorId:d.fields?.actor_id?.stringValue,actorType:d.fields?.actor_type?.stringValue,status:d.fields?.status?.stringValue}),mapActorBindingUpdate:()=>{throw Error("RESULT_IDENTITY_WRITE_FORBIDDEN");}
   }});
   const writer=createWriter({client,projectId:PROJECT,enabled:true,approval:{projectId:PROJECT,rootMappingReviewed:true,iamReviewed:true,rulesReviewed:true,recoveryReviewed:true},getAuthenticatedUid:async()=>uid,...(accountNativeResults?{resolveAccountRecordScopeInTransaction:binding.resolveAccountRecordScopeInTransaction}:{resolveOwnerActorInTransaction:args=>binding.resolveOwnerActorInTransaction({...args,requirePersonActor:true})}),validateDefinition,now});
   const result=await writer.save({sessionId:match[1],inputHash:body.inputHash,input:body.input});
   need(result?.status==="RESULT_COMMITTED"&&result.sessionId===match[1]&&result.inputHash===body.inputHash,"RESULT_RESPONSE_INVALID");
   return json(200,result,cors);
  }catch(e){return json(e?.message==="RESULT_EXISTING_CONFLICT"?409:503,{status:"UNVERIFIED",error:e?.message==="RESULT_EXISTING_CONFLICT"?"RESULT_EXISTING_CONFLICT":"RESULT_UNAVAILABLE"},cors);}
 };
}
