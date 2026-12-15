import {useEffect,useRef,useState} from "react";
import type {User} from "firebase/auth";
import {firebaseAuth,firebaseDemoEmulatorEnabled} from "../../firebase";
type Kind="beans"|"purchases"|"recipes"|"results";
type Metric={value:number|string|null;unit:string|null;status:string|null};
type Row={id:string;label:string;[key:string]:unknown};
const names={beans:"서버 원두",purchases:"서버 구매 이력",recipes:"서버 레시피",results:"서버 저장 추출 결과"};
const endpoint="https://brewmap-runtime.ohchanwuk.workers.dev";
const validId=(v:unknown):v is string=>typeof v==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(v);
const scalar=(v:unknown)=>typeof v==="string"||typeof v==="number"&&Number.isFinite(v)?String(v):"미기록";
function isMetric(v:unknown):v is Metric{
 if(!v||typeof v!=="object")return false;const m=v as Metric;
 return (m.value===null||typeof m.value==="string"||typeof m.value==="number"&&Number.isFinite(m.value))&&(m.unit===null||typeof m.unit==="string")&&(m.status===null||typeof m.status==="string");
}
function Value({value}:{value:unknown}){return <>{isMetric(value)?<>{scalar(value.value)}{value.value!==null&&value.unit?" "+value.unit:""}<small>{value.status??"미확인"}</small></>:scalar(value)}</>;}
const labels:Record<string,string>={country:"국가",region:"지역",farm:"농장",producer:"생산자",altitude:"고도",seller:"판매처",date:"날짜",weight:"구매 중량",price:"가격",quantity:"수량",device:"장비",version:"버전",status:"상태",dose:"원두량",water_total:"접촉수",bypass_water:"바이패스",water_temperature:"수온",target_total_time:"시간",grind:"분쇄도",brew_ratio:"비율",beverage_mass:"음료량",tds:"TDS",ey:"EY",acidity:"산미",sweetness:"단맛",bitterness:"쓴맛",body:"바디",balance:"밸런스",overall_rating:"종합"};
const allowed={beans:["country","region","farm","producer","altitude"],purchases:["date","seller","weight","price","quantity"],recipes:["device","version","status"],results:["date","device"]};
function StageReadback({value}:{value:unknown}){
 const v=value as {version?:string;origin?:string;rows?:Record<string,unknown>[];totalG?:unknown;totalS?:unknown};
 if(v?.version!=="BM-ACTUAL-STAGES-1"||v.origin!=="MANUAL_REPORTED"||!Array.isArray(v.rows)||v.rows.length<1||v.rows.length>30||v.rows.some((r,i)=>!r||r.sequence!==i+1||!["amountG","pourS","waitS","cumulativeG","averageFlowGPerS"].every(k=>r[k]===null||typeof r[k]==="number"&&Number.isFinite(r[k]))))return <p>단계 기록 형식 미확인</p>;
 const fmt=(n:unknown,d=1)=>typeof n==="number"&&Number.isFinite(n)?n.toFixed(d):"미측정";
 return <details><summary>서버 저장 단계별 실측</summary>{v.rows.map((r,i)=><p key={i}>{i+1}단계 · 주입 {fmt(r.amountG)}g · 붓기 {fmt(r.pourS)}초 · 대기 {fmt(r.waitS)}초 · 누적 {fmt(r.cumulativeG)}g · 평균 유속 {fmt(r.averageFlowGPerS,2)}g/s</p>)}<p>합계 {fmt(v.totalG)}g · {fmt(v.totalS)}초</p></details>;
}
export function ownerLibraryConfigured(){return import.meta.env.VITE_BREWMAP_RUNTIME_UI_ENABLED==="true"&&import.meta.env.VITE_BREWMAP_RUNTIME_API_URL===endpoint;}
// Independent manual read-only panel. Do not enable shared Runtime or write repositories.
export function independentLibraryReadEnabled({kind,origin,emulator,flag}:{kind:Kind;origin:string;emulator:boolean;flag?:string}){
 return !emulator&&origin==="https://ohyaksa.github.io"&&flag==="true"&&["beans","purchases","recipes"].includes(kind);
}
export default function OwnerLibraryPanel({user,kind}:{user:User;kind:Kind}){
 const [rows,setRows]=useState<Row[]>([]),[cursor,setCursor]=useState<string|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const controller=useRef<AbortController|null>(null);
 const same=()=>firebaseAuth?.currentUser?.uid===user.uid;
 useEffect(()=>()=>{controller.current?.abort();controller.current=null;},[user.uid,kind]);
 if(!ownerLibraryConfigured()&&!independentLibraryReadEnabled({kind,origin:window.location.origin,emulator:firebaseDemoEmulatorEnabled,flag:import.meta.env.VITE_BREWMAP_LIBRARY_READ_UI_ENABLED}))return null;
 async function load(next:string|null){
  if(controller.current||!same())return;const c=new AbortController();controller.current=c;setRows([]);setCursor(null);setBusy(true);setMessage("");
  const timeout=window.setTimeout(()=>c.abort(),20000);
  try{
   const token=await user.getIdToken();if(c.signal.aborted||!same())return;
   const q=new URLSearchParams({kind});if(next)q.set("cursor",next);
   const response=await fetch(endpoint+"/v1/library?"+q,{headers:{Authorization:"Bearer "+token},credentials:"omit",cache:"no-store",redirect:"error",signal:c.signal});
   const data=await response.json();
   if(!response.ok||data.status!=="VERIFIED"||!Array.isArray(data.records)||data.records.length>20||data.records.some((r:Row)=>!r||!validId(r.id)||typeof r.label!=="string")||!(data.nextCursor===null||validId(data.nextCursor)))throw Error("UNVERIFIED");
   if(c.signal.aborted||!same())return;
   setRows(data.records);setCursor(data.nextCursor);setMessage(data.records.length?"":data.nextCursor?"이 페이지에 표시할 기록이 없습니다. 다음 페이지를 확인하세요.":"표시할 서버 기록이 없습니다.");
  }catch{if(same()&&controller.current===c)setMessage("서버 기록을 확인할 수 없습니다. 연결 또는 권한을 확인하세요.");}
  finally{clearTimeout(timeout);if(controller.current===c){controller.current=null;setBusy(false);}}
 }
 return <section className="data-panel bm-owner-library"><div className="panel-heading"><h2>{names[kind]}</h2><button type="button" className="secondary-action" disabled={busy} onClick={()=>void load(null)}>{busy?"확인 중":"조회"}</button></div><p className="form-guidance">서버에서 소유권을 검증한 본인 기록만 표시합니다. 아래 기기 기록·참고 카탈로그와 구분됩니다. 현재 조회 전용입니다.</p>{message&&<p role="status">{message}</p>}{rows.map(r=><details key={r.id} className="recipe-detail"><summary>{r.label}</summary><div className="recipe-metrics">{allowed[kind].map(k=><div key={k}><small>{labels[k]}</small><strong><Value value={r[k]}/></strong></div>)}{(kind==="recipes"||kind==="results")&&Object.entries((kind==="recipes"?r.parameters:r.metrics)??{}).filter(([k])=>Object.hasOwn(labels,k)).map(([k,v])=><div key={k}><small>{labels[k]}</small><strong><Value value={v}/></strong></div>)}{kind==="results"&&Object.entries(r.scores??{}).filter(([k])=>["acidity","sweetness","bitterness","body","balance","overall_rating"].includes(k)).map(([k,v])=><div key={k}><small>{labels[k]}</small><strong>{typeof v==="number"?v.toFixed(1):"미기록"}</strong></div>)}</div>{kind==="results"&&r.stageObservations!=null&&<StageReadback value={r.stageObservations}/>}{kind==="results"&&typeof r.memo==="string"&&r.memo.length>0&&<><h4>커피 노트</h4><p className="bl-memo">{r.memo.slice(0,2000)}</p></>}{kind==="beans"&&<p>품종: {Array.isArray(r.varieties)?r.varieties.filter(isMetric).map(v=>scalar(v.value)).join(", ")||"미기록":"미기록"} · 가공: {Array.isArray(r.process)?r.process.filter(isMetric).map(v=>scalar(v.value)).join(", ")||"미기록":"미기록"}</p>}</details>)}{cursor&&<button type="button" className="secondary-action" disabled={busy} onClick={()=>void load(cursor)}>다음 기록</button>}</section>;
}
