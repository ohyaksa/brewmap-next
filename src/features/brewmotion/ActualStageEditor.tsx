import {useEffect,useMemo,useRef,useState} from "react";
import type {Auth} from "firebase/auth";
import {scopedJournal,type StartReceipt} from "./actualBrewRuntime";
import {emptyStageActual,reviewActualStages,stagePlansFromEvents,type StageActualInput} from "./actualStageReview";
type Events=Parameters<typeof stagePlansFromEvents>[0];
export default function ActualStageEditor({auth,uid,start,events,locked=false,onBlocked}:{auth:Auth;uid:string;start:StartReceipt;events:Events;locked?:boolean;onBlocked?:(blocked:boolean)=>void}){
 const plans=useMemo(()=>{try{return stagePlansFromEvents(events);}catch{return null;}},[events]);
 const baseline=useRef<string|null>(null);
 const [dirty,setDirty]=useState(false);
 const [input,setInput]=useState<StageActualInput[]>([]),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState("");
 useEffect(()=>{let live=true;setLoaded(false);setDirty(false);setError("");setMessage("");baseline.current=null;
  if(!plans)return;
  async function load(){try{
   const j=scopedJournal(auth,uid,"stage-observation:"+start.receipt.sessionId);
   const old=await j.withLock(()=>j.store.load()) as {inputHash:string;plans:typeof plans;input:StageActualInput[]}|null;
   if(old&&(old.inputHash!==start.inputHash||JSON.stringify(old.plans)!==JSON.stringify(plans)))throw Error("이전 단계 기록과 확정 계획이 일치하지 않습니다.");
   const rows=old?.input??emptyStageActual(plans!);reviewActualStages(plans!,rows);if(live){baseline.current=old===null?null:JSON.stringify(old);setInput(rows);setLoaded(true);if(old)setMessage("이 기기에 보관된 실측 단계 기록을 불러왔습니다.");}
  }catch(reason){if(live)setError(reason instanceof Error?reason.message:"기록을 읽지 못했습니다.");}}void load();return()=>{live=false;};
 },[auth,uid,start,plans]);
 useEffect(()=>{onBlocked?.(!!plans&&(!loaded||busy||dirty||!!error));return()=>onBlocked?.(false);},[onBlocked,plans,loaded,busy,dirty,error]);
 if(!plans)return <p role="alert">서버 확정 주입 단계 확인 불가</p>;
 let review:ReturnType<typeof reviewActualStages>|null=null;
 if(loaded)try{review=reviewActualStages(plans,input);}catch{/* Do not replace invalid input with measurements. */}
 const change=(i:number,k:"amountG"|"pourS"|"waitS",v:string)=>{setInput(rows=>rows.map((r,j)=>i===j?{...r,[k]:v}:r));setDirty(true);setMessage("");};
 async function save(){if(!plans||!loaded||busy||locked)return;setBusy(true);setMessage("");setError("");
  try{const value=reviewActualStages(plans,input);if(!value.hasActual)throw Error("실제로 측정한 값을 하나 이상 입력하세요.");
   const j=scopedJournal(auth,uid,"stage-observation:"+start.receipt.sessionId);
   await j.withLock(async()=>{const old=await j.store.load() as {inputHash?:string;plans?:unknown}|null;if(old&&(old.inputHash!==start.inputHash||JSON.stringify(old.plans)!==JSON.stringify(plans)))throw Error("기존 기록과 확정 계획이 일치하지 않습니다.");
    if((old===null?null:JSON.stringify(old))!==baseline.current)throw Error("다른 화면에서 기록이 변경되었습니다. 화면을 다시 열어 확인하세요.");
    const next={sessionId:start.receipt.sessionId,inputHash:start.inputHash,plans,input,recordedAt:new Date().toISOString()};await j.store.save(next);baseline.current=JSON.stringify(next);setDirty(false);
   });j.assertScope();setMessage("기기 단계 기록 저장 완료 · 최종 결과 저장 시 서버에 포함");
  }catch(reason){setError(reason instanceof Error?reason.message:"기기 저장 실패");}finally{setBusy(false);}
 }
 return <section className="recipe-detail"><h3>단계별 실제 추출 기록 · 선택 입력</h3><p>서버에서 확정한 계획과 직접 측정한 결과를 별도로 표시합니다. 측정하지 않은 값은 빈칸으로 둡니다. 단계 기록을 먼저 기기에 저장하면 최종 결과 저장 시 함께 전송합니다. 저장된 결과는 변경할 수 없습니다.</p>{loaded?plans.map((p,i)=><div className="recipe-detail" key={p.sequence}><strong>{p.sequence}단계</strong><p>계획: {p.plannedG}g · 붓기 {p.plannedPourS}초 · 대기 {p.plannedWaitS}초</p><div className="form-grid two"><label>{p.sequence}단계 실제 주입량 (g)<input inputMode="decimal" disabled={busy||locked} value={input[i].amountG} onChange={e=>change(i,"amountG",e.target.value)}/></label><label>{p.sequence}단계 실제 붓기 (초)<input inputMode="decimal" disabled={busy||locked} value={input[i].pourS} onChange={e=>change(i,"pourS",e.target.value)}/></label><label>{p.sequence}단계 실제 대기 (초)<input inputMode="decimal" disabled={busy||locked} value={input[i].waitS} onChange={e=>change(i,"waitS",e.target.value)}/></label></div><p>실제 누적 {review?.rows[i]?.cumulativeG?.toFixed(1)??"미확인"}g · 평균 유속 {review?.rows[i]?.averageFlowGPerS?.toFixed(2)??"미확인"} g/s</p></div>):<p>기기 단계 기록 확인 중</p>}{loaded&&<><p>실제 합계 {review?.totalG?.toFixed(1)??"미확인"}g · 단계 시간 합계 {review?.totalS?.toFixed(1)??"미확인"}초 (미배정 시간 제외)</p><button type="button" disabled={busy||locked||!review?.hasActual} onClick={()=>void save()}>실측 단계 기기에 저장</button></>}{dirty&&<p role="status">아직 저장하지 않은 단계 입력이 있습니다. 기기에 먼저 저장하세요.</p>}{message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}</section>;
}
