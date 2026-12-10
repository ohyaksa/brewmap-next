// Separate server-side master role, not diagnostic UID or browser state.
import {createCloudflareFirebaseAuth} from "../../timer-authority/src/cloudflare-worker-auth.mjs";
import {createFirestoreRestTransactionClient} from "./firestore-rest-transaction-client.mjs";
import {verifyExistingMasterAccount} from "./master-account-access-worker.mjs";

import {historicalContentHash,historicalRecordId} from "./historical-brew-import-rc2.mjs";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {createHash} from "node:crypto";
const PROJECT="brewmap-next",ROOT="projects/"+PROJECT+"/databases/(default)/documents/",ORIGIN="https://ohyaksa.github.io";
const flags=["BM_MASTER_READ_ENABLED","BM_MASTER_ROLE_REVIEWED","BM_MASTER_PRIVACY_REVIEWED","BM_MASTER_READ_IAM_REVIEWED"];
const need=(v)=>{if(!v)throw Error("MASTER_RECORD_INVALID");};
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const storedMemberId=x=>{need(typeof x==="string"&&/^usr[12]_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(x));return x;};
const date=x=>typeof x==="string"&&x.length<=40&&Number.isFinite(Date.parse(x));
const json=(status,body,cors={})=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer",...cors}});
function decode(v){
 need(v&&typeof v==="object"&&Object.keys(v).length===1);
 if(typeof v.stringValue==="string")return v.stringValue;
 if(typeof v.timestampValue==="string"&&date(v.timestampValue))return v.timestampValue;
 if(typeof v.booleanValue==="boolean")return v.booleanValue;
 if(Object.hasOwn(v,"nullValue")&&(v.nullValue===null||v.nullValue==="NULL_VALUE"))return null;
 if(typeof v.integerValue==="string"&&/^-?\d+$/.test(v.integerValue)&&Number.isSafeInteger(Number(v.integerValue)))return Number(v.integerValue);
 if(typeof v.doubleValue==="number"&&Number.isFinite(v.doubleValue))return v.doubleValue;
 if(v.arrayValue&&Array.isArray(v.arrayValue.values??[]))return (v.arrayValue.values??[]).map(decode);
 if(v.mapValue)return fields(v.mapValue.fields??{});
 throw Error("MASTER_VALUE_INVALID");
}
function fields(f){need(f&&typeof f==="object"&&!Array.isArray(f));return Object.fromEntries(Object.entries(f).map(([k,v])=>[k,decode(v)]));}
function document(d,col,key,definition,validate){need(id(key)&&d?.name===ROOT+col+"/"+key);const v=fields(d.fields);need(validate(definition,v));return v;}
const configs={actual:{collection:"extraction_measurements",dateField:"created_at"},historical:{collection:"historical_brew_records",dateField:"recorded_date"}};
const scoreKeys=["acidity","sweetness","bitterness","body","balance","overall_rating"];
const number=v=>typeof v==="number"&&Number.isFinite(v)?v:null;
// Preserve units and source status; never substitute predicted values for measurements.
const metric=v=>({value:number(v?.value),unit:typeof v?.unit==="string"?v.unit:null,status:typeof (v?.status??v?.value_origin)==="string"?v.status??v.value_origin:null});
const text=v=>typeof v==="string"?v.slice(0,200):null;
const hash=v=>createHash("sha256").update(canonicalJson(v),"utf8").digest("hex");
function parseCursor(cursor,col){
 if(!cursor)return null;
 need(cursor.length<=600&&/^[A-Za-z0-9_-]+$/.test(cursor));
 const v=JSON.parse(Buffer.from(cursor,"base64url").toString("utf8"));
 need(Array.isArray(v)&&v.length===2&&date(v[0])&&id(v[1]));
 return {values:[{stringValue:v[0]},{referenceValue:ROOT+col+"/"+v[1]}],before:false};
}
export async function listMasterBrewRecords({client,kind,cursor,validateDefinition}){
 need(Object.hasOwn(configs,kind));const {collection,dateField}=configs[kind],startAt=parseCursor(cursor,collection);
 const result=await client.runTransaction(async tx=>{
  const docs=await tx.runQuery({collectionId:collection,structuredQuery:{from:[{collectionId:collection}],orderBy:[{field:{fieldPath:dateField},direction:"DESCENDING"},{field:{fieldPath:"__name__"},direction:"DESCENDING"}],limit:11,...(startAt?{startAt}:{})}});
  need(Array.isArray(docs)&&docs.length<=11);
  const rows=[];let last=null;
  for(const d of docs.slice(0,10)){
   const key=d.name?.split("/").at(-1);need(id(key)&&d.name===ROOT+collection+"/"+key);
   if(kind==="historical"){
    const r=document(d,collection,key,"HistoricalBrewRecord",validateDefinition),c=r.content;
    const owner=Object.hasOwn(r,"owner_user_id")?storedMemberId(r.owner_user_id):r.owner_actor_id;
    need(r.historical_brew_id===key&&id(owner)&&!(Object.hasOwn(r,"owner_user_id")&&Object.hasOwn(r,"owner_actor_id"))&&r.access_scope==="private"&&r.execution_eligible===false&&r.recorded_date===c.recorded_date&&date(r.recorded_date)&&r.record_content_sha256===historicalContentHash(c)&&key===historicalRecordId(owner,r.source_document_sha256,c.source_record_key));
    rows.push({recordId:key,userRef:owner,kind,date:r.recorded_date,bean:text(c.bean_label_raw),device:text(c.device_label_raw),dose:metric(c.dose),water:metric(c.water),bypass:metric(c.bypass_water),cup:metric(c.measurements.initial_beverage_g),tds:metric(c.measurements.tds),ey:metric(c.measurements.ey),scores:Object.fromEntries(scoreKeys.map(k=>[k,number(c.sensory[k]?.value)]))});
    last=[r.recorded_date,key];
   }else{
    const m=document(d,collection,key,"ExtractionMeasurement",validateDefinition);
    need(m.measurement_id===key&&id(m.brew_session_id)&&date(m.created_at));
    const s=document(await tx.getDocument({documentPath:"brew_sessions/"+m.brew_session_id}),"brew_sessions",m.brew_session_id,"BrewSession",validateDefinition);
    const native=Object.hasOwn(s,"owner_user_id"),owner=native?storedMemberId(s.owner_user_id):s.owner_actor_id;
    need(s.brew_session_id===m.brew_session_id&&id(owner)&&!(native&&Object.hasOwn(s,"owner_actor_id"))&&s.session_status==="committed"&&key==="BM-MEAS-"+hash({owner,sessionId:m.brew_session_id}));
    const accountResult=Object.hasOwn(m,"owner_user_id");
    need(!Object.hasOwn(m,"owner_actor_id")&&(!native||accountResult&&m.owner_user_id===owner));
    if(accountResult&&!native){
     const member=storedMemberId(m.owner_user_id),path="user_accounts/"+member,doc=await tx.getDocument({documentPath:path});
     need(doc?.name===ROOT+path&&doc.fields?.owner_user_id?.stringValue===member&&doc.fields?.actor_id?.stringValue===owner);
     const matches=await tx.runQuery({collectionId:"user_accounts",structuredQuery:{from:[{collectionId:"user_accounts"}],where:{fieldFilter:{field:{fieldPath:"actor_id"},op:"EQUAL",value:{stringValue:owner}}},limit:2}});
     need(matches.length===1&&matches[0].name===doc.name&&matches[0].fields?.owner_user_id?.stringValue===member);
    }
    const evaluationId=m.measurement_protocol?.evaluation_id;
    let evaluation=null;
    if(evaluationId!==null&&evaluationId!==undefined){
     need(evaluationId==="BM-EVAL-"+hash({owner,sessionId:m.brew_session_id}));
     evaluation=document(await tx.getDocument({documentPath:"tasting_evaluations/"+evaluationId}),"tasting_evaluations",evaluationId,"TastingEvaluation",validateDefinition);
     need(evaluation.evaluation_id===evaluationId&&evaluation.brew_session_id===m.brew_session_id&&(accountResult?evaluation.owner_user_id===m.owner_user_id&&!Object.hasOwn(evaluation,"evaluator_id"):evaluation.evaluator_id===owner&&!Object.hasOwn(evaluation,"owner_user_id")));
    }
    const a=m.measurements;
    rows.push({recordId:key,userRef:accountResult?m.owner_user_id:owner,kind,date:m.created_at,bean:text(s.bean_id??(s.brew_type==="blend"?"블렌딩":null)),device:text(s.device_id),dose:metric(a.dose),water:metric(a.water_total),bypass:metric(a.bypass_water),cup:metric(a.beverage_mass),tds:metric(a.tds),ey:metric(a.ey),scores:Object.fromEntries(scoreKeys.map(k=>[k,number(evaluation?.fields?.[k]?.value)]))});
    last=[m.created_at,key];
   }
  }
  return {records:rows,nextCursor:docs.length>10&&last?Buffer.from(JSON.stringify(last)).toString("base64url"):null};
 });
 return result.result;
}
export function createMasterBrewRecordsWorker({validateDefinition,fetchImpl=globalThis.fetch,createAuth=createCloudflareFirebaseAuth,createClient=createFirestoreRestTransactionClient,listRecords=listMasterBrewRecords,now=()=>Date.now()}={}){
 return async(request,env={})=>{
  const url=new URL(request.url),access=url.pathname==="/v1/master/access";
  if(!access&&url.pathname!=="/v1/master/brew-records")return json(404,{status:"DENIED"});
  if(request.headers.get("origin")!==ORIGIN||env.BREWMAP_ALLOWED_ORIGIN!==ORIGIN)return json(403,{status:"DENIED"});
  const cors={"access-control-allow-origin":ORIGIN,"access-control-allow-methods":"GET, OPTIONS","access-control-allow-headers":"Authorization","vary":"Origin"};
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  if(request.method!=="GET"||request.body!==null)return json(405,{status:"DENIED"},cors);
  if(env.FIREBASE_PROJECT_ID!==PROJECT||!flags.every(k=>env[k]==="true")||!id(env.BM_MASTER_AUTH_UID)||!env.BM_MASTER_READ_SERVICE_ACCOUNT_EMAIL||!env.BM_MASTER_READ_SERVICE_ACCOUNT_PRIVATE_KEY||!env.FIREBASE_WEB_API_KEY)return json(503,{status:"DISABLED"},cors);
  const token=/^Bearer ([A-Za-z0-9._-]{1,16384})$/.exec(request.headers.get("authorization")??"")?.[1];
  if(!token)return json(401,{status:"DENIED"},cors);
  let auth;
  try{
   auth=createAuth({projectId:PROJECT,serviceAccountEmail:env.BM_MASTER_READ_SERVICE_ACCOUNT_EMAIL,serviceAccountPrivateKey:env.BM_MASTER_READ_SERVICE_ACCOUNT_PRIVATE_KEY.trim(),fetchImpl,now});
   const verified=await auth.verifyFirebaseIdToken(token);
   if(verified.uid!==env.BM_MASTER_AUTH_UID)return json(403,{status:"DENIED"},cors);
   const reply=await fetchImpl("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key="+encodeURIComponent(env.FIREBASE_WEB_API_KEY.trim()),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({idToken:token}),redirect:"error"});
   need(reply.ok);const data=await reply.json(),u=data?.users?.length===1?data.users[0]:null;
   need(u&&u.localId===verified.uid&&u.disabled!==true&&typeof u.validSince==="string"&&/^\d+$/.test(u.validSince)&&Number.isSafeInteger(Number(u.validSince))&&Number.isSafeInteger(verified.claims?.auth_time)&&verified.claims.auth_time>=Number(u.validSince));
  }catch{return json(401,{status:"DENIED"},cors);}
  // Reject malformed queries before any Firestore identity or record read.
  const kind=url.searchParams.get("kind"),cursor=url.searchParams.get("cursor");
  if(access){
   if(url.search)return json(400,{status:"INVALID_REQUEST"},cors);
  }else{
   if(!Object.hasOwn(configs,kind??"")||[...url.searchParams.keys()].some(k=>!["kind","cursor"].includes(k))||url.searchParams.getAll("kind").length!==1||url.searchParams.getAll("cursor").length>1)return json(400,{status:"INVALID_REQUEST"},cors);
   try{parseCursor(cursor,configs[kind].collection);}catch{return json(400,{status:"INVALID_REQUEST"},cors);}
  }
  // Same dedicated read-only credential verifies existing MASTER registration.
  // No dependence on the Actor connection route or Actor flags.
  try{
   const client=createClient({projectId:PROJECT,maxAttempts:1,getAccessToken:auth.getFirestoreAccessToken,fetchImpl:(url,init)=>{
    const u=new URL(url);
    // Separate read-only credential plus explicit RPC restriction.
    need(u.origin==="https://firestore.googleapis.com"&&u.pathname.startsWith("/v1/"+ROOT.slice(0,-1))&&/:(beginTransaction|batchGet|runQuery|rollback)$/.test(u.pathname));
    return fetchImpl(url,{...init,redirect:"error"});
   }});
   try{await verifyExistingMasterAccount({client,env,auth,token,fetchImpl,now});}catch{return json(403,{status:"DENIED"},cors);}
   if(access)return json(200,{status:"MASTER_VERIFIED"},cors);
   const data=await listRecords({client,kind,cursor,validateDefinition});
   console.info("MASTER_BREW_READ",{kind,count:data.records.length}); // no UID/token or record contents
   return json(200,{status:"MASTER_VERIFIED",...data},cors);
  }catch{return json(503,{status:"UNAVAILABLE"},cors);}
 };
}
