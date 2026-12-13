// Isolated React composition, not mounted in production BeansPage.
import {useEffect,useRef,useState} from "react";
import type {CorrectionRequest,CorrectionSnapshot} from "./purchaseCorrectionCandidate";
import type {IsolatedCorrectionSession} from "./purchaseCorrectionSessionCandidate";
import type {Slice1PendingOperationRecord} from "../slice1/slice1-pending-operation-store";
import PurchaseCorrectionPanelCandidate from "./PurchaseCorrectionPanelCandidate";
type Props={session:IsolatedCorrectionSession;purchaseId:string;newOperationId:()=>string;now:()=>string};
export default function PurchaseCorrectionWorkspaceCandidate(props:Props){
 return <Workspace key={props.purchaseId} {...props}/>;
}
function Workspace({session,purchaseId,newOperationId,now}:Props){
 const [state,setState]=useState<{session:IsolatedCorrectionSession;snapshot:CorrectionSnapshot|null;pending:readonly Slice1PendingOperationRecord[];message:string;operationId:string;list?:Awaited<ReturnType<IsolatedCorrectionSession["listNative"]>>}|null>(null);
 const [busy,setBusy]=useState(false),lock=useRef(false),generation=useRef(0);
 const active=state?.session===session?state:null;
 const reload=async(message="",minRevision=0)=>{
  const rows=await session.pending(purchaseId);
  let snapshot:CorrectionSnapshot|null=null;
  try{snapshot=await session.read(purchaseId,minRevision);}catch{message=message||"구매 자료 재조회 필요";}
  let list:Awaited<ReturnType<IsolatedCorrectionSession["listNative"]>>|undefined;
  try{list=await session.listNative();if(snapshot&&(!list.complete||!list.projections.some(p=>p.purchase.id===snapshot?.purchase.id&&p.correction.revision===snapshot?.correction.revision&&p.inventory.weightG===snapshot?.inventory.weightG)))snapshot=null;}catch{snapshot=null;message=message||"구매 목록 재조회 필요";}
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
 return <section aria-label="격리 구매 정정">
  <p>시험 전용 · 운영 데이터 미연결</p>
  {active?.message&&<p role="status">{active.message}</p>}
  {!busy&&active?.list?.complete&&<p>정정 대상 구매 {active.list.projections.length}건 · 수정 제외 구매 {active.list.unsupportedIds.length}건 · 전체 재고 미확인</p>}
  {snapshot&&<p>확인된 구매량 {snapshot.inventory.weightG}g · 정정 버전 {snapshot.correction.revision} · 실제 잔량 미확인</p>}
  <button disabled={busy} onClick={()=>void refresh()}>다시 조회</button>
  {active?.pending.map(row=><div key={row.operationId}><p>미완료 요청: {row.state==="SUBMITTED"?"저장 확인 필요":"전송 준비"}</p><button disabled={busy} onClick={()=>void run(()=>session.retry(purchaseId,row.operationId))}>동일 요청 재시도</button></div>)}
  {!busy&&snapshot&&active&&active.pending.length===0&&active.operationId&&<PurchaseCorrectionPanelCandidate snapshot={snapshot} operationId={active.operationId} onPrepare={(request:CorrectionRequest)=>void run(()=>session.submit(request,now()))}/>}
 </section>;
}
