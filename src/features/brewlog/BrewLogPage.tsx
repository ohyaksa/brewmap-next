import OwnerLibraryPanel from "./OwnerLibraryPanel";
import MasterBrewRecordsPanel from "./MasterBrewRecordsPanel";
import { useEffect, useMemo, useState } from "react";
import type { User } from "firebase/auth";
import "./brewLog.css";
import WeightedEvaluationReview from "./WeightedEvaluationReview";
import DeviceResultHistory from "./DeviceResultHistory";
import DeviceStageHistory from "./DeviceStageHistory";
import CalibrationReviewPanel from "../brewiq/CalibrationReviewPanel";

export type RecordedValue = { value: number | null; unit: string | null; value_origin: string; source?: string | null; quality?: string | null; raw_status?: string | null };
type Stage = { source_row: number; sequence_original: number; label: string; amount: RecordedValue; cumulative: RecordedValue; pour_s: RecordedValue; wait_s: RecordedValue; stage_s: RecordedValue; original_status: string };
type Prediction = { source_row: number; model_label: string; predicted_ey_percent: number | string | null; predicted_tds_percent: number | string | null; predicted_beverage_g: number | string | null; note: string | null };
export type HistoryRecord = { historical_brew_id: string; recorded_date: string; content: { original_experiment_no: number; bean_label_raw: string | null; dose: RecordedValue; water: RecordedValue; bypass_water: RecordedValue | null; components_recorded: Record<string, number | null>; device_label_raw: string | null; grinder_label_raw: string | null; native_setting_raw: number | string | null; temperature_recorded: RecordedValue; program_time_recorded: RecordedValue; stages: Stage[]; measurements: Record<string, RecordedValue>; delayed_discharge: {d5_direct: RecordedValue; d15_original: RecordedValue; d5_transfer: RecordedValue; note: string | null} | null; initial_recovery_recorded: RecordedValue; sensory: Record<string, RecordedValue>; historical_predictions: Prediction[]; memo_raw: string | null; flags: string[] } };
const origins: Record<string, string> = { recorded:"기록", recorded_unverified:"미확인 기록", reported_measured:"보고된 실측", reported_measured_conflict:"실측 충돌", reported_measured_provisional:"잠정 실측", reported_actual:"실제 기록", reported_execution:"실행 기록", user_confirmed_timing:"확인된 시간", reported_subjective:"관능 평가", calculated:"계산", calculated_from_ab:"A/B 계산", estimated_from_d15:"D15 환산 추정", planned:"계획", program_recorded_not_actual_elapsed:"프로그램 시간 (실제 미확인)", not_recorded:"미기록" };
const labels: Record<string,string> = { initial_beverage_g:"최초 음료량", tds:"TDS", ey:"EY", acidity:"산미", sweetness:"단맛", bitterness:"쓴맛", overall_rating:"종합 평가", a_before_g:"A 추출 전", a_after_g:"A 추출 후", b_before_g:"B 추출 전", b_after_g:"B 추출 후" };
const format = (v: string | number | null | undefined) => v == null ? "미기록" : String(v);
function Value({ item }: {item?: RecordedValue | null}) {
 return <span className="bl-value"><strong>{item?.value == null ? "미기록" : format(item.value)+(item.unit ? " "+item.unit : "")}</strong><small>{item ? origins[item.value_origin] ?? item.value_origin : "미기록"}{item?.quality ? " · "+item.quality : ""}</small></span>;
}
export async function fetchHistoricalRecords({baseUrl,user,signal,fetchImpl=fetch}: {baseUrl:string;user:Pick<User,"getIdToken">;signal:AbortSignal;fetchImpl?:typeof fetch}):Promise<HistoryRecord[]> {
 const base=new URL(baseUrl);
 if(base.protocol!=="https:"||base.username||base.password||base.search||base.hash||base.pathname!=="/")throw new Error("ENDPOINT_INVALID");
 const token=await user.getIdToken();
 if(signal.aborted)throw new Error("ABORTED");
 const response=await fetchImpl(new URL("/v1/history",base),{method:"GET",headers:{Authorization:"Bearer "+token},signal,cache:"no-store",credentials:"omit",redirect:"error"});
 if(!response.ok)throw new Error("HISTORY_UNAVAILABLE");
 const data=await response.json();
 if(data?.status!=="VERIFIED"||!Array.isArray(data.records))throw new Error("HISTORY_INVALID");
 // Server validates RC2 records and ownership. The browser checks rendering shape only.
 for(const r of data.records){
  const c=r?.content;
  if(typeof r?.historical_brew_id!=="string"||typeof r.recorded_date!=="string"||r.execution_eligible!==false||r.access_scope!=="private"||!c||typeof c.original_experiment_no!=="number"||!Array.isArray(c.stages)||!Array.isArray(c.historical_predictions)||!Array.isArray(c.flags)||!c.measurements||!c.sensory||!c.dose||!c.water)throw new Error("HISTORY_INVALID");
 }
 return data.records;
}
export function HistoryView({records}:{records:HistoryRecord[]}){
 const [search,setSearch]=useState("");
 const [sort,setSort]=useState("new");
 const [selected,setSelected]=useState<string|null>(null);
 const visible=useMemo(()=>records.filter(r=>[r.recorded_date,r.content.bean_label_raw,r.content.device_label_raw,r.content.grinder_label_raw].some(v=>v?.toLowerCase().includes(search.trim().toLowerCase()))).sort((a,b)=>(sort==="new"?-1:1)*(a.recorded_date.localeCompare(b.recorded_date)||a.content.original_experiment_no-b.content.original_experiment_no)),[records,search,sort]);
 const record=visible.find(r=>r.historical_brew_id===selected);
 const known=records.filter(r=>r.content.dose.unit==="g"&&r.content.dose.value!==null);
 const total=known.reduce((sum,r)=>sum+(r.content.dose.value??0),0);
 return <section className="bl-shell">
  <section className="bl-summary"><div><small>개인 과거 기록</small><strong>{records.length}회</strong></div><div><small>기록된 원두량</small><strong>{total.toLocaleString("ko-KR")} g</strong><small>{known.length}/{records.length}회 합산</small></div><div><small>단계별 기록</small><strong>{records.reduce((sum,r)=>sum+r.content.stages.length,0)}행</strong></div></section>
  <div className="bl-toolbar"><label>기록 검색<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="날짜, 원두, 장비" /></label><label>정렬<select value={sort} onChange={e=>setSort(e.target.value)}><option value="new">최신순</option><option value="old">오래된순</option></select></label></div>
  {visible.length===0?<p>조건에 맞는 개인 추출 기록이 없습니다.</p>:<div className="bl-list">{visible.map(r=><button type="button" key={r.historical_brew_id} aria-expanded={selected===r.historical_brew_id} className="bl-row" onClick={()=>setSelected(old=>old===r.historical_brew_id?null:r.historical_brew_id)}><span><small>{r.recorded_date} · {r.content.original_experiment_no}회차</small><strong>{r.content.bean_label_raw??"원두 미확인"}</strong><small>{r.content.device_label_raw??"장비 미확인"}</small></span><span><Value item={r.content.dose}/><Value item={r.content.sensory.overall_rating}/></span></button>)}</div>}
  {record&&<article className="bl-detail"><h3>{record.content.original_experiment_no}회차 상세 기록</h3><p>과거 이관 기록 · 실행 불가</p>
   <div className="bl-facts">{Object.entries({원두량:record.content.dose,접촉수:record.content.water,바이패스:record.content.bypass_water,수온:record.content.temperature_recorded,프로그램시간:record.content.program_time_recorded,최초회수율:record.content.initial_recovery_recorded}).map(([k,v])=><div key={k}><small>{k}</small><Value item={v}/></div>)}</div>
   <p>드리퍼: {format(record.content.device_label_raw)} · 그라인더: {format(record.content.grinder_label_raw)} · 실제 눈금 원문: {format(record.content.native_setting_raw)}</p>
   <h4>원두 구성</h4>{Object.entries(record.content.components_recorded).map(([k,v])=><p key={k}>{k}: {format(v)} {v==null?"":"g"}</p>)}
   <h4>단계별 추출 기록</h4>{record.content.stages.length?<div className="bl-table-wrap"><table><thead><tr>{["단계","주입","누적","붓기","대기","단계시간","원문 상태"].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{record.content.stages.map((s,i)=><tr key={s.source_row+"-"+i}><td>{s.label}</td>{[s.amount,s.cumulative,s.pour_s,s.wait_s,s.stage_s].map((v,j)=><td key={j}><Value item={v}/></td>)}<td>{s.original_status}</td></tr>)}</tbody></table></div>:<p>단계 미기록</p>}
   <h4>계량 및 측정</h4><div className="bl-facts">{Object.entries(record.content.measurements).map(([k,v])=><div key={k}><small>{labels[k]??k}</small><Value item={v}/></div>)}</div>
   {record.content.delayed_discharge&&<><h4>지연 배출</h4><div className="bl-facts">{Object.entries({"D5 직접":record.content.delayed_discharge.d5_direct,"D15 원본":record.content.delayed_discharge.d15_original,"D5 환산":record.content.delayed_discharge.d5_transfer}).map(([k,v])=><div key={k}><small>{k}</small><Value item={v}/></div>)}</div><p>{record.content.delayed_discharge.note}</p></>}
   <h4>관능 평가</h4><div className="bl-facts">{Object.entries(record.content.sensory).map(([k,v])=><div key={k}><small>{labels[k]??k}</small><Value item={v}/></div>)}</div>
   <h4>당시 예측값 (실측 아님)</h4>{record.content.historical_predictions.map((p,i)=><div key={p.source_row+"-"+i} className="bl-prediction"><strong>{p.model_label}</strong><p>TDS {format(p.predicted_tds_percent)} · EY {format(p.predicted_ey_percent)} · 음료량 {format(p.predicted_beverage_g)}</p><p>{p.note}</p></div>)}
   {record.content.flags.length>0&&<><h4>확인 필요</h4><ul>{record.content.flags.map((f,i)=><li key={i}>{f}</li>)}</ul></>}
   <h4>개인 메모</h4><p className="bl-memo">{format(record.content.memo_raw)}</p>
  </article>}
 </section>;
}
export default function BrewLogPage({user,baseUrl=import.meta.env.VITE_BREWMAP_HISTORY_API_URL??""}:{user:User|null;baseUrl?:string}){
 const [state,setState]=useState<{uid:string;status:"loading"|"ready"|"error";records:HistoryRecord[]}|null>(null);
 const [attempt,setAttempt]=useState(0);
 const uid=user?.uid;
 useEffect(()=>{
  if(!user||!uid||!baseUrl)return;
  const ctrl=new AbortController();
  setState({uid,status:"loading",records:[]});
  void fetchHistoricalRecords({baseUrl,user,signal:ctrl.signal}).then(records=>{if(!ctrl.signal.aborted)setState({uid,status:"ready",records});},()=>{if(!ctrl.signal.aborted)setState({uid,status:"error",records:[]});});
  return ()=>ctrl.abort();
 },[user,uid,baseUrl,attempt]);
 const active=state?.uid===uid?state:null;
 if(!user)return <section className="data-panel">로그인 후 개인 기록을 확인할 수 있습니다.</section>;
 if(!baseUrl)return <><section className="data-panel"><h2>개인 기록 연결 준비 중</h2><p>운영 서버가 아직 연결되지 않았습니다. 기록이 0건이라는 뜻은 아닙니다.</p></section><OwnerLibraryPanel key={"results-"+uid} user={user} kind="results"/><details className="bm-brewlog-group" open><summary>이 기기의 추출 결과</summary><DeviceResultHistory key={"device-"+uid} uid={user.uid}/></details><details className="bm-brewlog-group"><summary>단계별 실제 주입 기록</summary><DeviceStageHistory key={"stages-"+uid} uid={user.uid}/></details><details className="bm-brewlog-group"><summary>예측 오차 및 개인 평가 분석</summary><CalibrationReviewPanel key={"calibration-"+uid} uid={user.uid}/><WeightedEvaluationReview key={uid}/></details><details className="bm-brewlog-group"><summary>관리자 열람 및 개인정보 안내</summary><MasterBrewRecordsPanel key={"master-"+uid} user={user}/></details></>;
 return <><section className="data-panel"><div className="panel-heading"><div><p className="eyebrow">PRIVATE BREW HISTORY</p><h2>나의 추출 기록</h2></div><button type="button" className="secondary-action" onClick={()=>{setState(null);setAttempt(v=>v+1);}}>새로고침</button></div>{!active||active.status==="loading"?<p role="status">개인 기록 확인 중...</p>:active.status==="error"?<p role="alert">기록을 확인하지 못했습니다. 연결 상태를 확인하고 다시 시도하세요.</p>:<HistoryView records={active.records}/>}</section><OwnerLibraryPanel key={"results-"+uid} user={user} kind="results"/><details className="bm-brewlog-group" open><summary>이 기기의 추출 결과</summary><DeviceResultHistory key={"device-"+uid} uid={user.uid}/></details><details className="bm-brewlog-group"><summary>단계별 실제 주입 기록</summary><DeviceStageHistory key={"stages-"+uid} uid={user.uid}/></details><details className="bm-brewlog-group"><summary>예측 오차 및 개인 평가 분석</summary><CalibrationReviewPanel key={"calibration-"+uid} uid={user.uid}/><WeightedEvaluationReview key={uid}/></details><details className="bm-brewlog-group"><summary>관리자 열람 및 개인정보 안내</summary><MasterBrewRecordsPanel key={"master-"+uid} user={user}/></details></>;
}
