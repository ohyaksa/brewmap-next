import {useEffect,useMemo,useState} from "react";
import type {User} from "firebase/auth";
import {CLEVER_DEVICE_OPTIONS,cleverReference} from "./cleverReferenceCatalog";
import {CLEVER_DERIVED_COUNT,findCleverDerived,cleverDerivedScenario,cleverDerivedAnalysis} from "./cleverDerivedCatalog";
import {ROAST_OPTIONS,type RoastScenario} from "../brewiq/cleverScenarioModel";
import type {AnalysisDraft} from "../brewiq/analysisDraft";
import RecommendationTransfer from "./RecommendationTransfer";
import {resolveTransferReference,type TransferReference} from "./recommendationAnalysis";
import {bindPrivateReviewLinks,COLOMBIA_RECORDED_KEY} from "./privateRecommendationLinks";
import {REVIEWED_ORIGINAL_SOURCES} from "./reviewedOriginalSources";
import {additionalProfileId} from "./additionalVendorBeans";
import {ACTIVE_BEAN_OPTIONS} from "./activeBeanOptions";
import {preferredBeanLabel,preferredVendorBean,preferredRecipeLabel,beanSearchKey,G2_SEARCH_KEY,G2_PROFILE_ID} from "./preferredVendorBeans";
import {buildPublicReviewCandidates,historicalReviewCandidate,savedRecipeReviewCandidate,userReviewedSavedRecipeLink,type ReviewedConditionLink} from "./recommendationCandidates";
import {reviewRecipeCandidates,type SearchConditions} from "./recipeSimilarity";
import {buildReviewComposition,reviewDoseAllocation} from "./reviewComposition";
import {fetchHistoricalRecords,type HistoryRecord} from "../brewlog/BrewLogPage";
import type {RecipeView} from "../slice1/slice1Types";
function CleverReferenceDetail({id}:{id:string}){const item=cleverReference(id);if(!item)return null;const {recipe,version}=item;const p=version.parameters;return <details className="form-guidance"><summary>클레버 원본 레시피 보기</summary><p>{recipe.device_id.endsWith("-S")?"소형 300mL / #2":"대형 500mL / #4"} · {p.dose.effective.value}g / {p.water_total.effective.value}g · 수온 {p.water_temperature.source.raw_text??"미명시"} · 분쇄 {p.grind.effective.value??"미명시"}</p><p>투입 순서: {version.data_provenance.water_coffee_order==="water_first"?"물 먼저":version.data_provenance.water_coffee_order==="coffee_first"?"원두 먼저":"미명시"}</p><ol>{version.data_provenance.source_phases.map((phase,i)=><li key={i}>{phase.at_s===null?"":phase.at_s+"초 · "}{phase.note}</li>)}</ol><p><a href={version.data_provenance.source_url} target="_blank" rel="noreferrer">원본 출처</a></p><p>원본 참고용 · 실제 장비 용량 및 침지/밸브 실행 검증 전에는 BrewIQ 전달/추출 실행을 하지 않습니다.</p></details>}
const beans=ACTIVE_BEAN_OPTIONS.map(b=>[b.key,b] as const);
const catalog=buildPublicReviewCandidates();
const reasonLabels:Record<string,string>={BEAN_SCOPE_UNCONFIRMED:"원두 적용 범위 미확인",BEAN_SCOPE_COMPOSITION_MISMATCH:"싱글/블렌드 적용 범위 불일치",BEAN_COMPOSITION_NO_OVERLAP:"원두 구성 불일치",DEVICE_COMPATIBILITY_UNCONFIRMED_OR_MISMATCH:"장비 호환 미확인/불일치",DOSE_UNCONFIRMED:"원두량 미확인",RATIO_UNCONFIRMED:"접촉수 비율 미확인",BELOW_SIMILARITY_THRESHOLD:"유사도 기준 미달"};
type HistoryState={uid:string;status:"loading"|"ready"|"error";rows:HistoryRecord[]};
const positiveDecimal=(v:string)=>/^\d+(?:\.\d+)?$/.test(v.trim())&&Number.isFinite(Number(v))&&Number(v)>0;
export default function RecipeRecommendationReview({user,savedRecipes,savedAvailable=false,onAnalyze,historyApi=import.meta.env.VITE_BREWMAP_HISTORY_API_URL??""}:{user?:User|null;savedRecipes:readonly RecipeView[];savedAvailable?:boolean;onAnalyze?:(draft:AnalysisDraft)=>void;historyApi?:string}){
 const [bean,setBean]=useState(beans[0]?.[0]??"");
 const [second,setSecond]=useState("");
 const [secondPct,setSecondPct]=useState("25");
 const [third,setThird]=useState(""),[thirdPct,setThirdPct]=useState("15");
 const [device,setDevice]=useState("hario"),[dose,setDose]=useState("20"),[ratio,setRatio]=useState("15");
 const [cleverRoast,setCleverRoast]=useState<RoastScenario>("light_medium");
 const cleverSize=device==="DEV-CLEVER-DRIPPER-S"?"S":device==="DEV-CLEVER-DRIPPER-L"?"L":null;
 const cleverDerived=cleverSize&&!second&&!third?findCleverDerived(bean,cleverSize,cleverRoast):null;
 const cleverPlan=cleverDerived?cleverDerivedScenario(cleverDerived):null;
 const [history,setHistory]=useState<HistoryState|null>(null);
 const [localReview,setLocalReview]=useState<{uid:string;rows:HistoryRecord[];data:ReturnType<typeof bindPrivateReviewLinks>}|null>(null);
 const [linkError,setLinkError]=useState("");
 const uid=user?.uid;
 const [savedScope,setSavedScope]=useState<{uid:string;links:Map<string,ReviewedConditionLink>}|null>(null);
 const savedLinks=savedScope&&savedScope.uid===uid&&savedAvailable?savedScope.links:undefined;
 const [scopeError,setScopeError]=useState("");
 useEffect(()=>{
  if(!uid||!user||!historyApi){setHistory(null);return;}
  const ctrl=new AbortController();
  setHistory({uid,status:"loading",rows:[]});
  fetchHistoricalRecords({baseUrl:historyApi,user,signal:ctrl.signal}).then(rows=>{if(!ctrl.signal.aborted)setHistory({uid,status:"ready",rows});},()=>{if(!ctrl.signal.aborted)setHistory({uid,status:"error",rows:[]});});
  return ()=>ctrl.abort();
 },[uid,user,historyApi]);
 const active=history?.uid===uid?history:null;
 const bound=localReview&&localReview.uid===uid&&active?.status==="ready"&&localReview.rows===active.rows?localReview.data:null;
 const choices=useMemo(()=>[...beans.map(([id,b])=>({key:beanSearchKey(id),label:preferredBeanLabel(id,b.name)})),...(bound&&[...bound.links.values()].some(l=>l.beanScope.kind==="exact"&&l.beanScope.components.some(c=>c.beanKey===COLOMBIA_RECORDED_KEY))?[{key:COLOMBIA_RECORDED_KEY,label:"콜롬비아 슈프리모 (개인 기록명, 산지 미확정)"}]:[])],[bound]);
 const keyFor=(v:string)=>v===COLOMBIA_RECORDED_KEY?v:beanSearchKey(v);
 const optionValue=(k:string)=>k===G2_SEARCH_KEY?G2_PROFILE_ID:additionalProfileId(k)??(k.startsWith("legacy:")?k.slice(7):k);
 async function loadReview(file:File|undefined){
  setLocalReview(null);setLinkError("");if(!file||!uid||active?.status!=="ready")return;
  try{if(file.size>512*1024)throw Error("SIZE");const parsed=JSON.parse(await file.text());const data=bindPrivateReviewLinks(parsed,active.rows);setLocalReview({uid,rows:active.rows,data});}catch{setLinkError("연결 파일과 로그인된 개인 이력이 일치하지 않습니다. 원본을 확인해 주세요.");}
 }
 const result=useMemo(()=>{
  if(!choices.some(c=>c.key===keyFor(bean))||!positiveDecimal(dose)||(ratio.trim()!==""&&!positiveDecimal(ratio)))return null;
  let components;
  try{components=buildReviewComposition(keyFor(bean),[...(second?[{key:keyFor(second),percent:secondPct}]:[]),...(third?[{key:keyFor(third),percent:thirdPct}]:[])],choices.map(c=>c.key));}catch{return null;}
  const personal=(active?.status==="ready"?active.rows:[]).map(r=>historicalReviewCandidate(r,bound?.links.get(r.historical_brew_id)));
  const saved=savedRecipes.map(r=>savedRecipeReviewCandidate(r,savedLinks?.get(r.versions.at(-1)?.id??""))).filter((r):r is NonNullable<typeof r>=>r!==null);
  const query:SearchConditions={components,deviceFamily:device,doseG:Number(dose),ratio:ratio.trim()?Number(ratio):null};
  try{return {...reviewRecipeCandidates(query,[...catalog,...personal,...saved]),query};}catch{return null;}
 },[bean,second,secondPct,third,thirdPct,device,dose,ratio,active,savedRecipes,savedLinks,bound,choices]);
 const [selection,setSelection]=useState<{result:NonNullable<typeof result>;uid:string;reference:TransferReference}|null>(null);
 const [transferError,setTransferError]=useState("");
 const currentSelection=selection&&selection.result===result&&selection.uid===uid?selection.reference:null;
 function selectCandidate(r:NonNullable<typeof result>["ranked"][number]){
  setSelection(null);setTransferError("");if(!result||!uid||!onAnalyze)return;
  try{const reference=resolveTransferReference({query:result.query,ranked:r,history:active?.status==="ready"?active.rows:[],historyLinks:bound?.links,saved:savedRecipes,savedLinks});setSelection({result,uid,reference});}catch(reason){setTransferError(reason instanceof Error?reason.message:"원본 조건을 확인할 수 없습니다.");}
 }
 function linkSaved(id:string){
  setScopeError("");if(!uid||!savedAvailable||!result)return;
  try{const recipe=savedRecipes.find(x=>x.versions.at(-1)?.id===id);if(!recipe)throw Error("저장 버전 미확인");const link=userReviewedSavedRecipeLink(recipe,result.query,true);
   setSavedScope({uid,links:new Map([...(savedLinks??new Map()),[id,link]])});
  }catch(reason){setScopeError(reason instanceof Error?reason.message:"연결 검토 실패");}
 }
 return <section className="data-panel">
  <div className="panel-heading"><div><p className="eyebrow">BRI / SIMILARITY REVIEW</p><h2>유사 레시피 추천 검토</h2></div><span className="count-pill">정책 초안</span></div>
  <p className="form-guidance">유사도와 평가·출처 기반 추천지수를 분리합니다. 수치 기준은 검토용이며 실제 추출 실행 또는 원본 레시피 변경을 허용하지 않습니다. 레거시 원두 선택은 공식 DB 등록을 의미하지 않습니다.</p>
  <div className="form-grid two">
   <label>원두<select value={bean} onChange={e=>setBean(e.target.value)}>{choices.map(c=><option key={c.key} value={optionValue(c.key)}>{c.label}</option>)}</select></label>
   <label>두 번째 원두 (선택)<select value={second} onChange={e=>{setSecond(e.target.value);if(!e.target.value)setThird("");}}><option value="">단일 원두</option>{choices.filter(c=>c.key!==keyFor(bean)).map(c=><option key={c.key} value={optionValue(c.key)}>{c.label}</option>)}</select></label>
   {second&&<label>두 번째 원두 비율 (%)<input inputMode="decimal" value={secondPct} onChange={e=>setSecondPct(e.target.value)}/></label>}
   {second&&<label>세 번째 원두 (선택)<select value={third} onChange={e=>setThird(e.target.value)}><option value="">두 원두 블렌드</option>{choices.filter(c=>c.key!==keyFor(bean)&&c.key!==keyFor(second)).map(c=><option key={c.key} value={optionValue(c.key)}>{c.label}</option>)}</select></label>}
   {third&&<label>세 번째 원두 비율 (%)<input inputMode="decimal" value={thirdPct} onChange={e=>setThirdPct(e.target.value)}/></label>}
   <label>드리퍼 계열<select value={device} onChange={e=>setDevice(e.target.value)}><option value="hario">Hario V60</option><option value="bluebottle">Blue Bottle</option><option value="kalita">Kalita Wave</option>{CLEVER_DEVICE_OPTIONS.map(d=><option key={d.id} value={d.id}>{d.label}</option>)}</select></label>
   <label>원두량 (g)<input inputMode="decimal" value={dose} onChange={e=>setDose(e.target.value)}/></label>
   <label>접촉수 비율 (선택, 1:n)<input inputMode="decimal" value={ratio} onChange={e=>setRatio(e.target.value)}/></label>
  </div>
  {[bean,second,third].filter(Boolean).map(id=>{const p=preferredVendorBean(id);return p?<p key={id} className="form-guidance">선택 제품: {p.productName} · {p.vendor} · {p.region} · {p.variety??"품종 미확인"} · {p.process??("decaffeination" in p?p.decaffeination+" (기초 가공 미확인)":"가공 미확인")}. 판매사 배전도 미확인. 기존 프로필의 레시피 시작값을 참조하며 개인 기록과의 유사도는 동일 상품·LOT 확인이 아닙니다.</p>:null;})}
  <p>공개 후보 {catalog.length}건 · {savedAvailable?"저장 레시피 "+savedRecipes.length+"건":"저장 레시피 조회 미확인"} · {active?.status==="ready"?"개인 이력 "+active.rows.length+"건":active?.status==="loading"?"개인 이력 확인 중":active?.status==="error"?"개인 이력 조회 실패":"개인 이력 연결 미확인 (0건으로 간주하지 않음)"}</p>
  {active?.status==="ready"&&<div className="form-guidance"><label>개인 기록 연결 검토 파일 (로컬에서만 읽기)<input type="file" accept=".json,application/json" onChange={e=>void loadReview(e.target.files?.[0])}/></label><p>원본·내용 해시가 일치하는 개인 기록만 연결합니다. 원두명은 검색용 후보이며 실제 LOT 또는 공식 원두 ID를 확정하지 않습니다.</p>{bound&&<p>연결 파일 대조 {bound.matched}건 · 원두/장비 계열 검토 가능 {bound.ready}건</p>}{linkError&&<p role="alert">{linkError}</p>}</div>}
  {cleverSize&&<section className="recipe-detail"><h3>원두별·배전도별 클레버 파생 레시피</h3><p>클레버 전체 {CLEVER_DERIVED_COUNT}개 별도 실험 후보 · 현재 원두 및 선택 규격에 해당하는 배전도 조건만 표시합니다. 기존 원본 레시피와 구분하며, 실제 구매 배전도를 확인하세요.</p><label>파생 레시피 배전도<select value={cleverRoast} onChange={e=>setCleverRoast(e.target.value as RoastScenario)}>{ROAST_OPTIONS.map(r=><option key={r.id} value={r.id}>{r.label}</option>)}</select></label>{cleverDerived&&cleverPlan?<><strong>{preferredRecipeLabel(bean,beans.find(([id])=>id===bean)?.[1].name??"",cleverDerived.recipe.recipe_name)}</strong><p>{cleverPlan.doseG}g / {cleverPlan.waterG}g · {cleverPlan.temperatureC}°C · D{cleverPlan.standardD} · 침지 {cleverPlan.immersionS}초 / 배수 {cleverPlan.drawdownS}초</p><p className="form-guidance">파생 시작 조건입니다. 검색 물량과 다를 수 있으며, BrewIQ에서 다시 수정할 수 있습니다. 원본 및 실제 평가를 변경하지 않습니다.</p>{user&&onAnalyze&&<button type="button" className="secondary-action" onClick={()=>onAnalyze(cleverDerivedAnalysis(cleverDerived))}>클레버 실험 예측으로 이동</button>}</>:<p>현재 단일 원두 {ACTIVE_BEAN_OPTIONS.length}종만 파생 레시피를 지원합니다. 블렌드 또는 미확정 원두를 임의로 단일 원두로 바꾸지 않습니다.</p>}</section>}
  {!result?<p role="alert">원두 구성, 원두량 및 비율을 확인해 주세요.</p>:<>
   <h3>선택한 원두 구성</h3><div className="recipe-metrics">{reviewDoseAllocation(result.query.doseG,result.query.components).map(p=><div key={p.beanKey}><small>{choices.find(c=>c.key===p.beanKey)?.label??p.beanKey}</small><strong>{(p.ratioBp/100).toFixed(2)}%</strong><span>계획 {p.plannedDoseG.toFixed(3)}g</span></div>)}</div><p className="form-guidance">첫 원두는 나머지 비율을 사용합니다. 표시된 소수점은 계획량이며 실제 계량값이 아닙니다.</p>
   <h3>조건을 통과한 참고 추천</h3><p className="form-guidance">{result.rankingPolicy} · {result.similarityPolicy} · 검증된 출처 등급 또는 S5 검토 기준</p>
   {result.ranked.length===0?<p>현재 확인된 추천 후보가 없습니다.</p>:<div className="record-list">{result.ranked.map(r=><div className="recipe-detail" key={r.candidate.id}><strong>{r.candidate.title}</strong><p>BRI {r.score.index.toFixed(1)} · 유사도 {r.match.similarity.toFixed(1)}%</p><small>원두 {(r.match.components.bean*100).toFixed(1)}% · 장비 {(r.match.components.device*100).toFixed(1)}% · 원두량 {(r.match.components.dose*100).toFixed(1)}% · 접촉수 비율 {r.match.components.ratio===null?"비교 제외":(r.match.components.ratio*100).toFixed(1)+"%"}</small><small>{r.score.basis==="source_prior"?"출처 기준치 "+r.score.appliedSourceGrade:r.score.basis==="legacy_personal_overall"?"기존 개인 평가 "+r.score.legacyOverall?.toFixed(1)+"/5":"개인 평가 또는 미평가 기준치"} · 참고용, 실제 장비 모델 확인 필요</small>{r.candidate.id.startsWith("original:")&&REVIEWED_ORIGINAL_SOURCES[r.candidate.id.slice(9)]&&<p className="form-guidance">{REVIEWED_ORIGINAL_SOURCES[r.candidate.id.slice(9)].basis}</p>}{r.candidate.id.startsWith("clever:")?<CleverReferenceDetail id={r.candidate.id}/>:user&&onAnalyze&&<button type="button" className="secondary-action" onClick={()=>selectCandidate(r)}>이 후보로 조건 선택</button>}</div>)}</div>}
   {transferError&&<p role="alert" className="form-error">{transferError}</p>}
   {currentSelection&&onAnalyze&&<RecommendationTransfer key={currentSelection.candidateId} reference={currentSelection} onAnalyze={onAnalyze} onCancel={()=>setSelection(null)}/>}

   {uid&&savedAvailable&&savedRecipes.length>0&&<details className="recipe-detail"><summary>저장 레시피 적용 범위 확인</summary><p>저장 버전에 원두·장비의 구조화된 정보가 없습니다. 해당 레시피가 현재 선택한 원두 구성과 드리퍼 계열에 실제 적용 가능한지 직접 확인한 경우에만 연결하세요. 이번 화면의 참고 추천에만 적용하며 DB, 공식 원두 ID, LOT 또는 원본을 수정하지 않습니다.</p>{savedRecipes.map(recipe=>{const v=recipe.versions.at(-1);return v?<div key={v.id} className="recipe-detail"><strong>{recipe.name} · v{v.versionNo}</strong><p>{v.brewMethod} · 원두 {v.doseG}g / 접촉수 {v.contactWaterG}g · 장비 메모 {v.equipmentNote||"미기록"}</p>{savedLinks?.has(v.id)?<><p>사용자 확인 적용 범위: {savedLinks.get(v.id)?.deviceFamily} · {savedLinks.get(v.id)?.beanScope.kind==="exact"?(savedLinks.get(v.id)?.beanScope as Extract<ReviewedConditionLink["beanScope"],{kind:"exact"}>).components.map(p=>(choices.find(c=>c.key===p.beanKey)?.label??p.beanKey)+" "+p.ratioBp/100+"%").join(" / "):"미확인"}</p><button type="button" onClick={()=>{const links=new Map(savedLinks);links.delete(v.id);setSavedScope({uid,links});}}>적용 범위 연결 해제</button></>:<button type="button" disabled={!!cleverSize} onClick={()=>linkSaved(v.id)}>현재 원두 구성·드리퍼 적용 가능 확인</button>}</div>:null;})}{scopeError&&<p role="alert">{scopeError}</p>}</details>}
   <h3>추가 확인이 필요한 후보</h3><p className="form-guidance">공식 원본의 원두 적용 범위, 저장·개인 기록의 원두/장비 연결을 확인하기 전에는 순위를 확정하지 않습니다.</p>
   <div className="record-list">{result.review.filter(r=>r.candidate.kind!=="public_reference"||(r.candidate.id.startsWith("original:")||r.candidate.id.startsWith("clever:"))&&r.candidate.deviceFamily===device).map(r=><div className="recipe-detail" key={r.candidate.id}><strong>{r.candidate.title}</strong><p>{r.candidate.legacyOverall!=null?"기존 개인 평가 "+r.candidate.legacyOverall.toFixed(1)+"/5 · ":""}{r.match.reasons.map(x=>reasonLabels[x]??x).join(" · ")}</p></div>)}</div>
  </>}
 </section>;
}
