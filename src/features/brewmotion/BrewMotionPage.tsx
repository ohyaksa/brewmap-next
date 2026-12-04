import { useEffect, useRef, useState } from "react";
import "./brewmotion.css";
import {projectMotionPreview,type MotionPreview} from "./planMotionPreview";

type Dripper = "v60" | "blueBottle" | "kalita";

const labels: Record<Dripper, string> = {
  v60: "Hario V60",
  blueBottle: "Blue Bottle",
  kalita: "Kalita Wave"
};

export default function BrewMotionPage({preview=null}:{preview?:MotionPreview|null}={}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<{ setDripper: (value: Dripper) => void; dispose: () => boolean } | null>(null);
  const [dripper, setDripper] = useState<Dripper>(preview?.dripper??"v60");
  const [status, setStatus] = useState("3D Renderer 준비 중");
  const [error, setError] = useState("");
  const [seconds,setSeconds]=useState(0);
  const [playing,setPlaying]=useState(false);
  const current=preview?projectMotionPreview(preview,seconds,playing):null;
  const frameRef=useRef(current?.frame??null);
  frameRef.current=current?.frame??null;
  // Local preview clock only; never used as server-confirmed elapsed time.
  useEffect(()=>{if(!preview||!playing)return;let last=performance.now();const id=window.setInterval(()=>{const now=performance.now(),dt=Math.max(0,Math.min(.25,(now-last)/1000));last=now;setSeconds(s=>Math.min(preview.review.durationS,s+dt));},100);return ()=>window.clearInterval(id);},[preview,playing]);
  useEffect(()=>{if(preview&&seconds>=preview.review.durationS)setPlaying(false);},[preview,seconds]);

  useEffect(() => {
    let cancelled = false;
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
              setStatus(`Renderer 중지: ${event.reason ?? "확인 필요"}`);
            } else if (event.status === "error") {
              const message = event.error instanceof Error ? event.error.message : "렌더링 중 오류가 발생했습니다.";
              setError(message);
              setStatus("Renderer 오류");
            } else if (event.status === "running") {
              setStatus("3D Renderer 실행 중");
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
        setStatus(preview?"3D Renderer 실행 중 · 계획 미리보기":"3D Renderer 실행 중 · 정적 장면 미리보기");
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "Renderer 초기화 실패");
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

  function changeDripper(value: Dripper) {
    if(preview)return;
    setDripper(value);
    rendererRef.current?.setDripper(value);
  }

  return <section className="brewmotion-page">
    <div className="brewmotion-panel">
      <div className="brewmotion-heading">
        <div><p className="eyebrow">BREWMOTION / RENDERER</p><h2>3D 브루잉 장면</h2><p>기존 BrewMotion Renderer를 React 앱 내부 화면에 연결했습니다.</p></div>
        <span className="brewmotion-state">{status}</span>
      </div>
      <div className="brewmotion-canvas-wrap"><canvas ref={canvasRef} aria-label="BrewMotion 3D 드리퍼 장면" /></div>
      {error && <p className="brewmotion-error" role="alert">초기화 오류: {error}</p>}
      <div className="brewmotion-drippers" role="group" aria-label="드리퍼 선택">
        {(Object.keys(labels) as Dripper[]).map((key) => <button key={key} type="button" className={dripper === key ? "active" : ""} aria-pressed={dripper === key} disabled={!!preview} onClick={() => changeDripper(key)}>{labels[key]}</button>)}
      </div>
      {preview&&current?<section className="recipe-detail" aria-label="3D 계획 미리보기"><h3>계산된 추출 계획 · 비저장 미리보기</h3><p>실제 추출 실행 아님 · {preview.plan.analysis.doseG}g / {preview.review.contactWaterG}g · {preview.plan.analysis.waterTempC}°C</p><div className="form-actions"><button type="button" className="primary-action" onClick={()=>{if(seconds>=preview.review.durationS)setSeconds(0);setPlaying(v=>!v);}}>{playing?"미리보기 일시정지":"미리보기 재생"}</button><button type="button" className="secondary-action" onClick={()=>{setPlaying(false);setSeconds(0);}}>미리보기 초기화</button></div><label>미리보기 시간 (초)<input type="range" min="0" max={preview.review.durationS} step="0.1" value={seconds} onChange={e=>{setPlaying(false);setSeconds(Number(e.target.value));}}/></label><p data-motion-phase={current.phase}>{seconds.toFixed(1)} / {preview.review.durationS}초 · {current.stage===null?"":current.stage+"단계 "}{({POUR:"주입",WAIT:"대기",UNALLOCATED:"미배정",COMPLETE:"완료"} as const)[current.phase]}</p><div className="recipe-metrics"><div><small>목표 누적 주입량</small><strong data-preview-water>{current.projection.targetWaterG?.toFixed(1)} g</strong></div><div><small>예상 추출액</small><strong data-preview-cup>{current.projection.expectedCupG.toFixed(1)} g</strong></div>{(["acidity","sweetness","bitterness"] as const).map((k,i)=><div key={k}><small>{["산미","단맛","쓴맛"][i]} 상대 추세</small><strong>{current.projection.tasteTrend?.taste[k].toFixed(0)??"미산출"}</strong></div>)}</div><p className="brewmotion-note">물줄기 중앙·높이 4cm 및 액체 부피 1g≈1mL는 시각화용 가정입니다. 실제 주입 경로·실측값이 아닙니다. 미배정 시간에 추가 주입하지 않습니다. 로컬 미리보기 시계는 서버 Timer가 아니며 저장하지 않습니다.</p></section>:<p className="brewmotion-note">정적 장면 미리보기입니다. BrewIQ에서 추출 계획을 계산하고 3D 계획 미리보기로 전달할 수 있습니다.</p>}
      <p className="brewmotion-note">운영 BrewSession 저장 및 실제 추출 시작은 서버 연결 승인 전까지 비활성 상태입니다.</p>
    </div>
  </section>;
}
