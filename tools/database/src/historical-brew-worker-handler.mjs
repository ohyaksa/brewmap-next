import {runtimeOwnerVerification} from "./runtime-owner-verification.mjs";
// Cloudflare Workers entry boundary for private historical records.
// No production deployment or credential provisioning is performed here.
import {createCloudflareFirebaseAuth} from "../../timer-authority/src/cloudflare-worker-auth.mjs";
import {createFirestoreRestTransactionClient} from "./firestore-rest-transaction-client.mjs";
import {createHistoricalFirestoreRestCore} from "./historical-brew-firestore-rest-core.mjs";
const PROJECT="brewmap-next",FIRESTORE="https://firestore.googleapis.com";
const MAX_BODY=512*1024,MAX_BATCH=30;
const json=(status,data,headers={})=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer",...headers}});
function fail(code){throw Error(code);}
async function limitedBody(request){
 const len=request.headers.get("content-length");if(len!==null&&(!/^\d+$/.test(len)||Number(len)>MAX_BODY))fail("BODY_TOO_LARGE");
 if(!request.body)fail("BODY_INVALID");
 const reader=request.body.getReader();let total=0;const chunks=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX_BODY){await reader.cancel();fail("BODY_TOO_LARGE");}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(total);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.byteLength;}
 let body;try{body=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));}catch{fail("BODY_INVALID");}
 if(!body||typeof body!=="object"||!Array.isArray(body.entries)||body.entries.length>MAX_BATCH)fail("BODY_INVALID");
 return body;
}
export function createHistoricalWorkerHandler({validateDefinition,createAuth=createCloudflareFirebaseAuth,createClient=createFirestoreRestTransactionClient,createCore=createHistoricalFirestoreRestCore,fetchImpl=globalThis.fetch,now=()=>Date.now(),accountNative=false}={}){
 if(typeof validateDefinition!=="function")fail("VALIDATOR_REQUIRED");
 let cachedAuth=null,cachedKey=null;
 return async (request,env={})=>{
  const origin=request.headers.get("origin");
  // Only deployment-configured application origin; no wildcard or client URL override.
  const allowed=env.BREWMAP_ALLOWED_ORIGIN;
  if(origin&&(!allowed||origin!==allowed))return json(403,{status:"UNAVAILABLE",error:"ORIGIN_NOT_ALLOWED"});
  const cors=origin?{"access-control-allow-origin":allowed,"access-control-allow-methods":"GET, POST, OPTIONS","access-control-allow-headers":"Authorization, Content-Type","vary":"Origin"}:{};
  const path=new URL(request.url).pathname;
  const method=path==="/v1/history"?"GET":path==="/v1/history/preview"||path==="/v1/history/import"?"POST":null;
  if(!method)return json(404,{status:"UNAVAILABLE"},cors);
  if(request.method==="OPTIONS")return origin?new Response(null,{status:204,headers:cors}):json(403,{status:"UNAVAILABLE"},cors);
  if(request.method!==method)return json(405,{status:"UNAVAILABLE"},cors);
  if(env.BM_HISTORY_ENABLED!=="true"||env.FIREBASE_PROJECT_ID!==PROJECT||env.BM_HISTORY_SERVER_REVIEWED!=="true"||!env.FIRESTORE_SERVICE_ACCOUNT_EMAIL||!env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY||!env.FIREBASE_WEB_API_KEY)return json(503,{status:"UNAVAILABLE",error:"HISTORY_DISABLED"},cors);
  const canCreate=env.BM_HISTORY_CREATE_ENABLED==="true"&&env.BM_HISTORY_IMPORT_RECOVERY_REVIEWED==="true";
  if(path.endsWith("/import")&&!canCreate)return json(503,{status:"UNAVAILABLE",error:"IMPORT_DISABLED"},cors);
  const authHeader=request.headers.get("authorization")??"";
  const m=/^Bearer ([A-Za-z0-9._-]{1,16384})$/.exec(authHeader);
  if(!m)return json(401,{status:"UNAVAILABLE",error:"UNAUTHENTICATED"},cors);
  const token=m[1];
  try{
   const key=[env.FIRESTORE_SERVICE_ACCOUNT_EMAIL,env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY].join("\0");
   if(!cachedAuth||cachedKey!==key){cachedAuth=createAuth({projectId:PROJECT,serviceAccountEmail:env.FIRESTORE_SERVICE_ACCOUNT_EMAIL,serviceAccountPrivateKey:env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY,fetchImpl,now});cachedKey=key;}
   // Signature and project validation, followed by live Auth lookup using the
   // user token; reject missing validity proof rather than trusting JWT alone.
   let verified;
   try{
    verified=await cachedAuth.verifyFirebaseIdToken(token);
    const reply=await fetchImpl("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key="+encodeURIComponent(env.FIREBASE_WEB_API_KEY),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({idToken:token}),redirect:"error"});
    if(!reply.ok)fail("AUTH_LOOKUP_FAILED");
    const data=await reply.json(),user=data?.users?.length===1?data.users[0]:null;
    const validSince=user?.validSince;
    if(!user||user.localId!==verified.uid||user.disabled===true||typeof validSince!=="string"||!/^\d+$/.test(validSince)||!Number.isSafeInteger(Number(validSince))||!Number.isSafeInteger(verified.claims?.auth_time)||verified.claims.auth_time<Number(validSince))fail("AUTH_STATE_UNVERIFIED");
   }catch{return json(401,{status:"UNAVAILABLE",error:"UNAUTHENTICATED"},cors);}
   const client=createClient({projectId:PROJECT,databaseId:"(default)",apiRoot:FIRESTORE+"/v1",getAccessToken:cachedAuth.getFirestoreAccessToken,maxAttempts:1,fetchImpl:async(url,init)=>{
    const u=new URL(url);if(u.origin!==FIRESTORE||!u.pathname.startsWith("/v1/projects/"+PROJECT+"/databases/"))fail("TARGET_INVALID");
    if(!canCreate&&u.pathname.endsWith(":commit"))fail("IMPORT_DISABLED");
    return fetchImpl(url,{...init,redirect:"error"});
   }});
   const core=createCore({...runtimeOwnerVerification(env),projectId:PROJECT,client,verifyIdToken:async supplied=>{if(supplied!==token)fail("AUTH_MISMATCH");return {uid:verified.uid};},validateDefinition,now:()=>new Date(now()),allowCreate:canCreate,accountNative});
   if(path==="/v1/history"){const records=await core.listRecords({idToken:token});return json(200,{status:"VERIFIED",records},cors);}
   let pkg;try{pkg=await limitedBody(request);}catch(error){return json(error.message==="BODY_TOO_LARGE"?413:400,{status:"UNAVAILABLE",error:"INVALID_PACKAGE"},cors);}
   const result=path.endsWith("/preview")?await core.previewPackage({idToken:token,pkg}):await core.importPackage({idToken:token,pkg});
   return json(200,{status:"VERIFIED",result},cors);
  }catch{return json(503,{status:"UNAVAILABLE",error:"HISTORY_UNAVAILABLE"},cors);}
 };
}
