import {useEffect,useRef,useState,type FormEvent} from "react";
import {firebaseAuth} from "../../firebase";
import {useAuth} from "../../auth/AuthProvider";
import {publicRuntimeModule,runtimeBase,scopedJournal,type StartReceipt} from "./actualBrewRuntime";
import {projectConfirmedRendererFrame} from "../brewiq/commonInputEngineReview";
import {emptyActualInput,reviewActualInput,ACTUAL_SCORE_KEYS,type ActualInput} from "./actualResultDraft";
import "./brewmotion.css";
type Projection={sessionId:string;status:string;verification:string;elapsedMs:number|null;lastSequence:number;runtimeToken:number};
type Runtime={sessionId:string;records:{session:Parameters<typeof projectConfirmedRendererFrame>[0];prediction:Parameters<typeof projectConfirmedRendererFrame>[1]};getProjection:()=>Projection|null;reconcile:()=>Promise<{status:string}>;command:(type:string,op:string)=>Promise<{status:string}>;dispose:()=>void};
type Timer={recover:()=>Promise<boolean>;hasPending:()=>Promise<boolean>};
const scoreLabels=["산미","단맛","쓴맛","바디","밸런스","종합 평가"];
export default function ActualBrewMotionPage({start,onReturn}:{start:StartReceipt;onReturn:()=>void}){
 const {user}=useAuth(),uid=user?.uid??null,auth=firebaseAuth,base=runtimeBase();
 const canvas=useRef<HTMLCanvasElement|null>(null),runtime=useRef<Runtime|null>(null),timer=useRef<Timer|null>(null),lock=useRef(false),active=useRef(false);
 const [projection,setProjection]=useState<Projection|null>(null),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[pending,setPending]=useState(false);
 const [input,setInput]=useState<ActualInput>(emptyActualInput),[draft,setDraft]=useState<ReturnType<typeof reviewActualInput>|null>(null);
 useEffect(()=>{
  let live=true;active.current=true;let connection:{dispose:()=>void}|null=null;let attached:Runtime|null=null;
  setReady(false);setProjection(null);setError("");setPending(false);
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
    if(live&&stored&&typeof stored==="object"&&"input" in stored){const x=(stored as {input:ActualInput}).input;setInput(x);setDraft(reviewActualInput(x));}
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
  const r=runtime.current,t=timer.current;if(!r||!t||lock.current)return;
  lock.current=true;setBusy(true);setError("");
  try{if(kind==="recover"){await t.recover();await r.reconcile();}
   else if(kind==="refresh"){await r.reconcile();}
   else{const res=await r.command(kind,crypto.randomUUID());if(res.status!=="CONFIRMED")throw Error("unverified");await t.recover();await r.reconcile();}
  }catch{if(active.current)setError("서버 확인 실패. 새 명령 대신 이전 명령 복구를 실행하세요.");}
  finally{try{const p=await t.hasPending();if(active.current)setPending(p);}catch{if(active.current)setPending(true);}lock.current=false;if(active.current)setBusy(false);}
 }
 async function saveDraft(e:FormEvent){
  e.preventDefault();if(!auth||!uid||projection?.status!=="STOPPED"||projection.verification!=="SERVER_CONFIRMED"||pending||lock.current)return;
  try{const reviewed=reviewActualInput(input),j=scopedJournal(auth,uid,"result:"+start.receipt.sessionId);await j.withLock(()=>j.store.save({input,reviewed}));if(active.current){setDraft(reviewed);setError("");}}catch(reason){if(active.current)setError(reason instanceof Error?reason.message:"초안 저장 실패");}
 }
 const status=projection?.verification==="SERVER_CONFIRMED"?projection.status:"UNVERIFIED",stopped=status==="STOPPED";
 const fields=[["doseG","실제 원두량 (g)"],["contactWaterG","실제 접촉수량 (g)"],["bypassWaterG","실제 바이패스 (g)"],["beverageG","최종 음료 중량 (g)"],["tdsPercent","최종 음료 실측 TDS (%)"]] as const;
 return <section className="brewmotion-page"><div className="data-panel"><h2>실제 추출 · 서버 확인</h2><p>Session {start.receipt.sessionId}</p><div className="brewmotion-canvas-wrap"><canvas ref={canvas} aria-label="서버 확인 BrewMotion 3D"/></div><p>서버 상태: {status} · {projection?.elapsedMs==null?"미확인":(projection.elapsedMs/1000).toFixed(1)+"초"}</p><p className="form-guidance">3D는 계획 시각화이며 실측 주입이 아닙니다. 서버 시간은 5초 간격으로 갱신합니다.</p>
 <div className="form-actions">{pending?<button disabled={!ready||busy} onClick={()=>void command("recover")}>이전 Timer 명령 복구</button>:<>{status==="IDLE"&&<button disabled={!ready||busy} onClick={()=>void command("start")}>실제 추출 시작</button>}{status==="RUNNING"&&<button disabled={!ready||busy} onClick={()=>void command("pause")}>일시정지</button>}{status==="PAUSED"&&<button disabled={!ready||busy} onClick={()=>void command("resume")}>재개</button>}{["RUNNING","PAUSED"].includes(status)&&<button disabled={!ready||busy} onClick={()=>void command("stop")}>추출 종료</button>}</>}<button disabled={!ready||busy} onClick={()=>void command("refresh")}>서버 상태 확인</button><button disabled={busy} onClick={onReturn}>BrewIQ로 돌아가기</button></div>
 {error&&<p role="alert">{error}</p>}
 {stopped&&!pending&&<form onSubmit={saveDraft} className="entry-form"><h3>추출 종료 · 실측 결과 입력</h3><p>측정하지 않은 값은 비워 둡니다. TDS와 중량은 동일한 최종 음료 기준입니다. EY는 실측값으로만 계산합니다.</p>{fields.map(([k,label])=><label key={k}>{label}<input inputMode="decimal" value={input[k]} onChange={e=>{setDraft(null);setInput(v=>({...v,[k]:e.target.value}));}}/></label>)}{ACTUAL_SCORE_KEYS.map((k,i)=><label key={k}>{scoreLabels[i]} (0~5, 0.1 단위)<input inputMode="decimal" value={input.scores[k]} onChange={e=>{setDraft(null);setInput(v=>({...v,scores:{...v.scores,[k]:e.target.value}}));}}/></label>)}<label>메모<textarea value={input.memo} onChange={e=>{setDraft(null);setInput(v=>({...v,memo:e.target.value}));}}/></label><button type="submit">실측 결과 로컬 초안 저장</button>{draft&&<p>로컬 초안 저장 · 계산 EY {draft.eyPercent===null?"미산출":draft.eyPercent.toFixed(2)+"%"}</p>}<p className="form-guidance">아직 운영 DB 결과 저장기는 연결되지 않았습니다. 초안은 이 계정·기기에서 복구하며, 새 추출은 차단합니다.</p></form>}
 </div></section>;
}
