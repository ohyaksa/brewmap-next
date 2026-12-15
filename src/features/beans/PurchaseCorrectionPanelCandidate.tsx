// Isolated component; not mounted in BeansPage or connected to a production writer.
// The parent supplies a verified snapshot and a stable operation ID; onPrepare
// emits a candidate only. Reconciliation/persistence belongs to a future adapter.
import {useState} from "react";
import {initialCorrectionDraft,prepareCorrection,correctionSnapshotValid,type CorrectionSnapshot,type CorrectionDraft,type CorrectionRequest} from "./purchaseCorrectionCandidate";
import {purchaseInputPreview} from "./purchaseMetrics";
type Props={snapshot:CorrectionSnapshot;operationId:string;onPrepare:(request:CorrectionRequest)=>void;connected?:boolean};
export default function PurchaseCorrectionPanelCandidate(props:Props){
 return <CorrectionForm key={props.snapshot.purchase.id+":"+props.snapshot.correction.revision+":"+props.operationId} {...props}/>;
}
function CorrectionForm({snapshot,operationId,onPrepare,connected=false}:Props){
 const [draft,setDraft]=useState(()=>initialCorrectionDraft(snapshot));
 const [prepared,setPrepared]=useState(false);
 const change=(patch:Partial<CorrectionDraft>)=>setDraft(d=>({...d,...patch,confirmed:false}));
 const preview=purchaseInputPreview(draft);
 const result=prepareCorrection(snapshot,draft,operationId);
 if(!correctionSnapshotValid(snapshot))return <p role="alert">정정 자료가 일치하지 않습니다. 다시 조회해 주세요.</p>;
 const original=snapshot.correction.originalForm,current=snapshot.purchase.form;
 return <form className={connected?"entry-form":undefined} onSubmit={e=>{e.preventDefault();if(!prepared&&result.request){setPrepared(true);onPrepare(result.request);}}}>
  <h3>구매 정보 정정</h3>
  <p>최초 구매 원본: {original.quantity} {original.unit} / {original.amount===""?"가격 미기록":original.amount+" "+original.currency}</p>
  <p>현재 유효값: {current.quantity} {current.unit} / {current.amount===""?"가격 미기록":current.amount+" "+current.currency} · 정정 {snapshot.correction.revision}회</p>
  {snapshot.correction.latest&&<p>최근 사유: {snapshot.correction.latest.reason}</p>}
  <fieldset disabled={prepared}>
   <legend>정정할 값</legend>
   <label>구매량<input inputMode="decimal" value={draft.quantity} onChange={e=>change({quantity:e.target.value})}/></label>
   <label>단위<select value={draft.unit} onChange={e=>change({unit:e.target.value==="kg"?"kg":"g"})}><option value="g">g</option><option value="kg">kg</option></select></label>
   <label>구매가격<input inputMode="decimal" value={draft.amount} onChange={e=>change({amount:e.target.value})}/></label>
   <label>통화<input maxLength={3} value={draft.currency} onChange={e=>change({currency:e.target.value})}/></label>
   <p>환산 중량: {preview?preview.weightG.toLocaleString("ko-KR")+"g":"미확인"} / 100g당: {preview?.pricePer100!=null?preview.pricePer100.toLocaleString("ko-KR",{maximumFractionDigits:2})+" "+draft.currency:"미확인"}</p>
   <label>수정 사유<textarea maxLength={500} value={draft.reason} onChange={e=>change({reason:e.target.value})}/></label>
   <label><input type="checkbox" checked={draft.confirmed} onChange={e=>setDraft(d=>({...d,confirmed:e.target.checked}))}/>정정 내용을 확인했습니다.</label>
   {result.error&&<p role="status">{result.error}</p>}
   <button className={connected?"primary-action":undefined} type="submit" disabled={!result.request||prepared}>{connected?"정정 저장":"정정 요청 준비"}</button>
  </fieldset>
  {prepared&&<p role="status">{connected?"격리 정정 요청 처리 중":"정정 요청 준비 완료 · 실제 저장은 연결되지 않았습니다."}</p>}
 </form>;
}
