import {reviewActualInput,type ActualInput} from "../brewmotion/actualResultDraft";
import {verifyResultReceipt,resultPayload,type ResultReceipt} from "../brewmotion/actualResultClient";
export type DeviceResult={sessionId:string;input:ActualInput;inputHash:string|null;receipt:ResultReceipt|null;recordedAt:string|null;status:"draft"|"pending"|"receipt"};
const id=/^[-A-Za-z0-9_]{1,150}$/;
const hash=/^[a-f0-9]{64}$/;
export function readDeviceResults(uid:string,storage:Pick<Storage,"length"|"key"|"getItem">):{records:DeviceResult[];invalid:number}{
 if(!uid)return {records:[],invalid:0};
 const prefix="brewmap.runtime.v1:"+encodeURIComponent(uid)+":result:";
 const records:DeviceResult[]=[];let invalid=0;
 for(let i=0;i<storage.length;i++){
  const key=storage.key(i);if(!key?.startsWith(prefix))continue;
  const sessionId=key.slice(prefix.length);
  try{
   if(!id.test(sessionId))throw Error("INVALID_SESSION");
   const data=JSON.parse(storage.getItem(key)??"null");
   if(!data||!data.input)throw Error("INVALID_RECORD");
   const input=data.input as ActualInput;reviewActualInput(input);
   let inputHash:string|null=null,receipt:ResultReceipt|null=null;
   if(data.submission!==undefined){
    if(typeof data.submission?.inputHash!=="string"||!hash.test(data.submission.inputHash))throw Error("INVALID_SUBMISSION");
    const submissionHash:string=data.submission.inputHash;
    inputHash=submissionHash;
    if(JSON.stringify(data.submission)!==JSON.stringify(resultPayload(input,submissionHash)))throw Error("SUBMISSION_MISMATCH");
   }
   if(data.receipt!==undefined){
    if(!inputHash)throw Error("INVALID_RECEIPT");
    receipt=verifyResultReceipt(data.receipt,{sessionId,inputHash},input);
   }
   const recordedAt=typeof data.recordedAt==="string"&&Number.isFinite(Date.parse(data.recordedAt))?data.recordedAt:null;
   records.push({sessionId,input,inputHash,receipt,recordedAt,status:receipt?"receipt":inputHash?"pending":"draft"});
  }catch{invalid++;}
 }
 records.sort((a,b)=>(b.recordedAt??"").localeCompare(a.recordedAt??"")||a.sessionId.localeCompare(b.sessionId));
 return {records,invalid};
}
