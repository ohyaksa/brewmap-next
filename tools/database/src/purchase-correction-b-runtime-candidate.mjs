// B-only composition for isolated UI/REST integration. No import by the
// production Runtime, no production flags, and no A fallback.
import {createIsolatedCorrectionEndpoint,createIsolatedCorrectionFirestorePort} from "./purchase-correction-server-candidate.mjs";
import {createIsolatedMixedCorrectionReader} from "./purchase-correction-mixed-read-candidate.mjs";
import {createIsolatedAnchoredPurchaseCreator} from "./purchase-correction-genesis-candidate.mjs";

import {createIsolatedPurchaseCommitGuard} from "./purchase-correction-commit-guard-candidate.mjs";

import {createIsolatedSelectedPurchasePort} from "./purchase-correction-selected-candidate.mjs";
import {selectedPurchaseForm} from "./owner-library-product-mapping.mjs";
import {purchaseForm} from "./owner-library-form-mapping.mjs";
const mode="isolated_anchor_test";
const createPath="/isolated/correction/create-purchase",selectedPath="/isolated/correction/create-selected",optionsPath="/isolated/correction/purchase-options";
const json=(status,body)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
async function boundedBody(request){
 if(request.headers.get("content-type")?.split(";")[0].trim()!=="application/json"||!request.body)throw Error("INVALID");
 const reader=request.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();throw Error("INVALID");}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.byteLength;}
 return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
}

const unavailable=()=>new Response(JSON.stringify({error:"CORRECTION_DISABLED"}),{
 status:503,headers:{"content-type":"application/json","cache-control":"no-store"}
});
export function createIsolatedBPurchaseCorrectionRuntime({
 mode:requestedMode,readEnabled=false,writeEnabled=false,roastEnabled=false,authenticate,client,
 resolveAccountOwner,resolveLegacyRecordOwner,resolveAccountRecordScope,validateDefinition,now
}){
 if(requestedMode!=="isolated_b_runtime_test")throw Error("CORRECTION_ISOLATION_REQUIRED");
 if(writeEnabled===true&&readEnabled!==true)throw Error("CORRECTION_READERS_REQUIRED");
 const openPort=(uid,kind)=>{
  const guarded=createIsolatedPurchaseCommitGuard({client,uid,kind,resolveAccountRecordScope,validateDefinition});
  const options={mode,client:guarded,uid,resolveAccountOwner,validateDefinition};
  return {...createIsolatedCorrectionFirestorePort(options),readMixed:createIsolatedMixedCorrectionReader({
   ...options,resolveLegacyRecordOwner,resolveAccountRecordScope,now
  })};
 };
 // Preflight and creation share one outer transaction. Never use an
 // uncorrected library as fallback when any existing anchor is unverified.
 const createPurchaseForVerifiedUid=(uid,args)=>{
  if(writeEnabled!==true)throw Error("CORRECTION_DISABLED");
  return client.runTransaction(async tx=>{
   const bound={runTransaction:async work=>({result:await work(tx)})};
   const existing=await createIsolatedMixedCorrectionReader({mode,client:bound,uid,resolveAccountOwner,resolveLegacyRecordOwner,resolveAccountRecordScope,validateDefinition,now})();
   if(existing.complete!==true)throw Error("PURCHASE_SCOPE_UNVERIFIED");
   const guarded=createIsolatedPurchaseCommitGuard({client:bound,uid,kind:"create",resolveAccountRecordScope,validateDefinition,createArgs:args});
   const result=await createIsolatedAnchoredPurchaseCreator({mode:"isolated_purchase_genesis_test",client:guarded,uid,resolveAccountRecordScope,validateDefinition,now:()=>Date.parse(now())}).createPurchase(args);
   // The complete mixed reader is bounded to 500 purchases. Abort rather
   // than add a record beyond that bound. Replays add no rows.
   if(!result.replayed&&existing.purchases.length>=500)throw Error("PURCHASE_SCOPE_LIMIT");
   return result;
  }).then(x=>x.result);
 };
 const createEndpoint=async request=>{
  const path=new URL(request.url).pathname,options=path===optionsPath,selected=path===selectedPath;
  if(readEnabled!==true||!options&&writeEnabled!==true)return unavailable();
  if(request.method!=="POST"||new URL(request.url).search)return json(404,{error:"NOT_FOUND"});
  const match=/^Bearer ([^\s]{1,8192})$/.exec(request.headers.get("authorization")??"");
  let uid;
  try{if(!match)throw Error("AUTH");uid=await authenticate(match[1]);if(!id(uid))throw Error("AUTH");}catch{return json(401,{error:"AUTH_REQUIRED"});}
  let args;
  try{args=await boundedBody(request);
   if(options){if(!exact(args,["beanId"])||!id(args.beanId))throw Error("INVALID");}
   else{if(!exact(args,["operationId","input"])||!id(args.operationId))throw Error("INVALID");
    if(selected){selectedPurchaseForm(args.input);if(Object.hasOwn(args.input,"roast")&&roastEnabled!==true)throw Error("INVALID");}else purchaseForm(args.input);}
  }catch{return json(400,{error:"PURCHASE_REQUEST_INVALID"});}
  try{
   const selectedPort=createIsolatedSelectedPurchasePort({client,uid,resolveAccountOwner,resolveLegacyRecordOwner,resolveAccountRecordScope,validateDefinition,now,roastEnabled});
   if(options)return json(200,await selectedPort.options(args.beanId));
   const result=selected?await selectedPort.create(args):await createPurchaseForVerifiedUid(uid,args);
   // A replay's form describes the immutable original, not the effective
   // corrected purchase. Return only a receipt (selected identity proof after exact server validation); clients must read mixed.
   return json(200,{id:result.id,replayed:result.replayed,...(selected?{selection:{
    vendorProductId:args.input.vendorProductId,profileVersionId:args.input.profileVersionId,packageCount:args.input.packageCount,...(args.input.roast?{roast:args.input.roast}:{})
   }}:{})});
  }catch(error){
   if(["ABORTED","FAILED_PRECONDITION"].includes(error?.status)||error?.message==="LIBRARY_CONFLICT")return json(409,{error:"PURCHASE_RETRY_REQUIRED"});
   return json(403,{error:"PURCHASE_UNAVAILABLE"});
  }
 };
 return Object.freeze({
  dispatch:request=>{
   if([createPath,selectedPath,optionsPath].includes(new URL(request.url).pathname))return createEndpoint(request);
   // Default closed before authentication. Read-only rehearsal cannot write.
   if(readEnabled!==true||new URL(request.url).pathname==="/isolated/correction/write"&&writeEnabled!==true)return unavailable();
   const kind=new URL(request.url).pathname==="/isolated/correction/write"?"correct":"read";
   return createIsolatedCorrectionEndpoint({mode,enabled:true,authenticate,openPort:uid=>openPort(uid,kind),validateDefinition,now})(request);
  },
  // Internal test adapter only; callers must retain the verified UID.
  createPurchaseForVerifiedUid
 });
}
