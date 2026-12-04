import {useEffect,useMemo,useState} from "react";
import {readDeviceResults,type DeviceResult} from "./deviceResults";
import {reviewActualInput} from "../brewmotion/actualResultDraft";
const statuses={draft:"기기 임시저장",pending:"서버 저장 미확인",receipt:"이전 서버 응답 보관본"};
const fmt=(v:number|null,unit:string)=>v===null?"미기록":v.toFixed(2)+" "+unit;
const scoreLabels={acidity:"산미",sweetness:"단맛",bitterness:"쓴맛",body:"바디",balance:"밸런스",overall_rating:"종합 평가"} as const;
function Detail({r}:{r:DeviceResult}){
 const a=reviewActualInput(r.input);
 return <article className="bl-detail"><h3>신규 추출 상세</h3><p>{statuses[r.status]} · {r.recordedAt?new Date(r.recordedAt).toLocaleString("ko-KR"):"기기 기록 시각 미확인"}</p><small>Session: {r.sessionId}</small><div className="bl-facts">{([["원두량",a.doseG,"g"],["접촉수량",a.contactWaterG,"g"],["바이패스",a.bypassWaterG,"g"],["최종 음료량",a.beverageG,"g"],["실측 TDS",a.tdsPercent,"%"],["실측 기반 EY",a.eyPercent,"%"]] as const).map(([label,value,unit])=><div key={label}><small>{label}</small><strong>{fmt(value,unit)}</strong></div>)}</div><h4>관능 평가</h4><div className="bl-facts">{Object.entries(scoreLabels).map(([key,label])=><div key={key}><small>{label}</small><strong>{a.scores[key as keyof typeof scoreLabels]?.toFixed(1)??"미기록"}</strong></div>)}</div>{r.receipt&&<><h4>예측·실측 비교 (저장 응답 보관본)</h4><div className="bl-table-wrap"><table><thead><tr><th>항목</th><th>예측</th><th>실측 / 계산</th><th>차이</th></tr></thead><tbody>{r.receipt.comparison.map(row=><tr key={row.key}><th>{row.key==="BEVERAGE"?"최종 음료량":row.key}</th><td>{fmt(row.predicted,row.unit)}</td><td>{fmt(row.actual,row.unit)}</td><td>{row.difference===null?"비교 불가":fmt(row.difference,row.unit==="%"?"%p":"g")}</td></tr>)}</tbody></table></div></>}<h4>메모</h4><p className="bl-memo">{a.memo||"미기록"}</p></article>;
}
export default function DeviceResultHistory({uid}:{uid:string}){
 const [state,setState]=useState<{uid:string;records:DeviceResult[];invalid:number;error:boolean}|null>(null),[attempt,setAttempt]=useState(0),[filter,setFilter]=useState("all"),[selected,setSelected]=useState<string|null>(null);
 useEffect(()=>{
  const refresh=()=>{try{setState({uid,...readDeviceResults(uid,window.localStorage),error:false});}catch{setState({uid,records:[],invalid:0,error:true});}};
  refresh();window.addEventListener("storage",refresh);return()=>window.removeEventListener("storage",refresh);
 },[uid,attempt]);
 const active=state?.uid===uid?state:null;
 const visible=useMemo(()=>active?.records.filter(r=>filter==="all"||r.status===filter)??[],[active,filter]);
 const r=visible.find(x=>x.sessionId===selected);
 return <section className="data-panel"><div className="panel-heading"><div><p className="eyebrow">DEVICE RESULT JOURNAL</p><h2>신규 추출 기록 · 이 기기</h2></div><button type="button" className="secondary-action" onClick={()=>setAttempt(x=>x+1)}>기기 기록 새로고침</button></div><p>현재 기기와 로그인 계정의 보관 기록만 표시합니다. 서버 전체 이력이나 현재 DB 존재 여부를 보증하지 않습니다.</p>{!active?<p role="status">기기 기록 확인 중...</p>:active.error?<p role="alert">기기 저장소를 읽을 수 없습니다.</p>:<div className="bl-shell">{active.invalid>0&&<p role="alert">형식이 맞지 않는 기록 {active.invalid}건은 표시하지 않습니다. 원본은 유지합니다.</p>}<div className="bl-toolbar"><label>신규 기록 상태<select value={filter} onChange={e=>{setFilter(e.target.value);setSelected(null);}}><option value="all">전체</option><option value="receipt">이전 저장 응답</option><option value="pending">저장 미확인</option><option value="draft">임시저장</option></select></label></div>{visible.length===0?<p>이 기기에 해당하는 신규 추출 기록이 없습니다.</p>:<div className="bl-list">{visible.map(row=><button type="button" key={row.sessionId} aria-expanded={row.sessionId===selected} className="bl-row" onClick={()=>setSelected(x=>x===row.sessionId?null:row.sessionId)}><span><strong>{statuses[row.status]}</strong><small>{row.recordedAt?new Date(row.recordedAt).toLocaleString("ko-KR"):"기기 기록 시각 미확인"}</small><small>{row.sessionId}</small></span><span>EY {fmt(reviewActualInput(row.input).eyPercent,"%")}</span></button>)}</div>}{r&&<Detail r={r}/>}</div>}</section>;
}
