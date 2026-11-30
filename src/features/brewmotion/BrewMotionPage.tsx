import { useEffect, useRef, useState } from "react";
import "./brewmotion.css";

type Dripper = "v60" | "blueBottle" | "kalita";

const labels: Record<Dripper, string> = {
  v60: "Hario V60",
  blueBottle: "Blue Bottle",
  kalita: "Kalita Wave"
};

export default function BrewMotionPage() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<{ setDripper: (value: Dripper) => void; dispose: () => boolean } | null>(null);
  const [dripper, setDripper] = useState<Dripper>("v60");
  const [status, setStatus] = useState("3D Renderer 준비 중");
  const [error, setError] = useState("");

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
          getFrameState: () => null,
          getTimerRuntimeProjection: () => null
        });
        instance = candidate;
        candidate.mount();
        rendererRef.current = candidate;
        setStatus("3D Renderer 실행 중 · 정적 장면 미리보기");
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
  }, []);

  function changeDripper(value: Dripper) {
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
        {(Object.keys(labels) as Dripper[]).map((key) => <button key={key} type="button" className={dripper === key ? "active" : ""} aria-pressed={dripper === key} onClick={() => changeDripper(key)}>{labels[key]}</button>)}
      </div>
      <p className="brewmotion-note">현재 연결 범위는 3D 정적 장면과 드리퍼 선택입니다. BrewSession, Timer Core, 실제 푸어 기록 및 저장은 연결하지 않았습니다. 기존 데모 타이머를 권위 있는 추출 시간으로 사용하지 않습니다.</p>
    </div>
  </section>;
}
