import { useEffect, useRef, useState } from "react";
import { StaticSceneRenderer } from "../../../public/brewmotion/static-scene-renderer.mjs";
import { ManualPourPracticeEngine } from "../../../public/brewmotion/manual-pour-engine.mjs";
import "./BrewMotionPage.css";

type RendererStatus = { status: string; reason?: string; error?: Error };
type PracticeSummary = {
  manualWater: number;
  totalWaterG: number;
  scores: { path: number; flow: number; water: number; total: number };
};

const practiceEvents = [
  { id: "PE-001", type: "bloom", start: 0, water: 40, flowMin: 3, flowMax: 4, dropCm: 3, agitation: 2 },
  { id: "PE-002", type: "heavy", start: 40, water: 80, flowMin: 8, flowMax: 12, dropCm: 6, agitation: 5 },
  { id: "PE-003", type: "standard", start: 75, water: 90, flowMin: 5, flowMax: 7, dropCm: 4, agitation: 4 },
  { id: "PE-004", type: "reverse", start: 110, water: 90, flowMin: 6, flowMax: 8, dropCm: 4, agitation: 4 }
];

const initialPractice: PracticeSummary = {
  manualWater: 0,
  totalWaterG: 300,
  scores: { path: 100, flow: 100, water: 100, total: 100 }
};

function formatTime(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

export default function BrewMotionPage() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<StaticSceneRenderer | null>(null);
  const elapsedRef = useRef(0);
  const runningRef = useRef(false);
  const previewRef = useRef({ pouring: false, cutaway: false, thermal: false });

  const [status, setStatus] = useState("3D Renderer 준비 중");
  const [elapsed, setElapsed] = useState(0);
  const [running, setRunning] = useState(false);
  const [dripper, setDripper] = useState("v60");
  const [pouring, setPouring] = useState(false);
  const [cutaway, setCutaway] = useState(false);
  const [thermal, setThermal] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [manualMode, setManualMode] = useState(false);
  const [flowRate, setFlowRate] = useState(6.5);
  const [dropHeight, setDropHeight] = useState(4);
  const [practice, setPractice] = useState<PracticeSummary>(initialPractice);

  elapsedRef.current = elapsed;
  runningRef.current = running;
  previewRef.current = { pouring, cutaway, thermal };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let disposed = false;
    const practiceEngine = new ManualPourPracticeEngine({
      events: practiceEvents,
      totalWaterG: 300,
      flowMode: "min"
    });

    const renderer = new StaticSceneRenderer({
      canvas,
      practiceEngine,
      onPracticeUpdate: (value: PracticeSummary) => {
        if (!disposed) setPractice(value);
      },
      getFrameState: () => {
        const seconds = elapsedRef.current;
        const options = previewRef.current;
        return Object.freeze({
          enabled: true,
          isRunning: runningRef.current,
          timeSec: seconds,
          waterRatio: Math.min(1.15, seconds / 150),
          extractedRatio: Math.min(1, Math.max(0, (seconds - 8) / 150)),
          isPouring: options.pouring,
          impactPoint: [0.12 * Math.sin(seconds * 0.06), 0.12 * Math.cos(seconds * 0.06)],
          flowRate: 6.5,
          flowMin: 5,
          flowMax: 7,
          pourEvent: options.pouring ? { type: "standard", water: 90, flowMin: 5, flowMax: 7, dropCm: 4 } : null,
          pourProgress: 0.85,
          extractedVolumeMl: Math.min(240, Math.max(0, (seconds - 8) / 150 * 240)),
          concentrationRatio: Math.min(1, seconds / 150),
          dropHeightCm: 4,
          agitation: 4,
          cutaway: options.cutaway,
          temperatureNorm: Math.max(0.05, 1 - seconds / 240),
          thermalMode: options.thermal,
          bedShape: {
            dome: options.pouring ? 1 : (seconds > 0 ? 0.55 : 0),
            crater: options.pouring ? 0 : (seconds > 0 ? 0.45 : 1),
            phase: options.pouring ? "POUR" : (seconds > 0 ? "DRAIN" : "PRE_POUR")
          },
          slurryGrams: Math.min(90, seconds * 0.5),
          currentWaterG: Math.min(345, seconds / 150 * 300),
          totalWaterG: 300,
          brewTemperatureC: 94,
          grindSize: "medium",
          impactStrength: options.pouring ? 0.8 : 0.1,
          showGuides: options.cutaway,
          showSteam: true
        });
      },
      onStatus: (next: RendererStatus) => {
        if (disposed) return;
        if (next.status === "ready") setStatus("3D Renderer 준비 완료");
        else if (next.status === "running") setStatus("3D 장면 렌더링 중");
        else if (next.status === "stopped") setStatus(`3D Renderer 정지: ${next.reason ?? "정지"}`);
        else if (next.status === "error") setStatus(`3D Renderer 오류: ${next.error?.message ?? "알 수 없는 오류"}`);
      }
    });

    try {
      renderer.mount();
      rendererRef.current = renderer;
    } catch (error) {
      renderer.dispose();
      setStatus(`3D Renderer 초기화 실패: ${error instanceof Error ? error.message : "확인되지 않은 오류"}`);
    }

    return () => {
      disposed = true;
      try {
        renderer.dispose();
      } finally {
        rendererRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!running) return;
    const interval = window.setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => window.clearInterval(interval);
  }, [running]);

  function toggleManualMode() {
    const next = !manualMode;
    try {
      if (next && pouring) {
        setPouring(false);
        previewRef.current = { ...previewRef.current, pouring: false };
      }
      rendererRef.current?.setManualPourMode(next);
      setManualMode(next);
    } catch (error) {
      setStatus(`수동 푸어 연습을 시작할 수 없습니다: ${error instanceof Error ? error.message : "오류"}`);
      setManualMode(false);
    }
  }

  function changeFlow(value: number) {
    setFlowRate(value);
    rendererRef.current?.setManualFlowRate(value);
  }

  function changeDropHeight(value: number) {
    setDropHeight(value);
    rendererRef.current?.setManualDropHeight(value);
  }

  function resetTimer() {
    setRunning(false);
    setElapsed(0);
    setPouring(false);
    setCutaway(false);
    setThermal(false);
    setManualMode(false);
    setAudioEnabled(false);
    previewRef.current = { pouring: false, cutaway: false, thermal: false };
    rendererRef.current?.setManualPourMode(false);
    rendererRef.current?.setAudioEnabled(false);
    rendererRef.current?.resetPractice();
    setPractice(initialPractice);
  }

  function toggleAudio() {
    const next = !audioEnabled;
    try {
      const changed = rendererRef.current?.setAudioEnabled(next) ?? false;
      if (!changed && next) throw new Error("오디오 장치를 사용할 수 없습니다.");
      setAudioEnabled(next);
    } catch (error) {
      setAudioEnabled(false);
      setStatus(`오디오 기능을 사용할 수 없습니다: ${error instanceof Error ? error.message : "오류"}`);
    }
  }

  return (
    <div className="bm-motion">
      <div className="bm-motion-notice">
        <strong>통합 미리보기 · Timer Core 연결 전</strong>
        <span>3D Renderer와 수동 푸어 연습은 실제 BrewSession이나 BrewLog를 생성하지 않습니다. 아래 타이머는 화면 확인용 로컬 데모이며 저장·백그라운드 복구를 지원하지 않습니다.</span>
      </div>

      <section className="bm-motion-panel">
        <div className="bm-motion-panel-heading">
          <div><p className="eyebrow">BREWMOTION / 3D RENDERER</p><h2>브루잉 시뮬레이션</h2></div>
          <span className="bm-motion-tag">내부 모듈</span>
        </div>
        <div className="bm-motion-stage">
          <canvas ref={canvasRef} aria-label="BrewMotion 3D 브루잉 장면" />
        </div>
        <p className="bm-motion-status" role="status" aria-live="polite">{status}</p>
        <div className="bm-motion-controls">
          <button type="button" aria-pressed={pouring} disabled={manualMode} onClick={() => { const next = !pouring; setPouring(next); previewRef.current = { ...previewRef.current, pouring: next }; }}>물줄기 미리보기</button>
          <button type="button" aria-pressed={cutaway} onClick={() => { const next = !cutaway; setCutaway(next); previewRef.current = { ...previewRef.current, cutaway: next }; }}>단면 보기</button>
          <button type="button" aria-pressed={thermal} onClick={() => { const next = !thermal; setThermal(next); previewRef.current = { ...previewRef.current, thermal: next }; }}>열화상 보기</button>
          <button type="button" aria-pressed={audioEnabled} onClick={toggleAudio}>{audioEnabled ? "ASMR 사운드 끄기" : "ASMR 사운드"}</button>
        </div>
        <div className="bm-motion-drippers" role="group" aria-label="드리퍼 선택">
          <button type="button" className={dripper === "v60" ? "active" : ""} aria-pressed={dripper === "v60"} onClick={() => { setDripper("v60"); rendererRef.current?.setDripper("v60"); }}>Hario V60</button>
          <button type="button" className={dripper === "blueBottle" ? "active" : ""} aria-pressed={dripper === "blueBottle"} onClick={() => { setDripper("blueBottle"); rendererRef.current?.setDripper("blueBottle"); }}>Blue Bottle</button>
          <button type="button" className={dripper === "kalita" ? "active" : ""} aria-pressed={dripper === "kalita"} onClick={() => { setDripper("kalita"); rendererRef.current?.setDripper("kalita"); }}>Kalita Wave</button>
        </div>
      </section>

      <section className="bm-motion-panel">
        <div className="bm-motion-panel-heading">
          <div><p className="eyebrow">LOCAL DEMO TIMER</p><h2>경과 시간 타이머</h2></div>
          <span className="bm-motion-tag muted">권위 시간 아님</span>
        </div>
        <div className="bm-motion-clock" aria-live="off">{formatTime(elapsed)}</div>
        <div className="bm-motion-timer-actions">
          <button type="button" className="primary" onClick={() => setRunning((value) => !value)}>{running ? "일시정지" : "시작"}</button>
          <button type="button" onClick={resetTimer}>초기화</button>
        </div>
        <p className="bm-motion-help">Timer Core, 서버 확정 UTC 시각, BrewSession Lifecycle과 아직 연결되지 않은 데모 타이머입니다.</p>
      </section>

      <section className="bm-motion-panel">
        <div className="bm-motion-panel-heading">
          <div><p className="eyebrow">MANUAL POUR PRACTICE</p><h2>수동 푸어 연습</h2></div>
          <button type="button" className={manualMode ? "primary" : ""} aria-pressed={manualMode} onClick={toggleManualMode}>{manualMode ? "연습 모드 종료" : "연습 모드 시작"}</button>
        </div>
        <div className="bm-motion-sliders">
          <label>유속 <output>{flowRate.toFixed(1)} g/s</output><input type="range" min="0.5" max="20" step="0.5" value={flowRate} onChange={(event) => changeFlow(Number(event.target.value))} /></label>
          <label>낙하 높이 <output>{dropHeight.toFixed(1)} cm</output><input type="range" min="0" max="12" step="0.5" value={dropHeight} onChange={(event) => changeDropHeight(Number(event.target.value))} /></label>
        </div>
        <p className="bm-motion-help">연습 모드를 켠 뒤 타이머를 시작하고, 드리퍼 안쪽을 누른 채 드래그합니다. 연습 결과는 화면에만 표시되며 BrewLog에 저장되지 않습니다.</p>
        <div className="bm-motion-score-grid">
          <div><span>연습 물량</span><strong>{practice.manualWater.toFixed(1)} / {practice.totalWaterG}g</strong></div>
          <div><span>경로</span><strong>{practice.scores.path}%</strong></div>
          <div><span>유속·높이</span><strong>{practice.scores.flow}%</strong></div>
          <div><span>종합 점수</span><strong>{practice.scores.total}점</strong></div>
        </div>
      </section>
    </div>
  );
}
