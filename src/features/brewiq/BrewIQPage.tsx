import { useState, type FormEvent } from "react";
import { previewExtractionMassBalance } from "./brewiqRuntime";

const methods=[
 {value:"POUR_OVER",label:"Pour-over"},
 {value:"AEROPRESS",label:"AeroPress"},
 {value:"MOKA_POT",label:"Moka Pot"}
];

export default function BrewIQPage(){
 const [brewMethod,setBrewMethod]=useState("POUR_OVER");
 const [doseG,setDoseG]=useState("15");
 const [waterInputG,setWaterInputG]=useState("225");
 const [beverageMassG,setBeverageMassG]=useState("");
 const [tdsPercent,setTdsPercent]=useState("");
 const [result,setResult]=useState<any>(null);
 const [error,setError]=useState("");

 function calculate(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  try{
   if(!doseG.trim()||!waterInputG.trim())throw new Error("원두량과 투입수량을 입력해 주세요.");
   const next=previewExtractionMassBalance({
    brewMethod,
    doseG:Number(doseG),
    waterInputG:Number(waterInputG),
    measuredBeverageMassG:beverageMassG.trim()?Number(beverageMassG):null,
    measuredTdsPercent:tdsPercent.trim()?Number(tdsPercent):null
   });
   setResult(next);setError("");
  }catch(reason){
   setResult(null);
   setError(reason instanceof Error?reason.message:"분석을 계산하지 못했습니다.");
  }
 }
 const measured=result?.measured??null;
 const prediction=result?.prediction??null;
 return <div className="brewiq-workspace">
  <div className="preview-notice">
   <strong>BrewIQ v0.1 · 모델 검증 전 분석</strong>
   <span>질량수지·실측값·모델 예측값을 구분합니다. 검증된 예측 모델이 연결되기 전에는 EY/TDS 예측 수치를 만들지 않습니다.</span>
  </div>
  <section className="data-panel">
   <div className="panel-heading"><div><p className="eyebrow">EXTRACTION INPUT</p><h2>추출 질량수지 분석</h2></div><span className="count-pill">비저장 분석</span></div>
   <form className="entry-form" onSubmit={calculate}>
    <div className="form-grid two">
     <label>추출 방식<select value={brewMethod} onChange={(event)=>setBrewMethod(event.target.value)}>{methods.map(method=><option key={method.value} value={method.value}>{method.label}</option>)}</select></label>
     <label>원두량 (g)<input inputMode="decimal" value={doseG} onChange={(event)=>setDoseG(event.target.value)} /></label>
    </div>
    <label>물 투입량 (g)<input inputMode="decimal" value={waterInputG} onChange={(event)=>setWaterInputG(event.target.value)} /></label>
    <div className="form-grid two">
     <label>추출액 중량 (g) · 실측 선택<input inputMode="decimal" value={beverageMassG} onChange={(event)=>setBeverageMassG(event.target.value)} placeholder="측정하지 않았다면 비워 둠" /></label>
     <label>TDS (%) · 굴절계 실측 선택<input inputMode="decimal" value={tdsPercent} onChange={(event)=>setTdsPercent(event.target.value)} placeholder="측정하지 않았다면 비워 둠" /></label>
    </div>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <div className="form-actions"><button className="primary-action" type="submit">질량수지 분석</button></div>
   </form>
  </section>
  {result&&<section className="data-panel">
   <div className="panel-heading"><div><p className="eyebrow">CALCULATION RESULT</p><h2>분석 결과</h2></div><span className="count-pill">계산 완료</span></div>
   <div className="recipe-metrics">
    <div><small>물/원두 비율</small><strong>{result.massBalance.waterRatioGPerG.toFixed(3)} : 1</strong></div>
    <div><small>물 투입량</small><strong>{result.massBalance.waterInputG} g</strong></div>
    <div><small>추출액 중량</small><strong>{result.massBalance.measuredBeverageMassG===null?"미측정":result.massBalance.measuredBeverageMassG+" g"}</strong></div>
   </div>
   {result.massBalance.waterMinusBeverageMassG!==null&&<p className="form-guidance">물 투입량 − 추출액 중량: {result.massBalance.waterMinusBeverageMassG} g. 이는 원두 보수량만을 뜻하지 않는 복합 질량 차이입니다.</p>}
   <div className="placeholder-panel">
    <div><p className="eyebrow">MEASURED RESULT</p><h3>실측값</h3>
     {measured?.status==="MEASURED"?<p>실측 TDS {measured.tdsPercent}% · 실측 EY {measured.eyPercent.toFixed(2)}%</p>:
      measured?.status==="MEASURED_TDS_ONLY"?<p>실측 TDS {measured.tdsPercent}% · 추출액 중량이 없어 EY 계산 불가</p>:
      <p>실측 TDS/EY 자료가 입력되지 않았습니다.</p>}
    </div>
   </div>
   <div className="placeholder-panel">
    <div><p className="eyebrow">MODEL PREDICTION</p><h3>모델 예측</h3>
     {prediction?.status==="CALIBRATED_ESTIMATE"?<p>검증 모델 {prediction.modelId} · EY 예측 {prediction.eyPercent.toFixed(2)}%</p>:
      <p>예측 불가: 현재 검증된 {brewMethod} 모델이 연결되지 않았습니다. 임의의 TDS/EY 수치는 표시하지 않습니다.</p>}
    </div>
   </div>
   <p className="form-guidance">현재 결과는 화면에만 표시되며 BrewSession, PredictionSnapshot 또는 CoffeeNote에 저장되지 않습니다.</p>
  </section>}
  <p className="form-guidance">지원 방식: Pour-over, AeroPress, Moka Pot. 정량 EY/TDS 예측은 해당 방식에 대해 데이터와 오차 검증이 완료된 모델만 사용합니다. 물의 미네랄 구성은 이 분석 범위에 포함하지 않습니다.</p>
 </div>;
}
