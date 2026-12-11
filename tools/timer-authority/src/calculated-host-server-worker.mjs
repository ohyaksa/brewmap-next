import {runtimeOwnerVerification} from "../../database/src/runtime-owner-verification.mjs";
// Production candidate, disabled until deployment evidence is reviewed.
// Reuses the existing HTTP contract, Host authority, Gate and Timer persistence.
import {createCloudflareTimerWorkerHandler} from "./cloudflare-worker-handler.mjs";
import {createCloudflareFirebaseAuth} from "./cloudflare-worker-auth.mjs";
import {createTimerAuthorityService} from "./timer-authority-service.mjs";
import {createFirestoreRestHostSessionPersistence} from "./firestore-rest-host-session-persistence.mjs";
import {createFirestoreRestTransactionClient} from "../../database/src/firestore-rest-transaction-client.mjs";
import {createUserAccountActorBindingAdapter} from "../../database/src/user-account-actor-binding.mjs";
import {createServerCalculatedHostResolver} from "../../database/src/calculated-host-session-resolver.mjs";
const PROJECT="brewmap-next",ORIGIN="https://firestore.googleapis.com";
const defs=Object.freeze({brew_sessions:"BrewSession",brewiq_calculation_requests:"BrewIQCalculationRequest",brewiq_calculation_input_snapshots:"BrewIQCalculationInputSnapshot",brewiq_calculation_runs:"BrewIQCalculationRun",recommendation_snapshots:"RecommendationSnapshot",prediction_snapshots:"PredictionSnapshot"});
const flags=["BM_HOST_ENABLED","BM_HOST_ROOT_MAPPING_REVIEWED","BM_HOST_IAM_REVIEWED","BM_HOST_RULES_REVIEWED","BM_HOST_RECOVERY_REVIEWED","BM_HOST_CANCEL_GATE_INTEGRATION_VERIFIED"];
function fail(code){const e=new Error(code);e.code=code;throw e;}
const json=(status,error,cors={})=>new Response(JSON.stringify({status:"UNVERIFIED",error}),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer",...cors}});
export function createCalculatedHostServerWorker({validateDefinition,fetchImpl=globalThis.fetch,createAuth=createCloudflareFirebaseAuth,accountNativeSessions=false,now=()=>Date.now(),cryptoImpl=globalThis.crypto}={}){
 if(typeof validateDefinition!=="function"||typeof fetchImpl!=="function"||typeof createAuth!=="function"||typeof now!=="function"||!cryptoImpl?.randomUUID)fail("HOST_SERVER_DEPENDENCY_REQUIRED");
 const validateItem=(c,r)=>Object.hasOwn(defs,c)&&validateDefinition(defs[c],r)===true;
 let cachedAuth=null,cachedKey=null;
 return async (request,env={})=>{
  const origin=request.headers.get("origin");
  if(origin&&origin!==env.BREWMAP_ALLOWED_ORIGIN)return json(403,"ORIGIN_NOT_ALLOWED");
  const cors=origin?{"access-control-allow-origin":origin,"access-control-allow-methods":"GET, POST, OPTIONS","access-control-allow-headers":"Authorization, Content-Type","vary":"Origin"}:{};
  const url=new URL(request.url);
  if(url.search||!(url.pathname==="/v1/brew-sessions"||/^\/v1\/brew-sessions\/[^/]+\/(timer|cancel)$/.test(url.pathname)))return json(404,"NOT_FOUND",cors);
  if(env.FIREBASE_PROJECT_ID!==PROJECT||!flags.every(k=>env[k]==="true")||!env.FIRESTORE_SERVICE_ACCOUNT_EMAIL||!env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY||!env.FIREBASE_WEB_API_KEY||env.FIRESTORE_API_ROOT||env.FIRESTORE_DATABASE_ID&&env.FIRESTORE_DATABASE_ID!=="(default)")return json(503,"HOST_SERVER_DISABLED",cors);
  let identityOptions;try{identityOptions=runtimeOwnerVerification(env);}catch{return json(503,"HOST_IDENTITY_UNVERIFIED",cors);}
  const resolver=createServerCalculatedHostResolver({projectId:PROJECT,enabled:true,accountNativeSessions,approval:{projectId:PROJECT,rootMappingReviewed:true,iamReviewed:true,rulesReviewed:true,recoveryReviewed:true,hostGateReviewed:true},validateItem,now});
  // Identity resolver uses only the transaction supplied by Host/Timer.
  const binding=createUserAccountActorBindingAdapter({...identityOptions,transactionClient:{runTransaction(){fail("HOST_SERVER_SEPARATE_TRANSACTION_FORBIDDEN");}},writeMode:"disabled",locators:{userAccountsByActorIdQuery:({actorId})=>({collectionId:"user_accounts",structuredQuery:{from:[{collectionId:"user_accounts"}],where:{fieldFilter:{field:{fieldPath:"actor_id"},op:"EQUAL",value:{stringValue:actorId}}}}})},mappers:{
   userAccountFromDocument:d=>({ownerUserId:d.fields?.owner_user_id?.stringValue,canonicalUserId:d.fields?.canonical_user_id?.stringValue,authUid:d.fields?.auth_uid?.stringValue,actorId:d.fields?.actor_id?.stringValue??null,lifecycleStatus:d.fields?.account_lifecycle_status?.stringValue}),
   actorMasterFromDocument:d=>({actorId:d.fields?.actor_id?.stringValue,actorType:d.fields?.actor_type?.stringValue,status:d.fields?.status?.stringValue}),mapActorBindingUpdate:()=>fail("HOST_SERVER_IDENTITY_WRITE_FORBIDDEN")
  }});
  const handler=createCloudflareTimerWorkerHandler({
   createAuthorityService:createTimerAuthorityService,
   ...(accountNativeSessions?{resolveAccountRecordScopeInTransaction:binding.resolveAccountRecordScopeInTransaction}:{resolveOwnerActorInTransaction:args=>binding.resolveOwnerActorInTransaction({...args,requirePersonActor:true})}),
   mapBrewSessionDraft:()=>fail("HOST_CREATE_SESSION_DRAFT_INVALID"),
   validateBrewSessionRecord:r=>({valid:validateItem("brew_sessions",r)}),
   getDeviceMasterDocumentPath:({deviceId})=>"brewing_devices/"+deviceId,
   createHostPersistence:args=>createFirestoreRestHostSessionPersistence({...args,resolveCalculatedSessionRecord:resolver}),
   createAuth:config=>{
    const key=[config.serviceAccountEmail,config.serviceAccountPrivateKey].join("\0");
    if(!cachedAuth||cachedKey!==key){cachedAuth=createAuth(config);cachedKey=key;}
    const auth=cachedAuth;
    return {getFirestoreAccessToken:auth.getFirestoreAccessToken,async verifyFirebaseIdToken(token){
     try{
      const verified=await auth.verifyFirebaseIdToken(token);
      const reply=await fetchImpl("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key="+encodeURIComponent(env.FIREBASE_WEB_API_KEY),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({idToken:token}),redirect:"error"});
      if(!reply.ok)fail("FIREBASE_ID_TOKEN_REVOKED");
      const data=await reply.json(),u=data?.users?.length===1?data.users[0]:null;
      if(!u||u.localId!==verified.uid||u.disabled===true||typeof u.validSince!=="string"||!/^\d+$/.test(u.validSince)||!Number.isSafeInteger(Number(u.validSince))||!Number.isSafeInteger(verified.claims?.auth_time)||verified.claims.auth_time<Number(u.validSince))fail("FIREBASE_ID_TOKEN_REVOKED");
      return verified;
     }catch{fail("FIREBASE_ID_TOKEN_REVOKED");}
    }};
   },
   createFirestoreClient:args=>createFirestoreRestTransactionClient({...args,projectId:PROJECT,databaseId:"(default)",apiRoot:ORIGIN+"/v1",maxAttempts:1,fetchImpl:async(url,init)=>{
    const u=new URL(url);if(u.origin!==ORIGIN||!u.pathname.startsWith("/v1/projects/"+PROJECT+"/databases/"))fail("HOST_SERVER_TARGET_INVALID");return fetchImpl(url,{...init,redirect:"error"});
   }}),
   fetchImpl,now,cryptoImpl
  });
  // Reconstruct only approved environment keys. Client cannot change target.
  return handler(request,{FIREBASE_PROJECT_ID:PROJECT,FIRESTORE_DATABASE_ID:"(default)",FIRESTORE_SERVICE_ACCOUNT_EMAIL:env.FIRESTORE_SERVICE_ACCOUNT_EMAIL,FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY:env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY,BREWMAP_ALLOWED_ORIGIN:env.BREWMAP_ALLOWED_ORIGIN,BM_HOST_CANCEL_GATE_INTEGRATION_VERIFIED:"true"});
 };
}
