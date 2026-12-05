import type {PlanReview} from "./fullPlanReview";
import {buildPourPlanPreview} from "./pourPlanPreview";
export default function PourPlanPreview({plan}:{plan:PlanReview}){
 const p=buildPourPlanPreview(plan);if(!p)return null;
 const width=320,height=144,x=(s:number)=>36+s/p.scheduledSeconds*268,y=(g:number)=>114-g/p.totalG*96;
 return <section className="recipe-detail" aria-label="목표 물주입 계획">
  <h3>시간별 목표 누적 물량</h3>
  <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="시간별 계획 누적 주입량 그래프" style={{width:"100%",maxWidth:520}}>
   <path d="M36 18 V114 H304" fill="none" stroke="currentColor" opacity=".55"/>
   <text x="3" y="21" fontSize="10" fill="currentColor">{p.totalG}g</text><text x="18" y="117" fontSize="10" fill="currentColor">0</text>
   <polyline points={p.points.map(v=>x(v.seconds)+","+y(v.waterG)).join(" ")} fill="none" stroke="#a26c36" strokeWidth="2.5" strokeLinejoin="round"/>
   {p.rows.map(r=><circle key={r.sequence} cx={x(r.pourEndS)} cy={y(r.cumulativeG)} r="3" fill="#a26c36"/>)}
   <text x="36" y="132" fontSize="10" fill="currentColor">0초</text><text x="304" y="132" textAnchor="end" fontSize="10" fill="currentColor">{p.scheduledSeconds}초</text>
  </svg>
  <div style={{overflowX:"auto",maxWidth:"100%"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:".85rem"}}><caption>단계별 계획 요약 · 모바일 좌우 스크롤</caption><thead><tr>{["단계","붓기 시작~종료(초)","대기(초)","물량(g)","누적(g)","유속(g/s)"].map(h=><th key={h} scope="col" style={{padding:"6px",whiteSpace:"nowrap",borderBottom:"1px solid #d9d1c5"}}>{h}</th>)}</tr></thead><tbody>{p.rows.map(r=><tr key={r.sequence}>{[r.sequence,r.startS+"~"+r.pourEndS,r.waitS,r.addedG,r.cumulativeG,r.averageFlowGPerS.toFixed(2)].map((n,i)=><td key={i} style={{padding:"6px",textAlign:"right",whiteSpace:"nowrap",borderBottom:"1px solid #e9e5db"}}>{n}</td>)}</tr>)}</tbody></table></div>
  <p className="form-guidance">균일 주입 가정의 목표 안내선입니다. 실제 유량·배출량·EY/TDS 예측이 아니며 대기 구간에는 추가 주입이 없습니다.{p.unallocatedSeconds===null?" 전체 추출시간 미확정.":p.unallocatedSeconds>0?` 미배정 시간 ${p.unallocatedSeconds}초는 그래프와 동작에서 제외합니다.`:""}</p>
 </section>;
}
