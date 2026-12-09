// First Master connection only. No member enrollment, no legacy import.
import {createCloudflareFirebaseAuth} from "../../timer-authority/src/cloudflare-worker-auth.mjs";
import {createFirestoreRestTransactionClient} from "./firestore-rest-transaction-client.mjs";
import {createAccountCenteredActorConnection,assertFirebaseAuthUidDocumentId,assertCanonicalOwnerUserId,assertProvisioningRequestId} from "./user-account-actor-binding.mjs";
import {createAccountCenteredGooglePrincipalVerifier} from "./account-centered-google-principal.mjs";
const PROJECT="brewmap-next",ORIGIN="https://ohyaksa.github.io",ROOT="projects/"+PROJECT+"/databases/(default)/documents/";
const FLAGS=["BM_ACCOUNT_ACTOR_ENABLED","BM_ACCOUNT_ACTOR_CONTRACT_REVIEWED","BM_ACCOUNT_ACTOR_IAM_REVIEWED","BM_ACCOUNT_ACTOR_RECOVERY_REVIEWED"];
const json=(status,body,cors={})=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff",...cors}});
const exact=(value,keys)=>value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).sort().join(",")===[...keys].sort().join(",");
export function parseAccountActorIntent(env){
 const x=JSON.parse(env.BM_ACCOUNT_ACTOR_OPERATOR_INTENT);
 if(!exact(x,["uid","ownerUserId","canonicalUserId","requestId","email"])||x.uid!==env.BM_MASTER_AUTH_UID||
    !/^[a-z0-9]{4,24}$/.test(x.canonicalUserId??"")||typeof x.email!=="string"||x.email!==x.email.toLowerCase()||!x.email.endsWith("@gmail.com"))throw Error("INTENT");
 assertFirebaseAuthUidDocumentId(x.uid);assertCanonicalOwnerUserId(x.ownerUserId);assertProvisioningRequestId(x.requestId);
 return Object.freeze(x);
}
async function emptyBody(request){
 if(request.body===null)return true;
 if(request.headers.get("content-length")!==null&&request.headers.get("content-length")!=="0")return false;
 let reader;
 try{reader=request.body.getReader();for(let i=0;i<4;i++){const {done,value}=await reader.read();if(done)return true;if(value?.byteLength!==0)return false;}return false;}
 catch{return false;}finally{if(reader){void reader.cancel().catch(()=>{});reader.releaseLock();}}
}
// Defense in depth: IAM is not document-scoped. Permit exact transaction RPCs
// and ONLY the two expected writes for the fixed, previously registered owner.
export function createAccountActorFirestoreGuard({intent,fetchImpl=globalThis.fetch,readOnly=false}){
 const owner=intent.ownerUserId,actorId="actor_"+owner,accountName=ROOT+"user_accounts/"+owner,actorName=ROOT+"actors/"+actorId;
 return async(url,init)=>{
  const u=new URL(url),base="/v1/"+ROOT.slice(0,-1);
  if(u.origin!=="https://firestore.googleapis.com"||u.search||u.hash||init?.method!=="POST"||!u.pathname.startsWith(base+":"))throw Error("FIRESTORE_SCOPE");
  const rpc=u.pathname.slice(base.length+1);
  if(!["beginTransaction","batchGet","runQuery","rollback","commit"].includes(rpc))throw Error("FIRESTORE_SCOPE");
  if(rpc==="commit"){
   if(readOnly)throw Error("READ_ONLY_COMMIT_FORBIDDEN");
   const b=JSON.parse(init.body),w=b.writes;
   if(!exact(b,["transaction","writes"])||typeof b.transaction!=="string"||!b.transaction||!Array.isArray(w)||w.length!==2)throw Error("COMMIT_SCOPE");
   const [a,l]=w,fields=a.update?.fields,fieldKeys=["actor_id","actor_type","display_name","status","created_at"];
   if(!exact(a,["update","updateMask","currentDocument"])||!exact(a.update,["name","fields"])||a.update.name!==actorName||
      !exact(a.currentDocument,["exists"])||a.currentDocument.exists!==false||!exact(fields,fieldKeys)||
      !exact(a.updateMask,["fieldPaths"])||a.updateMask.fieldPaths?.slice().sort().join(",")!==fieldKeys.slice().sort().join(",")||
      fields.actor_id?.stringValue!==actorId||fields.actor_type?.stringValue!=="person"||fields.status?.stringValue!=="active"||
      fields.display_name?.stringValue!==intent.canonicalUserId||!Number.isFinite(Date.parse(fields.created_at?.timestampValue))||
      !exact(l,["update","updateMask","currentDocument"])||!exact(l.update,["name","fields"])||l.update.name!==accountName||
      !exact(l.update.fields,["actor_id"])||l.update.fields.actor_id?.stringValue!==actorId||
      !exact(l.updateMask,["fieldPaths"])||l.updateMask.fieldPaths?.join(",")!=="actor_id"||
      !exact(l.currentDocument,["updateTime"])||!Number.isFinite(Date.parse(l.currentDocument.updateTime)))throw Error("COMMIT_SCOPE");
  }
  return fetchImpl(url,{...init,redirect:"error"});
 };
}
export function createAccountActorWorker({fetchImpl=globalThis.fetch,createAuth=createCloudflareFirebaseAuth,createClient=createFirestoreRestTransactionClient,createConnection=createAccountCenteredActorConnection,now=()=>Date.now()}={}){
 return async(request,env={})=>{
  const url=new URL(request.url);
  if(url.pathname!=="/v1/account/actor"||url.search)return json(404,{status:"NOT_FOUND"});
  if(request.headers.get("origin")!==ORIGIN||env.BREWMAP_ALLOWED_ORIGIN!==ORIGIN)return json(403,{status:"DENIED"});
  const cors={"access-control-allow-origin":ORIGIN,"access-control-allow-methods":"GET, POST, OPTIONS","access-control-allow-headers":"Authorization","vary":"Origin"};
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  const readOnly=request.method==="GET";
  if(!readOnly&&request.method!=="POST")return json(405,{status:"DENIED"},cors);
  const writeEnabled=FLAGS.every(k=>env[k]==="true")&&!!env.BM_ACCOUNT_ACTOR_SERVICE_ACCOUNT_EMAIL&&!!env.BM_ACCOUNT_ACTOR_SERVICE_ACCOUNT_PRIVATE_KEY;
  const readEnabled=env.BM_ACCOUNT_ACTOR_READ_ENABLED==="true"&&env.BM_ACCOUNT_ACTOR_READ_IAM_REVIEWED==="true"&&env.BM_ACCOUNT_ACTOR_CONTRACT_REVIEWED==="true";
  const serviceAccountEmail=readOnly?env.FIRESTORE_SERVICE_ACCOUNT_EMAIL:env.BM_ACCOUNT_ACTOR_SERVICE_ACCOUNT_EMAIL;
  const serviceAccountPrivateKey=readOnly?env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY:env.BM_ACCOUNT_ACTOR_SERVICE_ACCOUNT_PRIVATE_KEY;
  if(env.FIREBASE_PROJECT_ID!==PROJECT||!(readOnly?readEnabled:writeEnabled)||
    !serviceAccountEmail||!serviceAccountPrivateKey||!env.FIREBASE_WEB_API_KEY)return json(503,{status:"DISABLED"},cors);
  let intent;try{intent=parseAccountActorIntent(env);}catch{return json(503,{status:"NOT_CONFIGURED"},cors);}
  if(!await emptyBody(request))return json(400,{status:"BODY_NOT_ALLOWED"},cors);
  const token=/^Bearer ([A-Za-z0-9._-]{1,16384})$/.exec(request.headers.get("authorization")??"")?.[1];
  if(!token)return json(401,{status:"DENIED"},cors);
  let auth,verify;
  try{
   auth=createAuth({projectId:PROJECT,serviceAccountEmail,serviceAccountPrivateKey:serviceAccountPrivateKey.trim(),fetchImpl,now});
   verify=createAccountCenteredGooglePrincipalVerifier({idToken:token,verifyFirebaseIdToken:auth.verifyFirebaseIdToken,webApiKey:env.FIREBASE_WEB_API_KEY,fetchImpl});
   const principal=await verify();
   if(principal.uid!==intent.uid||principal.email!==intent.email)return json(403,{status:"DENIED"},cors);
  }catch{return json(401,{status:"DENIED"},cors);}
  try{
   const client=createClient({projectId:PROJECT,getAccessToken:auth.getFirestoreAccessToken,fetchImpl:createAccountActorFirestoreGuard({intent,fetchImpl,readOnly})});
   const connection=createConnection({mode:readOnly?"production_read":"production",projectId:PROJECT,enabled:true,readOnly,approval:readOnly?{readReviewed:true,contractReviewed:true}:{operationApproved:true,contractReviewed:true,iamReviewed:true,recoveryReviewed:true},operatorIntent:intent,transactionClient:client,getVerifiedGooglePrincipal:verify,now:()=>new Date(now())});
   const result=await connection.connect();
   if(readOnly&&result.status==="ACTOR_LINK_REQUIRED"&&result.replayed===false)return json(200,{status:"ACTOR_LINK_REQUIRED",canConnect:writeEnabled},cors);
   if(result.status!=="LINK_VERIFIED"||typeof result.replayed!=="boolean")throw Error("RESULT");
   return json(200,{status:"LINK_VERIFIED",replayed:result.replayed},cors);
  }catch(error){
   return json(409,{status:error?.message==="SERVER_ACTOR_GOOGLE_PRINCIPAL_UNVERIFIED"?"GOOGLE_REAUTH_REQUIRED":"LINK_UNVERIFIED_RETRY_SAME_ACCOUNT"},cors);
  }
 };
}
