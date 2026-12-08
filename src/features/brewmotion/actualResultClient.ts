import type {Auth} from "firebase/auth";
import {reviewActualInput,type ActualInput,type ActualStageObservation} from "./actualResultDraft";
import {scopedJournal,browserStart,type StartReceipt} from "./actualBrewRuntime";
type ComparisonRow={key:"EY"|"TDS"|"BEVERAGE";unit:"%"|"g";actual:number|null;predicted:number|null;difference:number|null};
export type ResultReceipt={status:"RESULT_COMMITTED";sessionId:string;inputHash:string;measurementId:string;evaluationId:string|null;replay:boolean;stageObservations?:ActualStageObservation[];comparison:ComparisonRow[]};
export function resultPayload(input:ActualInput,inputHash:string){
 const a=reviewActualInput(input);
 return {inputHash,input:{doseG:a.doseG,contactWaterG:a.contactWaterG,bypassWaterG:a.bypassWaterG,beverageG:a.beverageG,tdsPercent:a.tdsPercent,scores:a.scores,memo:a.memo,...(input.stageObservations===undefined?{}:{stageObservations:input.stageObservations})}};
}
export function verifyResultReceipt(v:unknown,identity:{sessionId:string;inputHash:string},input:ActualInput):ResultReceipt{
 const r=v as ResultReceipt,expected=reviewActualInput(input);
 if(input.stageObservations===undefined?Object.hasOwn(r??{},"stageObservations"):JSON.stringify(r?.stageObservations)!==JSON.stringify(input.stageObservations))throw Error("서버 단계 기록 응답을 검증하지 못했습니다.");
 const actuals=[expected.eyPercent,expected.tdsPercent,expected.beverageG];
 const hasEvaluation=Object.values(expected.scores).some(v=>v!==null)||expected.memo!=="";
 const keys=["EY","TDS","BEVERAGE"],units=["%","%","g"];
 const finite=(x:unknown)=>x===null||typeof x==="number"&&Number.isFinite(x);
 if(!r||r.status!=="RESULT_COMMITTED"||r.sessionId!==identity.sessionId||r.inputHash!==identity.inputHash||!/^BM-MEAS-[a-f0-9]{64}$/.test(r.measurementId)||!(hasEvaluation?r.evaluationId==="BM-EVAL-"+r.measurementId.slice("BM-MEAS-".length):r.evaluationId===null)||typeof r.replay!=="boolean"||!Array.isArray(r.comparison)||r.comparison.length!==3||!r.comparison.every((row,i)=>row.key===keys[i]&&row.unit===units[i]&&row.actual===actuals[i]&&finite(row.predicted)&&finite(row.difference)&&(row.actual===null||row.predicted===null?row.difference===null:row.difference===row.actual-row.predicted)))throw Error("서버 결과 저장 응답을 검증하지 못했습니다.");
 return r;
}
export async function submitActualResult({auth,uid,base,start,input,fetchImpl=globalThis.fetch}:{auth:Auth;uid:string;base:string;start:StartReceipt;input:ActualInput;fetchImpl?:typeof fetch}){
 const url=new URL(base);
 if(url.protocol!=="https:"||url.origin!==base||url.username||url.password||url.search||url.hash)throw Error("운영 주소 확인 필요");
 const j=scopedJournal(auth,uid,"result:"+start.receipt.sessionId);
 return j.withLock(async()=>{
  const old=await j.store.load() as {input?:ActualInput;submission?:ReturnType<typeof resultPayload>;receipt?:ResultReceipt;recordedAt?:string}|null;
  const payload=resultPayload(input,start.inputHash);
  if(old?.submission&&JSON.stringify(old.submission)!==JSON.stringify(payload))throw Error("이전 저장 요청과 내용이 다릅니다. 이전 요청만 복구할 수 있습니다.");
  const recordedAt=old?.recordedAt??new Date().toISOString();
  // Never erase a prior receipt during a retry. Local copies are not a fresh DB verification.
  if(!old?.receipt)await j.store.save({input,submission:payload,recordedAt});
  j.assertScope();const token=await auth.currentUser!.getIdToken();j.assertScope();
  const response=await fetchImpl(url.origin+"/v1/brew-sessions/"+encodeURIComponent(start.receipt.sessionId)+"/results",{method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json",accept:"application/json"},cache:"no-store",credentials:"omit",redirect:"error",body:JSON.stringify(payload)});
  j.assertScope();if(!response.ok)throw Error("서버 저장 결과 미확인. 동일 요청으로 다시 확인하세요.");
  const receipt=verifyResultReceipt(await response.json(),{sessionId:start.receipt.sessionId,inputHash:start.inputHash},input);j.assertScope();
  await j.store.save({input,submission:payload,receipt,recordedAt});j.assertScope();
  await browserStart(auth,uid,base).releaseAfterResult(receipt);
  return receipt;
 });
}

export async function saveActualResultDraft({auth,uid,start,input}:{auth:Auth;uid:string;start:StartReceipt;input:ActualInput}){
 const reviewed=reviewActualInput(input);
 const j=scopedJournal(auth,uid,"result:"+start.receipt.sessionId);
 await j.withLock(async()=>{
  const old=await j.store.load() as {submission?:unknown;receipt?:unknown}|null;
  if(old?.submission||old?.receipt)throw Error("이미 서버 저장 요청이 있습니다. 기존 요청을 복구해야 합니다.");
  await j.store.save({input,reviewed,recordedAt:new Date().toISOString()});
 });
 return reviewed;
}
