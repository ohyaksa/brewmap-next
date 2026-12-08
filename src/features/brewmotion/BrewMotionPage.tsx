import TemporalResearchGraphs from "../brewiq/TemporalResearchGraphs";
import {buildCumulativeTaste,cumulativeTasteAt} from "../brewiq/cumulativeTastePreview";
import { useEffect, useMemo, useRef, useState } from "react";
import "./brewmotion.css";
import "../dashboard/quickBrew.css";
import {projectMotionPreview,type MotionPreview} from "./planMotionPreview";
import LocalMeasurementForm from "../brewiq/LocalMeasurementForm";
import {calibrationPlan,type LocalObservation} from "../brewiq/localCalibration";
import {guidePresentation,guideVisualFrame,guideTime} from "./guidePresentation";
import {useGuideWakeLock,useGuideAnnouncements} from "./guideAssist";
import {usePreparationCountdown} from "./usePreparationCountdown";

type Dripper = "v60" | "blueBottle" | "kalita";

const labels: Record<Dripper, string> = {
  v60: "Hario V60",
  blueBottle: "Blue Bottle",
  kalita: "Kalita Wave"
};

export default function BrewMotionPage({preview=null,quickGuide=false,onConfirmBrew,onReturnHome,onReturnToAnalysis,observationId,observationBeanKey,onSaveObservation}:{preview?:MotionPreview|null;quickGuide?:boolean;onConfirmBrew?:()=>void;onReturnHome?:()=>void;onReturnToAnalysis?:()=>void;observationId?:string;observationBeanKey?:string;onSaveObservation?:(r:LocalObservation)=>void}={}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<{ setDripper: (value: Dripper) => void; dispose: () => boolean; setAudioEnabled:(x:boolean)=>boolean;playAudioCue:(f:number,d:number,g:number)=>boolean } | null>(null);
  const [dripper, setDripper] = useState<Dripper>(preview?.dripper??"v60");
  const [status, setStatus] = useState("3D Renderer 준비 중");
  const [error, setError] = useState("");
  const [seconds,setSeconds]=useState(0);
  const [playing,setPlaying]=useState(false);
  const [started,setStarted]=useState(false),[rendererReady,setRendererReady]=useState(false);
  const preparation=usePreparationCountdown(!!preview&&rendererReady&&!playing,()=>{setStarted(true);setPlaying(true);});
  const [hiddenPause,setHiddenPause]=useState(false);
  const [confirmed,setConfirmed]=useState(false),[confirmError,setConfirmError]=useState("");
  const current=preview?projectMotionPreview(preview,seconds,playing):null;
  const cupTasteModel=useMemo(()=>preview?buildCumulativeTaste(preview.review,preview.tasteReference?.roast,preview.tasteReference):null,[preview]);
  const cupTaste=cupTasteModel?cumulativeTasteAt(cupTasteModel,seconds):null;
  const guide=preview&&current&&quickGuide?guidePresentation(preview,current,seconds):null;
  const wake=useGuideWakeLock(!!guide&&(playing||preparation.remaining!==null));
  const assist=useGuideAnnouncements({enabled:!!guide,playing,complete:current?.phase==="COMPLETE",cueKey:guide?.cueKey??"",cue:guide?.cue??"",renderer:rendererRef});
  const frameRef=useRef<ReturnType<typeof guideVisualFrame>|NonNullable<typeof current>["frame"]|null>(current?.frame??null);
  frameRef.current=quickGuide&&preview&&current?guideVisualFrame(current,preview,seconds):current?.frame??null;
  // Local preview clock only; never used as server-confirmed elapsed time.
  useEffect(()=>{if(!preview||!playing)return;let last=performance.now();const id=window.setInterval(()=>{const now=performance.now(),dt=Math.max(0,quickGuide?(now-last)/1000:Math.min(.25,(now-last)/1000));last=now;setSeconds(s=>Math.min(preview.review.durationS,s+dt));},100);return ()=>window.clearInterval(id);},[preview,playing,quickGuide]);
  useEffect(()=>{if(!preview)return;const pause=()=>{if(document.hidden){setPlaying(false);if(quickGuide)setHiddenPause(true);}};document.addEventListener("visibilitychange",pause);return()=>document.removeEventListener("visibilitychange",pause);},[quickGuide,preview]);
  useEffect(()=>{if(preview&&seconds>=preview.review.durationS)setPlaying(false);},[preview,seconds]);

  useEffect(() => {
    let cancelled = false;
    setRendererReady(false);
    let instance: { mount: () => unknown; setDripper: (value: Dripper) => void; dispose: () => boolean } | null = null;

    async function mount() {
      try {
        const moduleUrl = new URL(`${import.meta.env.BASE_URL}static-scene-renderer.mjs`, window.location.href);
        const { StaticSceneRenderer } = await import(/* @vite-ignore */ moduleUrl.href);
        if (cancelled || !canvasRef.current) return;
        const candidate = new StaticSceneRenderer({
          canvas: canvasRef.current,
          dripper,
          onStatus: (event: { status?: string; reason?: string; error?: unknown }) => {
            if (cancelled) return;
            if (event.status === "stopped") {
              setRendererReady(false);setPlaying(false);
              setStatus(`Renderer 중지: ${event.reason ?? "확인 필요"}`);
            } else if (event.status === "error") {
              const message = event.error instanceof Error ? event.error.message : "렌더링 중 오류가 발생했습니다.";
              setRendererReady(false);setPlaying(false);setError(message);
              setStatus("Renderer 오류");
            } else if (event.status === "running") {
              setRendererReady(true);
              setStatus(preview?"3D Renderer 실행 중 · 계획 미리보기":"3D Renderer 실행 중 · 정적 장면 미리보기");
            } else if (event.status === "ready") {
              setStatus("3D Renderer 준비 완료");
            }
          },
          getFrameState: () => frameRef.current,
          getTimerRuntimeProjection: () => null
        });
        instance = candidate;
        candidate.mount();
        rendererRef.current = candidate;
      } catch (cause) {
        if (!cancelled) {
          setRendererReady(false);setPlaying(false);setError(cause instanceof Error ? cause.message : "Renderer 초기화 실패");
          setStatus("Renderer를 시작하지 못했습니다.");
        }
      }
    }

    void mount();
    return () => {
      cancelled = true;
      if (instance) instance.dispose();
      if (rendererRef.current === instance) rendererRef.current = null;
    };
  }, [preview]);

  function resetGuide(){preparation.cancel();setPlaying(false);setStarted(false);setSeconds(0);setHiddenPause(false);setConfirmed(false);assist.reset();}
  function beginOrResume(){
    if(!preview||!rendererReady)return;
    if(preparation.remaining!==null){preparation.cancel();return;}
    if(playing){setPlaying(false);return;}
    if(seconds>=preview.review.durationS){resetGuide();preparation.start();return;}
    setHiddenPause(false);
    if(!started&&seconds===0){preparation.start();return;}
    setStarted(true);setPlaying(true);
  }
  function changeDripper(value: Dripper) {
    if(preview)return;
    setDripper(value);
    rendererRef.current?.setDripper(value);
  }

  return <section className={"brewmotion-page"+(quickGuide?" bm-quick-guide":"")}>
    <div className="brewmotion-panel">
      <div className="brewmotion-heading">
        <div><p className="eyebrow">BREWMOTION / RENDERER</p><h2>{quickGuide?"빠른 추출 안내":"3D 브루잉 장면"}</h2><p>{quickGuide?"계획에 맞추어 직접 물을 부으세요. 기기 타이머 안내입니다.":"기존 BrewMotion Renderer를 React 앱 내부 화면에 연결했습니다."}</p></div>
        <span className="brewmotion-state">{status}</span>
      </div>
      {quickGuide&&preview&&current&&<div className="qb-guide-clock" aria-label="빠른 추출 타이머">{guide&&<><div className="bm-guide-top"><span>{labels[dripper]} · {preview.plan.analysis.doseG}g</span><span>{current.stage??preview.plan.stages.length}/{preview.plan.stages.length}단계</span></div><div className="bm-guide-time"><strong>{guideTime(seconds)}</strong><span>/ {guideTime(preview.review.durationS)}</span></div><div className={"bm-phase bm-"+current.phase.toLowerCase()}><strong>{preparation.remaining!==null?"추출 준비":!started?"추출 시작 대기":guide.phaseLabel}</strong><span>{preparation.remaining!==null?preparation.remaining+"초 후 시작":!started?"시작 버튼을 누르세요":"남은 "+Math.ceil(guide.remaining)+"초"}</span></div><div className="bm-guide-water"><div><small>현재 목표 누적</small><strong>{guide.target.toFixed(1)}g</strong></div><div><small>단계 종료 목표</small><strong>{guide.endTarget.toFixed(1)}g</strong></div></div><div className="bm-water-track" role="progressbar" aria-label="계획 물량 진행" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(guide.waterProgress)}><i style={{width:guide.waterProgress+"%"}}/></div><div className="bm-guide-next"><span>{guide.nextLabel}</span><small>총 접촉수 {guide.total}g</small></div></>}<div className="form-actions"><button type="button" className="primary-action" disabled={!rendererReady} onClick={beginOrResume}>{preparation.remaining!==null?"카운트다운 취소":playing?"안내 일시정지":!started||seconds>=preview.review.durationS?"추출 시작":"안내 계속"}</button><button type="button" className="secondary-action" onClick={resetGuide}>안내 초기화</button></div><div className="bm-guide-options"><button type="button" aria-pressed={assist.sound} onClick={assist.toggleSound}>소리 {assist.sound?"켜짐":"꺼짐"}</button><button type="button" aria-pressed={assist.voice} onClick={assist.toggleVoice}>음성 {assist.voice?"켜짐":"꺼짐"}</button><small role="status">{wake==="active"?"화면 유지 중":wake==="unavailable"?"화면 유지 미지원":wake==="released"?"화면 유지 해제":wake==="requesting"?"화면 유지 확인 중":"화면 유지 대기"}</small></div>{assist.message&&<p role="status">{assist.message}</p>}{hiddenPause&&<p>화면을 벗어나 안내를 일시정지했습니다. 실제 경과시간을 확인 후 계속하세요.</p>}{current.phase==="COMPLETE"&&<><p>안내가 끝났습니다. 직접 추출하셨다면 홈 화면의 최근 추출에 표시할 수 있습니다.</p>{onConfirmBrew&&<button type="button" disabled={confirmed} onClick={()=>{try{onConfirmBrew();setConfirmed(true);setConfirmError("");}catch(e){setConfirmError(e instanceof Error?e.message:"기기 기록 오류");}}}>{confirmed?"기기 추출 확인 완료":"실제로 추출했음 표시"}</button>}<p className="form-guidance">서버 저장이나 실측 기록이 아닌, 홈 편의 표시입니다.</p>{confirmError&&<p role="alert">{confirmError}</p>}{observationId&&observationBeanKey&&onSaveObservation&&<LocalMeasurementForm id={observationId} plan={calibrationPlan(preview,observationBeanKey)} onSave={onSaveObservation}/>}</>}{onReturnHome&&<button type="button" className="secondary-action" disabled={playing||preparation.remaining!==null} onClick={onReturnHome}>홈으로</button>}</div>}
      {onReturnToAnalysis&&<button type="button" className="secondary-action" onClick={onReturnToAnalysis}>BrewIQ 조건으로 돌아가기</button>}
      <div className="brewmotion-canvas-wrap bm-preparation-scene"><canvas ref={canvasRef} aria-label="BrewMotion 3D 드리퍼 장면" />{preview&&preparation.remaining!==null&&<div className="bm-preparation-overlay" role="status" aria-label="추출 시작 카운트다운"><strong>{preparation.remaining}</strong><span>추출 준비 · 초</span><button type="button" onClick={preparation.cancel}>취소</button></div>}{preview&&!started&&preparation.remaining===null&&<div className="bm-ready-label">추출 준비 · 대기 중</div>}</div>
      {error && <p className="brewmotion-error" role="alert">초기화 오류: {error}</p>}
      <div className="brewmotion-drippers" hidden={quickGuide} role="group" aria-label="드리퍼 선택">
        {(Object.keys(labels) as Dripper[]).map((key) => <button key={key} type="button" className={dripper === key ? "active" : ""} aria-pressed={dripper === key} disabled={!!preview} onClick={() => changeDripper(key)}>{labels[key]}</button>)}
      </div>
      {preview&&current?<section className="recipe-detail" aria-label="3D 계획 미리보기"><h3>{quickGuide?"추출 계획 · 기기 안내":"계산된 추출 계획 · 비저장 미리보기"}</h3><p>{quickGuide?"서버 저장 아님":"실제 추출 실행 아님"} · {preview.plan.analysis.doseG}g / {preview.review.contactWaterG}g · {preview.plan.analysis.waterTempC}°C</p>{!quickGuide&&<><div className="form-actions"><button type="button" className="primary-action" disabled={!rendererReady} onClick={beginOrResume}>{preparation.remaining!==null?"카운트다운 취소":playing?"미리보기 일시정지":seconds===0||seconds>=preview.review.durationS?"추출 시작":"미리보기 재생"}</button><button type="button" className="secondary-action" onClick={resetGuide}>미리보기 초기화</button></div><label>미리보기 시간 (초)<input type="range" min="0" max={preview.review.durationS} step="0.1" value={seconds} onChange={e=>{preparation.cancel();setPlaying(false);setStarted(Number(e.target.value)>0);setSeconds(Number(e.target.value));}}/></label></>}<p data-motion-phase={current.phase}>{seconds.toFixed(1)} / {preview.review.durationS}초 · {current.stage===null?"":current.stage+"단계 "}{({POUR:"주입",WAIT:"대기",UNALLOCATED:"미배정",COMPLETE:"완료"} as const)[current.phase]}</p><div className="recipe-metrics"><div><small>목표 누적 주입량</small><strong data-preview-water>{current.projection.targetWaterG?.toFixed(1)} g</strong></div><div><small>예상 추출액</small><strong data-preview-cup>{current.projection.expectedCupG.toFixed(1)} g</strong></div>{(["acidity","sweetness","bitterness"] as const).map((k,i)=><div key={k}><small>{["산미","단맛","쓴맛"][i]} 누적 지수</small><strong>{cupTaste?.[k].toFixed(1)??"미산출"}</strong></div>)}</div><p className="brewmotion-note">물줄기 중앙·높이 4cm 및 액체 부피 1g≈1mL는 시각화용 가정입니다. {quickGuide?"원두층 팽창·안정화·수면·수증기는 설명용 모션입니다. 실제 물리량 예측이나 실측값이 아닙니다.":""} 실제 주입 경로·실측값이 아닙니다. 미배정 시간에 추가 주입하지 않습니다. 로컬 미리보기 시계는 서버 Timer가 아니며 저장하지 않습니다.</p><details><summary>B 타입 누적 맛 및 유속 그래프</summary><TemporalResearchGraphs review={preview.review} reference={preview.tasteReference} elapsedS={seconds}/></details></section>:<p className="brewmotion-note">정적 장면 미리보기입니다. BrewIQ에서 추출 계획을 계산하고 3D 계획 미리보기로 전달할 수 있습니다.</p>}
      <p className="brewmotion-note">운영 BrewSession 저장 및 실제 추출 시작은 서버 연결 승인 전까지 비활성 상태입니다.</p>
    </div>
  </section>;
}
