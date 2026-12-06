import PredictionEvidencePanel from "../brewiq/PredictionEvidencePanel";
import PredictionTasteSummary from "../brewiq/PredictionTasteSummary";
import {useId} from "react";
import type {TasteReference} from "../brewiq/basicTastePreview";
import type {estimatePourReview} from "../brewiq/pourResearchEstimate";
import type {TemporalReview} from "../brewiq/temporalResearchReview";
import TemporalResearchGraphs from "../brewiq/TemporalResearchGraphs";
type Prediction=NonNullable<ReturnType<typeof estimatePourReview>>;

const fmt=(n:number|null,d:number,unit:string)=>n===null?"미확정":n.toFixed(d)+unit;
export function goldenCupCoordinates(ey:number,tds:number|null){
 if(!Number.isFinite(ey)||ey<0||tds===null||!Number.isFinite(tds)||tds<=0)return null;
 // Extend axes for outlying predictions rather than silently clamp the point.
 const xmin=Math.min(14,Math.floor(ey)-1),xmax=Math.max(26,Math.ceil(ey)+1);
 const ymin=Math.max(0,Math.min(.6,Math.floor(tds*10)/10-.1)),ymax=Math.max(2,Math.ceil(tds*10)/10+.1);
 const x=(n:number)=>42+(n-xmin)/(xmax-xmin)*266;
 const y=(n:number)=>153-(n-ymin)/(ymax-ymin)*128;
 return {xmin,xmax,ymin,ymax,x,y,point:{x:x(ey),y:y(tds)},band:{x:x(18),y:y(1.35),width:x(22)-x(18),height:y(1.15)-y(1.35)}};
}

export default function QuickPredictionOverview({prediction:p,temporal,reference,detailed=false,expandResearch=false}:{prediction:Prediction;temporal:TemporalReview|null;reference?:TasteReference;detailed?:boolean;expandResearch?:boolean}){
 const id=useId();
 const chart=goldenCupCoordinates(p.eyPercent,p.tdsFinalPercent);
 // Refuse a mismatched time series instead of displaying another plan's values.
 const review=temporal?.endpoint.modelId===p.modelId&&temporal.endpoint.eyPercent===p.eyPercent&&temporal.endpoint.tdsFinalPercent===p.tdsFinalPercent&&temporal.endpoint.beverageFinalG===p.beverageFinalG?temporal:null;
 const verdict=p.goldenCupReference===null?"미확정":p.goldenCupReference?"참고 범위 내":"참고 범위 밖";
 return <section className="qb-prediction-overview" aria-label="빠른 추출 예상 결과">
  <h4>예상 추출 결과</h4>
  <div className="qb-prediction-grid">
   <div><small>{detailed?"예상 최종 TDS":"최종 TDS"}</small><strong data-quick-tds>{fmt(p.tdsFinalPercent,2,"%")}</strong></div>
   <div><small>{detailed?"예상 EY":"EY"}</small><strong data-quick-ey>{fmt(p.eyPercent,2,"%")}</strong></div>
   <div><small>{detailed?"예상 최종 음료량":"최종 음료량"}</small><strong data-quick-cup>{fmt(p.beverageFinalG,1,"g")}</strong></div>
  </div>
  <p className="qb-model-label">{detailed?"미보정 추정값":"미보정 연구 추정"} · {p.eyBasis==="EMPIRICAL_CANDIDATE"?"경험식":"19.6% 기준 가정"}</p>
  <p className="qb-golden-label"><strong>Golden Cup · {verdict}</strong><small>EY 18~22% / TDS 1.15~1.35% 참고 범위 · 맛의 우열 판정 아님</small></p>
  <PredictionTasteSummary review={review} reference={reference}/>
  <PredictionEvidencePanel prediction={p}/>
  <details open={expandResearch||undefined}><summary>예측 그래프 및 계산 근거</summary>
   {chart?<svg role="img" aria-labelledby={id} viewBox="0 0 320 184" className="qb-golden-chart">
    <title id={id}>최종 TDS와 EY 예상점 및 전통 Golden Cup 참고 범위</title>
    {[chart.xmin,18,20,22,chart.xmax].filter((v,i,a)=>a.indexOf(v)===i).map(v=><g key={v}><line x1={chart.x(v)} x2={chart.x(v)} y1="25" y2="153" stroke="currentColor" opacity=".12"/><text x={chart.x(v)} y="166" textAnchor="middle" fontSize="10" fill="currentColor">{v}</text></g>)}
    {[chart.ymin,1.15,1.35,chart.ymax].filter((v,i,a)=>a.indexOf(v)===i).map(v=><g key={v}><line x1="42" x2="308" y1={chart.y(v)} y2={chart.y(v)} stroke="currentColor" opacity=".12"/><text x="36" y={chart.y(v)+3} textAnchor="end" fontSize="9" fill="currentColor">{v.toFixed(2)}</text></g>)}
    <rect {...chart.band} fill="#729782" fillOpacity=".22" stroke="#52785e"/>
    <path d="M42 25V153H308" stroke="currentColor" opacity=".65" fill="none"/>
    <text x="8" y="15" fontSize="10" fill="currentColor">TDS (%)</text><text x="175" y="180" fontSize="10" textAnchor="middle" fill="currentColor">EY (%)</text>
    <circle data-predicted-point cx={chart.point.x} cy={chart.point.y} r="5.5" fill="#8b542e" stroke="#fff" strokeWidth="1.5"/>
   </svg>:<p>최종 TDS가 미확정이므로 예상점은 표시하지 않습니다.</p>}
   <div className="qb-prediction-grid">
    <div><small>희석 전 TDS</small><strong>{fmt(p.tdsBeforeBypassPercent,2,"%")}</strong></div>
    <div><small>희석 전 음료</small><strong>{fmt(p.beverageBeforeBypassG,1,"g")}</strong></div>
    <div><small>용출 고형분</small><strong>{fmt(p.solidsG,2,"g")}</strong></div>
   </div>
   <p className="form-guidance">{p.modelId} · {p.bgcBasis}</p>
   {p.notes.map(n=><p className="form-guidance" key={n}>{n}</p>)}
   {review?<TemporalResearchGraphs key={reference?.label??"generic"} review={review} reference={reference} lockRoast/>:<p>시간별 예상값 미확정</p>}
   <p className="form-guidance">맛은 원두·배전도 참고 표현을 반영한 상대 추세만 표시합니다. 원두별 최종 관능점수는 검증된 보정 모델이 마련되기 전에는 산출하지 않습니다.</p>
  </details>
 </section>;
}
