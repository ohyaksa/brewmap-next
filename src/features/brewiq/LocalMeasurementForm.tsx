import {useState} from "react";
import {emptyActualInput,reviewActualInput,type ActualInput} from "../brewmotion/actualResultDraft";
import type {CalibrationPlan,LocalObservation} from "./localCalibration";
export default function LocalMeasurementForm({plan,id,onSave}:{plan:CalibrationPlan;id:string;onSave:(r:LocalObservation)=>void}){
 const [input,setInput]=useState(emptyActualInput),[confirmed,setConfirmed]=useState(false),[protocol,setProtocol]=useState(""),[saved,setSaved]=useState(false),[error,setError]=useState("");
 let actual:ReturnType<typeof reviewActualInput>|null=null;
 try{actual=reviewActualInput(input);}catch{/* Invalid input is not a measurement. */}
 const fields=[["doseG","실제 원두량 (g)",plan.doseG],["contactWaterG","실제 접촉수량 (g)",plan.waterG],["bypassWaterG","실제 바이패스 (g)",plan.bypassG],["beverageG","최종 음료 중량 (g)",plan.prediction.cup],["tdsPercent","실측 TDS (%)",plan.prediction.tds]] as const;
 return <details className="recipe-detail"><summary>실측 결과 기록 (선택)</summary><p>실제로 측정한 값만 입력합니다. 계획값과 예측값을 자동 입력하지 않습니다. 이 기기의 연구 기록이며 공식 서버 Session은 아닙니다.</p>
 <div className="form-grid two">{fields.map(([k,label,planned])=><label key={k}>{label}<input inputMode="decimal" value={input[k]} disabled={saved} onChange={e=>setInput(s=>({...s,[k]:e.target.value}))}/><small>계획/예측: {planned===null?"미확정":Number(planned.toFixed(3))}</small></label>)}</div>
 <p>실측 기반 EY: {actual?.eyPercent?.toFixed(2)??"미산출"}%</p>
 <label>측정기·측정 방법 (TDS 보정 검토 시 필요)<input maxLength={300} value={protocol} disabled={saved} onChange={e=>setProtocol(e.target.value)} placeholder="굴절계 모델, 교정, 시료 처리 등"/></label>
 <label><input type="checkbox" checked={confirmed} disabled={saved} onChange={e=>setConfirmed(e.target.checked)}/> 선택한 원두·장비·분쇄도·수온·시간·주입 계획대로 실제 추출했음을 확인합니다.</label>
 <p className="form-guidance">원두량·접촉수·바이패스가 계획과 일치하고 위 확인이 있는 기록만 동일 조건 오차 분석에 사용합니다. TDS가 없으면 EY를 추정하지 않습니다.</p>
 <label>실측 메모<textarea maxLength={2000} value={input.memo} disabled={saved} onChange={e=>setInput(s=>({...s,memo:e.target.value}))}/></label>
 <button type="button" className="primary-action" disabled={saved||!actual||(actual.beverageG===null&&actual.tdsPercent===null)} onClick={()=>{try{onSave({version:1,id,at:new Date().toISOString(),plan,actual:input,conditionsConfirmed:confirmed,protocol:protocol.trim()});setSaved(true);setError("");}catch(e){setError(e instanceof Error?e.message:"기록 저장 실패");}}}>{saved?"기기 연구 기록 저장 완료":"실측값 기기에 저장"}</button>{error&&<p role="alert">{error}</p>}
 </details>;
}
