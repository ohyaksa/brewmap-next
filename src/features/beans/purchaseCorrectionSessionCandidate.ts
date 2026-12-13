// Isolated integration only. No global fetch, live URL, or production store.
import {correctionSnapshotValid,type CorrectionRequest,type CorrectionSnapshot} from "./purchaseCorrectionCandidate";
import {createIsolatedCorrectionRecovery,correctionReceiptMatches} from "./purchaseCorrectionRecoveryCandidate";
import type {Slice1PendingOperationStore,Slice1PendingOperationRecord} from "../slice1/slice1-pending-operation-store";
type Receipt=Parameters<typeof correctionReceiptMatches>[0];
type Options={mode:"isolated_test";uid:string;currentUid:()=>string|null;getToken:()=>Promise<string>;dispatch:(request:Request)=>Promise<Response>;store:Slice1PendingOperationStore};
export function createIsolatedCorrectionSession(o:Options){
 if(o.mode!=="isolated_test"||!o.uid)throw Error("CORRECTION_ISOLATION_REQUIRED");
 const scope=()=>{if(o.currentUid()!==o.uid)throw Error("CORRECTION_AUTH_SCOPE_CHANGED");};
 const send=async(action:"read"|"write",body:unknown):Promise<unknown>=>{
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
 const pending=async(purchaseId:string)=>{
  scope();const rows=await o.store.listRecoverable();scope();
  return rows.filter(r=>r.request.kind==="purchase.correct"&&r.request.input.purchaseId===purchaseId);
 };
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
 let busy=false;
 async function locked<T>(work:()=>Promise<T>){if(busy)throw Error("CORRECTION_BUSY");busy=true;try{scope();return await work();}finally{busy=false;}}
 async function finish(row:Slice1PendingOperationRecord){
  // The recovery module removes the intent only on a matching event receipt.
  // If the subsequent read fails, report committed-but-refresh-required.
  const receipt=await recovery.submit(row);scope();remember(receipt.view.purchaseId,receipt.view.revision);
  try{return {receipt,snapshot:await read(receipt.view.purchaseId,receipt.view.revision)};}
  catch{scope();return {receipt,snapshot:null};}
 }
 return Object.freeze({pending,read,
  submit: (request:CorrectionRequest,createdAt:string)=>locked(async()=>{
   if((await pending(request.purchaseId)).length)throw Error("CORRECTION_PENDING_EXISTS");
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
