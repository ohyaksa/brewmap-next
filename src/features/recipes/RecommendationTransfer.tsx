import {useState} from "react";
import {preferredComponentLabel} from "./preferredVendorBeans";
import {buildRecommendationAnalysis,referenceContactWater,searchWater,type TransferReference} from "./recommendationAnalysis";
import type {AnalysisDraft,RecommendationReference} from "../brewiq/analysisDraft";
const basisLabel:Record<string,string>={legacy_reference_water_not_verified_contact:"레거시 원본 안내값 (접촉수 확인 필요)",derived_reference_calculated:"파생 계산값 (실측 아님)",saved_plan_reference:"저장 계획",reported_measured:"과거 보고 실측",recorded:"과거 기록",recorded_unverified:"실측 미확인",reported_measured_provisional:"잠정 실측",reported_measured_conflict:"측정 충돌",not_recorded:"미기록",planned:"계획"};
export default function RecommendationTransfer({reference:r,onAnalyze,onCancel}:{reference:TransferReference;onAnalyze:(draft:AnalysisDraft)=>void;onCancel:()=>void}){
 const [dose,setDose]=useState(String(r.searchDoseG)),[water,setWater]=useState("");
 const [mode,setMode]=useState<RecommendationReference["transferMode"]>("manual_adjustment");
 const [confirmed,setConfirmed]=useState(false),[error,setError]=useState("");
 const originalWater=referenceContactWater(r),requestedWater=searchWater(r);
 const edit=()=>{setMode("manual_adjustment");setConfirmed(false);setError("");};
 function applyReference(){if(originalWater===null)return;setDose(String(r.originalDoseG));setWater(String(originalWater));setMode("confirmed_reference");setConfirmed(false);setError("");}
 function applySearch(){if(requestedWater===null)return;setDose(String(r.searchDoseG));setWater(String(requestedWater));setMode("confirmed_search");setConfirmed(false);setError("");}
 return <section className="recipe-detail">
  <h3>추천 조건 → BrewIQ</h3><strong>{r.name}</strong>
  <p>추천 BRI {r.bri.toFixed(1)} · 유사도 {r.similarity.toFixed(1)}% · 참고 분석만 가능</p>
  <p>원본 원두량 {r.originalDoseG}g · 원본 물량 {r.originalWater.value===null?"미기록":String(r.originalWater.value)+" "+(r.originalWater.unit??"단위 미확인")} ({basisLabel[r.originalWater.basis]??r.originalWater.basis})</p>
  <p>{r.originalConditionsNote}</p>
  <p>원본 원두 구성: {r.originalBeanScope==="general_applicable"?"일반 적용 참고":r.originalComponents.map(x=>x.beanKey+" "+x.ratioBp/100+"%").join(" / ")}</p>
  <p>새 분석 원두 구성: {r.selectedComponents.map(x=>preferredComponentLabel(x.beanKey)+" "+x.ratioBp/100+"%").join(" / ")}</p>
  <p className="form-guidance">새 분석에는 검색에서 선택한 원두 구성을 사용합니다. 후보의 원두 구성과 다를 수 있습니다. 물량을 선택하거나 직접 입력하세요. 과거 물량의 mL를 g으로 환산하지 않습니다.</p>
  <div className="form-actions">
   <button type="button" className="secondary-action" disabled={originalWater===null} onClick={applyReference}>후보의 원두량·물량 사용</button>
   <button type="button" className="secondary-action" disabled={requestedWater===null} onClick={applySearch}>검색 조건으로 물량 계산</button>
  </div>
  <form className="entry-form" onSubmit={e=>{e.preventDefault();try{onAnalyze(buildRecommendationAnalysis(r,{doseG:dose,contactWaterG:water,confirmed,transferMode:mode}));}catch(reason){setError(reason instanceof Error?reason.message:"분석 조건을 확인해 주세요.");}}}>
   <div className="form-grid two">
    <label>새 분석 원두량 (g)<input inputMode="decimal" value={dose} onChange={e=>{setDose(e.target.value);edit();}}/></label>
    <label>새 분석 접촉수량 (g)<input inputMode="decimal" value={water} onChange={e=>{setWater(e.target.value);edit();}} placeholder="직접 확인 또는 입력"/></label>
   </div>
   <label><input type="checkbox" checked={confirmed} onChange={e=>{setConfirmed(e.target.checked);setError("");}}/> 새 원두 구성과 접촉수량을 확인했습니다. 바이패스 물량·시간·분쇄도 등은 아직 미확정입니다.</label>
   {error&&<p role="alert" className="form-error">{error}</p>}
   <div className="form-actions"><button type="submit" className="primary-action" disabled={!confirmed}>확인 후 BrewIQ 분석</button><button type="button" className="secondary-action" onClick={onCancel}>선택 취소</button></div>
  </form>
  <p className="form-guidance">원본 레시피 및 기록은 변경하지 않습니다. 이 입력은 저장·실행 승인이나 예측 모델 검증을 뜻하지 않습니다.</p>
 </section>;
}
