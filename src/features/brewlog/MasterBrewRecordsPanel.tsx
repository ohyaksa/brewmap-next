import {useEffect,useRef,useState} from "react";
import type {User} from "firebase/auth";
import {firebaseAuth} from "../../firebase";
const BASE="https://brewmap-runtime.ohchanwuk.workers.dev";
type Metric={value:number|null;unit:string|null;status:string|null};
type Kind="actual"|"historical";
type Row={recordId:string;userRef:string;kind:Kind;date:string;bean:string|null;device:string|null;dose:Metric;water:Metric;bypass:Metric;cup:Metric;tds:Metric;ey:Metric;scores:Record<string,number|null>};
const metrics=["dose","water","bypass","cup","tds","ey"] as const;
const scores=["acidity","sweetness","bitterness","body","balance","overall_rating"];
const fmt=(m:Metric)=>m.value===null?"미기록":m.value+" "+(m.unit??"")+" · "+(m.status??"미확인");
function validRow(r:Row,kind:Kind){return r&&typeof r.recordId==="string"&&typeof r.userRef==="string"&&r.kind===kind&&typeof r.date==="string"&&[r.bean,r.device].every(x=>x===null||typeof x==="string")&&metrics.every(k=>r[k]&&[r[k].unit,r[k].status].every(v=>v===null||typeof v==="string")&&(r[k].value===null||typeof r[k].value==="number"&&Number.isFinite(r[k].value)))&&r.scores&&scores.every(k=>r.scores[k]===null||typeof r.scores[k]==="number"&&Number.isFinite(r.scores[k]));}
export default function MasterBrewRecordsPanel({user}:{user:User}){
 const [verified,setVerified]=useState(false),[kind,setKind]=useState<Kind>("actual"),[rows,setRows]=useState<Row[]>([]),[cursor,setCursor]=useState<string|null>(null),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const active=useRef<AbortController|null>(null);
 const authorized=()=>firebaseAuth?.currentUser?.uid===user.uid;
 useEffect(()=>{
  if(window.location.origin!=="https://ohyaksa.github.io"||!authorized())return;
  const ctrl=new AbortController();active.current=ctrl;
  void (async()=>{try{const token=await user.getIdToken();if(ctrl.signal.aborted||!authorized())return;const response=await fetch(BASE+"/v1/master/access",{headers:{Authorization:"Bearer "+token},signal:ctrl.signal,cache:"no-store",credentials:"omit",redirect:"error"});if(!response.ok)return;const body=await response.json();if(!ctrl.signal.aborted&&authorized()&&body.status==="MASTER_VERIFIED")setVerified(true);}catch{/* hidden on unverified role */}finally{if(active.current===ctrl)active.current=null;}})();
  return ()=>{ctrl.abort();active.current?.abort();active.current=null;};
 },[user.uid]);
 async function load(nextKind:Kind,nextCursor:string|null){
  if(!verified||active.current||!authorized())return;
  const ctrl=new AbortController();active.current=ctrl;setBusy(true);setMessage("");setRows([]);setCursor(null);setKind(nextKind);
  const timer=setTimeout(()=>ctrl.abort(),20000);
  try{
   const token=await user.getIdToken(true);if(ctrl.signal.aborted||!authorized())return;
   const query=new URLSearchParams({kind:nextKind});if(nextCursor)query.set("cursor",nextCursor);
   const response=await fetch(BASE+"/v1/master/brew-records?"+query,{headers:{Authorization:"Bearer "+token},signal:ctrl.signal,cache:"no-store",credentials:"omit",redirect:"error"});
   if(active.current!==ctrl||!authorized())return;
   if(response.status===401||response.status===403||response.status===503){setVerified(false);return;}
   const data=await response.json();if(!response.ok||data.status!=="MASTER_VERIFIED"||!Array.isArray(data.records)||data.records.length>10||!data.records.every((r:Row)=>validRow(r,nextKind))||!(data.nextCursor===null||typeof data.nextCursor==="string"&&data.nextCursor.length<=600))throw Error("invalid");
   setRows(data.records);setCursor(data.nextCursor);if(!data.records.length)setMessage("조회된 서버 기록이 없습니다.");
  }catch{if(active.current===ctrl&&authorized())setMessage("조회 실패 · 다시 확인하세요.");}
  finally{clearTimeout(timer);if(active.current===ctrl){active.current=null;setBusy(false);}}
 }
 if(!verified||!authorized())return <p className="form-guidance">서버에 저장된 추출 기록은 운영 마스터에게 읽기 전용으로 제공될 수 있습니다. 일반 사용자는 본인 기록만 열람합니다. 개인 메모와 로그인 정보는 제외됩니다.</p>;
 return <section className="data-panel"><h2>마스터 · 사용자 추출 기록</h2><p>서버 저장 기록만 열람 · 사용자 구분은 내부 Actor 식별자로 표시 · 수정/삭제 불가 · 개인 메모 및 인증 정보 제외</p><label>기록 종류<select disabled={busy} value={kind} onChange={e=>{setKind(e.target.value as Kind);setRows([]);setCursor(null);setMessage("");}}><option value="actual">저장된 추출 결과</option><option value="historical">이전 추출 기록</option></select></label><button type="button" className="secondary-action" disabled={busy} onClick={()=>void load(kind,null)}>{busy?"조회 중":"최신 기록 조회"}</button>{message&&<p role="status">{message}</p>}{rows.map(r=><details className="recipe-detail" key={r.recordId}><summary>{r.date} · {r.bean??"원두 미확인"} · {r.device??"장비 미확인"}</summary><p>사용자: {r.userRef}</p><div className="bl-facts">{metrics.map((k,i)=><div key={k}><small>{["원두량","접촉수","바이패스","음료량","TDS","EY"][i]}</small><strong>{fmt(r[k])}</strong></div>)}{scores.map((k,i)=><div key={k}><small>{["산미","단맛","쓴맛","바디","밸런스","종합"][i]}</small><strong>{r.scores[k]?.toFixed(1)??"미기록"}</strong></div>)}</div></details>)}{cursor&&<button type="button" className="secondary-action" disabled={busy} onClick={()=>void load(kind,cursor)}>다음 10건</button>}</section>;
}
