import {useRef,useState,useEffect} from "react";
import {firebaseAuth,firebaseDemoEmulatorEnabled} from "../../firebase";
import {useAuth} from "../../auth/AuthProvider";
import {browserStart,runtimeBase,runtimeDevices,type RestoredRuntimePlan} from "../brewmotion/actualBrewRuntime";
import {buildFullPlanReview,confirmStandardD,type GrinderChoice,type RawPlanInput,type StageInput} from "./fullPlanReview";
type HistoryRow={requestId:string;inputHash:string;revision:number;createdAt:string;modelVersion:string;engineVersion:string;executionEligible:false;deviceId:string;brewType:string;beanId:string|null;components:{beanId:string;ratioBp:number;doseG:number}[];parameters:Record<string,number|null>;pourEvents:{sequence:number;event_type:string;timing:{duration_s:{value:number}};water:{added_g:{value:number}}}[];provenance:{capture_status:string;grinder?:{choice:string;standard_d:number;raw_d?:number;conversion_policy_version?:string|null};originalGrinderSetting?:string|null;rawInput?:RawPlanInput}|null;prediction:{ey:number|null;tds:number|null;cupG:number|null;status:string;basis:string|null;taste:{acidity:number;sweetness:number;bitterness:number;basis:string}|null};canRestore:boolean};
const id=(v:unknown):v is string=>typeof v==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const version=(v:unknown)=>typeof v==="string"&&/^[-A-Za-z0-9_.]{1,150}$/.test(v);
const finite=(v:unknown)=>v===null||typeof v==="number"&&Number.isFinite(v);
export function distinctHistory(rows:readonly HistoryRow[]){
 const groups=new Map<string,HistoryRow>();
 for(const row of rows){
  const existing=groups.get(row.inputHash);
  // The server reads one current engine family. Conflicting model/value
  // duplicates must not be silently ranked as a physically better prediction.
  if(existing&&(existing.engineVersion!==row.engineVersion||existing.modelVersion!==row.modelVersion||JSON.stringify(existing.prediction)!==JSON.stringify(row.prediction)))throw Error("동일 입력의 예측 기록이 일치하지 않습니다.");
  if(!existing||row.createdAt>existing.createdAt||row.createdAt===existing.createdAt&&row.requestId>existing.requestId)groups.set(row.inputHash,row);
 }
 return [...groups.values()].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||a.requestId.localeCompare(b.requestId));
}
// Do not retain an earlier visible prediction if a subsequent page cannot
// be verified. Validate the fields that are rendered before updating UI.
function validHistoryRow(value:unknown):value is HistoryRow{
 if(!value||typeof value!=="object")return false;
 const r=value as HistoryRow,p=r.parameters,t=r.prediction;
 return id(r.requestId)&&hash(r.inputHash)&&r.executionEligible===false&&Number.isSafeInteger(r.revision)&&r.revision>=1&&typeof r.createdAt==="string"&&Number.isFinite(Date.parse(r.createdAt))&&version(r.modelVersion)&&version(r.engineVersion)&&id(r.deviceId)&&["single","blend"].includes(r.brewType)&&(r.beanId===null||id(r.beanId))&&typeof r.canRestore==="boolean"&&!!p&&["dose","water_total","bypass_water","water_temperature","target_total_time","grind"].every(k=>Object.hasOwn(p,k)&&finite(p[k]))&&Array.isArray(r.components)&&r.components.length<=3&&r.components.every(c=>!!c&&id(c.beanId)&&Number.isSafeInteger(c.ratioBp)&&c.ratioBp>0&&c.ratioBp<=10000&&typeof c.doseG==="number"&&Number.isFinite(c.doseG)&&c.doseG>0)&&Array.isArray(r.pourEvents)&&r.pourEvents.length<=60&&r.pourEvents.every((e,i)=>!!e&&e.sequence===i+1&&["POUR","WAIT"].includes(e.event_type)&&typeof e.timing?.duration_s?.value==="number"&&Number.isFinite(e.timing.duration_s.value)&&e.timing.duration_s.value>=0&&typeof e.water?.added_g?.value==="number"&&Number.isFinite(e.water.added_g.value)&&e.water.added_g.value>=0)&&!!t&&["uncalibrated_research","unavailable"].includes(t.status)&&[t.ey,t.tds,t.cupG].every(finite)&&(t.taste===null||!!t.taste&&[t.taste.acidity,t.taste.sweetness,t.taste.bitterness].every(v=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=100))&&(r.provenance===null||!!r.provenance&&["captured_form_values","reconstructed_normalized_values"].includes(r.provenance.capture_status));
}
export function verifiedHistoryPage(previous:readonly HistoryRow[],payload:unknown,requestedCursor:string|null){
 const v=payload as {status?:unknown;executionEligible?:unknown;records?:unknown;nextCursor?:unknown}|null;
 if(v?.status!=="VERIFIED_HISTORY"||v.executionEligible!==false||!Array.isArray(v.records)||v.records.length>20||!v.records.every(validHistoryRow)||!(v.nextCursor===null||id(v.nextCursor)&&(requestedCursor===null||v.nextCursor>requestedCursor)))throw Error("계산 기록 검증 실패");
 const rows=distinctHistory([...previous,...v.records]);
 return {rows,nextCursor:v.nextCursor as string|null};
}
export function historyDraft(row:HistoryRow):RestoredRuntimePlan{
 if(!row.canRestore||row.executionEligible!==false||row.brewType!=="single"||!id(row.beanId)||!runtimeDevices.some(d=>d.id===row.deviceId))throw Error("현재 지원 범위의 단일 원두 계획만 가져올 수 있습니다.");
 const p=row.parameters,str=(x:number|null)=>x===null?"":String(x);
 if(!["dose","water_total","bypass_water","water_temperature","target_total_time","grind"].every(k=>Object.hasOwn(p,k)&&finite(p[k])))throw Error("저장 조건이 올바르지 않습니다.");
 const stages:StageInput[]=[];
 for(let i=0;i<row.pourEvents.length;i++){
  const e=row.pourEvents[i];if(e.sequence!==i+1||e.event_type!=="POUR")throw Error("주입 단계 확인 실패");
  const next=row.pourEvents[i+1],wait=next?.event_type==="WAIT"?next.timing.duration_s.value:0;
  if(next?.event_type==="WAIT"){if(next.sequence!==i+2||next.water.added_g.value!==0)throw Error("대기 단계 확인 실패");i++;}
  stages.push({amountG:str(e.water.added_g.value),pourS:str(e.timing.duration_s.value),waitS:str(wait)});
 }
 const g=row.provenance?.grinder,converted=!!g&&g.choice!=="standard_d";
 const choice=(converted?g.choice:"standard_d") as GrinderChoice;
 const raw=row.provenance?.capture_status==="captured_form_values"?row.provenance.rawInput:undefined;
 if(row.provenance?.capture_status==="captured_form_values"&&!raw||converted&&!raw)throw Error("저장된 원시 입력 근거 누락");
 const reviewed=buildFullPlanReview({values:{brewMethod:"POUR_OVER",doseG:raw?.doseG??str(p.dose),contactWaterG:raw?.contactWaterG??str(p.water_total),bypassWaterG:raw?.bypassWaterG??str(p.bypass_water),waterTempC:raw?.waterTempC??str(p.water_temperature),brewTimeSeconds:raw?.brewTimeSeconds??str(p.target_total_time),grinderSetting:raw?.grinderSetting??str(p.grind),grinderScale:choice,equipmentNote:""},source:{kind:"manual"},grinderChoice:choice,captureRaw:!!raw,stages:raw?.stages??stages});
 const a=reviewed.analysis;
 if(a.doseG!==p.dose||a.contactWaterG!==p.water_total||a.bypassWaterG!==p.bypass_water||a.waterTempC!==p.water_temperature||a.brewTimeSeconds!==p.target_total_time||reviewed.stages.length!==stages.length||reviewed.stages.some((v,i)=>v.addedG!==Number(stages[i].amountG)||v.pourS!==Number(stages[i].pourS)||v.waitS!==Number(stages[i].waitS)))throw Error("저장된 입력 근거 불일치");
 const plan=converted?confirmStandardD(reviewed):reviewed;
 if(plan.grind.standardD!==p.grind||converted&&(plan.grind.rawD!==g.raw_d||plan.grind.profileVersion!==g.conversion_policy_version))throw Error("저장된 환산 근거 불일치");
 return {plan,selection:{deviceId:row.deviceId,beanId:row.beanId}};
}
export default function CalculationHistoryPanel({onSelect}:{onSelect?:(draft:RestoredRuntimePlan)=>void}){
 const {user}=useAuth(),uid=user?.uid,auth=firebaseAuth,base=runtimeBase();
 const [rows,setRows]=useState<HistoryRow[]>([]),[cursor,setCursor]=useState<string|null>(null),[loaded,setLoaded]=useState(false),[selected,setSelected]=useState<string[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const active=useRef(false),lock=useRef(false);
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 if(!uid||!auth||!base||firebaseDemoEmulatorEnabled||!onSelect)return null;
 const a=auth,u=uid,url=base,apply=onSelect;
 const guard=()=>{if(!active.current||a.currentUser?.uid!==u)throw Error("로그인 계정 또는 화면이 변경되었습니다.");};
 async function load(more:boolean){
  if(lock.current)return;lock.current=true;setBusy(true);setError("");
  try{guard();const token=await a.currentUser!.getIdToken();guard();
   const response=await fetch(url+"/v1/brewiq/calculations/history"+(more&&cursor?"?cursor="+encodeURIComponent(cursor):""),{headers:{authorization:"Bearer "+token,accept:"application/json"},credentials:"omit",redirect:"error",cache:"no-store"});
   guard();if(!response.ok)throw Error("서버 계산 기록 조회를 확인하지 못했습니다.");
   const v=await response.json();guard();
   const next=verifiedHistoryPage(more?rows:[],v,more?cursor:null);setRows(next.rows);setCursor(next.nextCursor);setLoaded(true);if(!more)setSelected([]);
  }catch(e){if(active.current&&a.currentUser?.uid===u){setRows([]);setSelected([]);setCursor(null);setLoaded(false);setError(e instanceof Error?e.message:"조회 실패");}}finally{lock.current=false;if(active.current)setBusy(false);}
 }
 async function choose(row:HistoryRow){
  if(lock.current)return;lock.current=true;setBusy(true);setError("");
  try{guard();if(await browserStart(a,u,url).hasPending())throw Error("기존 추출 요청을 먼저 복구하세요.");const draft=historyDraft(row);guard();if(window.confirm("현재 편집 조건을 선택한 계획으로 바꿀까요? 이전 기록은 변경되지 않습니다.")){guard();apply(draft);}}
  catch(e){if(active.current&&a.currentUser?.uid===u)setError(e instanceof Error?e.message:"조건 가져오기 실패");}finally{lock.current=false;if(active.current)setBusy(false);}
 }
 const picked=rows.filter(r=>selected.includes(r.inputHash));
 const fmt=(v:number|null,d=2)=>v===null?"미확정":v.toFixed(d);
 return <details className="iq-card iq-help"><summary>저장된 추출 조건 비교</summary><p>동일한 입력은 한 결과로 표시합니다. 다른 조건만 최대 3개 선택하세요. 미보정 예측이며 실측값이 아닙니다. 맛은 희석 전 연구 추세(0~100)이며 개인 관능평가 점수가 아닙니다.</p>
 <button type="button" disabled={busy} onClick={()=>void load(false)}>서버 계산 기록 조회</button>
 {loaded&&rows.length===0&&<p>이 페이지에 완료된 계산이 없습니다.</p>}
 {rows.map(r=><div className="recipe-detail" key={r.inputHash}><label><input type="checkbox" checked={selected.includes(r.inputHash)} disabled={busy||(!selected.includes(r.inputHash)&&selected.length>=3)} onChange={e=>setSelected(s=>e.target.checked?[...s,r.inputHash]:s.filter(x=>x!==r.inputHash))}/>{r.createdAt.slice(0,10)} · {r.beanId??"블렌드"} · {r.deviceId} · {r.parameters.dose}g / {r.parameters.water_total}g · {r.parameters.water_temperature??"미확정"}℃</label></div>)}
 {cursor&&<button type="button" disabled={busy} onClick={()=>void load(true)}>다음 기록</button>}
 {picked.length>0&&<div style={{overflowX:"auto"}}><table><thead><tr><th>조건</th>{picked.map((r,i)=><th key={r.inputHash}>{i+1}안</th>)}</tr></thead><tbody>
 {([["원두",r=>r.beanId??r.components.map(c=>c.beanId+" "+c.ratioBp/100+"%").join(" / ")],["드리퍼",r=>r.deviceId],["원두량 (g)",r=>fmt(r.parameters.dose,1)],["접촉수량 (g)",r=>fmt(r.parameters.water_total,1)],["바이패스 (g)",r=>fmt(r.parameters.bypass_water,1)],["온도 (℃)",r=>fmt(r.parameters.water_temperature,1)],["원래 눈금",r=>r.provenance?.originalGrinderSetting==null?"미기록":r.provenance.grinder?.choice+" "+r.provenance.originalGrinderSetting],["표준 D",r=>fmt(r.parameters.grind,0)],["시간 (초)",r=>fmt(r.parameters.target_total_time,1)],["예측 EY (%)",r=>fmt(r.prediction.ey)],["예측 최종 TDS (%)",r=>fmt(r.prediction.tds)],["예측 음료량 (g)",r=>fmt(r.prediction.cupG,1)],["희석 전 산미 추세 (0~100)",r=>fmt(r.prediction.taste?.acidity??null,1)],["희석 전 단맛 추세 (0~100)",r=>fmt(r.prediction.taste?.sweetness??null,1)],["희석 전 쓴맛 추세 (0~100)",r=>fmt(r.prediction.taste?.bitterness??null,1)],["예측 모델",r=>r.modelVersion],["원시 입력",r=>r.provenance?.capture_status==="captured_form_values"?"보존":"미확인/재구성"]] as [string,(r:HistoryRow)=>string][]).map(([label,value])=><tr key={label}><th>{label}</th>{picked.map(r=><td key={r.inputHash}>{value(r)}</td>)}</tr>)}
 <tr><th>조건 가져오기</th>{picked.map(r=><td key={r.inputHash}><button type="button" disabled={busy||!r.canRestore} onClick={()=>void choose(r)}>새 계획</button></td>)}</tr></tbody></table></div>}
 {error&&<p role="alert">{error}</p>}</details>;
}
