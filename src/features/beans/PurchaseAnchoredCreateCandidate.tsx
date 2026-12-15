// Direct purchase rehearsal only. No legacy writer, product registration or LOT creation.
import {useState,type FormEvent} from "react";
import {getLocalDateInputValue,validatePurchase} from "./beanValidation";
import {purchaseInputPreview} from "./purchaseMetrics";
import type {PurchaseRecordView} from "../slice1/slice1Types";
type Props={beanId:string;onSave:(input:Omit<PurchaseRecordView,"id">)=>void};
export default function PurchaseAnchoredCreateCandidate({beanId,onSave}:Props){
 const [open,setOpen]=useState(false),[error,setError]=useState("");
 const [draft,setDraft]=useState({date:getLocalDateInputValue(),quantity:"200",unit:"g",seller:"",product:"",amount:"",currency:"KRW",roastDate:"",bestBefore:"",memo:""});
 const change=(k:keyof typeof draft,v:string)=>{setDraft(d=>({...d,[k]:v}));setError("");};
 const preview=purchaseInputPreview(draft);
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();const message=validatePurchase(draft);
  if(message||!preview||!draft.seller.trim()||!draft.product.trim()||!/^[-A-Za-z0-9_]{1,150}$/.test(beanId)||!/^[A-Z]{3}$/.test(draft.currency)||draft.amount.trim()!==""&&(!/^\d+(?:\.\d+)?$/.test(draft.amount.trim())||Number(draft.amount)>1e12)||draft.roastDate&&draft.roastDate>draft.date){setError(message||"구매량·가격·판매처·상품 및 날짜를 확인해 주세요.");return;}
  onSave({...draft,beanId,coffeeLotId:null,quantity:Number(draft.quantity)});
 }
 if(!open)return <button type="button" className="secondary-action" onClick={()=>setOpen(true)}>신규 구매 등록</button>;
 return <section aria-label="격리 신규 구매 등록">
  <p>시험 전용 직접 구매 · LOT 미연결 · 기존 등록 상품 선택 기능은 별도 통합 예정</p>
  <form className="entry-form" onSubmit={submit}>
   <label>구매일<input type="date" required value={draft.date} onChange={e=>change("date",e.target.value)}/></label>
   <label>구매량<input inputMode="decimal" required value={draft.quantity} onChange={e=>change("quantity",e.target.value)}/></label>
   <label>단위<select value={draft.unit} onChange={e=>change("unit",e.target.value)}><option value="g">g</option><option value="kg">kg</option></select></label>
   <label>판매처명<input required maxLength={200} value={draft.seller} onChange={e=>change("seller",e.target.value)}/></label>
   <label>상품명<input required maxLength={200} value={draft.product} onChange={e=>change("product",e.target.value)}/></label>
   <label>구매가격<input inputMode="decimal" value={draft.amount} onChange={e=>change("amount",e.target.value)}/></label>
   <label>통화<input maxLength={3} required value={draft.currency} onChange={e=>change("currency",e.target.value.toUpperCase())}/></label>
   <label>로스팅일<input type="date" value={draft.roastDate} onChange={e=>change("roastDate",e.target.value)}/></label>
   <label>소비 권장기한<input type="date" value={draft.bestBefore} onChange={e=>change("bestBefore",e.target.value)}/></label>
   <label>메모<textarea maxLength={2000} value={draft.memo} onChange={e=>change("memo",e.target.value)}/></label>
   {preview&&<p>입력 미리보기: {preview.weightG}g · 100g당 {preview.pricePer100?.toLocaleString("ko-KR",{maximumFractionDigits:2})??"미기록"} {draft.currency}</p>}
   {error&&<p role="alert">{error}</p>}
   <button type="submit" className="primary-action">신규 구매 저장</button>
   <button type="button" className="secondary-action" onClick={()=>setOpen(false)}>취소</button>
  </form>
 </section>;
}
