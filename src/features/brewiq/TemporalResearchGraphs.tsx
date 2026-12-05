import {useMemo,useState} from "react";
import {projectResearchAtTime,type TemporalReview} from "./temporalResearchReview";
import {TASTE_ROASTS,type TasteReference,type TasteRoast} from "./basicTastePreview";
import {buildCumulativeTaste,cumulativeTasteAt,CUMULATIVE_TASTE_MODEL_ID} from "./cumulativeTastePreview";
const colors={acidity:"#b87019",sweetness:"#25845b",bitterness:"#7653b0"};
export default function TemporalResearchGraphs({review,reference,elapsedS,lockRoast=false}:{review:TemporalReview;reference?:TasteReference;elapsedS?:number;lockRoast?:boolean}){
 const [selected,setSelected]=useState(review.points.length-1);
 const [override,setOverride]=useState<TasteRoast|null>(null);
 const roast=(lockRoast?null:override)??reference?.roast??"unknown";
 const model=useMemo(()=>buildCumulativeTaste(review,roast,reference),[review,roast,reference]);
 const selectedPoint=review.points[Math.min(selected,review.points.length-1)];
 const seconds=elapsedS===undefined?selectedPoint.seconds:Math.max(0,Math.min(review.durationS,elapsedS));
 const p=review.points.find(v=>v.seconds>=seconds)??review.points.at(-1)!;
 const x=(s:number)=>38+s/review.durationS*270;
 const projection=projectResearchAtTime(review,seconds)!;
 const displayTaste=cumulativeTasteAt(model,seconds);
 const targetAvailable=review.points.every(v=>v.targetWaterG!==null);
 const max=Math.max(review.points.at(-1)!.cupMassG,targetAvailable?review.contactWaterG:0)||1;
 const massY=(g:number)=>132-110*g/max;
 const tasteY=(v:number)=>132-110*v/5;
 const flow=review.points.slice(1).map((v,i)=>({start:review.points[i].seconds,end:v.seconds,inflow:v.targetWaterG===null||review.points[i].targetWaterG===null?null:Math.max(0,(v.targetWaterG-review.points[i].targetWaterG!)/(v.seconds-review.points[i].seconds)),outflow:v.cupFlowGPerS}));
 const flowMax=Math.max(1,...flow.flatMap(p=>[p.inflow??0,p.outflow]));
 const flowY=(g:number)=>132-110*g/flowMax;
 const shade=()=>flow.filter(p=>(p.inflow??0)>0).map(p=><rect key={p.start} x={x(p.start)} y="22" width={x(p.end)-x(p.start)} height="110" fill="#b8dff4" opacity=".32"/>);
 const flowLine=(key:"inflow"|"outflow")=>flow.flatMap(p=>p[key]===null?[]:[x(p.start)+","+flowY(p[key]!),x(p.end)+","+flowY(p[key]!)]).join(" ");
 const lines=(key:"acidity"|"sweetness"|"bitterness")=>{
  // Sample the same continuous mass-weighted projection as the cursor. Zero
  // discharge stays horizontal; do not use spline overshoot.
  const times=new Set(review.points.map(p=>p.seconds));
  for(let t=0;t<review.durationS;t+=Math.max(1,review.durationS/300))times.add(t);
  return [...times].sort((a,b)=>a-b).flatMap(t=>{const taste=cumulativeTasteAt(model,t);return taste?[x(t)+","+tasteY(taste[key])]:[];}).join(" ");
 };
 const axes=(top:string)=><><path d="M38 22 V132 H308" stroke="currentColor" opacity=".6" fill="none"/><text x="2" y="18" fontSize="10" fill="currentColor">{top}</text><text x="38" y="148" fontSize="10" fill="currentColor">0초</text><text x="308" y="148" textAnchor="end" fontSize="10" fill="currentColor">{review.durationS}초</text><line x1={x(seconds)} x2={x(seconds)} y1="22" y2="132" stroke="currentColor" strokeDasharray="3 3" opacity=".4"/></>;
 return <section className="recipe-detail" aria-label="시간별 연구 추정">
  <h3>공통 시간축 · 목표 주입량 / 예상 추출액 (희석 전)</h3>
  <svg role="img" aria-label="시간별 예상 누적 추출액 그래프" viewBox="0 0 320 154" style={{width:"100%",maxWidth:520}}>{axes(max.toFixed(1)+"g")}{targetAvailable&&<><polyline points={review.points.map(v=>x(v.seconds)+","+massY(v.targetWaterG!)).join(" ")} fill="none" stroke="#a26c36" strokeWidth="2.5" strokeDasharray="5 3"/><circle cx={x(seconds)} cy={massY(projection.targetWaterG!)} r="3" fill="#a26c36"/></>}<polyline points={review.points.map(v=>x(v.seconds)+","+massY(v.cupMassG)).join(" ")} fill="none" stroke="#367eaa" strokeWidth="2.5"/><circle cx={x(seconds)} cy={massY(projection.expectedCupG)} r="3.5" fill="#367eaa"/></svg>
  <p style={{display:"flex",gap:12,flexWrap:"wrap"}}>{targetAvailable&&<span style={{color:"#a26c36"}}>– – 목표 누적 주입량</span>}<span style={{color:"#367eaa"}}>━ 예상 누적 추출액</span></p>
  {!targetAvailable&&<p className="form-guidance">Clever 접촉수 {review.contactWaterG}g · 물 투입 시각이 미확정이므로 목표 주입곡선은 미표시합니다.</p>}
  <h3>시간별 목표 주입 / 예상 배출 유속</h3>
  <svg role="img" aria-label="시간별 주입 및 배출 유속 그래프" viewBox="0 0 320 154" style={{width:"100%",maxWidth:520}}>{shade()}{axes(flowMax.toFixed(1)+"g/s")}{targetAvailable&&<polyline points={flowLine("inflow")} fill="none" stroke="#367eaa" strokeWidth="2" strokeLinejoin="round"/>}<polyline points={flowLine("outflow")} fill="none" stroke="#79512d" strokeWidth="2.5" strokeLinejoin="round"/></svg>
  <p className="form-guidance">파랑: 목표 주입 유속 · 갈색: 예상 배출 유속 · 연한 파랑 배경: 주입 구간. 배수는 미보정 가정이며 실측값이 아닙니다.</p>
  <h3>B 타입 · 시간별 누적 예상 맛 (0~5)</h3>
  <p className="form-guidance">현재까지 서버에 회수한 커피의 참고 맛 지수입니다. 최초 배출 전 미산출. 추가 배출량이 0이면 점수가 유지됩니다. 기존 구간 맛 지수를 질량 가중한 잠정 표시 모델이며 검증된 성분 농도·관능 점수가 아닙니다. 바이패스 희석 전 기준입니다.</p>
  {elapsedS===undefined&&!lockRoast&&<label>배전도 참고 시나리오<select value={roast} onChange={e=>setOverride(e.target.value as TasteRoast)}>{TASTE_ROASTS.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>}
  <p className="form-guidance">{reference?reference.label+" · "+(reference.notes.length?reference.notes.join(" / "):"향미 참고 정보 없음"):"원두별 향미 정보 미확인"} · 실제 구매 배전도 또는 관능점수가 아니며 TDS/EY에는 반영하지 않습니다.</p>
  <svg role="img" aria-label="시간별 산미 단맛 쓴맛 상대 경향 그래프" viewBox="0 0 320 154" style={{width:"100%",maxWidth:520}}>{shade()}{axes("5")}{[0,1,2,3,4].map(v=><g key={v}><line x1="38" x2="308" y1={tasteY(v)} y2={tasteY(v)} stroke="currentColor" opacity=".1"/><text x="30" y={tasteY(v)+3} textAnchor="end" fontSize="9" fill="currentColor">{v}</text></g>)}{(["acidity","sweetness","bitterness"] as const).map(k=><polyline key={k} data-taste-trend={k} points={lines(k)} fill="none" stroke={colors[k]} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"/>)}{displayTaste&&(["acidity","sweetness","bitterness"] as const).map(k=><circle key={k} cx={x(seconds)} cy={tasteY(displayTaste[k])} r="3" fill={colors[k]}/>)}</svg>
  <p style={{display:"flex",gap:12,flexWrap:"wrap"}}><span style={{color:colors.acidity}}>● 산미</span><span style={{color:colors.sweetness}}>● 단맛</span><span style={{color:colors.bitterness}}>● 쓴맛</span></p>
  <div className="recipe-metrics">{(["acidity","sweetness","bitterness"] as const).map((k,i)=><div key={k}><small>최종 예상 {["산미","단맛","쓴맛"][i]} (희석 전)</small><strong data-final-taste={k}>{model.finalTaste?.[k].toFixed(1)??"미산출"}</strong></div>)}</div>
  {elapsedS===undefined?<label>시간별 예상값 확인 ({seconds}초)<input type="range" min="0" max={review.points.length-1} step="1" value={Math.min(selected,review.points.length-1)} onChange={e=>setSelected(Number(e.target.value))}/></label>:<p>추출 모션 시간 {seconds.toFixed(1)}초</p>}
  <div className="recipe-metrics"><div><small>목표 누적 주입량</small><strong>{projection.targetWaterG===null?"미확정":projection.targetWaterG.toFixed(1)+" g"}</strong></div><div><small>실제 누적 주입량</small><strong>저울 미연결</strong></div><div><small>누적 예상 추출액</small><strong>{projection.expectedCupG.toFixed(1)} g</strong></div><div><small>직전 구간 배출량</small><strong>{p.deltaCupG.toFixed(1)} g</strong></div><div><small>구간 평균 배출속도</small><strong>{projection.expectedIntervalFlowGPerS.toFixed(2)} g/s</strong></div>{(["acidity","sweetness","bitterness"] as const).map((k,i)=><div key={k}><small>{["산미","단맛","쓴맛"][i]} 누적 지수</small><strong data-current-taste={k}>{displayTaste?displayTaste[k].toFixed(1):"미산출"}</strong></div>)}</div>
  <div className="recipe-metrics"><div><small>최종 예상 EY</small><strong>{projection.endpoint.eyPercent.toFixed(2)}%</strong></div><div><small>최종 예상 TDS</small><strong>{projection.endpoint.tdsFinalPercent===null?"미확정":projection.endpoint.tdsFinalPercent.toFixed(2)+"%"}</strong></div><div><small>최종 예상 음료량</small><strong>{projection.endpoint.beverageFinalG===null?"미확정":projection.endpoint.beverageFinalG.toFixed(1)+" g"}</strong></div></div>
  <p className="form-guidance">최종 예상값은 선택 시점의 실측값 또는 그 시점의 TDS/EY가 아닙니다. 시간은 미리보기 또는 연결된 모션의 시간축입니다. 실측 시간·맛을 생성하지 않습니다.</p>
  <p className="form-guidance">{review.modelId} · {CUMULATIVE_TASTE_MODEL_ID} · 미보정 시나리오 · 실제 평가점수 아님</p>{review.notes.map(n=><p key={n} className="form-guidance">{n}</p>)}
 </section>;
}
