// Explicitly opt-in, owner-only connectivity probe. Never returns document fields,
// tokens, UID, or upstream error bodies. All operational API gates are unchanged.
import {createCloudflareFirebaseAuth} from "../../timer-authority/src/cloudflare-worker-auth.mjs";
const PROJECT="brewmap-next",ORIGIN="https://ohyaksa.github.io",ROOT="projects/"+PROJECT+"/databases/(default)";
const uidOK=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,128}$/.test(x);
const json=(code,body,cors={})=>new Response(JSON.stringify(body),{status:code,headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff",...cors}});
// Map only known upstream error categories; never forward a raw response, key or token.
async function lookupFailure(res){
 let error;
 try{error=(await res.json())?.error;}catch{return "ACCOUNT_LOOKUP_UNVERIFIED";}
 const details=Array.isArray(error?.details)?error.details:[];
 const reasons=details.map(d=>d?.reason);
 const message=typeof error?.message==="string"?error.message:"";
 if(reasons.includes("API_KEY_INVALID")||message==="API_KEY_INVALID")return "LOOKUP_KEY_INVALID";
 if(reasons.some(r=>["API_KEY_SERVICE_BLOCKED","API_KEY_HTTP_REFERRER_BLOCKED","API_KEY_IP_ADDRESS_BLOCKED","SERVICE_DISABLED"].includes(r)))return "LOOKUP_KEY_RESTRICTED";
 if(["INVALID_ID_TOKEN","TOKEN_EXPIRED","USER_NOT_FOUND","USER_DISABLED","PROJECT_NUMBER_MISMATCH"].includes(message))return "LOOKUP_TOKEN_REJECTED";
 if(res.status===429)return "LOOKUP_RATE_LIMITED";
 return "ACCOUNT_LOOKUP_UNVERIFIED";
}
export function createRuntimeDiagnostic({fetchImpl=globalThis.fetch,createAuth=createCloudflareFirebaseAuth}={}){
 return async(request,env={})=>{
  const url=new URL(request.url),origin=request.headers.get("origin");
  if(url.pathname!=="/v1/diagnostics/read-only"||url.search)return json(404,{status:"NOT_FOUND"});
  if(origin!==ORIGIN||env.BREWMAP_ALLOWED_ORIGIN!==ORIGIN)return json(403,{status:"DENIED"});
  const cors={"access-control-allow-origin":ORIGIN,"access-control-allow-methods":"GET, OPTIONS","access-control-allow-headers":"Authorization","vary":"Origin"};
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  if(request.method!=="GET")return json(405,{status:"DENIED"},cors);
  if(env.FIREBASE_PROJECT_ID!==PROJECT||!uidOK(env.BM_DIAGNOSTIC_OWNER_UID)||!env.FIRESTORE_SERVICE_ACCOUNT_EMAIL||!env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY||!env.FIREBASE_WEB_API_KEY)return json(503,{status:"NOT_CONFIGURED"},cors);
  const token=/^Bearer ([A-Za-z0-9._-]{1,16384})$/.exec(request.headers.get("authorization")??"")?.[1];
  if(!token)return json(401,{status:"DENIED"},cors);
  let auth,verified;
  try{
   auth=createAuth({projectId:PROJECT,serviceAccountEmail:env.FIRESTORE_SERVICE_ACCOUNT_EMAIL,serviceAccountPrivateKey:env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY.trim(),fetchImpl});
   verified=await auth.verifyFirebaseIdToken(token);
  }catch{return json(401,{status:"AUTH_UNVERIFIED"},cors);}
  if(verified.uid!==env.BM_DIAGNOSTIC_OWNER_UID)return json(403,{status:"DENIED"},cors);
  let data;
  try{
   const res=await fetchImpl("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key="+encodeURIComponent(env.FIREBASE_WEB_API_KEY.trim()),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({idToken:token}),redirect:"error"});
   if(!res.ok)return json(503,{status:await lookupFailure(res)},cors);
   data=await res.json();
  }catch{return json(503,{status:"ACCOUNT_LOOKUP_UNVERIFIED"},cors);}
  try{
   const u=data?.users?.length===1?data.users[0]:null;
   if(!u||u.localId!==verified.uid||u.disabled===true||typeof u.validSince!=="string"||!/^\d+$/.test(u.validSince)||!Number.isSafeInteger(Number(u.validSince))||!Number.isSafeInteger(verified.claims?.auth_time)||verified.claims.auth_time<Number(u.validSince))throw Error("AUTH");
  }catch{return json(401,{status:"ACCOUNT_STATE_UNVERIFIED"},cors);}
  let access;
  try{access=await auth.getFirestoreAccessToken();}catch{return json(503,{status:"SERVICE_AUTH_UNVERIFIED"},cors);}
  try{
   const name=ROOT+"/documents/identity_crosswalks/"+verified.uid;
   // batchGet is a read-only RPC despite HTTP POST. Mask only the document name.
   const res=await fetchImpl("https://firestore.googleapis.com/v1/"+ROOT+"/documents:batchGet",{method:"POST",headers:{"authorization":"Bearer "+access,"content-type":"application/json"},body:JSON.stringify({documents:[name],mask:{fieldPaths:["__name__"]}}),redirect:"error"});
   if(!res.ok)return json(503,{status:"FIRESTORE_READ_UNVERIFIED"},cors);
   const rows=await res.json();
   if(!Array.isArray(rows)||rows.length!==1)throw Error("RESPONSE");
   const row=rows[0];if(!Number.isFinite(Date.parse(row?.readTime)))throw Error("READ_TIME");
   const found=row.found?.name===name&&row.missing===undefined,missing=row.missing===name&&row.found===undefined;
   if(!found&&!missing)throw Error("RESPONSE");
   return json(200,{status:"READ_VERIFIED",identityRecord:found?"PRESENT":"MISSING"},cors);
  }catch{return json(503,{status:"FIRESTORE_READ_UNVERIFIED"},cors);}
 };
}
