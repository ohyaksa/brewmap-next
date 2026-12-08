import TemporalResearchGraphs from "../brewiq/TemporalResearchGraphs";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {firebaseAuth} from "../../firebase";
import {useAuth} from "../../auth/AuthProvider";
import {browserStart,publicRuntimeModule,runtimeBase,scopedJournal,type StartReceipt,type CancelReceipt} from "./actualBrewRuntime";
import {projectConfirmedRendererFrame,projectConfirmedResearch} from "../brewiq/commonInputEngineReview";
import {emptyActualInput,reviewActualInput,ACTUAL_SCORE_KEYS,type ActualInput} from "./actualResultDraft";
import {saveActualResultDraft,submitActualResult,type ResultReceipt} from "./actualResultClient";
import "./brewmotion.css";
import {EmergencyStopwatch} from "./ConnectionFallback";
import ActualStageEditor from "./ActualStageEditor";
import {reviewActualStages,stagePlansFromEvents,type StageActualInput} from "./actualStageReview";
import {usePreparationCountdown} from "./usePreparationCountdown";
type Projection={sessionId:string;status:string;verification:string;elapsedMs:number|null;lastSequence:number;runtimeToken:number};
type Runtime={sessionId:string;records:{session:Parameters<typeof projectConfirmedRendererFrame>[0];prediction:Parameters<typeof projectConfirmedRendererFrame>[1]};getProjection:()=>Projection|null;reconcile:()=>Promise<{status:string}>;command:(type:string,op:string)=>Promise<{status:string}>;dispose:()=>void};
type Timer={recover:()=>Promise<boolean>;hasPending:()=>Promise<boolean>};
const scoreLabels=["산미","단맛","쓴맛","바디","밸런스","종합 평가"];
export default function ActualBrewMotionPage({start,onReturn,onSafeToLeave,onCancelled,onOpenBrewLog}:{start:StartReceipt;onReturn:()=>void;onOpenBrewLog?:()=>void;onSafeToLeave?:(safe:boolean)=>void;onCancelled?:(receipt:Pick<CancelReceipt,"status"|"sessionId">)=>void}){
 const {user}=useAuth(),uid=user?.uid??null,auth=firebaseAuth,base=runtimeBase();
 const canvas=useRef<HTMLCanvasElement|null>(null),runtime=useRef<Runtime|null>(null),timer=useRef<Timer|null>(null),lock=useRef(false),active=useRef(false);
 const [projection,setProjection]=useState<Projection|null>(null),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[pending,setPending]=useState(false),[cancelPending,setCancelPending]=useState(false);
 const [input,setInput]=useState<ActualInput>(emptyActualInput),[draft,setDraft]=useState<ReturnType<typeof reviewActualInput>|null>(null);
 const [draftSaved,setDraftSaved]=useState(false),[stageBlocked,setStageBlocked]=useState(false);
 const [resultReceipt,setResultReceipt]=useState<ResultReceipt|null>(null),[resultPending,setResultPending]=useState(false);
 useEffect(()=>{
  let live=true;active.current=true;let connection:{dispose:()=>void}|null=null;let attached:Runtime|null=null;
  setReady(false);setProjection(null);setError("");setPending(false);setCancelPending(false);setResultPending(false);setResultReceipt(null);setDraftSaved(false);
  if(!auth||!uid||!base){setError("운영 서버 연결이 확인되지 않았습니다.");return()=>{active.current=false;};}
  const a=auth,u=uid,url=base;
  async function init(){
   try{
    const [http,durable,attach,renderer]=await Promise.all(["committed-motion-http-client.mjs","durable-timer-authority.mjs","committed-motion-runtime.mjs","confirmed-renderer-connection.mjs"].map(publicRuntimeModule));
    if(!live)return;
    const journal=scopedJournal(a,u,"timer:"+start.receipt.sessionId);
    const api=http.createCommittedMotionHttpClient({baseUrl:url,authUid:u,getCurrentUid:()=>a.currentUser?.uid??null,getIdToken:()=>{journal.assertScope();return a.currentUser!.getIdToken();}});
    const authority=durable.createDurableTimerAuthority({authority:api,sessionId:start.receipt.sessionId,...journal}) as Timer;
    timer.current=authority;
    const next=await attach.attachCommittedMotionRuntime({...start,authUid:u,getCurrentUid:()=>a.currentUser?.uid??null,loadCommittedPair:api.loadCommittedPair,authority,onProjection:(p:Projection)=>{if(live)setProjection(p);}}) as Runtime;
    if(!live){next.dispose();return;}
    attached=next;runtime.current=next;
    setProjection(next.getProjection());setPending(await authority.hasPending());
    if(!live||!canvas.current)return;
    connection=renderer.createConfirmedRendererConnection({canvas:canvas.current,session:next.records.session,prediction:next.records.prediction,projectFrame:projectConfirmedRendererFrame,getTimerRuntimeProjection:next.getProjection});
    (connection as {mount:()=>void;dispose:()=>void}).mount();
    setReady(true);
    const stored=await scopedJournal(a,u,"result:"+start.receipt.sessionId).store.load();
    if(live&&stored&&typeof stored==="object"&&"input" in stored){const x=(stored as {input:ActualInput}).input;setInput(x);setDraft(reviewActualInput(x));setResultPending("submission" in stored);setDraftSaved(!("submission" in stored));}
   }catch{if(live){setError("저장된 Session, 서버 Timer 또는 3D 연결을 검증하지 못했습니다.");setReady(false);}}
  }
  void init();
  return()=>{live=false;active.current=false;connection?.dispose();attached?.dispose();runtime.current=null;timer.current=null;};
 },[auth,uid,base,start]);
 // Server-only time. No local extrapolation; provisional polling interval to
 // limit document reads. Do not queue overlapping or hidden-tab reads.
 useEffect(()=>{
  if(!ready||projection?.status!=="RUNNING")return;
  const id=window.setInterval(()=>{if(!document.hidden&&!lock.current){lock.current=true;void runtime.current?.reconcile().catch(()=>{}).finally(()=>{lock.current=false;});}},5000);
  return()=>window.clearInterval(id);
 },[ready,projection?.status]);
 async function command(kind:string){
  const r=runtime.current,t=timer.current;if(!r||!t||lock.current||(cancelPending&&kind!=="refresh"&&kind!=="recover"))return;
  lock.current=true;setBusy(true);setError("");
  try{if(kind==="recover"){await t.recover();await r.reconcile();}
   else if(kind==="refresh"){await r.reconcile();}
   else{const res=await r.command(kind,crypto.randomUUID());if(res.status!=="CONFIRMED")throw Error("unverified");await t.recover();await r.reconcile();}
  }catch{if(active.current)setError("서버 확인 실패. 새 명령 대신 이전 명령 복구를 실행하세요.");}
  finally{try{const p=await t.hasPending();if(active.current)setPending(p);}catch{if(active.current)setPending(true);}lock.current=false;if(active.current)setBusy(false);}
 }
 async function cancelPlan(){
  if(!auth||!uid||!base||!onCancelled||lock.current||pending)return;
  const latest=runtime.current?.getProjection();
  if(!cancelPending&&(!ready||latest?.verification!=="SERVER_CONFIRMED"||latest.status!=="IDLE"))return;
  preparation.cancel();lock.current=true;setBusy(true);setError("");
  try{const flow=browserStart(auth,uid,base);const receipt=await flow.cancel({sessionId:start.receipt.sessionId,inputHash:start.inputHash});if(active.current&&auth.currentUser?.uid===uid)onCancelled(receipt);}
  catch{if(active.current&&auth.currentUser?.uid===uid){setError("추출 계획 취소를 확인하지 못했습니다. 기존 요청은 보존됩니다.");try{const flow=browserStart(auth,uid,base);setCancelPending(!!await flow.pendingCancellation());await runtime.current?.reconcile();}catch{setCancelPending(true);}}}
  finally{lock.current=false;if(active.current)setBusy(false);}
 }
 async function verifyRemoteCancel(){
  if(!auth||!uid||!base||!onCancelled||lock.current)return;
  preparation.cancel();lock.current=true;setBusy(true);setError("");
  try{const result=await browserStart(auth,uid,base).verifyRemoteCancellation({sessionId:start.receipt.sessionId,inputHash:start.inputHash});
   if(active.current&&auth.currentUser?.uid===uid){if(result.released)onCancelled({status:"CANCELLED",sessionId:result.sessionId});else{setError("서버 취소가 확정되지 않았습니다. 기존 요청을 유지합니다.");await runtime.current?.reconcile();}}
  }catch{if(active.current&&auth.currentUser?.uid===uid)setError("서버 취소 상태를 확인할 수 없습니다. 기존 요청을 유지합니다.");}
  finally{lock.current=false;if(active.current)setBusy(false);}
 }
 async function saveLocalDraft(){
  if(!auth||!uid||!ready||projection?.status!=="STOPPED"||projection.verification!=="SERVER_CONFIRMED"||pending||resultPending||resultReceipt||lock.current)return;
  lock.current=true;setBusy(true);setError("");
  try{const reviewed=await saveActualResultDraft({auth,uid,start,input});if(active.current){setDraft(reviewed);setDraftSaved(true);}}
  catch(reason){if(active.current)setError(reason instanceof Error?reason.message:"임시저장 실패");}
  finally{lock.current=false;if(active.current)setBusy(false);}
 }
 async function saveResult(e:FormEvent){
  e.preventDefault();if(!auth||!uid||!base||!ready||projection?.status!=="STOPPED"||projection.verification!=="SERVER_CONFIRMED"||pending||lock.current||resultReceipt)return;
  lock.current=true;setBusy(true);setError("");
  try{let finalInput=input;
   // A pending request must replay its original input, not a newer stage draft.
   if(!resultPending){if(stageBlocked)throw Error("단계별 실측 입력을 먼저 저장하거나 확인하세요.");
    const j=scopedJournal(auth,uid,"stage-observation:"+start.receipt.sessionId);
    const local=await j.withLock(()=>j.store.load()) as {sessionId:string;inputHash:string;plans:ReturnType<typeof stagePlansFromEvents>;input:StageActualInput[]}|null;
    const {stageObservations:previousStages,...rest}=input;finalInput=rest;
    if(local!==null){const events=runtime.current?.records.session.plan_snapshot.pour_events;if(!events||local.sessionId!==start.receipt.sessionId||local.inputHash!==start.inputHash||JSON.stringify(local.plans)!==JSON.stringify(stagePlansFromEvents(events)))throw Error("저장된 단계 기록이 현재 확정 계획과 일치하지 않습니다.");
     const review=reviewActualStages(local.plans,local.input);if(!review.hasActual)throw Error("기기 단계 기록을 확인하세요.");
     finalInput={...rest,stageObservations:review.rows.map(({sequence,amountG,pourS,waitS})=>({sequence,amountG,pourS,waitS}))};}
    setInput(finalInput);
   }
   const reviewed=reviewActualInput(finalInput);setDraft(reviewed);const receipt=await submitActualResult({auth,uid,base,start,input:finalInput});if(active.current){setResultReceipt(receipt);setResultPending(false);}}
  catch(reason){if(active.current){setError(reason instanceof Error?reason.message:"저장 결과를 확인하지 못했습니다.");try{const j=scopedJournal(auth,uid,"result:"+start.receipt.sessionId),stored=await j.store.load();setResultPending(!!stored&&typeof stored==="object"&&"submission" in stored);}catch{setResultPending(true);}}}
  finally{lock.current=false;if(active.current)setBusy(false);}
 }
 const status=projection?.verification==="SERVER_CONFIRMED"?projection.status:"UNVERIFIED",stopped=status==="STOPPED";
 const resultLocked=busy||resultPending||resultReceipt!==null;
 const preparation=usePreparationCountdown(ready&&!busy&&!pending&&!cancelPending&&status==="IDLE"&&!!uid,()=>{
  const latest=runtime.current?.getProjection();
  if(!active.current||auth?.currentUser?.uid!==uid||latest?.verification!=="SERVER_CONFIRMED"||latest.status!=="IDLE"||lock.current){setError("추출 시작 전 서버 상태가 변경되었습니다. 다시 확인하세요.");return;}
  void command("start");
 });
 useEffect(()=>{onSafeToLeave?.(stopped&&ready&&!busy&&!pending&&!resultPending&&resultReceipt!==null);return()=>onSafeToLeave?.(false);},[stopped,ready,busy,pending,resultPending,resultReceipt,onSafeToLeave]);
 const fields=[["doseG","실제 원두량 (g)"],["contactWaterG","실제 접촉수량 (g)"],["bypassWaterG","실제 바이패스 (g)"],["beverageG","최종 음료 중량 (g)"],["tdsPercent","최종 음료 실측 TDS (%)"]] as const;
 const currentRuntime=runtime.current;
 const confirmedResearch=ready&&currentRuntime&&projection?projectConfirmedResearch(currentRuntime.records.session,currentRuntime.records.prediction,projection):null;
 const review=confirmedResearch&&currentRuntime?currentRuntime.records.prediction.predicted_outputs.temporal_research:null;
 return <section className="brewmotion-page"><div className="data-panel"><h2>실제 추출 · 서버 확인</h2><p>Session {start.receipt.sessionId}</p><div className="brewmotion-canvas-wrap bm-preparation-scene"><canvas ref={canvas} aria-label="서버 확인 BrewMotion 3D"/>{preparation.remaining!==null&&<div className="bm-preparation-overlay" role="status" aria-label="추출 시작 카운트다운"><strong>{preparation.remaining}</strong><span>추출 준비 · 초</span><button type="button" onClick={preparation.cancel}>취소</button></div>}{status==="IDLE"&&preparation.remaining===null&&<div className="bm-ready-label">추출 준비 · 대기 중</div>}</div><p>서버 상태: {status} · {projection?.elapsedMs==null?"미확인":(projection.elapsedMs/1000).toFixed(1)+"초"}</p><p className="form-guidance">3D는 계획 시각화이며 실측 주입이 아닙니다. 서버 시간은 5초 간격으로 갱신합니다.</p>{review&&confirmedResearch&&<details><summary>B 타입 누적 맛 및 유속 그래프 (서버 확인 시간)</summary><TemporalResearchGraphs review={review} elapsedS={confirmedResearch.planElapsedS}/></details>}
 <div className="form-actions">{pending?<button disabled={!ready||busy} onClick={()=>void command("recover")}>이전 Timer 명령 복구</button>:<>{status==="IDLE"&&!cancelPending&&<button disabled={!ready||busy} onClick={()=>preparation.remaining!==null?preparation.cancel():preparation.start()}>{preparation.remaining!==null?"카운트다운 취소":"실제 추출 시작"}</button>}{status==="RUNNING"&&!cancelPending&&<button disabled={!ready||busy} onClick={()=>void command("pause")}>일시정지</button>}{status==="PAUSED"&&!cancelPending&&<button disabled={!ready||busy} onClick={()=>void command("resume")}>재개</button>}{!cancelPending&&["RUNNING","PAUSED"].includes(status)&&<button disabled={!ready||busy} onClick={()=>void command("stop")}>추출 종료</button>}</>}{onCancelled&&(cancelPending||status==="IDLE")&&<button disabled={busy||pending||(!ready&&!cancelPending)} onClick={()=>void cancelPlan()}>{cancelPending?"이전 취소 확인 / 재시도":"추출 계획 취소 · 조건 수정"}</button>}<button disabled={!ready||busy} onClick={()=>{preparation.cancel();void command("refresh");}}>서버 상태 확인</button>{onCancelled&&(pending||["IDLE","UNVERIFIED"].includes(status))&&<button disabled={busy} onClick={()=>void verifyRemoteCancel()}>다른 기기 취소 확인</button>}<button disabled={busy} onClick={onReturn}>BrewIQ로 돌아가기</button></div>
 {error&&<p role="alert">{error}</p>}
 <EmergencyStopwatch key={start.receipt.sessionId}/>
 {stopped&&!pending&&ready&&auth&&uid&&runtime.current&&<ActualStageEditor key={uid+":"+start.receipt.sessionId} auth={auth} uid={uid} start={start} events={runtime.current.records.session.plan_snapshot.pour_events} locked={resultLocked} onBlocked={setStageBlocked}/>}
 {stopped&&!pending&&<form onSubmit={saveResult} className="entry-form"><h3>추출 종료 · 실측 결과 입력</h3><p>측정하지 않은 값은 비워 둡니다. TDS와 중량은 동일한 최종 음료 기준입니다. EY는 실측값으로만 계산합니다.</p>{fields.map(([k,label])=><label key={k}>{label}<input inputMode="decimal" disabled={resultLocked} value={input[k]} onChange={e=>{setDraft(null);setDraftSaved(false);setInput(v=>({...v,[k]:e.target.value}));}}/></label>)}{ACTUAL_SCORE_KEYS.map((k,i)=><label key={k}>{scoreLabels[i]} (0~5, 0.1 단위)<input inputMode="decimal" disabled={resultLocked} value={input.scores[k]} onChange={e=>{setDraft(null);setDraftSaved(false);setInput(v=>({...v,scores:{...v.scores,[k]:e.target.value}}));}}/></label>)}<label>메모<textarea disabled={resultLocked} value={input.memo} onChange={e=>{setDraft(null);setDraftSaved(false);setInput(v=>({...v,memo:e.target.value}));}}/></label>{!resultReceipt&&!resultPending&&<button type="button" disabled={!ready||busy} onClick={()=>void saveLocalDraft()}>기기에 임시저장</button>}{draftSaved&&<p role="status">기기 임시저장 완료 · 서버 저장 아님</p>}{!resultReceipt&&<button type="submit" className="primary-action" disabled={!ready||busy||(!resultPending&&stageBlocked)}>{resultPending?"이전 결과 저장 확인 / 재시도":"실측 결과 및 관능평가 저장"}</button>}{draft&&<p>실측 기반 계산 EY {draft.eyPercent===null?"미산출":draft.eyPercent.toFixed(2)+"%"}</p>}{resultReceipt?<section className="recipe-detail" aria-label="예측 실측 비교"><h3>서버 저장 확인 · 예측과 실측 비교</h3><p>측정 기록 저장 완료{resultReceipt.stageObservations?" · 단계별 실측 저장 완료":""}{resultReceipt.evaluationId?" · 관능평가 저장 완료":" · 관능평가 미입력"}</p><table><thead><tr><th>항목</th><th>예측</th><th>실측 / 계산</th><th>차이 (실제−예측)</th></tr></thead><tbody>{resultReceipt.comparison.map(row=><tr key={row.key}><th>{row.key==="EY"?"EY":row.key==="TDS"?"최종 TDS":"최종 음료량"}</th><td>{row.predicted===null?"미산출":row.predicted.toFixed(2)+" "+row.unit}</td><td>{row.actual===null?"미측정":row.actual.toFixed(2)+" "+row.unit}</td><td>{row.difference===null?"비교 불가":(row.difference>0?"+":"")+row.difference.toFixed(2)+" "+(row.unit==="%"?"%p":"g")}</td></tr>)}</tbody></table><p className="form-guidance">최종 음료 기준만 비교합니다. 희석 전 예측이나 미입력 값을 대신 사용하지 않습니다. 예측값은 미보정 연구 추정값입니다.</p><div className="form-actions">{onOpenBrewLog&&<button type="button" disabled={!ready||busy||resultPending} onClick={onOpenBrewLog}>추출 기록 열기</button>}<button type="button" onClick={onReturn}>새 추출 준비</button></div></section>:<p className="form-guidance">저장 확인 전에는 기존 요청의 내용 변경 및 새 추출을 차단합니다. 결과 서버가 활성화되어 있어야 저장할 수 있습니다.</p>}</form>}
 </div></section>;
}
