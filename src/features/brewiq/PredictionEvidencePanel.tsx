import {r14Evidence,laterBlendMassCheck,R14_SOURCE,R14_MEASUREMENTS} from "./r14Evidence";
import type {estimatePourReview} from "./pourResearchEstimate";
export default function PredictionEvidencePanel({prediction}:{prediction:NonNullable<ReturnType<typeof estimatePourReview>>}){
 const evidence=r14Evidence(prediction);
 if(!evidence)return null;
 return <details className="bm-comparison"><summary>예측 근거와 적용 범위 (14번 연구)</summary>
  {evidence.kind==="NO_EVIDENCE"?<p className="form-guidance">{evidence.reason}</p>:<>
   <p><strong>{evidence.profile.label} · 관측 {evidence.profile.n}건</strong></p>
   <p>BGC {evidence.profile.coefficient.toFixed(5)} g/g · 관측 범위 {evidence.profile.min.toFixed(4)}~{evidence.profile.max.toFixed(4)} g/g · {evidence.profile.notes}</p>
   {!evidence.withinDose?<p className="form-guidance">현재 원두량은 연구 관측 범위 밖입니다. 외삽값으로만 해석하세요.</p>:<p className="form-guidance">원두량은 관측 범위 안이나 원두·배전도·장비·배수 종료 조건의 일치가 확인된 것은 아닙니다.</p>}
   {evidence.sensitivity&&<p>과거 관측 계수 범위로만 바꿔 계산한 희석 전 음료량: <strong>{evidence.sensitivity.low.toFixed(1)}~{evidence.sensitivity.high.toFixed(1)}g</strong> (민감도 예시, 예측 신뢰구간 아님)</p>}
   {evidence.profile.coefficient===2.20425&&(()=>{const check=laterBlendMassCheck();return <p>14-R 이후 동일 조합·20~25g Blue Bottle 기록 {check.n}건의 음료량 재계산: MAE {check.mae.toFixed(2)}g. 조건 통제·독립 검증은 아니며 자동 보정하지 않습니다.</p>;})()}
  </>}
  <p>EY와 TDS는 실측 검증되지 않은 후보값입니다. 관능 점수는 실측 TDS/EY로 변환하지 않습니다.</p>
  <p><a href={R14_SOURCE} target="_blank" rel="noreferrer">14-R 연구 근거</a> · <a href={R14_MEASUREMENTS} target="_blank" rel="noreferrer">기존 실험 기록</a></p>
 </details>;
}
