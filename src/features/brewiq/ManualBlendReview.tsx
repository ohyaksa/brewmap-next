import {useState} from "react";
import {ACTIVE_BEAN_OPTIONS} from "../recipes/activeBeanOptions";
import {beanSearchKey,preferredBeanLabel} from "../recipes/preferredVendorBeans";
import {buildReviewComposition,reviewDoseAllocation} from "../recipes/reviewComposition";
import type {Component} from "../recipes/recipeSimilarity";
const choices=ACTIVE_BEAN_OPTIONS.map(b=>({key:beanSearchKey(b.key),label:preferredBeanLabel(b.key,b.name)}));
export type ManualComposition=Readonly<{components:readonly Component[];valid:boolean}>;
export default function ManualBlendReview({dose,onChange,referenceLabel}:{dose:string;referenceLabel?:string;onChange:(x:ManualComposition|null)=>void}){
 const [enabled,setEnabled]=useState(false),[first,setFirst]=useState(choices[0].key),[second,setSecond]=useState(""),[third,setThird]=useState(""),[secondPct,setSecondPct]=useState("25"),[thirdPct,setThirdPct]=useState("15");
 const derive=(a:string,b:string,c:string,p:string,q:string)=>{try{return {valid:true,components:buildReviewComposition(a,[...(b?[{key:b,percent:p}]:[]),...(c?[{key:c,percent:q}]:[])],choices.map(x=>x.key))};}catch{return {valid:false,components:[]};}};
 const current=derive(first,second,third,secondPct,thirdPct);
 const change=(a:string,b:string,c:string,p:string,q:string)=>{setFirst(a);setSecond(b);setThird(c);setSecondPct(p);setThirdPct(q);onChange(derive(a,b,c,p,q));};
 const mass=Number(dose);
 const rows=current.valid&&Number.isFinite(mass)&&mass>0?reviewDoseAllocation(mass,current.components):[];
 const [editing,setEditing]=useState(false);
 const [search,setSearch]=useState("");
 const filtered=(selected:string,excluded:string[])=>choices.filter(x=>x.key===selected||(!excluded.includes(x.key)&&(!search.trim()||x.label.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))));
 return <section className="iq-card iq-beans">
  <div className="iq-heading"><h3>원두 구성</h3><button type="button" className="iq-small-action" aria-expanded={editing} onClick={()=>setEditing(x=>!x)}>{editing?"접기":enabled?"변경":"선택"}</button></div>
  {enabled&&current.valid?<div className="iq-bean-summary">{current.components.map(x=><div key={x.beanKey}><span>{choices.find(b=>b.key===x.beanKey)?.label??x.beanKey}</span><strong>{x.ratioBp/100}%</strong><small>{rows.find(r=>r.beanKey===x.beanKey)?.plannedDoseG.toFixed(3)??"—"}g</small></div>)}</div>:<p className="iq-muted">{enabled?"원두 구성 확인 필요" :referenceLabel?referenceLabel+" · 원두 참고, 배합 미확정":"일반 원두 모델 · 카탈로그 원두 선택 가능"}</p>}
  {enabled&&!current.valid&&<p role="alert">원두 중복 또는 배합비를 확인해 주세요.</p>}
  {editing&&<div className="iq-bean-editor">
   <button type="button" className="iq-toggle" aria-pressed={enabled} onClick={()=>{setEnabled(!enabled);onChange(!enabled?current:null);}}>원두 구성 직접 선택 <span>{enabled?"ON":"OFF"}</span></button>
   {enabled&&<><label>원두 검색<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="원두 이름 검색"/></label>
   <div className="iq-bean-fields"><label>첫 원두<select aria-label="첫 원두" value={first} onChange={e=>change(e.target.value,second,third,secondPct,thirdPct)}>{filtered(first,[second,third]).map(x=><option key={x.key} value={x.key}>{x.label}</option>)}</select><small>{choices.find(x=>x.key===first)?.label}</small></label>
   <div className="iq-blend-row"><label>두 번째 원두<select aria-label="두 번째 원두" value={second} onChange={e=>change(first,e.target.value,e.target.value?third:"",secondPct,thirdPct)}><option value="">단일 원두</option>{filtered(second,[first,third]).map(x=><option key={x.key} value={x.key}>{x.label}</option>)}</select>{second&&<small>{choices.find(x=>x.key===second)?.label}</small>}</label>{second&&<label>두 번째 원두 비율 (%)<input inputMode="decimal" value={secondPct} onChange={e=>change(first,second,third,e.target.value,thirdPct)}/></label>}</div>
   {second&&<div className="iq-blend-row"><label>세 번째 원두<select aria-label="세 번째 원두" value={third} onChange={e=>change(first,second,e.target.value,secondPct,thirdPct)}><option value="">두 원두</option>{filtered(third,[first,second]).map(x=><option key={x.key} value={x.key}>{x.label}</option>)}</select>{third&&<small>{choices.find(x=>x.key===third)?.label}</small>}</label>{third&&<label>세 번째 원두 비율 (%)<input inputMode="decimal" value={thirdPct} onChange={e=>change(first,second,third,secondPct,e.target.value)}/></label>}</div>}</div>
   <details className="iq-help"><summary>원두 구성 참고 안내</summary><p>카탈로그 참고 원두이며 구매/LOT 및 실제 Session 원두 식별이 아닙니다. 기존 연구 프로파일과 일치하는 제한된 조합 외에는 일반 모델을 사용합니다. 이 입력은 미리보기 전용이며 실제 서버 실행은 차단합니다.</p></details></>}
  </div>}
 </section>;
}
