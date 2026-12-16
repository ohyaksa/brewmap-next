// Worker-compatible, unmounted integration candidate. The caller MUST inject
// transport; the bundle-only entry injects a rejecting transport. No live
// credentials, deployment or activation are part of this module.
import {createCloudflareFirebaseAuth} from "../../timer-authority/src/cloudflare-worker-auth.mjs";
import {createFirestoreRestTransactionClient} from "./firestore-rest-transaction-client.mjs";
import {createUserAccountActorBindingAdapter} from "./user-account-actor-binding.mjs";
import {runtimeOwnerVerification} from "./runtime-owner-verification.mjs";
import {createIsolatedBPurchaseCorrectionRuntime} from "./purchase-correction-b-runtime-candidate.mjs";
import {createIsolatedBeanEditor,createIsolatedBeanEditEndpoint} from "./bean-edit-candidate.mjs";
const project="brewmap-next",root="projects/"+project+"/databases/(default)/documents/",origin="https://ohyaksa.github.io";
const need=v=>{if(!v)throw Error("INTEGRITY_RUNTIME_SCOPE");};
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const id=v=>typeof v==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(v);
const flags=["BM_LIBRARY_INTEGRITY_ROOT_REVIEWED","BM_LIBRARY_INTEGRITY_IAM_REVIEWED","BM_LIBRARY_INTEGRITY_RECOVERY_REVIEWED"];
const paths=Object.freeze({
 "/v1/library-integrity/correction/read":"read",
 "/v1/library-integrity/correction/read-mixed":"read",
 "/v1/library-integrity/correction/list-native":"read",
 "/v1/library-integrity/correction/purchase-options":"read",
 "/v1/library-integrity/correction/create-purchase":"create",
 "/v1/library-integrity/correction/create-selected":"selected",
 "/v1/library-integrity/correction/write":"correct",
 "/v1/library-integrity/bean-edit/read":"beanRead",
 "/v1/library-integrity/bean-edit/write":"beanWrite"
});
const cors={"access-control-allow-origin":origin,"access-control-allow-methods":"POST, OPTIONS","access-control-allow-headers":"Authorization, Content-Type","vary":"Origin"};
const json=(status,error,headers=cors)=>new Response(JSON.stringify({error}),{status,headers:{...headers,"content-type":"application/json","cache-control":"no-store"}});
const writeKind=k=>["create","selected","correct","beanWrite"].includes(k);
// A replacement purchase route must not bypass the independently reviewed
// existing direct/selected purchase write capabilities.
const existingPurchaseWriteFlag=Object.freeze({create:"BM_LIBRARY_PURCHASE_WRITE_ENABLED",selected:"BM_LIBRARY_SELECTED_PURCHASE_WRITE_ENABLED"});
const correctionActive=e=>e.BM_LIBRARY_INTEGRITY_CORRECTION_READ_ENABLED==="true";
// Candidate router: no raw pre-correction reads or legacy direct writer when
// the new coherent view is selected. Existing production entry is unchanged.
export function integrityLegacyRouteBlocked(request,env={}){
 // Once a correction is committed, disabling writes/reads must NOT restore
 // raw projections. This separate cutover latch is kept true through rollback.
 if(!correctionActive(env)&&env.BM_LIBRARY_INTEGRITY_EFFECTIVE_VIEW_REQUIRED!=="true")return false;
 const u=new URL(request.url),p=u.pathname;
 return p==="/v1/library"&&u.searchParams.getAll("kind").some(k=>["purchases","inventoryPurchases","inventoryUsage"].includes(k))||
   ["/v1/library/purchases","/v1/library/selected-purchases"].includes(p);
}
export function createRuntimeLibraryIntegrityRouterCandidate({integrity,ordinaryLibrary}){
 need(typeof integrity==="function"&&typeof ordinaryLibrary==="function");
 return(request,env={})=>{
  const p=new URL(request.url).pathname;
  if(p.startsWith("/v1/library-integrity/"))return integrity(request,env);
  if(integrityLegacyRouteBlocked(request,env))return json(503,"COHERENT_VIEW_REQUIRED",request.headers.get("origin")===origin?cors:{});
  return ordinaryLibrary(request,env);
 };
}
export function assertIntegrityRuntimeCommit(kind,text){
 const body=JSON.parse(text);
 need(writeKind(kind)&&exact(body,["transaction","writes"])&&typeof body.transaction==="string"&&body.transaction.length>0&&Array.isArray(body.writes));
 const allowed=kind==="create"?{vendors:"vendor_id",vendor_products:"vendor_product_id",purchase_records:"purchase_record_id",isolated_correction_heads:"id"}:
  kind==="selected"?{purchase_records:"purchase_record_id",roast_batches:"roast_batch_id"}:kind==="correct"?{audit_events:"audit_event_id",isolated_correction_heads:"id"}:{bean_masters:"bean_id",sources:"source_id",source_evidence:"evidence_id"};
 need(kind==="beanWrite"?[1,3].includes(body.writes.length):kind==="selected"?[1,2].includes(body.writes.length):body.writes.length===Object.keys(allowed).length);
 const seen=new Set(),maskKeys=new Set(["canonical_name","origin","variety","process","species","source_evidence_refs","updated_at","verification_status"]);
 for(const w of body.writes){
  need(w?.update&&exact(w.update,["name","fields"])&&typeof w.update.name==="string"&&w.update.name.startsWith(root)&&w.update.fields&&typeof w.update.fields==="object");
  const parts=w.update.name.slice(root.length).split("/"),[c,k]=parts;
  need(parts.length===2&&Object.hasOwn(allowed,c)&&id(k)&&!seen.has(c));seen.add(c);
  if(kind==="beanWrite"&&c==="bean_masters"){
   const keys=Object.keys(w.update.fields);
   need(exact(w,["update","updateMask","currentDocument"])&&exact(w.updateMask,["fieldPaths"])&&Array.isArray(w.updateMask.fieldPaths)&&keys.length>0&&keys.every(x=>maskKeys.has(x))&&w.updateMask.fieldPaths.length===keys.length&&new Set(w.updateMask.fieldPaths).size===keys.length&&w.updateMask.fieldPaths.every(x=>keys.includes(x)));
  }else{need(exact(w,["update","currentDocument"])&&w.update.fields[allowed[c]]?.stringValue===k);}
  if(kind==="correct"&&c==="isolated_correction_heads"||kind==="beanWrite"&&c==="bean_masters")
   need(exact(w.currentDocument,["updateTime"])&&typeof w.currentDocument.updateTime==="string"&&Number.isFinite(Date.parse(w.currentDocument.updateTime)));
  else need(exact(w.currentDocument,["exists"])&&w.currentDocument.exists===false);
 }
 if(kind==="selected")need(seen.has("purchase_records"));
 if(kind==="beanWrite")need(seen.has("bean_masters")&&(seen.size===1||seen.has("sources")&&seen.has("source_evidence")));
}
function bindingFor(client,env){
 return createUserAccountActorBindingAdapter({...runtimeOwnerVerification(env),transactionClient:client,writeMode:"disabled",
  locators:{userAccountsByActorIdQuery:({actorId})=>({collectionId:"user_accounts",structuredQuery:{from:[{collectionId:"user_accounts"}],where:{fieldFilter:{field:{fieldPath:"actor_id"},op:"EQUAL",value:{stringValue:actorId}}}}})},
  mappers:{
   userAccountFromDocument:d=>({ownerUserId:d.fields?.owner_user_id?.stringValue,canonicalUserId:d.fields?.canonical_user_id?.stringValue,authUid:d.fields?.auth_uid?.stringValue,actorId:d.fields?.actor_id?.stringValue??null,lifecycleStatus:d.fields?.account_lifecycle_status?.stringValue}),
   actorMasterFromDocument:d=>({actorId:d.fields?.actor_id?.stringValue,actorType:d.fields?.actor_type?.stringValue,status:d.fields?.status?.stringValue}),
   mapActorBindingUpdate:()=>{throw Error("INTEGRITY_IDENTITY_WRITE_FORBIDDEN");}
  }});
}
export function createRuntimeLibraryIntegrityCandidate({mode,validateDefinition,fetchImpl,createAuth=createCloudflareFirebaseAuth,createClient=createFirestoreRestTransactionClient,createBinding=bindingFor,now=()=>Date.now()}){
 need(mode==="isolated_runtime_integrity_test"&&[validateDefinition,fetchImpl,createAuth,createClient,createBinding,now].every(v=>typeof v==="function"));
 return async(request,env={})=>{
  if(request.headers.get("origin")!==origin||env.BREWMAP_ALLOWED_ORIGIN!==origin)return json(403,"ORIGIN_UNVERIFIED",{});
  const url=new URL(request.url),kind=paths[url.pathname];
  if(!Object.hasOwn(paths,url.pathname)||url.search||url.hash)return json(404,"NOT_FOUND");
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  if(request.method!=="POST")return json(405,"METHOD_NOT_ALLOWED");
  const bean=kind==="beanRead"||kind==="beanWrite";
  if(Object.hasOwn(existingPurchaseWriteFlag,kind)&&env[existingPurchaseWriteFlag[kind]]!=="true")return json(503,"INTEGRITY_DISABLED");
  if(env.FIREBASE_PROJECT_ID!==project||env.FIRESTORE_API_ROOT||env.FIRESTORE_DATABASE_ID&&env.FIRESTORE_DATABASE_ID!=="(default)"||
    !flags.every(k=>env[k]==="true")||!env.FIRESTORE_SERVICE_ACCOUNT_EMAIL||!env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY||!env.FIREBASE_WEB_API_KEY||
    !(bean?env.BM_LIBRARY_INTEGRITY_BEAN_READ_ENABLED==="true":correctionActive(env)&&env.BM_LIBRARY_INTEGRITY_CUTOVER_REVIEWED==="true")||
    writeKind(kind)&&!(bean?env.BM_LIBRARY_INTEGRITY_BEAN_WRITE_ENABLED==="true":env.BM_LIBRARY_INTEGRITY_CORRECTION_WRITE_ENABLED==="true"&&env.BM_LIBRARY_INTEGRITY_EFFECTIVE_VIEW_REQUIRED==="true"))return json(503,"INTEGRITY_DISABLED");
  const token=/^Bearer ([A-Za-z0-9._-]{1,8192})$/.exec(request.headers.get("authorization")??"")?.[1];
  if(!token)return json(401,"AUTH_REQUIRED");
  let auth,uid;
  try{
   auth=createAuth({projectId:project,serviceAccountEmail:env.FIRESTORE_SERVICE_ACCOUNT_EMAIL,serviceAccountPrivateKey:env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY,fetchImpl,now});
   const verified=await auth.verifyFirebaseIdToken(token);
   const response=await fetchImpl("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key="+encodeURIComponent(env.FIREBASE_WEB_API_KEY),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({idToken:token}),redirect:"error"});
   need(response.ok);const data=await response.json(),u=data?.users?.length===1?data.users[0]:null;
   need(id(verified.uid)&&u?.localId===verified.uid&&u.disabled!==true&&typeof u.validSince==="string"&&/^\d+$/.test(u.validSince)&&Number.isSafeInteger(Number(u.validSince))&&Number.isSafeInteger(verified.claims?.auth_time)&&verified.claims.auth_time>=Number(u.validSince));
   uid=verified.uid;
  }catch{return json(401,"AUTH_UNVERIFIED");}
  try{
   const client=createClient({projectId:project,maxAttempts:1,getAccessToken:auth.getFirestoreAccessToken,fetchImpl:(raw,init)=>{
    const u=new URL(raw),prefix="/v1/"+root.slice(0,-1);
    need(u.origin==="https://firestore.googleapis.com"&&!u.search&&!u.hash&&init?.method==="POST"&&u.pathname.startsWith(prefix+":")&&[":beginTransaction",":batchGet",":runQuery",":rollback",...(writeKind(kind)?[":commit"]:[])].includes(u.pathname.slice(prefix.length)));
    if(u.pathname.endsWith(":commit"))assertIntegrityRuntimeCommit(kind,init.body);
    return fetchImpl(raw,{...init,redirect:"error"});
   }});
   const binding=createBinding(client,env),scope={
    resolveAccountOwner:args=>binding.resolveAccountOwnerInTransaction(args),
    resolveLegacyRecordOwner:args=>binding.resolveLegacyRecordOwnerInTransaction(args),
    resolveAccountRecordScope:args=>binding.resolveAccountRecordScopeInTransaction(args)
   };
   const authenticate=async signed=>{need(signed===token);return uid;};
   const target=new Request("https://isolated.invalid/isolated/"+url.pathname.slice("/v1/library-integrity/".length),request);
   const common={client,validateDefinition,now:()=>new Date(now()).toISOString(),...scope};
   const dispatch=bean?createIsolatedBeanEditEndpoint({mode:"isolated_bean_edit_endpoint_test",enabled:true,authenticate,
    openEditor:principal=>createIsolatedBeanEditor({mode:"isolated_bean_edit_test",enabled:true,uid:principal,...common})}):
    createIsolatedBPurchaseCorrectionRuntime({mode:"isolated_b_runtime_test",readEnabled:true,writeEnabled:writeKind(kind),roastEnabled:env.BM_LIBRARY_ROAST_WRITE_ENABLED==="true",authenticate,...common}).dispatch;
   const response=await dispatch(target),headers=new Headers(response.headers);for(const [k,v] of Object.entries(cors))headers.set(k,v);
   return new Response(response.body,{status:response.status,headers});
  }catch{return json(503,"INTEGRITY_UNAVAILABLE");}
 };
}

// Complete Runtime composition for a disabled rehearsal. Existing Runtime
// handler remains the only delegate for unaffected routes; no error fallback.
export function createRuntimeReleaseCandidate({ordinaryRuntime,...options}){
 need(options.mode==="isolated_runtime_integrity_test"&&typeof ordinaryRuntime==="function");
 return createRuntimeLibraryIntegrityRouterCandidate({integrity:createRuntimeLibraryIntegrityCandidate(options),ordinaryLibrary:ordinaryRuntime});
}
