import {useEffect,useMemo,useState} from "react";
import type {User} from "firebase/auth";
import {LEGACY_BEAN_PROFILES} from "./originalRecipeCatalog";
import {buildPublicReviewCandidates,historicalReviewCandidate,savedRecipeReviewCandidate} from "./recommendationCandidates";
import {reviewRecipeCandidates,type Component} from "./recipeSimilarity";
import {fetchHistoricalRecords,type HistoryRecord} from "../brewlog/BrewLogPage";
import type {RecipeView} from "../slice1/slice1Types";
const beans=Object.entries(LEGACY_BEAN_PROFILES);
const catalog=buildPublicReviewCandidates();
const reasonLabels:Record<string,string>={BEAN_SCOPE_UNCONFIRMED:"원두 적용 범위 미확인",BEAN_COMPOSITION_NO_OVERLAP:"원두 구성 불일치",DEVICE_COMPATIBILITY_UNCONFIRMED_OR_MISMATCH:"장비 호환 미확인/불일치",DOSE_UNCONFIRMED:"원두량 미확인",RATIO_UNCONFIRMED:"접촉수 비율 미확인",BELOW_SIMILARITY_THRESHOLD:"유사도 기준 미달"};
type HistoryState={uid:string;status:"loading"|"ready"|"error";rows:HistoryRecord[]};
const positiveDecimal=(v:string)=>/^\d+(?:\.\d+)?$/.test(v.trim())&&Number.isFinite(Number(v))&&Number(v)>0;
export default function RecipeRecommendationReview({user,savedRecipes,savedAvailable=false,historyApi=import.meta.env.VITE_BREWMAP_HISTORY_API_URL??""}:{user?:User|null;savedRecipes:readonly RecipeView[];savedAvailable?:boolean;historyApi?:string}){
 const [bean,setBean]=useState(beans[0]?.[0]??"");
 const [second,setSecond]=useState("");
 const [secondPct,setSecondPct]=useState("25");
 const [device,setDevice]=useState("hario"),[dose,setDose]=useState("20"),[ratio,setRatio]=useState("15");
 const [history,setHistory]=useState<HistoryState|null>(null);
 const uid=user?.uid;
 useEffect(()=>{
  if(!uid||!user||!historyApi){setHistory(null);return;}
  const ctrl=new AbortController();
  setHistory({uid,status:"loading",rows:[]});
  fetchHistoricalRecords({baseUrl:historyApi,user,signal:ctrl.signal}).then(rows=>{if(!ctrl.signal.aborted)setHistory({uid,status:"ready",rows});},()=>{if(!ctrl.signal.aborted)setHistory({uid,status:"error",rows:[]});});
  return ()=>ctrl.abort();
 },[uid,user,historyApi]);
 const active=history?.uid===uid?history:null;
 const result=useMemo(()=>{
  if(!beans.some(([id])=>id===bean)||!positiveDecimal(dose)||(ratio.trim()!==""&&!positiveDecimal(ratio)))return null;
  const components:Component[]=[{beanKey:"legacy:"+bean,ratioBp:10000}];
  if(second){const pct=Number(secondPct);if(second===bean||!beans.some(([id])=>id===second)||!positiveDecimal(secondPct)||pct>=100||Math.abs(pct*100-Math.round(pct*100))>1e-8)return null;const bp=Math.round(pct*100);components[0]={beanKey:"legacy:"+bean,ratioBp:10000-bp};components.push({beanKey:"legacy:"+second,ratioBp:bp});}
  const personal=(active?.status==="ready"?active.rows:[]).map(r=>historicalReviewCandidate(r));
  const saved=savedRecipes.map(r=>savedRecipeReviewCandidate(r)).filter((r):r is NonNullable<typeof r>=>r!==null);
  try{return reviewRecipeCandidates({components,deviceFamily:device,doseG:Number(dose),ratio:ratio.trim()?Number(ratio):null},[...catalog,...personal,...saved]);}catch{return null;}
 },[bean,second,secondPct,device,dose,ratio,active,savedRecipes]);
 return <section className="data-panel">
  <div className="panel-heading"><div><p className="eyebrow">BRI / SIMILARITY REVIEW</p><h2>유사 레시피 추천 검토</h2></div><span className="count-pill">정책 초안</span></div>
  <p className="form-guidance">유사도와 평가·출처 기반 추천지수를 분리합니다. 수치 기준은 검토용이며 실제 추출 실행 또는 원본 레시피 변경을 허용하지 않습니다. 레거시 원두 선택은 공식 DB 등록을 의미하지 않습니다.</p>
  <div className="form-grid two">
   <label>원두<select value={bean} onChange={e=>setBean(e.target.value)}>{beans.map(([id,b])=><option key={id} value={id}>{b.name}</option>)}</select></label>
   <label>두 번째 원두 (선택)<select value={second} onChange={e=>setSecond(e.target.value)}><option value="">단일 원두</option>{beans.filter(([id])=>id!==bean).map(([id,b])=><option key={id} value={id}>{b.name}</option>)}</select></label>
   {second&&<label>두 번째 원두 비율 (%)<input inputMode="decimal" value={secondPct} onChange={e=>setSecondPct(e.target.value)}/></label>}
   <label>드리퍼 계열<select value={device} onChange={e=>setDevice(e.target.value)}><option value="hario">Hario V60</option><option value="bluebottle">Blue Bottle</option><option value="kalita">Kalita Wave</option></select></label>
   <label>원두량 (g)<input inputMode="decimal" value={dose} onChange={e=>setDose(e.target.value)}/></label>
   <label>접촉수 비율 (선택, 1:n)<input inputMode="decimal" value={ratio} onChange={e=>setRatio(e.target.value)}/></label>
  </div>
  <p>공개 후보 {catalog.length}건 · {savedAvailable?"저장 레시피 "+savedRecipes.length+"건":"저장 레시피 조회 미확인"} · {active?.status==="ready"?"개인 이력 "+active.rows.length+"건":active?.status==="loading"?"개인 이력 확인 중":active?.status==="error"?"개인 이력 조회 실패":"개인 이력 연결 미확인 (0건으로 간주하지 않음)"}</p>
  {!result?<p role="alert">원두 구성, 원두량 및 비율을 확인해 주세요.</p>:<>
   <h3>조건을 통과한 참고 추천</h3><p className="form-guidance">{result.rankingPolicy} · {result.similarityPolicy} · 출처 검증 전 공개 후보는 S5 기준만 적용</p>
   {result.ranked.length===0?<p>현재 확인된 추천 후보가 없습니다.</p>:<div className="record-list">{result.ranked.map(r=><div className="recipe-detail" key={r.candidate.id}><strong>{r.candidate.title}</strong><p>BRI {r.score.index.toFixed(1)} · 유사도 {r.match.similarity.toFixed(1)}%</p><small>{r.score.basis==="source_prior"?"출처 기준치 "+r.score.appliedSourceGrade:"개인 평가 또는 미평가 기준치"} · 참고용, 실제 장비 모델 확인 필요</small></div>)}</div>}
   <h3>추가 확인이 필요한 후보</h3><p className="form-guidance">공식 원본의 원두 적용 범위, 저장·개인 기록의 원두/장비 연결을 확인하기 전에는 순위를 확정하지 않습니다.</p>
   <div className="record-list">{result.review.filter(r=>r.candidate.kind!=="public_reference"||r.candidate.id.startsWith("original:")&&r.candidate.deviceFamily===device).map(r=><div className="recipe-detail" key={r.candidate.id}><strong>{r.candidate.title}</strong><p>{r.candidate.legacyOverall!=null?"기존 개인 평가 "+r.candidate.legacyOverall.toFixed(1)+"/5 · ":""}{r.match.reasons.map(x=>reasonLabels[x]??x).join(" · ")}</p></div>)}</div>
  </>}
 </section>;
}
