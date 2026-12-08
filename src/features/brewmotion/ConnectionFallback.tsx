import {useEffect,useState} from "react";
// Network hints are not proof of server health or authorization.
export function useNetworkHint(){
 const [online,setOnline]=useState(()=>typeof navigator==="undefined"||navigator.onLine!==false);
 useEffect(()=>{const update=()=>setOnline(navigator.onLine!==false);window.addEventListener("online",update);window.addEventListener("offline",update);update();return()=>{window.removeEventListener("online",update);window.removeEventListener("offline",update);};},[]);
 return online;
}
export function NetworkNotice(){
 const online=useNetworkHint();
 return !online?<p role="status" className="form-guidance">인터넷 연결 끊김 · 서버 저장 확인은 보류하세요. 이미 열린 기기 안내와 계산은 계속 사용할 수 있습니다. 다시 연결해도 서버 저장 성공을 뜻하지 않습니다.</p>:null;
}
// Standalone reference clock: no host, journal, server command, or inferred
// server elapsed time. Explicit start; no automatic switch or replay.
export function EmergencyStopwatch(){
 const [elapsed,setElapsed]=useState(0),[startedAt,setStartedAt]=useState<number|null>(null),[now,setNow]=useState(0);
 const running=startedAt!==null;
 useEffect(()=>{if(!running)return;const id=window.setInterval(()=>setNow(performance.now()),200);return()=>window.clearInterval(id);},[running]);
 const ms=elapsed+(startedAt===null?0:Math.max(0,now-startedAt));
 return <details className="recipe-detail"><summary>서버 장애 시 기기 보조시계</summary><p>별도 수동 스톱워치입니다. 서버 Timer를 대신하지 않으며 기존 추출 시간에 합산하거나 자동 저장하지 않습니다. 새로고침하면 초기화됩니다.</p><p aria-label="기기 보조 경과시간"><strong>{(ms/1000).toFixed(1)}초</strong></p><div className="form-actions"><button type="button" onClick={()=>{const t=performance.now();if(startedAt===null){setNow(t);setStartedAt(t);}else{setElapsed(v=>v+Math.max(0,t-startedAt));setStartedAt(null);}}}>{running?"보조시계 정지":"보조시계 시작 / 계속"}</button><button type="button" disabled={running} onClick={()=>{setElapsed(0);setNow(0);}}>보조시계 초기화</button></div><p>연결 복구 후 기존 서버 상태와 보류된 명령을 확인하세요. 기기 보조시간은 공식 기록이 아닙니다.</p></details>;
}
