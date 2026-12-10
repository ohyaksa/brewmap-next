import {runtimeOwnerVerification} from "../../database/src/runtime-owner-verification.mjs";
// Production candidate: dedicated read-only Motion endpoint, disabled by default.
import {createCloudflareFirebaseAuth} from "./cloudflare-worker-auth.mjs";
import {createFirestoreRestTransactionClient} from "../../database/src/firestore-rest-transaction-client.mjs";
import {createUserAccountActorBindingAdapter} from "../../database/src/user-account-actor-binding.mjs";
import {createCommittedMotionPairReader,createCommittedGateReader} from "./committed-motion-pair-reader.mjs";
const PROJECT="brewmap-next",ORIGIN="https://firestore.googleapis.com";
const json=(status,data,cors={})=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer",...cors}});
const fail=c=>{throw Error(c);};
export function createCommittedMotionReadWorker({validateDefinition,fetchImpl=globalThis.fetch,createAuth=createCloudflareFirebaseAuth,createClient=createFirestoreRestTransactionClient,accountNativeMotion=false,now=()=>Date.now()}={}){
 if(typeof validateDefinition!=="function")fail("MOTION_VALIDATOR_REQUIRED");
 let auth=null,key=null;
 return async (request,env={})=>{
  const origin=request.headers.get("origin");
  if(origin&&origin!==env.BREWMAP_ALLOWED_ORIGIN)return json(403,{status:"UNVERIFIED"});
  const cors=origin?{"access-control-allow-origin":origin,"access-control-allow-methods":"GET, OPTIONS","access-control-allow-headers":"Authorization","vary":"Origin"}:{};
  const url=new URL(request.url),match=/^\/v1\/brew-sessions\/([^/]+)\/(motion|gate)$/.exec(url.pathname);
  if(!match||url.search)return json(404,{status:"UNVERIFIED"},cors);
  if(request.method==="OPTIONS")return origin?new Response(null,{status:204,headers:cors}):json(403,{status:"UNVERIFIED"},cors);
  if(request.method!=="GET")return json(405,{status:"UNVERIFIED"},cors);
  const gate=match[2]==="gate";
  if(gate&&!(env.BM_GATE_READ_ENABLED==="true"&&env.BM_GATE_READ_REVIEWED==="true"))return json(503,{status:"UNVERIFIED",error:"GATE_READ_DISABLED"},cors);
  if(env.BM_MOTION_READ_ENABLED!=="true"||env.BM_MOTION_ROOT_MAPPING_REVIEWED!=="true"||env.BM_MOTION_SERVER_REVIEWED!=="true"||env.FIREBASE_PROJECT_ID!==PROJECT||!env.FIRESTORE_SERVICE_ACCOUNT_EMAIL||!env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY||!env.FIREBASE_WEB_API_KEY)return json(503,{status:"UNVERIFIED",error:"MOTION_READ_DISABLED"},cors);
  const token=/^Bearer ([A-Za-z0-9._-]{1,16384})$/.exec(request.headers.get("authorization")??"")?.[1];
  if(!token)return json(401,{status:"UNVERIFIED"},cors);
  let verified;
  try{
   const next=[env.FIRESTORE_SERVICE_ACCOUNT_EMAIL,env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY].join("\0");
   if(!auth||key!==next){auth=createAuth({projectId:PROJECT,serviceAccountEmail:env.FIRESTORE_SERVICE_ACCOUNT_EMAIL,serviceAccountPrivateKey:env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY,fetchImpl,now});key=next;}
   verified=await auth.verifyFirebaseIdToken(token);
   const response=await fetchImpl("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key="+encodeURIComponent(env.FIREBASE_WEB_API_KEY),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({idToken:token}),redirect:"error"});
   if(!response.ok)fail("AUTH_LOOKUP_FAILED");
   const data=await response.json(),u=data?.users?.length===1?data.users[0]:null;
   if(!u||u.localId!==verified.uid||u.disabled===true||typeof u.validSince!=="string"||!/^\d+$/.test(u.validSince)||!Number.isSafeInteger(Number(u.validSince))||!Number.isSafeInteger(verified.claims?.auth_time)||verified.claims.auth_time<Number(u.validSince))fail("AUTH_STATE_UNVERIFIED");
  }catch{return json(401,{status:"UNVERIFIED"},cors);}
  try{
   const client=createClient({projectId:PROJECT,getAccessToken:auth.getFirestoreAccessToken,apiRoot:ORIGIN+"/v1",maxAttempts:1,fetchImpl:async(url,init)=>{
    const u=new URL(url);if(u.origin!==ORIGIN||!u.pathname.startsWith("/v1/projects/"+PROJECT+"/databases/")||u.pathname.endsWith(":commit"))fail("MOTION_READ_TARGET_FORBIDDEN");
    return fetchImpl(url,{...init,redirect:"error"});
   }});
   const binding=createUserAccountActorBindingAdapter({...runtimeOwnerVerification(env),transactionClient:client,writeMode:"disabled",locators:{userAccountsByActorIdQuery:({actorId})=>({collectionId:"user_accounts",structuredQuery:{from:[{collectionId:"user_accounts"}],where:{fieldFilter:{field:{fieldPath:"actor_id"},op:"EQUAL",value:{stringValue:actorId}}}}})},mappers:{
    userAccountFromDocument:d=>({ownerUserId:d.fields?.owner_user_id?.stringValue,canonicalUserId:d.fields?.canonical_user_id?.stringValue,authUid:d.fields?.auth_uid?.stringValue,actorId:d.fields?.actor_id?.stringValue??null,lifecycleStatus:d.fields?.account_lifecycle_status?.stringValue}),
    actorMasterFromDocument:d=>({actorId:d.fields?.actor_id?.stringValue,actorType:d.fields?.actor_type?.stringValue,status:d.fields?.status?.stringValue}),mapActorBindingUpdate:()=>fail("MOTION_READ_ONLY")
   }});
   const read=(gate?createCommittedGateReader:createCommittedMotionPairReader)({client,projectId:PROJECT,...(accountNativeMotion?{resolveAccountRecordScopeInTransaction:binding.resolveAccountRecordScopeInTransaction}:{resolveOwnerActorInTransaction:binding.resolveOwnerActorInTransaction}),validateDefinition});
   const result=await read({verifiedUid:verified.uid,sessionId:decodeURIComponent(match[1])});
   return json(200,{status:"VERIFIED",...result},cors);
  }catch{return json(503,{status:"UNVERIFIED",error:gate?"GATE_READ_UNAVAILABLE":"MOTION_READ_UNAVAILABLE"},cors);}
 };
}
