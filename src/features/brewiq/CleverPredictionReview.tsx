import PredictionTasteSummary from "./PredictionTasteSummary";
import "../dashboard/quickBrew.css";
import "./brewiqCompact.css";
import {useMemo,useState} from "react";
import CleverMotionReview from "../brewmotion/CleverMotionReview";
import {cleverTemporalReview} from "./temporalResearchReview";
import TemporalResearchGraphs from "./TemporalResearchGraphs";
import {CLEVER_BEAN_OPTIONS,CLEVER_DERIVED_COUNT,cleverBeanProfileId,cleverDerivedById,cleverDerivedScenario,findCleverDerived} from "../recipes/cleverDerivedCatalog";
import type {AnalysisDraft} from "./analysisDraft";
import {preferredVendorBean} from "../recipes/preferredVendorBeans";
import {CLEVER_MODEL,CLEVER_REVIEW_LIMITS,ROAST_OPTIONS,cleverTasteTendencies,predictCleverScenario,type CleverScenario,type CleverSize,type RoastScenario} from "./cleverScenarioModel";
import {GRINDER_CHOICES,RATIO_PRESETS,decimal,ratioWater,currentRatio,reviewGrind,type GrinderChoice} from "./fullPlanReview";
type Fields={doseG:string;waterG:string;temperatureC:string;immersionS:string;drawdownS:string;bypassG:string};
const fields=(p:CleverScenario):Fields=>({doseG:String(p.doseG),waterG:String(p.waterG),temperatureC:String(p.temperatureC),immersionS:String(p.immersionS),drawdownS:String(p.drawdownS),bypassG:String(p.bypassG)});
const labels:Record<keyof Fields,string>={doseG:"원두량 (g)",waterG:"접촉수량 (g)",temperatureC:"입수 온도 (°C)",immersionS:"침지 시간 (초)",drawdownS:"배수 시간 (초)",bypassG:"바이패스 (g)"};
const valueOf=(v:string)=>decimal(v)??NaN;
function Selection({item,draft}:{item:NonNullable<ReturnType<typeof findCleverDerived>>;draft?:AnalysisDraft|null}){
 const base=useMemo(()=>cleverDerivedScenario(item),[item]);
 const [input,setInput]=useState(()=>fields(base));
 const [grinder,setGrinder]=useState<GrinderChoice>("standard_d");
 const [setting,setSetting]=useState(String(base.standardD));
 const [result,setResult]=useState<ReturnType<typeof predictCleverScenario>|null>(null);
 const [taste,setTaste]=useState<ReturnType<typeof cleverTasteTendencies>|null>(null);
 const [error,setError]=useState("");
 const [showMotion,setShowMotion]=useState(false);
 const lim=CLEVER_REVIEW_LIMITS[base.size],ratio=currentRatio(input.doseG,input.waterG);
 const resetResult=()=>{setResult(null);setTaste(null);setError("");setShowMotion(false);};
 const change=(k:keyof Fields,v:string)=>{setInput(old=>({...old,[k]:v}));resetResult();};
 const applyRatio=(n:number)=>{const w=ratioWater(input.doseG,n);if(w!==null)change("waterG",w);else setError("원두량을 확인해 주세요.");};
 let grind:ReturnType<typeof reviewGrind>|null=null,grindError="";
 try{grind=reviewGrind(grinder,setting,"CLEVER");}catch(e){grindError=e instanceof Error?e.message:"환산 불가";}
 const calculate=()=>{resetResult();try{
  if(grind?.standardD==null)throw Error(grindError||"그라인더 눈금을 확인해 주세요.");
  const x:CleverScenario={size:base.size,roast:base.roast,doseG:valueOf(input.doseG),waterG:valueOf(input.waterG),temperatureC:valueOf(input.temperatureC),immersionS:valueOf(input.immersionS),drawdownS:valueOf(input.drawdownS),bypassG:valueOf(input.bypassG),standardD:grind.standardD};
  const r=predictCleverScenario(x),t=cleverTasteTendencies(x,base);setResult(r);setTaste(t);
 }catch(e){setError(e instanceof Error?e.message:"계산 불가");}};
 return <section className="iq-card">
  <h3>{item.recipe.recipe_name}</h3><details className="iq-help"><summary>원본 및 참고 출처</summary>{preferredVendorBean(cleverBeanProfileId(item.recipe.applicability_scope))&&<p>우선 적용 상품: {preferredVendorBean(cleverBeanProfileId(item.recipe.applicability_scope))?.productName} · 커피그대로. 기존 프로필 시작값을 참조하며 판매사 배전도 및 상품별 예측 보정은 미확인입니다.</p>}
  <p className="form-guidance">출처: {item.version.data_provenance.parent_recipe_version_id} · 가정 배전도(구매 배전도 아님) · {item.version.data_provenance.water_coffee_order==="water_first"?"물 먼저":"원두 먼저"} · 원본 타이머와 실제 접촉시간은 다를 수 있습니다.</p>
  {draft?.source.kind==="catalog_reference"&&<p>처음 전달된 참고 레시피: {draft.source.name} · 현재 선택 조건과 구분</p>}</details>
  <div className="iq-input-grid">{(Object.keys(labels) as (keyof Fields)[]).map(k=><label key={k}>{labels[k]}<input inputMode="decimal" value={input[k]} onChange={e=>change(k,e.target.value)}/></label>)}</div>
  <p>물/원두 비율: {ratio===null?"미확정":"1:"+ratio.toFixed(2)}</p>
  <div className="iq-ratio-buttons">{RATIO_PRESETS.map(n=><button key={n} type="button" className="secondary-action" onClick={()=>applyRatio(n)}>1:{n}</button>)}</div>
  <div className="iq-input-grid"><label>그라인더<select value={grinder} onChange={e=>{setGrinder(e.target.value as GrinderChoice);setSetting("");resetResult();}}>{GRINDER_CHOICES.map(g=><option key={g.id} value={g.id}>{g.label}</option>)}</select></label><label>그라인더 눈금 / 표준 D<input inputMode="decimal" value={setting} onChange={e=>{setSetting(e.target.value);resetResult();}}/></label></div>
  <p>표준입자도: {grind?.standardD==null?"미확정":"D"+grind.standardD} {grindError}</p>
  <details className="iq-help"><summary>연구 모델 입력 범위</summary><p className="form-guidance">연구 모델 입력 범위: 원두 {lim.doseMin}~{lim.doseMax}g, 물 100~{lim.waterMax}g, 비율 1:10~20, 입수온도 80~99°C, D10~30, 침지 30~300초, 배수 15~180초, 바이패스 0~200g. 이 범위는 실물 용기의 안전한 용량을 보장하지 않습니다.</p></details>
  <div className="iq-action"><button type="button" className="primary-action" onClick={calculate}>클레버 연구 예측 계산</button><button type="button" className="secondary-action" onClick={()=>{setInput(fields(base));setGrinder("standard_d");setSetting(String(base.standardD));resetResult();}}>파생 시작값 복원</button></div>
  {error&&<p role="alert" className="form-error">{error}</p>}
  {result&&taste&&<section className="iq-card iq-result"><h3>연구용 추정 결과 (미보정)</h3><p>{result.modelId} · 실측 또는 검증된 운영 예측값이 아닙니다.</p><div className="recipe-metrics">
   <div><small>예상 TDS</small><strong>{result.central.tdsPercent.toFixed(2)}%</strong><span>{result.range.tdsPercent.map(x=>x.toFixed(2)).join(" ~ ")}%</span></div>
   <div><small>예상 EY (컵 기준)</small><strong>{result.central.cupEyPercent.toFixed(2)}%</strong><span>{result.range.cupEyPercent.map(x=>x.toFixed(2)).join(" ~ ")}%</span></div>
   <div><small>예상 추출액량 (바이패스 포함)</small><strong>{result.central.beverageMassG.toFixed(1)}g</strong><span>{result.range.beverageMassG.map(x=>x.toFixed(1)).join(" ~ ")}g</span></div>
   <div><small>추출액 회수율 (희석 전)</small><strong>{result.central.beverageRecoveryPercent.toFixed(1)}%</strong></div>
   <div><small>총 용출률 (잔류액 포함)</small><strong>{result.central.totalDissolvedEyPercent.toFixed(2)}%</strong></div>
   <div><small>물 회수율 (희석 전)</small><strong>{result.central.waterRecoveryPercent.toFixed(1)}%</strong></div></div>
   <p className="form-guidance">범위는 계수 민감도 시나리오이며 통계 신뢰구간이 아닙니다. 컵 기준 EY=TDS×최종 추출액량/원두량. 총 용출률은 잔류액 속 고형분까지 포함하여 별도로 표시합니다.</p>
   <PredictionTasteSummary review={cleverTemporalReview(result)} reference={{label:item.recipe.recipe_name+" · 파생 레시피 참고",notes:item.version.data_provenance.legacy_tasting_notes,roast:result.input.roast}}/><details className="iq-help"><summary>시간별 예측 그래프 및 연구 근거</summary><TemporalResearchGraphs lockRoast key={item.recipe.recipe_id+":"+result.input.roast} review={cleverTemporalReview(result)} reference={{label:item.recipe.recipe_name+" · 파생 레시피 참고",notes:item.version.data_provenance.legacy_tasting_notes,roast:result.input.roast}}/></details><div className="form-actions"><button type="button" className="secondary-action" onClick={()=>setShowMotion(x=>!x)}>{showMotion?"3D 미리보기 닫기":"클레버 3D 미리보기 열기"}</button></div>{showMotion&&<CleverMotionReview input={result.input} reference={{label:item.recipe.recipe_name+" · 파생 레시피 참고",notes:item.version.data_provenance.legacy_tasting_notes,roast:result.input.roast}}/>}
   <details className="iq-help"><summary>예상 맛의 변화 방향 (정성 가설)</summary><p>{taste.strength}</p><ul><li>산미: {taste.acidity}</li><li>단맛: {taste.sweetness}</li><li>쓴맛: {taste.bitterness}</li><li>바디: {taste.body}</li></ul><p>원두 참고 향미: {item.version.data_provenance.legacy_tasting_notes.join(" / ")||"미확인"} (실제 로트의 평가 아님)</p></details>
  </section>}
  <details className="form-guidance"><summary>연구 모델의 가정과 근거</summary><p>평형 용출률 약 21% 참고. 가정: 기준 속도 {CLEVER_MODEL.baseRatePerS}/s, 온도 Q10 {CLEVER_MODEL.temperatureQ10}, D 한 단계 감쇠계수 {CLEVER_MODEL.dStepRate}, 배수시간 가중치 {CLEVER_MODEL.drawdownWeight}, 잔류 용액 {CLEVER_MODEL.retainedSolutionGPerG}g/g. 배전도 속도 배수 0.85~1.15. 속도 ±25%, 잔류액 2~3g/g 민감도. 균질 용액 가정이며 별도 여과층 이동/막힘/열손실은 검증하지 않았습니다.</p><p><a href="https://doi.org/10.1038/s41598-021-85787-1" target="_blank" rel="noreferrer">침지식 평형 및 질량수지 연구</a> · <a href="https://doi.org/10.1038/s41598-024-69867-6" target="_blank" rel="noreferrer">침지식 관능 연구</a></p></details>
  <p className="form-guidance">BrewSession 저장, BrewMotion 실행, 실제 평가 및 운영 예측으로 자동 등록하지 않습니다.</p>
 </section>;
}
export default function CleverPredictionReview({draft}:{draft?:AnalysisDraft|null}){
 const incoming=draft?.source.kind==="catalog_reference"?cleverDerivedById(draft.source.candidateId):null;
 const [bean,setBean]=useState((incoming?cleverBeanProfileId(incoming.recipe.applicability_scope):"ethiopia_koke_honey"));
 const [size,setSize]=useState<CleverSize>((incoming?.recipe.applicability_scope.device_size as CleverSize)??"S");
 const [roast,setRoast]=useState<RoastScenario>((incoming?.recipe.applicability_scope.roast_scenario as RoastScenario)??"light_medium");
 const item=useMemo(()=>findCleverDerived(bean,size,roast),[bean,size,roast]);
 if(draft&&!incoming)return <p role="alert">전달된 클레버 레시피를 검증할 수 없습니다. 레시피 목록에서 다시 선택해 주세요.</p>;
 return <div className="brewiq-workspace iq-workspace"><div className="preview-notice"><strong>BrewIQ · Clever 침지·여과 연구 모델</strong><span>가설 기반 시나리오 · 실제 클레버 실측 보정 전 · 실행 불가</span></div><section className="iq-card"><h2>클레버 파생 레시피 {CLEVER_DERIVED_COUNT}개</h2><div className="iq-input-grid"><label>원두<select value={bean} onChange={e=>setBean(e.target.value)}>{CLEVER_BEAN_OPTIONS.map(b=><option key={b.key} value={b.key}>{b.label}</option>)}</select></label><label>클레버 규격<select value={size} onChange={e=>setSize(e.target.value as CleverSize)}><option value="S">S · 300mL</option><option value="L">L · 500mL</option></select></label><label>실험 배전도<select value={roast} onChange={e=>setRoast(e.target.value as RoastScenario)}>{ROAST_OPTIONS.map(r=><option key={r.id} value={r.id}>{r.label}</option>)}</select></label></div><details className="iq-help"><summary>배전도 참고 정보</summary><p>원래 원두 프로필의 배전도 범위: {CLEVER_BEAN_OPTIONS.find(b=>b.key===bean)?.roastScope}. 선택은 가설이며 원본 정보를 변경하지 않습니다.</p></details></section>{item?<Selection key={item.recipe.recipe_id} item={item} draft={draft}/>:<p role="alert">파생 조건을 확인해 주세요.</p>}</div>;
}
