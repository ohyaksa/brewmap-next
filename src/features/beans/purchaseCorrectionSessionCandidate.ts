// Isolated integration only. No global fetch, live URL, or production store.
import type {PurchaseRecordView,SelectedPurchaseInput,PurchaseRoastInput,RoastBatchView} from "../slice1/slice1Types";
import {correctionSnapshotValid,type CorrectionRequest,type CorrectionSnapshot} from "./purchaseCorrectionCandidate";
import {validMixedCorrectionRead} from "./purchaseCorrectionMixedViewCandidate";
import {createIsolatedCorrectionRecovery,correctionReceiptMatches} from "./purchaseCorrectionRecoveryCandidate";
import type {Slice1PendingOperationStore,Slice1PendingOperationRecord} from "../slice1/slice1-pending-operation-store";
export type PurchaseOptions={beanId:string;lots:{id:string;beanId:string;code:string}[];products:{id:string;beanId:string;name:string;vendorName:string;lotId:string|null;profileVersionId:string|null;packageWeightG:number|null}[];roasts:RoastBatchView[];roastEnabled:boolean};
const sameRoast=(a:PurchaseRoastInput|undefined,b:PurchaseRoastInput|undefined)=>{
 if(!a||!b)return a===b;
 if(a.mode!==b.mode)return false;
 return a.mode==="existing"?b.mode==="existing"&&Object.keys(b).length===2&&a.id===b.id:
  b.mode==="new"&&Object.keys(b).length===4&&a.roasterName===b.roasterName&&a.roastLevel===b.roastLevel&&a.batchCode===b.batchCode;
};
type Receipt=Parameters<typeof correctionReceiptMatches>[0];
type Options={mode:"isolated_test";uid:string;currentUid:()=>string|null;getToken:()=>Promise<string>;dispatch:(request:Request)=>Promise<Response>;store:Slice1PendingOperationStore;externalPending?:()=>Promise<boolean>};
export function createIsolatedCorrectionSession(o:Options){
 if(o.mode!=="isolated_test"||!o.uid)throw Error("CORRECTION_ISOLATION_REQUIRED");
 const scope=()=>{if(o.currentUid()!==o.uid)throw Error("CORRECTION_AUTH_SCOPE_CHANGED");};
 const send=async(action:"read"|"write"|"list-native"|"read-mixed"|"create-purchase"|"create-selected"|"purchase-options",body:unknown):Promise<unknown>=>{
  scope();const token=await o.getToken();scope();
  if(!token||/\s/.test(token))throw Error("CORRECTION_AUTH_REQUIRED");
  const response=await o.dispatch(new Request("https://isolated.invalid/isolated/correction/"+action,{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+token},body:JSON.stringify(body)}));
  scope();const result=await response.json();scope();
  if(!response.ok)throw Error("CORRECTION_SERVER_"+response.status);
  return result;
 };
 const recovery=createIsolatedCorrectionRecovery(o.store,{mode:"isolated_test",submit:async request=>{
  const receipt=await send("write",request) as Receipt;
  if(!correctionReceiptMatches(receipt,request))throw Error("CORRECTION_RECEIPT_MISMATCH");return receipt;
 }});
 const pendingAll=async()=>{
  scope();const rows=await o.store.listRecoverable();scope();
  if(rows.some(r=>r.request.kind!=="purchase.correct"&&r.request.kind!=="purchase.anchored.create"&&r.request.kind!=="purchase.correction-selected.create"))throw Error("CORRECTION_PENDING_MISMATCH");
  return rows;
 };
 const checkExternal=async()=>{scope();if(o.externalPending&&await o.externalPending())throw Error("ORDINARY_PENDING_EXISTS");scope();};
 const pending=async(purchaseId:string)=>(await pendingAll()).filter(r=>r.request.kind==="purchase.correct"&&r.request.input.purchaseId===purchaseId);
 const observed=new Map<string,{revision:number;snapshot?:CorrectionSnapshot}>();
 const remember=(id:string,revision:number,snapshot?:CorrectionSnapshot)=>{
  const prior=observed.get(id);if(!prior||revision>prior.revision||(revision===prior.revision&&snapshot))observed.set(id,{revision,snapshot});
 };
 const read=async(purchaseId:string,minRevision=0)=>{
  const s=await send("read",{purchaseId}) as CorrectionSnapshot;
  const prior=observed.get(purchaseId);
  if(!correctionSnapshotValid(s)||s.purchase.id!==purchaseId||s.correction.revision<Math.max(minRevision,prior?.revision??0))throw Error("CORRECTION_READBACK_INVALID");
  if(prior?.snapshot&&s.correction.revision===prior.revision){
   const a=prior.snapshot.purchase.form,b=s.purchase.form;
   if(a.quantity!==b.quantity||a.unit!==b.unit||a.amount!==b.amount||a.currency!==b.currency)throw Error("CORRECTION_READBACK_CONFLICT");
  }
  remember(purchaseId,s.correction.revision,s);return s;
 };
 let busy=false,writeGeneration=0;
 const listeners=new Set<()=>void>();
 const subscribe=(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};};
 const getWriteState=()=>writeGeneration*2+Number(busy);
 const notify=()=>{for(const listener of listeners)listener();};
 async function locked<T>(work:()=>Promise<T>){if(busy)throw Error("CORRECTION_BUSY");busy=true;writeGeneration++;notify();try{scope();return await work();}finally{busy=false;notify();}}
 async function finish(row:Slice1PendingOperationRecord){
  // The recovery module removes the intent only on a matching event receipt.
  // If the subsequent read fails, report committed-but-refresh-required.
  const receipt=await recovery.submit(row);scope();remember(receipt.view.purchaseId,receipt.view.revision);
  try{return {receipt,snapshot:await read(receipt.view.purchaseId,receipt.view.revision)};}
  catch{scope();return {receipt,snapshot:null};}
 }
 const listNative=async()=>{
  const result=await send("list-native",{}) as {scope:string;complete:boolean;projections:CorrectionSnapshot[];unsupportedIds:string[]};
  if(result?.scope!=="account-native-only"||typeof result.complete!=="boolean"||!Array.isArray(result.projections)||!Array.isArray(result.unsupportedIds)||!result.projections.every(correctionSnapshotValid)||(!result.complete&&(result.projections.length||result.unsupportedIds.length)))throw Error("CORRECTION_LIST_INVALID");
  const ids=[...result.projections.map(p=>p.purchase.id),...result.unsupportedIds];
  if(ids.some(id=>typeof id!=="string"||!/^[-A-Za-z0-9_]{1,150}$/.test(id))||new Set(ids).size!==ids.length)throw Error("CORRECTION_LIST_INVALID");
  for(const s of result.projections){const prior=observed.get(s.purchase.id);if(prior&&s.correction.revision<prior.revision)throw Error("CORRECTION_READBACK_INVALID");if(prior?.snapshot&&s.correction.revision===prior.revision){const a=prior.snapshot.purchase.form,b=s.purchase.form;if(a.quantity!==b.quantity||a.unit!==b.unit||a.amount!==b.amount||a.currency!==b.currency)throw Error("CORRECTION_READBACK_CONFLICT");}}
  for(const s of result.projections)remember(s.purchase.id,s.correction.revision,s);
  return result;
 };
 const verifyMixed=(result:unknown,retain=true)=>{
  if(!validMixedCorrectionRead(result))throw Error("CORRECTION_MIXED_READ_INVALID");
  const all=new Map(result.projections.map(p=>[p.purchase.id,p]));
  for(const [id,prior] of observed){
   const next=all.get(id);
   if(!next||next.correction.revision<prior.revision)throw Error("CORRECTION_READBACK_INVALID");
   if(prior.snapshot&&next.correction.revision===prior.revision){
    const a=prior.snapshot.purchase.form,b=next.purchase.form;
    if(a.quantity!==b.quantity||a.unit!==b.unit||a.amount!==b.amount||a.currency!==b.currency)throw Error("CORRECTION_READBACK_CONFLICT");
   }
  }
  if(retain)for(const next of result.projections)remember(next.purchase.id,next.correction.revision,next);
  return result;
 };
 const readMixed=async()=>{
  if(busy)throw Error("CORRECTION_BUSY");const generation=writeGeneration;
  if((await pendingAll()).length)throw Error("CORRECTION_PENDING_EXISTS");await checkExternal();
  if(busy||generation!==writeGeneration)throw Error("CORRECTION_BUSY");
  const result=await send("read-mixed",{});
  const rows=await pendingAll();await checkExternal();scope();
  if(busy||generation!==writeGeneration)throw Error("CORRECTION_BUSY");
  if(rows.length)throw Error("CORRECTION_PENDING_EXISTS");
  return verifyMixed(result);
 };
 async function finishCreate(row:Slice1PendingOperationRecord){
  const rows=await pendingAll(),saved=rows.find(r=>r.operationId===row.operationId);
  if(rows.length!==1||!saved||saved.requestFingerprint!==row.requestFingerprint||saved.request.kind!=="purchase.anchored.create"&&saved.request.kind!=="purchase.correction-selected.create")throw Error("PURCHASE_PENDING_MISMATCH");
  await o.store.markSubmitted(saved.operationId,saved.requestFingerprint);scope();
  const selected=saved.request.kind==="purchase.correction-selected.create";
  const receipt=await send(selected?"create-selected":"create-purchase",{operationId:saved.operationId,input:saved.request.input}) as {id?:unknown;replayed?:unknown;selection?:{vendorProductId:unknown;profileVersionId:unknown;packageCount:unknown;roast?:PurchaseRoastInput}};
  if(!receipt||typeof receipt.id!=="string"||!/^BM-PUR-[a-f0-9]{64}$/.test(receipt.id)||typeof receipt.replayed!=="boolean"||Object.keys(receipt).length!==(selected?3:2))throw Error("PURCHASE_RECEIPT_INVALID");
  const result=verifyMixed(await send("read-mixed",{}),false),snap=result.projections.find(p=>p.purchase.id===receipt.id),mixedRow=result.purchases.find(p=>p.id===receipt.id);
  const original=selected?mixedRow?.form:snap?.correction.originalForm;
  const input=saved.request.kind==="purchase.correction-selected.create"?saved.request.input.purchase:saved.request.input;
  if(saved.request.kind==="purchase.correction-selected.create"){
   const a=saved.request.input,b=receipt.selection;
   if(snap||!b||Object.keys(b).length!==(a.roast?4:3)||!sameRoast(a.roast,b.roast)||a.vendorProductId!==b.vendorProductId||a.profileVersionId!==b.profileVersionId||a.packageCount!==b.packageCount)throw Error("PURCHASE_READBACK_INVALID");
  }
  if(!original||!["beanId","coffeeLotId","date","quantity","unit","seller","product","amount","currency","roastDate","bestBefore","memo"].every(k=>original[k as keyof PurchaseRecordView]===input[k as keyof typeof input]))throw Error("PURCHASE_READBACK_INVALID");
  const after=await pendingAll();
  if(after.length!==1||after[0].operationId!==saved.operationId||after[0].requestFingerprint!==saved.requestFingerprint)throw Error("PURCHASE_PENDING_MISMATCH");
  await o.store.remove(saved.operationId,saved.requestFingerprint);scope();
  for(const next of result.projections)remember(next.purchase.id,next.correction.revision,next);
  return {id:receipt.id,replayed:receipt.replayed};
 }
 const purchaseOptions=async(beanId:string):Promise<PurchaseOptions>=>{
  const r=await send("purchase-options",{beanId}) as PurchaseOptions;
  const validId=(v:unknown)=>typeof v==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(v);
  if(!r||r.beanId!==beanId||!Array.isArray(r.lots)||!Array.isArray(r.products)||!Array.isArray(r.roasts)||typeof r.roastEnabled!=="boolean"||!r.roastEnabled&&r.roasts.length>0||r.roasts.length>500||r.lots.length>500||r.products.length>1000||
   !r.lots.every(x=>x&&validId(x.id)&&x.beanId===beanId&&typeof x.code==="string")||
   !r.products.every(x=>x&&validId(x.id)&&x.beanId===beanId&&typeof x.name==="string"&&typeof x.vendorName==="string"&&(x.lotId===null||validId(x.lotId))&&(x.profileVersionId===null||validId(x.profileVersionId))&&(x.packageWeightG===null||typeof x.packageWeightG==="number"&&Number.isFinite(x.packageWeightG)&&x.packageWeightG>0))||
   !r.roasts.every(x=>x&&validId(x.id)&&x.beanId===beanId&&validId(x.productId)&&(x.lotId===null||validId(x.lotId))&&["roasterName","roastDate","roastLevel","batchCode"].every(k=>typeof x[k as keyof RoastBatchView]==="string"))||
   new Set(r.roasts.map(x=>x.id)).size!==r.roasts.length||new Set(r.lots.map(x=>x.id)).size!==r.lots.length||new Set(r.products.map(x=>x.id)).size!==r.products.length)throw Error("PURCHASE_OPTIONS_INVALID");
  return r;
 };
 return Object.freeze({pending,pendingAll,read,listNative,readMixed,subscribe,getWriteState,purchaseOptions,
  runManagement:(work:()=>Promise<void>,recovery:boolean)=>locked(async()=>{
   if(!recovery&&(await pendingAll()).length)throw Error("CORRECTION_PENDING_EXISTS");
   await work();scope();
  }),
  createSelectedPurchase:(operationId:string,input:SelectedPurchaseInput,createdAt:string)=>locked(async()=>{
   if((await pendingAll()).length)throw Error("CORRECTION_PENDING_EXISTS");await checkExternal();
   const row=await o.store.prepare(operationId,{kind:"purchase.correction-selected.create",input,createdAt});return finishCreate(row.record);
  }),
  createPurchase:(operationId:string,input:Omit<PurchaseRecordView,"id">,createdAt:string)=>locked(async()=>{
   if((await pendingAll()).length)throw Error("CORRECTION_PENDING_EXISTS");await checkExternal();
   const row=await o.store.prepare(operationId,{kind:"purchase.anchored.create",input,createdAt});
   return finishCreate(row.record);
  }),
  retryCreate:(operationId:string)=>locked(async()=>{
   const row=(await pendingAll()).find(x=>x.operationId===operationId&&(x.request.kind==="purchase.anchored.create"||x.request.kind==="purchase.correction-selected.create"));
   if(!row)throw Error("PURCHASE_PENDING_NOT_FOUND");
   return finishCreate(row);
  }),
  submit: (request:CorrectionRequest,createdAt:string)=>locked(async()=>{
   if((await pendingAll()).length)throw Error("CORRECTION_PENDING_EXISTS");await checkExternal();
   const row=await recovery.prepare(request,createdAt);return finish(row.record);
  }),
  retry:(purchaseId:string,operationId:string)=>locked(async()=>{
   const row=(await pending(purchaseId)).find(x=>x.operationId===operationId);
   if(!row)throw Error("CORRECTION_PENDING_NOT_FOUND");
   return finish(row);
  })
 });
}
export type IsolatedCorrectionSession=ReturnType<typeof createIsolatedCorrectionSession>;
