import {useState} from "react";
import {projectResearchAtTime,type TemporalReview} from "./temporalResearchReview";
const colors={acidity:"#b87019",sweetness:"#25845b",bitterness:"#7653b0"};
export default function TemporalResearchGraphs({review}:{review:TemporalReview}){
 const [selected,setSelected]=useState(review.points.length-1);
 const p=review.points[Math.min(selected,review.points.length-1)];
 const x=(s:number)=>38+s/review.durationS*270;
 const projection=projectResearchAtTime(review,p.seconds)!;
 const targetAvailable=review.points.every(v=>v.targetWaterG!==null);
 const max=Math.max(review.points.at(-1)!.cupMassG,targetAvailable?review.contactWaterG:0)||1;
 const massY=(g:number)=>132-110*g/max;
 const tasteY=(v:number)=>132-110*v/100;
 const lines=(key:"acidity"|"sweetness"|"bitterness")=>{
  const segments:string[]=[];let part:string[]=[];
  for(const v of review.points){if(v.taste){part.push(x(v.seconds)+","+tasteY(v.taste[key]));}else if(part.length){segments.push(part.join(" "));part=[];}}
  if(part.length)segments.push(part.join(" "));return segments;
 };
 const axes=(top:string)=><><path d="M38 22 V132 H308" stroke="currentColor" opacity=".6" fill="none"/><text x="2" y="18" fontSize="10" fill="currentColor">{top}</text><text x="38" y="148" fontSize="10" fill="currentColor">0초</text><text x="308" y="148" textAnchor="end" fontSize="10" fill="currentColor">{review.durationS}초</text><line x1={x(p.seconds)} x2={x(p.seconds)} y1="22" y2="132" stroke="currentColor" strokeDasharray="3 3" opacity=".4"/></>;
 return <section className="recipe-detail" aria-label="시간별 연구 추정">
  <h3>공통 시간축 · 목표 주입량 / 예상 추출액 (희석 전)</h3>
  <svg role="img" aria-label="시간별 예상 누적 추출액 그래프" viewBox="0 0 320 154" style={{width:"100%",maxWidth:520}}>{axes(max.toFixed(1)+"g")}{targetAvailable&&<><polyline points={review.points.map(v=>x(v.seconds)+","+massY(v.targetWaterG!)).join(" ")} fill="none" stroke="#a26c36" strokeWidth="2.5" strokeDasharray="5 3"/><circle cx={x(p.seconds)} cy={massY(p.targetWaterG!)} r="3" fill="#a26c36"/></>}<polyline points={review.points.map(v=>x(v.seconds)+","+massY(v.cupMassG)).join(" ")} fill="none" stroke="#367eaa" strokeWidth="2.5"/><circle cx={x(p.seconds)} cy={massY(p.cupMassG)} r="3.5" fill="#367eaa"/></svg>
  <p style={{display:"flex",gap:12,flexWrap:"wrap"}}>{targetAvailable&&<span style={{color:"#a26c36"}}>– – 목표 누적 주입량</span>}<span style={{color:"#367eaa"}}>━ 예상 누적 추출액</span></p>
  {!targetAvailable&&<p className="form-guidance">Clever 접촉수 {review.contactWaterG}g · 물 투입 시각이 미확정이므로 목표 주입곡선은 미표시합니다.</p>}
  <h3>시간별 예상 맛의 변화</h3><p>{review.tasteBasis}</p>
  <svg role="img" aria-label="시간별 산미 단맛 쓴맛 상대 경향 그래프" viewBox="0 0 320 154" style={{width:"100%",maxWidth:520}}>{axes("100")}{(["acidity","sweetness","bitterness"] as const).flatMap(k=>lines(k).map((line,i)=><polyline key={k+i} points={line} fill="none" stroke={colors[k]} strokeWidth="2.5"/>))}{p.taste&&(["acidity","sweetness","bitterness"] as const).map(k=><circle key={k} cx={x(p.seconds)} cy={tasteY(p.taste![k])} r="3" fill={colors[k]}/>)}</svg>
  <p style={{display:"flex",gap:12,flexWrap:"wrap"}}><span style={{color:colors.acidity}}>● 산미</span><span style={{color:colors.sweetness}}>● 단맛</span><span style={{color:colors.bitterness}}>● 쓴맛</span></p>
  <label>시간별 예상값 확인 ({p.seconds}초)<input type="range" min="0" max={review.points.length-1} step="1" value={Math.min(selected,review.points.length-1)} onChange={e=>setSelected(Number(e.target.value))}/></label>
  <div className="recipe-metrics"><div><small>목표 누적 주입량</small><strong>{projection.targetWaterG===null?"미확정":projection.targetWaterG.toFixed(1)+" g"}</strong></div><div><small>실제 누적 주입량</small><strong>저울 미연결</strong></div><div><small>누적 예상 추출액</small><strong>{p.cupMassG.toFixed(1)} g</strong></div><div><small>직전 구간 배출량</small><strong>{p.deltaCupG.toFixed(1)} g</strong></div><div><small>구간 평균 배출속도</small><strong>{p.cupFlowGPerS.toFixed(2)} g/s</strong></div>{(["acidity","sweetness","bitterness"] as const).map((k,i)=><div key={k}><small>{["산미","단맛","쓴맛"][i]} 상대 지수</small><strong>{p.taste?p.taste[k].toFixed(0):"미산출"}</strong></div>)}</div>
  <div className="recipe-metrics"><div><small>최종 예상 EY</small><strong>{projection.endpoint.eyPercent.toFixed(2)}%</strong></div><div><small>최종 예상 TDS</small><strong>{projection.endpoint.tdsFinalPercent===null?"미확정":projection.endpoint.tdsFinalPercent.toFixed(2)+"%"}</strong></div><div><small>최종 예상 음료량</small><strong>{projection.endpoint.beverageFinalG===null?"미확정":projection.endpoint.beverageFinalG.toFixed(1)+" g"}</strong></div></div>
  <p className="form-guidance">최종 예상값은 선택 시점의 실측값 또는 그 시점의 TDS/EY가 아닙니다. 현재 시간은 미리보기 선택값이며 Timer Core가 아닙니다.</p>
  <p className="form-guidance">{review.modelId} · 미보정 시나리오 · 실제 평가점수 아님</p>{review.notes.map(n=><p key={n} className="form-guidance">{n}</p>)}
 </section>;
}
