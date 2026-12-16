// Unmounted read-only census adapter rehearsal. No export or initialization.
// Existing Firebase credentials/owner binding only; deployment proof comes
// from an independent server inspector, not HTTP parameters or client flags.
import {createCloudflareFirebaseAuth} from "../../timer-authority/src/cloudflare-worker-auth.mjs";
import {createFirestoreRestTransactionClient} from "./firestore-rest-transaction-client.mjs";
import {createUserAccountActorBindingAdapter} from "./user-account-actor-binding.mjs";
import {runtimeOwnerVerification} from "./runtime-owner-verification.mjs";
import {createReadOnlyPurchaseCensus} from "./purchase-cutover-readonly-core.mjs";
const PROJECT="brewmap-next",ORIGIN="https://ohyaksa.github.io",PATH="/v1/diagnostics/purchase-preflight";
const root="/v1/projects/"+PROJECT+"/databases/(default)/documents";
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const need=(x,c="CENSUS_UNVERIFIED")=>{if(!x)throw Error(c);};
const deny=()=>{throw Error("CENSUS_WRITE_FORBIDDEN");};
const json=(status,body,cors={})=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff",...cors}});
const collections=new Set(["identity_crosswalks","user_accounts","purchase_records","vendors","vendor_products","bean_masters","coffee_lots","roast_batches","vendor_product_profile_versions","audit_events","isolated_correction_heads","isolated_correction_cutovers"]);
const docName=x=>{const prefix=root.slice(4)+"/";if(typeof x!=="string"||!x.startsWith(prefix))return false;const a=x.slice(prefix.length).split("/");return a.length===2&&collections.has(a[0])&&id(a[1]);};
const exact=(o,keys)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export function createCensusReadTransport(fetchImpl,{operator=false}={}){
 need(typeof fetchImpl==="function");
 let calls=0,transaction=null,ended=false;
 return async(url,init)=>{
  const u=new URL(url);
  const rollback=u.pathname===root+":rollback";
  need(!ended&&calls<(operator?(rollback?41:40):1000)&&u.origin==="https://firestore.googleapis.com"&&!u.search&&!u.hash&&init?.method==="POST","CENSUS_READ_TRANSPORT_DENIED");
  const operation=u.pathname.slice(root.length+1);
  need(u.pathname===root+":"+operation&&["beginTransaction","batchGet","runQuery","rollback"].includes(operation),"CENSUS_READ_TRANSPORT_DENIED");
  const b=JSON.parse(init.body);
  let body=init.body;
  if(operation==="beginTransaction"){
   need(transaction===null&&exact(b,["options"])&&exact(b.options,["readWrite"])&&exact(b.options.readWrite,[]),"CENSUS_READ_TRANSPORT_DENIED");
   body=JSON.stringify({options:{readOnly:{}}});
  }else{
   need(typeof transaction==="string"&&b.transaction===transaction,"CENSUS_TRANSACTION_MISMATCH");
   if(operation==="batchGet")need(exact(b,["documents","transaction"])&&Array.isArray(b.documents)&&b.documents.length===1&&docName(b.documents[0])&&(!operator||!b.documents[0].match(/\/documents\/(audit_events|isolated_correction_heads|isolated_correction_cutovers)\//)),"CENSUS_READ_TRANSPORT_DENIED");
   if(operation==="runQuery"){
    const q=b.structuredQuery,from=q?.from;
    need(exact(b,["structuredQuery","transaction"])&&Array.isArray(from)&&from.length===1&&exact(from[0],["collectionId"])&&collections.has(from[0].collectionId)&&(!operator||!["audit_events","isolated_correction_heads","isolated_correction_cutovers"].includes(from[0].collectionId))&&q.where&&Object.keys(q).every(k=>["from","where","limit"].includes(k))&&(q.limit===undefined||Number.isSafeInteger(q.limit)&&q.limit>=1&&q.limit<=501),"CENSUS_READ_TRANSPORT_DENIED");
    const filters=q.where.compositeFilter?.filters??[q.where];
    need(Array.isArray(filters)&&filters.length>=1&&filters.length<=2&&filters.every(x=>x.fieldFilter?.op==="EQUAL"&&id(x.fieldFilter?.value?.stringValue)&&["actor_id","owner_user_id","purchaser_actor_id","ownerUserId","entity_id","action"].includes(x.fieldFilter?.field?.fieldPath)),"CENSUS_READ_TRANSPORT_DENIED");
    if(q.where.compositeFilter)need(q.where.compositeFilter.op==="AND","CENSUS_READ_TRANSPORT_DENIED");
    // The only unbounded caller is the existing uniqueness check. Two
    // matches already disprove uniqueness, so never scan the account table.
    if(q.limit===undefined){need(from[0].collectionId==="user_accounts"&&filters.length===1&&filters[0].fieldFilter.field.fieldPath==="actor_id","CENSUS_READ_TRANSPORT_DENIED");body=JSON.stringify({...b,structuredQuery:{...q,limit:2}});}

   }
   if(operation==="rollback"){need(exact(b,["transaction"]),"CENSUS_READ_TRANSPORT_DENIED");ended=true;}
  }
  calls++;
  const response=await fetchImpl(url,{...init,body,redirect:"error"});
  if(operation==="beginTransaction"&&response.ok){const x=await response.clone().json();need(typeof x.transaction==="string"&&x.transaction.length>0,"CENSUS_TRANSACTION_MISMATCH");transaction=x.transaction;}
  return response;
 };
}
export function createPurchaseCutoverReadOnlyWorker({mode,enabled=false,readVerifiedDeployment,validateDefinition,fetchImpl=globalThis.fetch,createAuth=createCloudflareFirebaseAuth,createClient=createFirestoreRestTransactionClient,createBinding=createUserAccountActorBindingAdapter}={}){
 const operator=mode==="operator_data_census";
 need((operator||mode==="isolated_readonly_census_test"||mode==="operational_readonly_candidate")&&(operator||typeof readVerifiedDeployment==="function")&&[validateDefinition,fetchImpl,createAuth,createClient,createBinding].every(x=>typeof x==="function"),"CENSUS_ISOLATION_REQUIRED");
 return async(request,env={})=>{
  const u=new URL(request.url);
  if(u.pathname!==PATH||u.search)return json(404,{status:"NOT_FOUND"});
  if(request.headers.get("origin")!==ORIGIN||env.BREWMAP_ALLOWED_ORIGIN!==ORIGIN)return json(403,{status:"DENIED"});
  const cors={"access-control-allow-origin":ORIGIN,"access-control-allow-methods":"GET, OPTIONS","access-control-allow-headers":"Authorization","vary":"Origin"};
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  if(request.method!=="GET")return json(405,{status:"DENIED"},cors);
  if(enabled!==true||operator&&(env.BM_PURCHASE_PREFLIGHT_READ_ENABLED!=="true"||!["BM_LIBRARY_ENABLED","BM_LIBRARY_ROOT_MAPPING_REVIEWED","BM_LIBRARY_IAM_REVIEWED","BM_LIBRARY_RECOVERY_REVIEWED"].every(k=>env[k]==="true"))||env.FIREBASE_PROJECT_ID!==PROJECT||!id(env.BM_DIAGNOSTIC_OWNER_UID)||!env.FIRESTORE_SERVICE_ACCOUNT_EMAIL||!env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY||!env.FIREBASE_WEB_API_KEY)return json(503,{status:"DISABLED"},cors);
  const token=/^Bearer ([A-Za-z0-9._-]{1,16384})$/.exec(request.headers.get("authorization")??"")?.[1];
  if(!token)return json(401,{status:"DENIED"},cors);
  // Reserve a finite overall outbound budget, including auth and OAuth.
  let outbound=0;
  const network=operator?((url,init)=>{const rollback=new URL(url).pathname===root+":rollback";need(outbound<(rollback?45:44),"CENSUS_FREE_LIMIT");outbound++;return fetchImpl(url,{...init,redirect:"error"});}):fetchImpl;
  let auth,uid;
  try{
   auth=createAuth({projectId:PROJECT,serviceAccountEmail:env.FIRESTORE_SERVICE_ACCOUNT_EMAIL,serviceAccountPrivateKey:env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY,fetchImpl:network});
   const verified=await auth.verifyFirebaseIdToken(token);uid=verified.uid;
   if(uid!==env.BM_DIAGNOSTIC_OWNER_UID)return json(403,{status:"DENIED"},cors);
   const res=await network("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key="+encodeURIComponent(env.FIREBASE_WEB_API_KEY),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({idToken:token}),redirect:"error"});
   need(res.ok);const data=await res.json(),a=data?.users?.length===1?data.users[0]:null;
   need(a&&a.localId===uid&&a.disabled!==true&&typeof a.validSince==="string"&&/^\d+$/.test(a.validSince)&&Number.isSafeInteger(Number(a.validSince))&&Number.isSafeInteger(verified.claims?.auth_time)&&verified.claims.auth_time>=Number(a.validSince));
  }catch{return json(401,{status:"AUTH_UNVERIFIED"},cors);}
  try{
   const client=createClient({projectId:PROJECT,maxAttempts:1,getAccessToken:auth.getFirestoreAccessToken,fetchImpl:createCensusReadTransport(network,{operator})});
   const str=(d,k)=>d.fields?.[k]?.stringValue;
   const binding=createBinding({...runtimeOwnerVerification(env),transactionClient:client,writeMode:"disabled",
    locators:{userAccountsByActorIdQuery:({actorId})=>({collectionId:"user_accounts",structuredQuery:{from:[{collectionId:"user_accounts"}],where:{fieldFilter:{field:{fieldPath:"actor_id"},op:"EQUAL",value:{stringValue:actorId}}}}})},
    mappers:{userAccountFromDocument:d=>({ownerUserId:str(d,"owner_user_id"),canonicalUserId:str(d,"canonical_user_id"),authUid:str(d,"auth_uid"),actorId:str(d,"actor_id")??null,lifecycleStatus:str(d,"account_lifecycle_status")}),actorMasterFromDocument:d=>({actorId:str(d,"actor_id"),actorType:str(d,"actor_type"),status:str(d,"status")}),mapActorBindingUpdate:deny}});
   const candidate=createReadOnlyPurchaseCensus({client,uid,resolveAccountRecordScope:args=>binding.resolveAccountRecordScopeInTransaction(args),readVerifiedDeployment,validateDefinition});
   if(operator)return json(200,await candidate.inspectExistingPurchases(),cors);
   const r=await candidate.preflight();
   return json(200,{status:r.status,purchaseCount:r.purchaseCount,eligibleCount:r.eligibleCount,excludedCount:r.excludedCount,historicalAbsence:"NOT_ESTABLISHED",writeCount:0,scope:"PURCHASE_ONLY",initializationEligible:false},cors);
  }catch{return json(503,{status:"CENSUS_UNVERIFIED"},cors);}
 };
}
