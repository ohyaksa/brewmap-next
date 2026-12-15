// Isolated candidate only. A trusted test port must authenticate and validate
// ownership server-side; no HTTP endpoint or production repository is used.
import type {CorrectionRequest} from "./purchaseCorrectionCandidate";
import type {Slice1PendingOperationStore,Slice1PendingOperationRecord} from "../slice1/slice1-pending-operation-store";
type Receipt={event:{purchaseId:string;operationId:string;revision:number;after:CorrectionRequest["changes"];reason:string};view:{purchaseId:string;revision:number}};
type Port={mode:"isolated_test";submit:(request:CorrectionRequest)=>Promise<Receipt>};
const exactChanges=(a:CorrectionRequest["changes"],b:CorrectionRequest["changes"])=>a&&Object.keys(a).length===4&&a.quantity===b.quantity&&a.unit===b.unit&&a.amount===b.amount&&a.currency===b.currency;
export function correctionReceiptMatches(receipt:Receipt,request:CorrectionRequest){
 const e=receipt?.event,v=receipt?.view;
 return !!e&&!!v&&e.purchaseId===request.purchaseId&&e.operationId===request.operationId&&e.revision===request.expectedRevision+1&&e.reason===request.reason&&exactChanges(e.after,request.changes)&&v.purchaseId===request.purchaseId&&Number.isSafeInteger(v.revision)&&v.revision>=e.revision&&v.revision<=100;
}
export function createIsolatedCorrectionRecovery(store:Slice1PendingOperationStore,port:Port){
 if(port.mode!=="isolated_test")throw Error("CORRECTION_ISOLATION_REQUIRED");
 let busy=false;
 return Object.freeze({
  async prepare(request:CorrectionRequest,createdAt:string){
   return store.prepare(request.operationId,{kind:"purchase.correct",input:request,createdAt});
  },
  async submit(record:Slice1PendingOperationRecord){
   if(busy)throw Error("CORRECTION_ALREADY_SUBMITTING");
   busy=true;
   try{
    const saved=(await store.listRecoverable()).find(r=>r.operationId===record.operationId);
    if(!saved||saved.requestFingerprint!==record.requestFingerprint||saved.request.kind!=="purchase.correct")throw Error("CORRECTION_PENDING_MISMATCH");
    const request=saved.request.input;
    await store.markSubmitted(saved.operationId,saved.requestFingerprint);
    const receipt=await port.submit(request);
    if(!correctionReceiptMatches(receipt,request))throw Error("CORRECTION_RECEIPT_MISMATCH");
    await store.remove(saved.operationId,saved.requestFingerprint);
    return receipt;
   }finally{busy=false;}
  },
 });
}
