import {useState} from "react";
import {ACTIVE_BEAN_OPTIONS} from "../recipes/activeBeanOptions";
import {beanSearchKey,preferredBeanLabel} from "../recipes/preferredVendorBeans";
import {buildReviewComposition,reviewDoseAllocation} from "../recipes/reviewComposition";
import type {Component} from "../recipes/recipeSimilarity";
const choices=ACTIVE_BEAN_OPTIONS.map(b=>({key:beanSearchKey(b.key),label:preferredBeanLabel(b.key,b.name)}));
export type ManualComposition=Readonly<{components:readonly Component[];valid:boolean}>;
export default function ManualBlendReview({dose,onChange}:{dose:string;onChange:(x:ManualComposition|null)=>void}){
 const [enabled,setEnabled]=useState(false),[first,setFirst]=useState(choices[0].key),[second,setSecond]=useState(""),[third,setThird]=useState(""),[secondPct,setSecondPct]=useState("25"),[thirdPct,setThirdPct]=useState("15");
 const derive=(a:string,b:string,c:string,p:string,q:string)=>{try{return {valid:true,components:buildReviewComposition(a,[...(b?[{key:b,percent:p}]:[]),...(c?[{key:c,percent:q}]:[])],choices.map(x=>x.key))};}catch{return {valid:false,components:[]};}};
 const current=derive(first,second,third,secondPct,thirdPct);
 const change=(a:string,b:string,c:string,p:string,q:string)=>{setFirst(a);setSecond(b);setThird(c);setSecondPct(p);setThirdPct(q);onChange(derive(a,b,c,p,q));};
 const mass=Number(dose);
 const rows=current.valid&&Number.isFinite(mass)&&mass>0?reviewDoseAllocation(mass,current.components):[];
 const selectedLabel=(key:string)=>choices.find(x=>x.key===key)?.label??"";
 return <section className="bm-iq-blend">
  <label className="bm-iq-toggle"><input type="checkbox" checked={enabled} onChange={e=>{setEnabled(e.target.checked);onChange(e.target.checked?current:null);}}/><span><strong>원두 구성 직접 선택</strong><small>단일 원두 또는 블렌딩 · 연구용</small></span></label>
  {enabled&&<div className="bm-iq-blend-body">
   <p className="form-guidance">카탈로그 참고 원두 · 실제 구매/LOT 선택 아님</p>
   <label>첫 원두<select value={first} onChange={e=>change(e.target.value,second,third,secondPct,thirdPct)}>{choices.map(x=><option key={x.key} value={x.key}>{x.label}</option>)}</select><small className="bm-iq-bean-name">{selectedLabel(first)}</small></label>
   <label>두 번째 원두<select value={second} onChange={e=>change(first,e.target.value,e.target.value?third:"",secondPct,thirdPct)}><option value="">단일 원두</option>{choices.filter(x=>x.key!==first).map(x=><option key={x.key} value={x.key}>{x.label}</option>)}</select>{second&&<small className="bm-iq-bean-name">{selectedLabel(second)}</small>}</label>
   {second&&<><div className="bm-iq-pair"><label>두 번째 원두 비율 (%)<input inputMode="decimal" value={secondPct} onChange={e=>change(first,second,third,e.target.value,thirdPct)}/></label><div className="bm-iq-share"><small>첫 원두</small><strong>{current.valid?current.components[0].ratioBp/100+"%":"미확정"}</strong></div></div><details className="bm-iq-disclosure" open={third?true:undefined}><summary>세 번째 원두 {third?"· 선택됨":"(선택)"}</summary><label>세 번째 원두<select value={third} onChange={e=>change(first,second,e.target.value,secondPct,thirdPct)}><option value="">두 원두</option>{choices.filter(x=>x.key!==first&&x.key!==second).map(x=><option key={x.key} value={x.key}>{x.label}</option>)}</select>{third&&<small className="bm-iq-bean-name">{selectedLabel(third)}</small>}</label>{third&&<label>세 번째 원두 비율 (%)<input inputMode="decimal" value={thirdPct} onChange={e=>change(first,second,third,secondPct,e.target.value)}/></label>}</details></>}
   {!current.valid?<p role="alert">원두 중복 또는 배합비를 확인해 주세요.</p>:<div className="bm-iq-blend-summary">{rows.map((x,i)=><div key={x.beanKey}><span>{i+1}번 원두</span><strong>{x.ratioBp/100}% · {x.plannedDoseG.toFixed(3)}g</strong></div>)}</div>}
   <details className="bm-iq-disclosure"><summary>원두 구성 분석 범위</summary><p className="form-guidance">기존 연구 프로파일과 정확하게 일치하는 제한된 조합 외에는 일반 모델을 사용합니다. 임의의 품종/배전도/블렌드 보정은 적용하지 않습니다. 공식 구매/LOT 식별을 대신하지 않으며 미리보기 전용입니다. 실제 서버 실행은 차단합니다.</p></details>
  </div>}
 </section>;
}
