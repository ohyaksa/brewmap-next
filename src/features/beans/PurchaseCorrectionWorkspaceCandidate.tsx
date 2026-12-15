// Isolated React composition, not mounted in production BeansPage.
import {useEffect,useRef,useState} from "react";
import type {CorrectionRequest,CorrectionSnapshot} from "./purchaseCorrectionCandidate";
import type {IsolatedCorrectionSession} from "./purchaseCorrectionSessionCandidate";
import type {Slice1PendingOperationRecord} from "../slice1/slice1-pending-operation-store";
import PurchaseCorrectionPanelCandidate from "./PurchaseCorrectionPanelCandidate";
import {mixedBeanStock,validMixedCorrectionRead,type MixedCorrectionRead} from "./purchaseCorrectionMixedViewCandidate";
import {stockLabel} from "./beanStock";
type Props={session:IsolatedCorrectionSession;purchaseId:string;newOperationId:()=>string;now:()=>string;onClose?:()=>void};
export default function PurchaseCorrectionWorkspaceCandidate(props:Props){
 return <Workspace key={props.purchaseId} {...props}/>;
}
function Workspace({session,purchaseId,newOperationId,now,onClose}:Props){
 const [state,setState]=useState<{session:IsolatedCorrectionSession;snapshot:CorrectionSnapshot|null;pending:readonly Slice1PendingOperationRecord[];message:string;operationId:string;list?:MixedCorrectionRead}|null>(null);
 const [busy,setBusy]=useState(false),lock=useRef(false),generation=useRef(0);
 const active=state?.session===session?state:null;
 const reload=async(message="",minRevision=0)=>{
  const rows=await session.pending(purchaseId);
  let snapshot:CorrectionSnapshot|null=null,list:MixedCorrectionRead|undefined;
  try{
   const result=await session.readMixed();
   if(!validMixedCorrectionRead(result))throw Error("CORRECTION_MIXED_READ_INVALID");
   const current=result.projections.find(p=>p.purchase.id===purchaseId);
   if(current&&current.correction.revision<minRevision)throw Error("CORRECTION_READBACK_INVALID");
   list=result;snapshot=current??null;
  }catch{message=(message?message+" · ":"")+"구매·재고 자료 재조회 필요 · 초기 기준 또는 권한 미확인 시 정정 차단";}
  return {session,snapshot,pending:rows,message,operationId:newOperationId(),list};
 };
 useEffect(()=>{
  const seq=++generation.current;setState(null);setBusy(true);lock.current=true;
  reload().then(v=>{if(generation.current===seq)setState(v);}).catch(()=>{if(generation.current===seq)setState({session,snapshot:null,pending:[],message:"인증 또는 복구 자료 확인 실패",operationId:""});}).finally(()=>{if(generation.current===seq){lock.current=false;setBusy(false);}});
  return()=>{generation.current++;};
  // Parent supplies a stable session for the authenticated scope.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[session,purchaseId]);
 async function run(action:()=>Promise<{receipt:{view:{revision:number}};snapshot:CorrectionSnapshot|null}>){
  if(lock.current)return;
  lock.current=true;setBusy(true);const seq=generation.current;
  let msg="",minimum=0;
  try{const result=await action();minimum=result.receipt.view.revision;msg=result.snapshot?"정정 저장 확인":"저장 확인 · 재조회 필요";}
  catch{msg="저장 미확정 · 보존된 요청을 확인해 주세요.";}
  try{const v=await reload(msg,minimum);if(generation.current===seq)setState(v);}
  catch{if(generation.current===seq)setState({session,snapshot:null,pending:[],message:msg+" 인증 또는 복구 자료 확인 실패",operationId:""});}
  finally{if(generation.current===seq){lock.current=false;setBusy(false);}}
 }
 async function refresh(){
  if(lock.current)return;lock.current=true;setBusy(true);const seq=generation.current;
  try{const v=await reload();if(generation.current===seq)setState(v);}
  catch{if(generation.current===seq)setState({session,snapshot:null,pending:[],message:"복구 자료 확인 실패",operationId:""});}
  finally{if(generation.current===seq){lock.current=false;setBusy(false);}}
 }
 const snapshot=busy?null:active?.snapshot;
 const list=busy?undefined:active?.list;
 const stock=snapshot&&list?mixedBeanStock(snapshot.purchase.beanId,list):null;
 return <section aria-label="격리 구매 정정">
  <p>시험 전용 · 운영 데이터 미연결</p>
  {onClose&&<button type="button" className="secondary-action" disabled={busy} onClick={onClose}>구매 이력으로 돌아가기</button>}
  {active?.message&&<p role="status">{active.message}</p>}
  {list&&!onClose&&<><p>정정 대상 구매 {list.projections.length}건 · 수정 제외 구매 {list.purchases.length-list.projections.length}건</p><ul aria-label="전체 구매 기록">{list.purchases.map(p=><li key={p.id}>{p.label} · {list.inventory.find(i=>i.id===p.id)?.weightG??"미확인"}g</li>)}</ul></>}
  {stock&&<p>원두별 구매 합계 {stock.weightG??"미확인"}g · {stockLabel(stock)}</p>}
  {snapshot&&<><p>확인된 구매량 {snapshot.inventory.weightG}g · 정정 버전 {snapshot.correction.revision} · 실제 잔량 미확인</p>
   <p>확인된 구매가격 {snapshot.purchase.price===null?"미기록":snapshot.purchase.price.toLocaleString("ko-KR")+" "+snapshot.purchase.currency} · 100g당 {snapshot.purchase.pricePer100===null?"미기록":snapshot.purchase.pricePer100.toLocaleString("ko-KR",{maximumFractionDigits:2})+" "+snapshot.purchase.currency}</p></>}
  {!busy&&list&&!snapshot&&<p role="status">정정 제외 구매 · 수정 불가</p>}
  <button className="secondary-action" type="button" disabled={busy} onClick={()=>void refresh()}>다시 조회</button>
  {active?.pending.map(row=><div key={row.operationId}><p>미완료 요청: {row.state==="SUBMITTED"?"저장 확인 필요":"전송 준비"}</p><button className="secondary-action" type="button" disabled={busy} onClick={()=>void run(()=>session.retry(purchaseId,row.operationId))}>동일 요청 재시도</button></div>)}
  {!busy&&snapshot&&active&&active.pending.length===0&&active.operationId&&<PurchaseCorrectionPanelCandidate snapshot={snapshot} operationId={active.operationId} connected={!!onClose} onPrepare={(request:CorrectionRequest)=>void run(()=>session.submit(request,now()))}/>}
 </section>;
}
