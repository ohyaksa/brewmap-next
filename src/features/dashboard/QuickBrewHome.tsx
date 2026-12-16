import type {CoherentPurchaseView} from "../beans/coherentPurchaseReadCandidate";
import {coherentPurchaseForms} from "../beans/coherentPurchaseReadCandidate";
import {mixedBeanStock,type MixedCorrectionRead} from "../beans/purchaseCorrectionMixedViewCandidate";
import {stockLabel} from "../beans/beanStock";
import {purchaseMetrics} from "../beans/purchaseMetrics";
import QuickConditionComparison from "./QuickConditionComparison";
import {TASTE_ROASTS,type TasteRoast} from "../brewiq/basicTastePreview";
import {LEGACY_BEAN_PROFILES} from "../recipes/originalRecipeCatalog";
import {referenceTasteRoast,type TasteReference} from "../brewiq/basicTastePreview";
import {useEffect,useMemo,useState} from "react";
import type {User} from "firebase/auth";
import type {Slice1ScreenRepository,PurchaseRecordView,RecipeView} from "../slice1/slice1Types";
import {fetchHistoricalRecords,type HistoryRecord} from "../brewlog/BrewLogPage";
import {buildQuickPlan,DEFAULT_QUICK,historyBeans,purchasedBeans,quickStorageKey,readQuickSettings,readQuickGuideMarkers,savedQuickParameters,QUICK_CATALOG,QUICK_DEVICES,QUICK_GRINDERS,type QuickBean,type QuickSettings,type QuickParameters,type QuickGrinder} from "./quickBrew";
import {createMotionPreview,type MotionPreview} from "../brewmotion/planMotionPreview";
import type {PlanReview} from "../brewiq/fullPlanReview";
import type {EstimateDripper} from "../brewiq/pourResearchEstimate";
import QuickPredictionOverview from "./QuickPredictionOverview";
import {rankQuickRecommendations} from "./quickBri";
import {bindPrivateReviewLinks} from "../recipes/privateRecommendationLinks";
import type {AnalysisSource} from "../brewiq/analysisDraft";
import "./quickBrew.css";
type OwnerData={repository:Slice1ScreenRepository|null;status:"loading"|"ready"|"error";beans:QuickBean[];recipes:RecipeView[];mixed:MixedCorrectionRead|null};
const EMPTY_OWNER:OwnerData={repository:null,status:"loading",beans:[],recipes:[],mixed:null};
type Props={purchaseView?:CoherentPurchaseView;user:User;repository:Slice1ScreenRepository|null;repositoryLoading:boolean;repositoryError:string;onNavigate:(page:string)=>void;onPreview:(p:MotionPreview,bean:QuickBean)=>void;onEdit:(p:PlanReview,d:EstimateDripper,reference?:TasteReference)=>void;historyBaseUrl?:string};
type Tab="home"|"recentPurchase"|"frequent"|"recentBrew"|"all";
export default function QuickBrewHome({user,repository,repositoryLoading,repositoryError,onNavigate,onPreview,onEdit,purchaseView,historyBaseUrl=import.meta.env.VITE_BREWMAP_HISTORY_API_URL??""}:Props){
 const uid=user.uid;
 const [settings,setSettings]=useState<QuickSettings>(DEFAULT_QUICK),[preferencesReady,setPreferencesReady]=useState(false),[preferenceError,setPreferenceError]=useState("");
 const [markers,setMarkers]=useState<Map<string,{count:number;date:string}>>(new Map());
 const [loadedOwner,setOwnerData]=useState<OwnerData>(EMPTY_OWNER);
 const ownerData=loadedOwner.repository===repository?loadedOwner:EMPTY_OWNER;
 const [historyBinding,setHistoryBinding]=useState<{uid:string;rows:HistoryRecord[];value:ReturnType<typeof bindPrivateReviewLinks>}|null>(null),[historyLinkError,setHistoryLinkError]=useState("");
 const [manualSource,setManualSource]=useState<AnalysisSource|null>(null);
 const [history,setHistory]=useState<{status:"loading"|"ready"|"error";records:HistoryRecord[]}>({status:"loading",records:[]});
 const [listLimit,setListLimit]=useState(6);
 const [tab,setTab]=useState<Tab>("home"),[selected,setSelected]=useState(""),[search,setSearch]=useState(""),[expanded,setExpanded]=useState(false),[params,setParams]=useState<QuickParameters|null>(null),[paramsKey,setParamsKey]=useState(""),[message,setMessage]=useState(""),[savedId,setSavedId]=useState("");
 useEffect(()=>{try{setSettings(readQuickSettings(uid,localStorage));setMarkers(readQuickGuideMarkers(uid,localStorage));setPreferenceError("");setPreferencesReady(true);}catch{setPreferenceError("이 기기의 저장 설정을 읽을 수 없습니다. 기본값으로 이용할 수 있으나 이전 설정을 덮어쓰지 않습니다.");setPreferencesReady(false);}},[uid]);
 useEffect(()=>{let live=true;setOwnerData({...EMPTY_OWNER,repository});if(!repository)return;
  async function load(){try{
   const beans=await repository!.listBeans(),purchases:PurchaseRecordView[]=[];
   const mixed=purchaseView?await purchaseView.read():null;
   // Read only, using the authenticated repository. No arbitrary cross-account query.
   if(mixed)purchases.push(...coherentPurchaseForms(mixed));
   else if(repository!.listAllPurchases)purchases.push(...await repository!.listAllPurchases());
   else for(let i=0;i<beans.length;i+=6){if(!live)return;const group=await Promise.all(beans.slice(i,i+6).map(b=>repository!.listPurchases(b.id)));purchases.push(...group.flat());}
   if(!live)return;
   const recipes=await repository!.listRecipes();if(live)setOwnerData({repository,status:"ready",beans:purchasedBeans(beans,purchases),recipes,mixed});
  }catch{if(live)setOwnerData({...EMPTY_OWNER,repository,status:"error"});}}
  void load();return()=>{live=false;};
 },[repository,uid,purchaseView]);
 useEffect(()=>{setHistory({status:"loading",records:[]});if(!historyBaseUrl)return;const ctrl=new AbortController();void fetchHistoricalRecords({baseUrl:historyBaseUrl,user,signal:ctrl.signal}).then(records=>{if(!ctrl.signal.aborted)setHistory({status:"ready",records});},()=>{if(!ctrl.signal.aborted)setHistory({status:"error",records:[]});});return()=>ctrl.abort();},[historyBaseUrl,user,uid]);
 const recent=useMemo(()=>historyBeans(history.records),[history.records]);
 const options=useMemo(()=>[...ownerData.beans,...recent,...QUICK_CATALOG].map(x=>{const m=markers.get(x.key);return m?{...x,localBrewCount:m.count,localBrewDate:m.date}:x;}),[ownerData.beans,recent,markers]);
 const recentPurchases=options.filter(x=>x.kind==="purchase");
 const favorites=options.filter(x=>settings.favoriteKeys.includes(x.key));
 const byDate=(x:QuickBean)=>[x.brewDate??"",x.localBrewDate??""].sort().at(-1)??"";
 const brewed=options.filter(x=>x.brewDate||x.localBrewDate).sort((a,b)=>byDate(b).localeCompare(byDate(a)));
 const frequent=[...brewed].sort((a,b)=>Math.max(b.brewCount??0,b.localBrewCount??0)-Math.max(a.brewCount??0,a.localBrewCount??0)||byDate(b).localeCompare(byDate(a)));
 const frequentAndPinned=[...favorites,...frequent.filter(x=>!settings.favoriteKeys.includes(x.key))];
 const lastSelected=settings.lastKeys.map(k=>options.find(x=>x.key===k)).filter((x):x is QuickBean=>!!x);
 const fallback=[...lastSelected,...QUICK_CATALOG.filter(x=>!settings.lastKeys.includes(x.key))];
 const overview=[...new Map([...recentPurchases.slice(0,2),...frequentAndPinned.slice(0,2),...brewed.slice(0,2),...recentPurchases,...frequentAndPinned,...brewed,...lastSelected].map(x=>[x.key,x])).values()];
 const group=tab==="home"?overview:tab==="recentPurchase"?recentPurchases:tab==="frequent"?frequentAndPinned:tab==="recentBrew"?brewed:options;
 const visible=search.trim()?options.filter(x=>x.label.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())):group;
 const bean=options.find(x=>x.key===selected)??null;
 useEffect(()=>{if(!selected){const first=settings.lastKeys.find(k=>options.some(x=>x.key===k));if(first)setSelected(first);}},[selected,settings.lastKeys,options]);
 const key=bean?bean.key+"|"+settings.device:"";
 const [roastChoice,setRoastChoice]=useState<{key:string;roast:TasteRoast}|null>(null);
 const tasteReference=useMemo(()=>{if(!bean)return undefined;const base=quickTasteReference(bean.profileId);return {label:base?.label??bean.label+" · 구매 배전도 미확인",notes:base?.notes??[],roast:roastChoice?.key===bean.key?roastChoice.roast:base?.roast??"unknown"};},[bean?.key,bean?.label,bean?.profileId,roastChoice]);
 const historyLinks=historyBinding?.uid===uid&&historyBinding.rows===history.records?historyBinding.value.links:undefined;
 const recommendations=useMemo(()=>bean?rankQuickRecommendations(bean,settings,ownerData.recipes,settings.savedApplicability??[],history.records,historyLinks):null,[bean,settings,ownerData.recipes,history.records,historyLinks]);
 const defaults=recommendations?.recommended??null;
 const p=params&&paramsKey===key?params:defaults?.parameters??null;
 const result=useMemo(()=>{if(!bean||!p)return {value:null,error:""};try{return {value:buildQuickPlan(bean,settings,p,params&&paramsKey===key?manualSource??{kind:"manual"}:defaults?.source),error:""};}catch(e){return {value:null,error:e instanceof Error?e.message:"추천 조건 확인 필요"};}},[bean,settings,p,params,paramsKey,key,manualSource,defaults]);
 const preview=useMemo(()=>result.value?createMotionPreview(result.value.plan,settings.device,undefined,tasteReference):null,[result.value,settings.device,tasteReference]);
 function persist(next:QuickSettings):boolean{setSettings(next);if(!preferencesReady)return false;if(!/^\d+(?:\.\d)?$/.test(next.dose.trim())||Number(next.dose)<5||Number(next.dose)>40){setPreferenceError("원두량을 확인한 후 설정을 저장하세요.");return false;}try{localStorage.setItem(quickStorageKey(uid),JSON.stringify(next));setPreferenceError("");return true;}catch{setPreferenceError("기기 설정을 저장할 수 없습니다. 현재 화면에서만 사용합니다.");return false;}}
 function select(x:QuickBean){setSelected(x.key);setManualSource(null);setParams(null);setParamsKey("");setSavedId("");setMessage("");}
 function update(patch:Partial<QuickParameters>){if(!p)return;setManualSource(null);setParams({...p,...patch});setParamsKey(key);setMessage("");}
 function device(v:EstimateDripper){persist({...settings,device:v});setParams(null);setSavedId("");setMessage("");}
 function remember(){if(!bean||!p||!result.value)return;const saved=persist({...settings,personal:[...settings.personal.filter(x=>x.key!==bean.key||x.device!==settings.device),{key:bean.key,device:settings.device,...p}].slice(-60)});setMessage(saved?"이 원두·드리퍼의 조건을 이 기기에 기억했습니다.":"현재 화면에만 적용했습니다.");}
 function launch(edit:boolean){if(!bean||!result.value)return;persist({...settings,lastKeys:[bean.key,...settings.lastKeys.filter(k=>k!==bean.key)].slice(0,30)});if(edit)onEdit(result.value.plan,settings.device,tasteReference);else if(preview)onPreview(preview,bean);}
 function applySaved(){if(!p||!bean)return;try{const recipe=ownerData.recipes.find(r=>r.versions.at(-1)?.id===savedId),v=recipe?.versions.at(-1);if(!recipe||!v)throw Error("저장 버전을 먼저 선택하세요.");const next=savedQuickParameters(v,p);const link={beanKey:bean.key,device:settings.device,recipeId:recipe.id,versionId:v.id,versionNo:v.versionNo};const links=[...(settings.savedApplicability??[]).filter(l=>!(l.beanKey===link.beanKey&&l.device===link.device&&l.recipeId===link.recipeId)),link].slice(-100);const saved=persist({...settings,savedApplicability:links});setManualSource({kind:"saved_recipe",recipeId:recipe.id,recipeVersionId:v.id,versionNo:v.versionNo,name:recipe.name});setParams(next);setParamsKey(key);setMessage("저장 레시피의 비율·수온·전체시간·바이패스를 새 계획에 적용했습니다. 분쇄도·단계는 별도 참고 조건입니다. "+(saved?"이 원두·드리퍼에 적용 가능하다는 확인을 기기에 기억했습니다.":"현재 화면에만 적용 범위를 반영했습니다."));}catch(e){setMessage(e instanceof Error?e.message:"저장 레시피 적용 실패");}}
 async function loadHistoryBinding(file:File|undefined){setHistoryLinkError("");setHistoryBinding(null);if(!file||history.status!=="ready")return;try{if(file.size>512*1024)throw Error("SIZE");const rows=history.records;const value=bindPrivateReviewLinks(JSON.parse(await file.text()),rows);setHistoryBinding({uid,rows,value});}catch{setHistoryLinkError("연결 파일이 현재 계정의 검증된 과거 기록과 일치하지 않습니다.");}}

 const purchaseSummary=(x:QuickBean)=>{
  if(!ownerData.mixed||!x.key.startsWith("master:"))return null;
  const beanId=x.key.slice(7),s=mixedBeanStock(beanId,ownerData.mixed);
  const record=coherentPurchaseForms(ownerData.mixed).filter(p=>p.beanId===beanId).sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id))[0];
  const price=record?purchaseMetrics(record).pricePer100:null;
  return <small>{s.weightG===null?"구매 합계 미확인":"구매 합계 "+s.weightG+"g"} · {stockLabel(s)}{record?" · 최근 유효 구매 "+record.quantity+record.unit:""}{price===null||!record?"":" · 100g당 "+price.toLocaleString("ko-KR",{maximumFractionDigits:2})+" "+record.currency}</small>;
 };
 const renderBean=(x:QuickBean)=><button type="button" key={x.key} className={"qb-bean "+(selected===x.key?"selected":"")} aria-pressed={selected===x.key} onClick={()=>select(x)}><strong>{x.label}</strong><small>{x.kind==="catalog"?"카탈로그 참고":x.kind==="history"?"과거 기록 원문"+(x.brewCount?" · "+x.brewCount+"회":""):x.kind==="purchase"?"구매 "+x.purchaseDate:"등록 원두"}{x.brewDate?" · "+x.brewDate:""}{x.localBrewCount?" · 기기 추출 확인 "+x.localBrewCount+"회":""}</small>{purchaseSummary(x)}</button>;
 const list=visible.slice(0,listLimit);
 function changeTab(next:Tab){setTab(next);setSearch("");setListLimit(next==="all"?12:6);}
 function changeSearch(value:string){setSearch(value);setListLimit(value.trim()?12:tab==="all"?12:6);}
 return <div className={"qb-home"+(preview?" qb-has-plan":"")}>
 <section className="qb-header"><div><p className="eyebrow">QUICK BREW</p><h2>오늘 어떤 커피를 내릴까요?</h2><p>원두와 용량을 선택하면 추출 조건을 바로 추천합니다.</p></div><button type="button" className="secondary-action" onClick={()=>onNavigate("beans")}>+ 원두 구입·등록</button></section>
 <section className="data-panel qb-section"><div className="qb-title"><h3>1. 원두 선택</h3></div>
 <div className="qb-tabs" role="group" aria-label="원두 보기">{([{id:"home",label:"내 원두"},{id:"recentPurchase",label:"최근 구매"},{id:"frequent",label:"자주 사용"},{id:"recentBrew",label:"최근 추출"},{id:"all",label:"전체"}] as const).map(t=><button key={t.id} type="button" aria-pressed={tab===t.id} onClick={()=>changeTab(t.id)}>{t.label}</button>)}</div>
 <label className="qb-search">원두 검색<input type="search" value={search} onChange={e=>changeSearch(e.target.value)} placeholder="이름으로 검색"/>{search&&<button type="button" className="secondary-action qb-clear-search" onClick={()=>changeSearch("")}>지우기</button>}</label>
 {!search&&(tab==="home"||tab==="recentPurchase")&&(!repository?<p className="form-guidance">{repositoryLoading?"구매 기록 연결 확인 중":"구매 기록 서버 연결 전입니다. 실제 구매 원두는 아직 확인할 수 없습니다."}</p>:ownerData.status==="loading"?<p>구매 기록 조회 중</p>:ownerData.status==="error"?<p role="alert">구매 기록을 확인하지 못했습니다.</p>:!recentPurchases.length?<p>확인된 구매 기록이 없습니다.</p>:null)}
 {!search&&(tab==="home"||tab==="recentBrew"||tab==="frequent")&&!historyBaseUrl&&<p className="form-guidance">과거 추출 서버 연결 전입니다. 서버 전체 이력은 확인할 수 없습니다. 즐겨찾기와 직접 확인한 기기 추출 이력은 이용할 수 있습니다.</p>}
 {!search&&(tab==="recentBrew"||tab==="frequent")&&historyBaseUrl&&history.status==="error"&&<p role="alert">과거 추출 기록을 확인하지 못했습니다.</p>}
 {repositoryError&&<p role="alert">{repositoryError}</p>}
 {!search&&(tab==="recentBrew"||tab==="frequent")&&brewed.some(x=>x.localBrewCount)&&<p className="form-guidance">기기 추출 확인은 직접 표시한 홈 편의 기록입니다. 서버 추출 기록과 중복 합산하지 않습니다.</p>}
 {list.length>0?<><div className="qb-list-count" role="status">{visible.length}종 중 {list.length}종 표시</div><div className="qb-beans">{list.map(renderBean)}</div>{list.length<visible.length&&<button type="button" className="secondary-action qb-more" onClick={()=>setListLimit(n=>n+12)}>원두 더 보기 ({visible.length-list.length}종 남음)</button>}</>:search?<p>일치하는 원두가 없습니다.</p>:<><p className="form-guidance">아래는 선택 가능한 참고 원두입니다. 구매 기록이나 실제 추출 기록을 대신하지 않습니다.</p><div className="qb-beans">{fallback.slice(0,4).map(renderBean)}</div><button type="button" className="secondary-action" onClick={()=>changeTab("all")}>전체 원두 보기</button></>}
 {lastSelected.length>0&&tab!=="all"&&!search&&<details><summary>이 기기 최근 선택 (추출 완료 기록 아님)</summary><div className="qb-beans">{lastSelected.slice(0,4).map(renderBean)}</div></details>}
 {bean?.kind==="history"&&<p className="form-guidance">과거 기록의 원문 이름입니다. 정확한 상품·LOT·블렌딩 구성은 자동 추정하지 않습니다.</p>}
 {bean&&<div className="qb-selected"><strong>선택: {bean.label}</strong><button type="button" aria-pressed={settings.favoriteKeys.includes(bean.key)} onClick={()=>persist({...settings,favoriteKeys:settings.favoriteKeys.includes(bean.key)?settings.favoriteKeys.filter(k=>k!==bean.key):[...settings.favoriteKeys,bean.key].slice(-30)})}>{settings.favoriteKeys.includes(bean.key)?"즐겨찾기 해제":"즐겨찾기"}</button></div>}
 </section>
 <section className="data-panel qb-section"><h3>2. 원두량</h3><div className="qb-dose">{[15,20,25,30].map(n=><button type="button" key={n} aria-pressed={Number(settings.dose)===n} onClick={()=>persist({...settings,dose:String(n)})}>{n}g</button>)}<label>직접 입력 (g)<input type="number" inputMode="decimal" min="5" max="40" step=".1" value={settings.dose} onChange={e=>setSettings(s=>({...s,dose:e.target.value}))} onBlur={()=>{if(/^\d+(?:\.\d)?$/.test(settings.dose.trim())&&Number(settings.dose)>=5&&Number(settings.dose)<=40)persist(settings);else setPreferenceError("원두량은 5~40g, 소수점 첫째 자리까지 입력하세요.");}}/></label></div></section>
 <section className="data-panel qb-section"><div className="qb-title"><h3>3. 내 추출 조건</h3><button type="button" className="secondary-action" aria-expanded={expanded} onClick={()=>setExpanded(x=>!x)}>{expanded?"설정 닫기":"장비·레시피 수정"}</button></div>
 <div className="qb-equipment"><span>{QUICK_DEVICES.find(x=>x.id===settings.device)?.name}</span><span>{QUICK_GRINDERS.find(x=>x.id===settings.grinder)?.name}</span></div>
 {expanded&&<div className="qb-edit"><p className="form-guidance">장비 선택 및 기억한 조건은 현재 계정의 이 기기에만 보존합니다. 표준 D는 물리 입자 지름이 아닙니다.</p><div className="form-grid two"><label>내 드리퍼<select value={settings.device} onChange={e=>device(e.target.value as EstimateDripper)}>{QUICK_DEVICES.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label>내 그라인더<select value={settings.grinder} onChange={e=>persist({...settings,grinder:e.target.value as QuickGrinder})}>{QUICK_GRINDERS.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label></div>
 {p&&<><div className="form-grid two">{([{k:"ratio",label:"물/원두 비율",min:10,max:20,step:.1},{k:"temp",label:"수온 (°C)",min:80,max:100,step:.1},{k:"d",label:"표준 D",min:10,max:20,step:1},{k:"time",label:"전체시간 (초)",min:140,max:600,step:.1},{k:"bypass",label:"바이패스 (g)",min:0,max:500,step:.1}] as const).map(x=><label key={x.k}>{x.label}<input type="number" inputMode="decimal" min={x.min} max={x.max} step={x.step} value={Number.isFinite(p[x.k])?p[x.k]:""} onChange={e=>update({[x.k]:e.target.value===""?NaN:Number(e.target.value)})}/></label>)}</div><div className="form-actions"><button type="button" className="secondary-action" disabled={!result.value} onClick={remember}>이 조건 기억하기</button><button type="button" className="secondary-action" onClick={()=>{setParams(null);setMessage("");}}>기억한 조건/기본값으로 돌아가기</button></div>
 {ownerData.recipes.length>0&&<div><label>내 저장 레시피 (선택 적용)<select value={savedId} onChange={e=>setSavedId(e.target.value)}><option value="">선택</option>{ownerData.recipes.flatMap(r=>r.versions.slice(-1).map(v=><option key={v.id} value={v.id}>{r.name} · v{v.versionNo}</option>))}</select></label><button type="button" disabled={!savedId} onClick={applySaved}>이 원두·드리퍼 적용 확인 및 사용</button></div>}
 <p className="form-guidance">단계는 개인 4단계 참고 계획으로 생성합니다. 상세 수정에서 단계별 시간과 물량을 바꿀 수 있습니다.</p></>}
 {history.status==="ready"&&<div><label>과거 기록 연결 검증 파일 (선택)<input type="file" accept=".json,application/json" onChange={e=>void loadHistoryBinding(e.target.files?.[0])}/></label><p className="form-guidance">현재 로그인된 과거 기록과 원본 해시가 일치하는 파일만 추천에 사용합니다. 연결은 현재 화면에만 유지됩니다.</p>{historyLinks&&<p role="status">확인된 과거 기록 {historyLinks.size}건</p>}{historyLinkError&&<p role="alert">{historyLinkError}</p>}</div>}
 <button type="button" className="secondary-action" onClick={()=>onNavigate("recipes")}>저장 레시피 관리</button></div>}
 {preferenceError&&<p role="alert">{preferenceError}</p>}{message&&<p role="status">{message}</p>}
 {!bean?<p className="qb-empty">먼저 원두를 선택해 주세요.</p>:result.error?<p role="alert">{result.error}</p>:result.value&&<><div className="qb-metrics"><div><small>물량</small><strong>{result.value.plan.analysis.contactWaterG}g</strong></div><div><small>분쇄도</small><strong>{settings.grinder==="standard_d"?"D":""}{result.value.native}</strong><small>D{result.value.plan.grind.standardD}</small></div><div><small>온도</small><strong>{p?.temp}°C</strong></div><div><small>시간</small><strong>{p?.time}초</strong></div></div><p className="form-guidance">{params&&paramsKey===key?"현재 수정한 조건 · ":defaults?.basis+" · "}실측 검증 전 참고값</p>{recommendations&&recommendations.alternatives.length>0&&<details><summary>추천 근거 및 다른 레시피 ({recommendations.alternatives.length})</summary><p className="form-guidance">기존 BRI 검토 정책을 사용합니다. BRI는 개인 평가 또는 출처 우선값이며 예상 맛 점수가 아닙니다. 원본 수치와 새 4단계 계획은 구분합니다.</p>{recommendations.alternatives.slice(0,5).map(a=><div className="recipe-detail" key={a.ranked!.candidate.id}><strong>{a.ranked!.candidate.title}</strong><p>BRI {a.ranked!.score.index.toFixed(1)} · 유사도 {a.ranked!.match.similarity.toFixed(1)}% · {a.ranked!.score.basis==="source_prior"?"출처 우선값":a.ranked!.score.basis==="unrated_private_prior"?"미평가 개인 참고값":"개인 평가"}</p><button type="button" onClick={()=>{setManualSource(a.source);setParams(a.parameters);setParamsKey(key);setMessage("선택한 추천 후보를 현재 계획에 적용했습니다.");}}>이 조건 사용</button></div>)}</details>}<label className="bm-roast-choice">배전도 참고 시나리오<select value={tasteReference?.roast??"unknown"} onChange={e=>setRoastChoice({key:bean.key,roast:e.target.value as TasteRoast})}>{TASTE_ROASTS.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label><QuickPredictionOverview prediction={result.value.prediction} temporal={preview?.review??null} reference={tasteReference}/>{p&&<QuickConditionComparison bean={bean} settings={settings} parameters={p} prediction={result.value.prediction} onApply={update}/> }<details><summary>단계별 계획 보기</summary><div className="qb-stages">{result.value.plan.stages.map(s=><div key={s.sequence}><strong>{s.sequence}단계 {s.addedG}g</strong><span>붓기 {s.pourS}초 / 대기 {s.waitS}초 · 누적 {s.cumulativeG}g</span></div>)}</div></details>
 <div className="qb-start"><p className="qb-dock-summary">{settings.dose}g · 물 {result.value.plan.analysis.contactWaterG}g · D{result.value.plan.grind.standardD} · {p?.temp}°C</p><button type="button" className="primary-action" disabled={!preview} onClick={()=>launch(false)}>추출 안내 시작</button><button type="button" className="secondary-action" onClick={()=>launch(true)}>상세 수정·예측</button></div><p className="form-guidance">3D와 기기 타이머 안내입니다. 운영 Runtime 연결 전에는 실제 Session 저장 및 실측 자동 기록이 활성화되지 않습니다.</p></>}
 </section>
 <div className="qb-links"><button type="button" className="secondary-action" onClick={()=>onNavigate("recipes")}>레시피 관리</button><button type="button" className="secondary-action" onClick={()=>onNavigate("brewlog")}>추출 기록</button></div>
 </div>;
}

function quickTasteReference(profileId?:string):TasteReference|undefined{
 if(!profileId||!Object.hasOwn(LEGACY_BEAN_PROFILES,profileId))return undefined;
 const p=LEGACY_BEAN_PROFILES[profileId as keyof typeof LEGACY_BEAN_PROFILES];
 // Legacy profile is a reference only, not the actual purchased lot or roast.
 return {label:p.name+" · 기존 원두 프로필 참고",notes:p.tastingNotes,roast:referenceTasteRoast(p.roastLevel.split(" (")[0])};
}
