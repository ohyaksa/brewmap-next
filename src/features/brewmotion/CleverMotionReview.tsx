import TemporalResearchGraphs from "../brewiq/TemporalResearchGraphs";
import type {TasteReference} from "../brewiq/basicTastePreview";
import {useEffect,useRef,useState} from "react";
import {createCleverMotionPreview,projectCleverMotion} from "./cleverMotionPreview";
import type {CleverScenario} from "../brewiq/cleverScenarioModel";
import "../brewmotion/brewmotion.css";
import {usePreparationCountdown} from "./usePreparationCountdown";
type Renderer={mount:()=>unknown;dispose:()=>boolean};
export default function CleverMotionReview({input,reference}:{input:CleverScenario;reference?:TasteReference}){
 const [preview]=useState(()=>createCleverMotionPreview(input));
 const [seconds,setSeconds]=useState(0),[playing,setPlaying]=useState(false),[speed,setSpeed]=useState(1),[ready,setReady]=useState(false),[error,setError]=useState("");
 const preparation=usePreparationCountdown(ready&&!playing,()=>setPlaying(true));
 const canvas=useRef<HTMLCanvasElement|null>(null),p=projectCleverMotion(preview,seconds,playing)!;
 const frame=useRef(p.frame);frame.current=p.frame;
 useEffect(()=>{let live=true;let renderer:Renderer|null=null;
  async function mount(){try{
   const url=new URL(import.meta.env.BASE_URL+"static-scene-renderer.mjs",window.location.href);
   const {StaticSceneRenderer}=await import(/* @vite-ignore */ url.href);
   if(!live||!canvas.current)return;
   const instance:Renderer=new StaticSceneRenderer({canvas:canvas.current,dripper:"clever",getFrameState:()=>frame.current,getTimerRuntimeProjection:()=>null,onStatus:(e:{status?:string;reason?:string;error?:unknown})=>{if(!live)return;if(e.status==="error"||e.status==="stopped"){setError("3D 렌더러 중단: "+(e.error instanceof Error?e.error.message:e.reason??"확인 필요"));setReady(false);setPlaying(false);}}});
   renderer=instance;instance.mount();
   // Mount alone is not evidence that a healthy frame was drawn.
   const el=canvas.current;let attempts=0;
   const check=()=>{if(!live)return;if(el?.dataset.renderedTime!==undefined){setReady(true);return;}if(++attempts<120)requestAnimationFrame(check);};
   requestAnimationFrame(check);
  }catch{if(live){setError("이 기기에서 3D 렌더러를 실행하지 못했습니다. 아래 시간과 수량은 계속 확인할 수 있습니다.");setReady(false);}}}
  void mount();return()=>{live=false;renderer?.dispose();};
 },[]);
 useEffect(()=>{if(!playing)return;let last=performance.now();const id=window.setInterval(()=>{const now=performance.now(),dt=Math.max(0,Math.min(.25,(now-last)/1000));last=now;setSeconds(s=>Math.min(preview.review.durationS,s+dt*speed));},100);return()=>window.clearInterval(id);},[playing,speed,preview]);
 useEffect(()=>{if(seconds>=preview.review.durationS)setPlaying(false);},[seconds,preview]);
 return <section className="recipe-detail" aria-label="클레버 3D 연구 미리보기"><h3>클레버 3D 모션 · 비저장 연구</h3><p>S/L {input.size} · {input.doseG}g / {input.waterG}g · {input.temperatureC}°C · D{input.standardD}</p><div className="brewmotion-canvas-wrap bm-preparation-scene"><canvas ref={canvas} aria-label="클레버 밸브 및 침지 3D 장면"/>{preparation.remaining!==null&&<div className="bm-preparation-overlay" role="status" aria-label="추출 시작 카운트다운"><strong>{preparation.remaining}</strong><span>추출 준비 · 초</span><button type="button" onClick={preparation.cancel}>취소</button></div>}{seconds===0&&!playing&&preparation.remaining===null&&<div className="bm-ready-label">추출 준비 · 대기 중</div>}</div>{error&&<p role="alert">{error}</p>}<p>{ready?"3D 준비 완료":"3D 연결 미확인"} · 로컬 미리보기 시계</p><div className="form-actions"><button type="button" className="primary-action" disabled={!ready} onClick={()=>{if(preparation.remaining!==null){preparation.cancel();return;}if(playing){setPlaying(false);return;}if(seconds>=preview.review.durationS){setSeconds(0);preparation.start();return;}if(seconds===0){preparation.start();return;}setPlaying(true);}}>{preparation.remaining!==null?"카운트다운 취소":playing?"일시정지":seconds===0||seconds>=preview.review.durationS?"추출 시작":"미리보기 재생"}</button><button type="button" onClick={()=>{preparation.cancel();setPlaying(false);setSeconds(0);}}>초기화</button><label>재생 속도<select value={speed} onChange={e=>setSpeed(Number(e.target.value))}><option value={1}>1×</option><option value={2}>2×</option><option value={5}>5×</option></select></label></div><label>미리보기 경과 시간 (초)<input type="range" min={0} max={preview.review.durationS} step=".1" value={seconds} onChange={e=>{preparation.cancel();setPlaying(false);setSeconds(Number(e.target.value));}}/></label><div className="recipe-metrics"><div><small>단계 · 밸브</small><strong>{p.phase==="IMMERSION"?"침지 · 닫힘":p.phase==="DRAWDOWN"?"배수 · 열림":"완료 · 열림"}</strong></div><div><small>경과 / 단계 남은 시간</small><strong>{seconds.toFixed(1)} / {p.remainingS.toFixed(1)}초</strong></div><div><small>희석 전 예상 컵 배출량</small><strong>{p.projection.expectedCupG.toFixed(1)}g</strong></div><div><small>계획 접촉수량 (전체)</small><strong>{input.waterG}g</strong></div></div><p className="form-guidance">0초는 원두와 물을 넣은 이후의 침지 시작입니다. 초기 주입 과정·밸브 조작 방법은 모델에 포함하지 않습니다. 배수량은 기존 선형 가정, 액면·밸브 형상과 1g≈1mL는 설명용 시각화입니다. 실제 밸브 제어, 실측 저울, 서버 Timer 및 저장 권한은 연결하지 않습니다.</p><details><summary>B 타입 누적 맛 및 배출 유속</summary><TemporalResearchGraphs review={preview.review} reference={reference??{label:"클레버 참고",notes:[],roast:input.roast}} elapsedS={seconds}/></details></section>;
}
