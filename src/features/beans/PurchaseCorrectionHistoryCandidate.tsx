// Isolated replacement for the ordinary purchase-detail list. The list,
// effective amounts and inventory are derived from ONE verified mixed read.
// The ordinary repository is never a source of amounts in this view.
import {useEffect,useRef,useState,useSyncExternalStore} from "react";
import type {CoherentPurchaseView} from "./coherentPurchaseReadCandidate";
import type {IsolatedCorrectionSession} from "./purchaseCorrectionSessionCandidate";
import {mixedBeanStock,validMixedCorrectionRead,type MixedCorrectionRead} from "./purchaseCorrectionMixedViewCandidate";
import {stockLabel} from "./beanStock";
import PurchaseAnchoredCreateCandidate from "./PurchaseAnchoredCreateCandidate";
import {purchaseMetrics} from "./purchaseMetrics";
import PurchaseCorrectionWorkspaceCandidate from "./PurchaseCorrectionWorkspaceCandidate";
import type {Slice1PendingOperationRecord} from "../slice1/slice1-pending-operation-store";

type Props={session:IsolatedCorrectionSession;beanId:string;purchaseView?:CoherentPurchaseView;onPurchaseViewRefresh?:()=>void};
type ReadState={session:IsolatedCorrectionSession;beanId:string;writeState:number;purchaseView?:CoherentPurchaseView;list:MixedCorrectionRead|null;pending:readonly Slice1PendingOperationRecord[];error:string};
const newOperationId=()=>crypto.randomUUID();
const now=()=>new Date().toISOString();
const money=(v:number|null,currency:string)=>v===null?"미기록":v.toLocaleString("ko-KR",{maximumFractionDigits:2})+" "+currency;
export default function PurchaseCorrectionHistoryCandidate({session,beanId,purchaseView,onPurchaseViewRefresh}:Props){
 const writeState=useSyncExternalStore(session.subscribe,session.getWriteState,session.getWriteState);
 const sessionBusy=writeState%2===1;
 const [selected,setSelected]=useState<{session:IsolatedCorrectionSession;beanId:string;purchaseId:string}|null>(null);
 const [refresh,setRefresh]=useState(0);
 const [creating,setCreating]=useState(false),[createMessage,setCreateMessage]=useState("");
 const createLock=useRef(false);
 async function runCreate(action:()=>Promise<unknown>){
  if(createLock.current)return;createLock.current=true;setCreating(true);setState(null);setCreateMessage("");
  try{await action();setCreateMessage("신규 구매 저장 및 재조회 확인");}catch{setCreateMessage("신규 구매 확인 필요 · 미확정 요청이 있으면 동일 요청으로 복구해 주세요.");}
  finally{createLock.current=false;setCreating(false);setRefresh(x=>x+1);}
 }
 const [state,setState]=useState<ReadState|null>(null);
 const editor=selected?.session===session&&selected.beanId===beanId?selected:null;
 useEffect(()=>{if(selected&&!editor)setSelected(null);},[selected,editor]);
 const active=state?.session===session&&state.beanId===beanId&&state.writeState===writeState&&state.purchaseView===purchaseView?state:null;
 useEffect(()=>{
  if(editor||creating||sessionBusy)return;
  let current=true;
  setState(null);
  async function load(){
   let pending:readonly Slice1PendingOperationRecord[]=[];
   try{
    pending=await session.pendingAll();
    if(pending.length){if(current)setState({session,beanId,writeState,purchaseView,list:null,pending,error:"미확정 구매·정정 요청이 있어 구매량·가격·재고 표시와 신규 정정을 차단합니다."});return;}
    const list=await (purchaseView?purchaseView.read():session.readMixed());
    if(!validMixedCorrectionRead(list))throw Error("CORRECTION_MIXED_READ_INVALID");
    if(current)setState({session,beanId,writeState,purchaseView,list,pending:[],error:""});
   }catch{
    // A pending request can appear while the mixed read is in flight.
    // Do not expose an old projection; recover only exact stored requests.
    try{pending=await session.pendingAll();}catch{pending=[];}
    if(current)setState({session,beanId,writeState,purchaseView,list:null,pending,error:"구매·재고 검증 실패 · 초기 기준, 소유권 또는 미확정 요청을 확인해 주세요. 정정 차단."});
   }
  }
  void load();
  return()=>{current=false;};
 },[session,beanId,editor,refresh,creating,sessionBusy,writeState,purchaseView]);
 if(editor)return <PurchaseCorrectionWorkspaceCandidate session={session} purchaseId={editor.purchaseId} newOperationId={newOperationId} now={now}
   onClose={()=>{setState(null);setSelected(null);onPurchaseViewRefresh?.();setRefresh(v=>v+1);}}/>;
 const list=creating||sessionBusy?null:active?.list;
 const stock=list&&beanId?mixedBeanStock(beanId,list):null;
 const rows=list?.purchases.filter(p=>p.beanId===beanId)??[];
 return <section aria-label="격리 개인 구매 이력">
  <p className="form-guidance">시험 전용 · 원본과 정정 이력을 분리하며, 구매량·가격·재고는 검증된 동일 조회 결과만 표시합니다.</p>
  {createMessage&&<p role="status">{createMessage}</p>}
  {!active?<p role="status">{(creating||sessionBusy)?"신규 구매 저장 확인 중":"구매·재고 검증 중"}</p>:active.error?<p role="status">{active.error}</p>:null}
  <button className="secondary-action" type="button" disabled={!active} onClick={()=>{setState(null);onPurchaseViewRefresh?.();setRefresh(v=>v+1);}}>구매 이력 다시 조회</button>
  {active?.pending.map(row=>{
   if(row.request.kind==="purchase.anchored.create"||row.request.kind==="purchase.correction-selected.create"){const input=row.request.kind==="purchase.anchored.create"?row.request.input:row.request.input.purchase;return <div key={row.operationId} className="pending-operation-row"><p>미확정 신규 구매 · {input.product} · {input.quantity} {input.unit}</p><button type="button" className="secondary-action" disabled={creating} onClick={()=>void runCreate(()=>session.retryCreate(row.operationId))}>미확정 신규 구매 복구</button></div>; }
   if(row.request.kind!=="purchase.correct")return null;
   const purchaseId=row.request.input.purchaseId;
   return <div key={row.operationId} className="pending-operation-row">
    <p>미확정 정정 요청 · {row.state==="SUBMITTED"?"저장 확인 필요":"전송 준비"}</p>
    <button className="secondary-action" type="button" onClick={()=>{setState(null);setSelected({session,beanId,purchaseId});}}>미확정 정정 복구</button>
   </div>;
  })}
  {list&&(!beanId?<p>구매 이력을 보려면 원두를 선택해 주세요.</p>:<>
   <PurchaseAnchoredCreateCandidate key={beanId} beanId={beanId} session={session} onSave={input=>void runCreate(()=>session.createPurchase(newOperationId(),input,now()))} onSelectedSave={input=>void runCreate(()=>session.createSelectedPurchase(newOperationId(),input,now()))}/>
   {stock&&<p>원두별 구매 합계 {stock.weightG??"미확인"}g · {stockLabel(stock)} · 실제 잔량 미확인</p>}
   <div className="record-list"><div className="list-heading">구매 기록 <span>{rows.length}건</span></div>
    {rows.map(row=>{
     const snap=list.projections.find(p=>p.purchase.id===row.id),inv=list.inventory.find(i=>i.id===row.id);
     const uncorrected=!snap&&row.form&&inv?.weightG!==null&&inv?.weightG!==undefined?row.form:null;
     return <article className="purchase-row" key={row.id} aria-label={row.label}>
      <div><strong>{row.label}</strong>
       {snap?<><small>{snap.purchase.form.date} · {snap.purchase.form.seller}</small>
        <small>최초 구매 원본: {snap.correction.originalForm.quantity} {snap.correction.originalForm.unit} / {snap.correction.originalForm.amount||"미기록"} {snap.correction.originalForm.currency}</small>
        <small>정정 {snap.correction.revision}회 · ID 유지</small>
        <button className="secondary-action" type="button" onClick={()=>{setState(null);setSelected({session,beanId,purchaseId:row.id});}}>구매 정정</button></>:<p>정정 제외 · 수정 불가</p>}
      </div>
      <div className="purchase-value">{snap?<><strong>현재 유효값</strong>{snap.purchase.form.quantity} {snap.purchase.form.unit}<small>{money(snap.purchase.price,snap.purchase.currency)}</small><small>100g당 {money(snap.purchase.pricePer100,snap.purchase.currency)}</small></>:uncorrected?<><strong>정정 제외 원본</strong>{uncorrected.quantity} {uncorrected.unit}<small>{uncorrected.amount||"미기록"} {uncorrected.currency}</small><small>100g당 {money(purchaseMetrics(uncorrected).pricePer100,uncorrected.currency)}</small></>:<small>기록된 구매량 {inv?.weightG??"미확인"}g</small>}</div>
     </article>;
    })}
   </div>
  </>)}
 </section>;
}
