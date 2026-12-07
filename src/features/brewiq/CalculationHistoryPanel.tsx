import {useEffect,useRef,useState} from "react";
import {useAuth} from "../../auth/AuthProvider";
import {firebaseAuth,firebaseDemoEmulatorEnabled} from "../../firebase";
import {browserStart,runtimeBase,runtimeDevices,type RestoredRuntimePlan} from "../brewmotion/actualBrewRuntime";
import {buildFullPlanReview,type StageInput} from "./fullPlanReview";
type HistoryRow={requestId:string;inputHash:string;conditionKey:string;revision:number;createdAt:string;deviceId:string;brewType:string;beanId:string|null;parameters:Record<string,number|null>;pourEvents:{type:string;amountG:number;durationS:number}[];lineageSelectable:boolean;modelVersion:string;engineVersion:string;predictionStatus:string;ey:number|null;tds:number|null;cupG:number|null};
const id=(x:unknown):x is string=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const validNumber=(x:unknown)=>x===null||typeof x==="number"&&Number.isFinite(x);
function validRow(x:HistoryRow){return x&&id(x.requestId)&&/^[a-f0-9]{64}$/.test(x.inputHash)&&/^[a-f0-9]{64}$/.test(x.conditionKey)&&id(x.deviceId)&&Number.isSafeInteger(x.revision)&&x.revision>0&&["single","blend"].includes(x.brewType)&&(x.beanId===null||id(x.beanId))&&x.parameters&&["dose","water_total","bypass_water","water_temperature","target_total_time","grind"].every(k=>Object.hasOwn(x.parameters,k)&&validNumber(x.parameters[k]))&&Array.isArray(x.pourEvents)&&x.pourEvents.length<=60&&x.pourEvents.every(e=>["POUR","WAIT"].includes(e.type)&&typeof e.amountG==="number"&&Number.isFinite(e.amountG)&&typeof e.durationS==="number"&&Number.isFinite(e.durationS))&&typeof x.lineageSelectable==="boolean"&&id(x.modelVersion)&&id(x.engineVersion)&&["uncalibrated_research","unavailable"].includes(x.predictionStatus)&&[x.ey,x.tds,x.cupG].every(validNumber);}
export function distinctHistory(rows:HistoryRow[]){
 const groups=new Map<string,HistoryRow>(),conflicts=new Set<string>();
 for(const row of rows){
  const old=groups.get(row.conditionKey);
  if(!old)groups.set(row.conditionKey,row);
  else if([old.ey,old.tds,old.cupG,old.modelVersion,old.engineVersion,old.predictionStatus].some((v,i)=>v!==[row.ey,row.tds,row.cupG,row.modelVersion,row.engineVersion,row.predictionStatus][i]))conflicts.add(row.conditionKey);
 }
 return {rows:[...groups.values()].filter(r=>!conflicts.has(r.conditionKey)),conflicts:conflicts.size};
}
export function historyDraft(row:HistoryRow):RestoredRuntimePlan{
 if(!validRow(row)||!row.lineageSelectable||row.brewType!=="single"||!id(row.beanId)||!runtimeDevices.some(d=>d.id===row.deviceId))throw Error("현재는 구매·LOT 연결 없는 단일 원두 조건만 가져올 수 있습니다.");
 const p=row.parameters,s=(v:number|null)=>v===null?"":String(v),stages:StageInput[]=[];
 for(const e of row.pourEvents){if(e.type==="POUR"){stages.push({amountG:s(e.amountG),pourS:s(e.durationS),waitS:"0"});}else{const last=stages.at(-1);if(!last||last.waitS!=="0"||e.amountG!==0)throw Error("주입 단계가 올바르지 않습니다.");last.waitS=s(e.durationS);}}
 const plan=buildFullPlanReview({values:{brewMethod:"POUR_OVER",doseG:s(p.dose),contactWaterG:s(p.water_total),bypassWaterG:s(p.bypass_water),waterTempC:s(p.water_temperature),brewTimeSeconds:s(p.target_total_time),grinderSetting:s(p.grind),grinderScale:"standard_d",equipmentNote:""},source:{kind:"manual"},grinderChoice:"standard_d",stages});
 return {plan,selection:{deviceId:row.deviceId,beanId:row.beanId}};
}
export default function CalculationHistoryPanel({onSelect}:{onSelect?:(x:RestoredRuntimePlan)=>void}){
 const {user}=useAuth(),uid=user?.uid,base=runtimeBase(),auth=firebaseAuth;
 const [rows,setRows]=useState<HistoryRow[]>([]),[cursor,setCursor]=useState<string|null>(null),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[selected,setSelected]=useState<string[]>([]);
 const live=useRef(false),lock=useRef(false);
 useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
 if(!uid||!base||!auth||firebaseDemoEmulatorEnabled||!onSelect)return null;
 const guard=()=>{if(!live.current||auth.currentUser?.uid!==uid)throw Error("계정 변경");};
 async function load(){
  if(lock.current||loaded&&cursor===null)return;
  lock.current=true;setBusy(true);setError("");
  try{guard();const token=await auth!.currentUser!.getIdToken();guard();
   const res=await fetch(base+"/v1/brewiq/calculations/history"+(cursor?"?cursor="+encodeURIComponent(cursor):""),{headers:{authorization:"Bearer "+token,accept:"application/json"},method:"GET",cache:"no-store",credentials:"omit",redirect:"error"});
   guard();if(!res.ok)throw Error("조회 불가");const data=await res.json();guard();
   if(data?.status!=="VERIFIED_HISTORY"||data.executionEligible!==false||!Array.isArray(data.records)||data.records.length>5||!data.records.every(validRow)||!(data.nextCursor===null||id(data.nextCursor)&&data.nextCursor!==cursor))throw Error("조회 검증 실패");
   setRows(old=>[...old,...data.records]);setCursor(data.nextCursor);setLoaded(true);
  }catch{if(live.current&&auth?.currentUser?.uid===uid)setError("저장된 계산 결과를 확인할 수 없습니다.");}
  finally{lock.current=false;if(live.current)setBusy(false);}
 }
 async function apply(row:HistoryRow){
  if(lock.current)return;lock.current=true;setBusy(true);setError("");
  try{guard();const flow=browserStart(auth!,uid!,base!);if(await flow.hasPending())throw Error("이전 실제 추출 요청을 먼저 복구하세요.");guard();const draft=historyDraft(row);if(window.confirm("이 조건을 새 분석 계획으로 가져옵니다. 기존 저장 기록은 변경하지 않습니다.")){guard();onSelect?.(draft);}}
  catch(e){if(live.current&&auth?.currentUser?.uid===uid)setError(e instanceof Error?e.message:"조건 가져오기 실패");}
  finally{lock.current=false;if(live.current)setBusy(false);}
 }
 const distinct=distinctHistory(rows),visible=distinct.rows.filter(r=>selected.includes(r.conditionKey)),fmt=(v:number|null,unit:string)=>v===null?"미산출":v.toFixed(2)+unit;
 return <details className="iq-card iq-help"><summary>저장된 추출 조건 비교</summary><p>서로 다른 입력 조건을 최대 3개 비교합니다. 동일 유효 추출 조건은 하나만 표시하며 예측값은 미보정 연구값입니다.</p>
 <button type="button" disabled={busy||loaded&&cursor===null} onClick={()=>void load()}>{loaded?"다음 기록":"저장 결과 조회"}</button>
 {distinct.conflicts>0&&<p role="alert">동일 입력의 예측 근거가 서로 다른 기록은 비교에서 제외했습니다.</p>}
 {distinct.rows.map(r=><div key={r.conditionKey}><label><input type="checkbox" checked={selected.includes(r.conditionKey)} disabled={busy||!selected.includes(r.conditionKey)&&visible.length>=3} onChange={e=>setSelected(old=>e.target.checked?[...old.filter(k=>distinct.rows.some(x=>x.conditionKey===k)),r.conditionKey]:old.filter(k=>k!==r.conditionKey))}/>{r.deviceId} · {r.beanId??"블렌드"} · {r.parameters.dose}g / {r.parameters.water_total}g · {r.parameters.water_temperature??"미확인"}℃ · D{r.parameters.grind} · {r.parameters.target_total_time??"미확인"}초</label></div>)}
 {visible.length>0&&<div className="record-list">{visible.map(r=><section key={r.conditionKey}><strong>{r.deviceId} · {r.beanId??"블렌드"}</strong><p>EY {fmt(r.ey,"%")} · 최종 TDS {fmt(r.tds,"%")} · 음료량 {fmt(r.cupG,"g")}</p><p>바이패스 {r.parameters.bypass_water??"미확인"}g · {r.modelVersion}</p><button type="button" disabled={busy||!r.lineageSelectable} onClick={()=>void apply(r)}>새 분석 조건으로 가져오기</button></section>)}</div>}
 {loaded&&!distinct.rows.length&&<p>표시할 완료 결과 없음</p>}{error&&<p role="alert">{error}</p>}</details>;
}
