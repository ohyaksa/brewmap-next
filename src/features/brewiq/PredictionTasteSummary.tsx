import {buildCumulativeTaste} from "./cumulativeTastePreview";
import type {TemporalReview} from "./temporalResearchReview";
import type {TasteReference} from "./basicTastePreview";
const colors={acidity:"#b87019",sweetness:"#25845b",bitterness:"#7653b0"};
export default function PredictionTasteSummary({review,reference}:{review:TemporalReview|null;reference?:TasteReference}){
 const taste=review?buildCumulativeTaste(review,reference?.roast,reference).finalTaste:null;
 return <section className="bm-taste-summary" aria-label="최종 예상 맛 참고 지수">
  <h4>최종 예상 맛 · 희석 전</h4>
  {(["acidity","sweetness","bitterness"] as const).map((key,i)=><div className="bm-taste-row" key={key}><span>{["산미","단맛","쓴맛"][i]}</span><span className="bm-taste-track" aria-hidden="true">{taste&&<span style={{width:(taste[key]/5*100)+"%",backgroundColor:colors[key]}}/>}</span><strong data-summary-taste={key}>{taste?taste[key].toFixed(1):"미산출"}</strong></div>)}
  <p className="form-guidance">0~5 참고 지수 · B 타입 종료값 · 실측 관능점수 아님{reference?" · "+reference.label:" · 원두별 참고 정보 미확인"}</p>
 </section>;
}
