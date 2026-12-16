import {useState} from "react";
import {purchaseMetrics} from "../beans/purchaseMetrics";
import type {PurchaseRecordView} from "../slice1/slice1Types";
import {buildPurchasedSelection,type PurchasedBrewSelection,type PurchasedDoseInput} from "./purchasedBrewSelection";
// Controlled draft inputs. Parent must load verified owner-library rows and
// invalidate the prediction on every edit. No network or start action here.
export default function PurchasedBrewSelector({rows,inputs,totalDoseG,onChange,disabled=false,showVerifiedPurchase=false}:{showVerifiedPurchase?:boolean;rows:readonly PurchaseRecordView[];inputs:readonly PurchasedDoseInput[];totalDoseG:number;onChange:(inputs:PurchasedDoseInput[])=>void;disabled?:boolean}){
 const [search,setSearch]=useState("");
 let selection:PurchasedBrewSelection|null=null;
 try{selection=buildPurchasedSelection(rows,inputs,totalDoseG);}catch{/* Invalid drafts remain editable. */}
 const update=(i:number,patch:Partial<PurchasedDoseInput>)=>onChange(inputs.map((v,j)=>i===j?{...v,...patch}:{...v}));
 const label=(p:PurchaseRecordView)=>[p.product||p.beanId,p.seller,p.date,p.coffeeLotId?"LOT "+p.coffeeLotId:"LOT 미기록",...(showVerifiedPurchase?["유효 구매량 "+p.quantity+" "+p.unit,purchaseMetrics(p).pricePer100===null?"100g당 미기록":"100g당 "+purchaseMetrics(p).pricePer100!.toLocaleString("ko-KR",{maximumFractionDigits:2})+" "+p.currency]:[])].filter(Boolean).join(" · ");
 const choices=(i:number)=>rows.filter(p=>p.id===inputs[i].purchaseId||(!inputs.some((v,j)=>j!==i&&v.purchaseId===p.id)&&(!search.trim()||label(p).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))));
 return <section className="iq-card" aria-label="실제 구매 원두 구성">
  <h3>실제 구매 원두 구성</h3><p>구매 기록에서 원두를 선택하고 계획 중량을 입력하세요. 총 원두량 {totalDoseG}g과 일치해야 합니다. 재고 사용량이나 실측 중량은 아닙니다.</p>
  <label>구매 원두 검색<input type="search" value={search} onChange={e=>setSearch(e.target.value)} disabled={disabled}/></label>
  {rows.length===0&&<p>확인된 구매 기록이 없습니다.</p>}
  {inputs.map((v,i)=><div className="form-grid two" key={i}>
   <label>{i+1}번 구매 원두<select aria-label={`${i+1}번 구매 원두`} value={v.purchaseId} onChange={e=>update(i,{purchaseId:e.target.value})} disabled={disabled}><option value="">선택</option>{choices(i).map(p=><option value={p.id} key={p.id}>{label(p)}</option>)}</select></label>
   <label>{i+1}번 계획 중량 (g)<input aria-label={`${i+1}번 계획 중량 (g)`} inputMode="decimal" value={v.doseText} onChange={e=>update(i,{doseText:e.target.value})} disabled={disabled}/></label>
   {inputs.length>1&&<button type="button" disabled={disabled} onClick={()=>onChange(inputs.filter((_,j)=>j!==i).map(x=>({...x})))}>{i+1}번 원두 제거</button>}
  </div>)}
  <button type="button" disabled={disabled||inputs.length>=3} onClick={()=>onChange([...inputs,{purchaseId:"",doseText:""}])}>구매 원두 추가</button>
  {selection?<div role="status">{selection.components.map(c=><p key={c.componentId}>{rows.find(p=>p.id===c.purchaseRecordId)?.product||c.beanId} · {c.doseG.toFixed(1)}g · {(c.ratioBp/100).toFixed(2)}% · {c.lotId?"LOT "+c.lotId:"LOT 미기록"}</p>)}<strong>합계 {selection.totalDoseG.toFixed(1)}g · 100%</strong></div>:<p role="alert">구매 원두와 0.1g 단위 중량 합계를 확인해 주세요.</p>}
 </section>;
}
