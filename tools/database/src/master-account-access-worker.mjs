// Account-only access check for the existing designated MASTER Google account.
// No new registration, no Actor lookup, no identity writes or privilege changes.
import {createCloudflareFirebaseAuth} from "../../timer-authority/src/cloudflare-worker-auth.mjs";
import {createFirestoreRestTransactionClient} from "./firestore-rest-transaction-client.mjs";
import {createExistingMasterAccountVerifier} from "./user-account-actor-binding.mjs";
import {createAccountCenteredGooglePrincipalVerifier} from "./account-centered-google-principal.mjs";
import {parseAccountActorIntent,createAccountActorFirestoreGuard} from "./account-actor-worker.mjs";
import {masterManagementAuthorized} from "./master-management-authorization.mjs";
const PROJECT="brewmap-next",ORIGIN="https://ohyaksa.github.io";
const json=(status,data,cors={})=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff",...cors}});
async function verifiedAccount({client,env,auth,token,fetchImpl=globalThis.fetch,now=()=>Date.now()}){
 const intent=parseAccountActorIntent(env);
 const verifyGoogle=createAccountCenteredGooglePrincipalVerifier({idToken:token,verifyFirebaseIdToken:auth.verifyFirebaseIdToken,webApiKey:env.FIREBASE_WEB_API_KEY,fetchImpl});
 let principal=null;
 const getVerifiedGooglePrincipal=async()=>{principal=await verifyGoogle();return principal;};
 const verifier=createExistingMasterAccountVerifier({mode:"production_read",projectId:PROJECT,enabled:true,approval:{readReviewed:true,contractReviewed:true},operatorIntent:intent,transactionClient:client,getVerifiedGooglePrincipal,now:()=>new Date(now())});
 const proof=await verifier.verify();if(proof.status!=="ACCOUNT_VERIFIED"||!principal||principal.uid!==intent.uid||principal.email!==intent.email)throw Error("MASTER_ACCOUNT_UNVERIFIED");
 return {proof,principal};
}
export async function verifyExistingMasterAccount(config){return (await verifiedAccount(config)).proof;}
// Server-only composition. No route exposure or write authorization: a future
// reviewed management adapter must call this again at its mutation boundary.
export async function verifyMasterManagementPrincipal(config,{sensitive=false}={}){
 const {env,now=()=>Date.now()}=config;
 if(env?.FIREBASE_PROJECT_ID!==PROJECT||env.BM_MASTER_ROLE_REVIEWED!=="true")throw Error("MASTER_MANAGEMENT_ROLE_UNVERIFIED");
 const {principal}=await verifiedAccount(config);
 const p=Object.freeze({...principal,masterRoleVerified:true,identityMappingVerified:true});
 if(!masterManagementAuthorized(p,env.BM_MASTER_AUTH_UID,{sensitive,nowMs:now()}))throw Error("MASTER_MANAGEMENT_REAUTH_REQUIRED");
 return p;
}
// Expose only an allowlisted stage to the already verified designated account.
function diagnosticStage(error){
 const code=error?.message;
 if(code==="SERVER_ACTOR_RECEIPT_UNVERIFIED")return "REGISTRATION_RECEIPT";
 if(code==="SERVER_ACTOR_IDENTITY_CONFLICT"||code==="SERVER_ACTOR_QUERY_SCOPE")return "IDENTITY_UNIQUENESS";
 if(code==="SERVER_ACTOR_GOOGLE_PRINCIPAL_UNVERIFIED"||code==="GOOGLE_ACCOUNT_LOOKUP_FAILED"||code==="GOOGLE_LIVE_ACCOUNT_INVALID"||code==="GOOGLE_PRINCIPAL_INVALID")return "GOOGLE_RECHECK";
 if(typeof code==="string"&&(/^(IDENTITY_CROSSWALK_|USER_ACCOUNT_)/.test(code)||code==="SERVER_ACTOR_ACCOUNT_SCOPE"||code==="SERVER_ACTOR_DOCUMENT_SCOPE"))return "ACCOUNT_MAPPING";
 if(error?.name==="FirestoreRestError"||["FIRESTORE_ACCESS_DENIED","FIRESTORE_FREE_QUOTA_EXCEEDED","FIRESTORE_TRANSACTION_ABORTED","FIRESTORE_REST_FAILURE"].includes(error?.code))return "FIRESTORE_TRANSACTION";
 return "VERIFICATION_INTERNAL";
}
export function createMasterAccountAccessWorker({fetchImpl=globalThis.fetch,createAuth=createCloudflareFirebaseAuth,createClient=createFirestoreRestTransactionClient,now=()=>Date.now()}={}){
 return async(request,env={})=>{
  const url=new URL(request.url);
  if(!["/v1/account/access","/v1/account/actor"].includes(url.pathname)||url.search)return json(404,{status:"NOT_FOUND"});
  if(request.headers.get("origin")!==ORIGIN||env.BREWMAP_ALLOWED_ORIGIN!==ORIGIN)return json(403,{status:"DENIED"});
  const cors={"access-control-allow-origin":ORIGIN,"access-control-allow-methods":"GET, OPTIONS","access-control-allow-headers":"Authorization","vary":"Origin"};
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  if(request.method!=="GET"||request.body!==null)return json(405,{status:"DENIED"},cors);
  if(env.FIREBASE_PROJECT_ID!==PROJECT||env.BM_ACCOUNT_ACTOR_READ_ENABLED!=="true"||env.BM_ACCOUNT_ACTOR_READ_IAM_REVIEWED!=="true"||env.BM_ACCOUNT_ACTOR_CONTRACT_REVIEWED!=="true"||!env.FIRESTORE_SERVICE_ACCOUNT_EMAIL||!env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY||!env.FIREBASE_WEB_API_KEY)return json(503,{status:"DISABLED"},cors);
  const token=/^Bearer ([A-Za-z0-9._-]{1,16384})$/.exec(request.headers.get("authorization")??"")?.[1];if(!token)return json(401,{status:"DENIED"},cors);
  let auth,intent;try{intent=parseAccountActorIntent(env);}catch{return json(503,{status:"NOT_CONFIGURED"},cors);}
  try{
   auth=createAuth({projectId:PROJECT,serviceAccountEmail:env.FIRESTORE_SERVICE_ACCOUNT_EMAIL,serviceAccountPrivateKey:env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY.trim(),fetchImpl,now});
   const principal=await createAccountCenteredGooglePrincipalVerifier({idToken:token,verifyFirebaseIdToken:auth.verifyFirebaseIdToken,webApiKey:env.FIREBASE_WEB_API_KEY,fetchImpl})();
   if(principal.uid!==intent.uid||principal.email!==intent.email)return json(403,{status:"DENIED"},cors);
  }catch{return json(401,{status:"DENIED"},cors);}
  try{
   const client=createClient({projectId:PROJECT,maxAttempts:1,getAccessToken:auth.getFirestoreAccessToken,fetchImpl:createAccountActorFirestoreGuard({intent,fetchImpl,readOnly:true})});
   return json(200,await verifyExistingMasterAccount({client,env,auth,token,fetchImpl,now}),cors);
  }catch(error){return json(409,{status:"ACCOUNT_UNVERIFIED",stage:diagnosticStage(error)},cors);}
 };
}
