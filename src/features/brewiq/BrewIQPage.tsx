import {useAuth} from "../../auth/AuthProvider";
import {firebaseAuth} from "../../firebase";
import {useSlice1Runtime} from "../slice1/Slice1RuntimeProvider";
import type {PurchaseRecordView} from "../slice1/slice1Types";
import PurchasedBrewSelector from "../brewmotion/PurchasedBrewSelector";
import {buildPurchasedSelection,reverifyPurchasedSelection,type PurchasedBrewSelection,type PurchasedDoseInput} from "../brewmotion/purchasedBrewSelection";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { previewExtractionMassBalance } from "./brewiqRuntime";
import type {AnalysisDraft} from "./analysisDraft";
import CleverPredictionReview from "./CleverPredictionReview";
import ManualBlendReview,{type ManualComposition} from "./ManualBlendReview";
import {preferredComponentLabel} from "../recipes/preferredVendorBeans";
import FullPlanEditor,{type PlanDetails} from "./FullPlanEditor";
import {buildFullPlanReview,confirmStandardD,currentRatio,ratioWater,RATIO_PRESETS,decimal,type PlanReview} from "./fullPlanReview";
import PourPlanPreview from "./PourPlanPreview";
import {estimatePourReview,type EstimateDripper} from "./pourResearchEstimate";
import {pourTemporalReview} from "./temporalResearchReview";
import QuickPredictionOverview from "../dashboard/QuickPredictionOverview";
import {TASTE_ROASTS,type TasteReference,type TasteRoast} from "./basicTastePreview";
import "../dashboard/quickBrew.css";
import "./brewiqCompact.css";
import {createMotionPreview,type MotionPreview} from "../brewmotion/planMotionPreview";
import ActualBrewStartPanel from "../brewmotion/ActualBrewStartPanel";
import {supportedRuntimeSource} from "../brewmotion/actualBrewRuntime";
import CalculationHistoryPanel from "./CalculationHistoryPanel";
import type {StartReceipt} from "../brewmotion/actualBrewRuntime";
import type {RuntimeSelection,RestoredRuntimePlan} from "../brewmotion/actualBrewRuntime";
type BrewIQProps={draft?:AnalysisDraft|null;initialPlan?:PlanReview;initialDevice?:EstimateDripper;initialTasteReference?:TasteReference;onPreviewMotion?:(preview:MotionPreview)=>void;onLocalFallback?:(preview:MotionPreview)=>void;initialRuntimeSelection?:RuntimeSelection;onRestoreRuntimePlan?:(draft:RestoredRuntimePlan)=>void;onActualMotion?:(start:StartReceipt,plan?:PlanReview,deviceId?:string,beanId?:string,purchased?:PurchasedBrewSelection)=>void};

const methods=[
 {value:"POUR_OVER",label:"Pour-over"},
 {value:"AEROPRESS",label:"AeroPress"},
 {value:"MOKA_POT",label:"Moka Pot"}
];

export default function BrewIQPage({draft,initialPlan,initialDevice,initialTasteReference,initialRuntimeSelection,onRestoreRuntimePlan,onPreviewMotion,onLocalFallback,onActualMotion}:BrewIQProps={}){
 const [clever,setClever]=useState(draft?.brewMethod==="CLEVER");
 return <>{!draft&&<div className="form-actions"><button type="button" className="secondary-action" aria-pressed={!clever} onClick={()=>setClever(false)}>기존 추출 분석</button><button type="button" className="secondary-action" aria-pressed={clever} onClick={()=>setClever(true)}>클레버 연구 예측</button></div>}{clever?<CleverPredictionReview draft={draft}/>:<StandardBrewIQPage draft={draft} initialPlan={initialPlan} initialDevice={initialDevice} initialTasteReference={initialTasteReference} initialRuntimeSelection={initialRuntimeSelection} onRestoreRuntimePlan={onRestoreRuntimePlan} onPreviewMotion={onPreviewMotion} onLocalFallback={onLocalFallback} onActualMotion={onActualMotion}/>}</>;
}
function StandardBrewIQPage({draft,initialPlan,initialDevice,initialTasteReference,initialRuntimeSelection,onRestoreRuntimePlan,onPreviewMotion,onLocalFallback,onActualMotion}:BrewIQProps={}){
 const [brewMethod,setBrewMethod]=useState(draft?.brewMethod??"POUR_OVER");
 const [estimateDripper,setEstimateDripper]=useState<EstimateDripper|"">(initialDevice??(draft?.source.kind==="recommendation_reference"?draft.source.reference.deviceFamily:""));
 const [doseG,setDoseG]=useState(initialPlan?.rawInput?.doseG??(draft?String(draft.doseG):"15"));
 const [waterInputG,setWaterInputG]=useState(initialPlan?.rawInput?.contactWaterG??(draft?String(draft.contactWaterG):"225"));
 const [details,setDetails]=useState<PlanDetails>(()=>({bypassWaterG:initialPlan?.rawInput?.bypassWaterG??(draft?.bypassWaterG==null?"":String(draft.bypassWaterG)),waterTempC:initialPlan?.rawInput?.waterTempC??(draft?.waterTempC==null?"":String(draft.waterTempC)),brewTimeSeconds:initialPlan?.rawInput?.brewTimeSeconds??(draft?.brewTimeSeconds==null?"":String(draft.brewTimeSeconds)),grinderChoice:initialPlan?.grind.choice??"unselected",grinderSetting:initialPlan?.rawInput?.grinderSetting??draft?.grinderSetting??"",grinderScale:draft?.grinderScale??"",equipmentNote:draft?.equipmentNote??"",stages:initialPlan?.rawInput?.stages??initialPlan?.stages.map(s=>({amountG:String(s.addedG),pourS:String(s.pourS),waitS:String(s.waitS)}))??[]}));
 const [beverageMassG,setBeverageMassG]=useState("");
 const [tdsPercent,setTdsPercent]=useState("");
 const [seed]=useState(()=>{if(initialRuntimeSelection?.purchased||!initialPlan||!draft||initialPlan.analysis!==draft||initialPlan.status!=="ANALYSIS_ONLY"||initialPlan.executionEligible!==false)return null;try{return {plan:initialPlan,result:previewExtractionMassBalance({brewMethod:draft.brewMethod,doseG:draft.doseG,waterInputG:draft.contactWaterG})};}catch{return null;}});
 const [result,setResult]=useState<ReturnType<typeof previewExtractionMassBalance>|null>(seed?.result??null);
 const [calculatedPlan,setCalculatedPlan]=useState<PlanReview|null>(seed?.plan??null);
 const [roast,setRoast]=useState<TasteRoast>(initialTasteReference?.roast??"unknown");
 const tasteReference:TasteReference={label:initialTasteReference?.label??"원두별 참고 정보 미확인",notes:initialTasteReference?.notes??[],roast};
 const [manualComposition,setManualComposition]=useState<ManualComposition|null>(null);
 const {user}=useAuth(),uid=user?.uid??null;
 const {repository}=useSlice1Runtime();
 const [purchaseMode,setPurchaseMode]=useState(!!initialRuntimeSelection?.purchased);
 const [purchaseInputs,setPurchaseInputs]=useState<PurchasedDoseInput[]>(()=>initialRuntimeSelection?.purchased?.components.map(c=>({purchaseId:c.purchaseRecordId,doseText:c.doseG.toFixed(1)}))??[{purchaseId:"",doseText:doseG}]);
 const [restoredPurchase,setRestoredPurchase]=useState(initialRuntimeSelection?.purchased);
 const [purchaseList,setPurchaseList]=useState<{uid:string;repository:typeof repository;refresh:number;rows:PurchaseRecordView[]}|null>(null);
 const [purchaseError,setPurchaseError]=useState("");
 const [purchaseRefresh,setPurchaseRefresh]=useState(0);
 const [calculatedPurchase,setCalculatedPurchase]=useState<PurchasedBrewSelection|null>(null);
 const purchaseAvailable=!!(user&&repository?.listAllPurchases&&brewMethod==="POUR_OVER"&&(!draft||supportedRuntimeSource(draft.source)));
 const purchaseRows=purchaseAvailable&&purchaseList?.uid===uid&&purchaseList.repository===repository&&purchaseList.refresh===purchaseRefresh?purchaseList.rows:null;
 useEffect(()=>{
  let active=true;setPurchaseList(null);setPurchaseError("");setCalculatedPurchase(null);
  if(purchaseMode&&purchaseAvailable&&uid&&repository?.listAllPurchases){
   void repository.listAllPurchases().then(rows=>{
    if(active&&firebaseAuth?.currentUser?.uid===uid)setPurchaseList({uid,repository,refresh:purchaseRefresh,rows});
   }).catch(()=>{if(active)setPurchaseError("구매 목록을 확인하지 못했습니다. 다시 불러와 주세요.");});
  }
  return ()=>{active=false;};
 },[purchaseMode,purchaseAvailable,uid,repository,purchaseRefresh]);
 const calculatedDraft=calculatedPlan?.analysis??null;
 const research=calculatedPlan?estimatePourReview(calculatedPlan,estimateDripper,manualComposition?.components):null;
 const temporal=calculatedPlan&&research?pourTemporalReview(calculatedPlan,research):null;
 const ratio=currentRatio(doseG,waterInputG);
 const sliderWater=decimal(waterInputG);
 const sliderUsable=sliderWater!==null&&sliderWater>=1&&sliderWater<=1000;
 const canApplyRatio=decimal(doseG)!==null&&Number(doseG)>0;
 const [error,setError]=useState("");
 const resultRef=useRef<HTMLElement>(null),formRef=useRef<HTMLFormElement>(null);
 const [researchOpen,setResearchOpen]=useState(false);
 const [showSlider,setShowSlider]=useState(false);
 const scrollResult=useRef(false);
 useEffect(()=>{if(result&&scrollResult.current){scrollResult.current=false;resultRef.current?.scrollIntoView?.({block:"start",behavior:"auto"});}},[result]);

 function invalidate(){setResult(null);setCalculatedPlan(null);setCalculatedPurchase(null);setError("");}
 function changePlan(){setBeverageMassG("");setTdsPercent("");invalidate();}
 function applyRatio(value:number){const water=ratioWater(doseG,value);if(water===null){setError("원두량과 비율을 확인해 주세요.");return;}setWaterInputG(water);changePlan();}
 function changeDetails(next:PlanDetails){setDetails(next);changePlan();}
 function calculate(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  try{
   if(manualComposition&&!manualComposition.valid)throw Error("원두 구성을 확인해 주세요.");
   let purchase:PurchasedBrewSelection|null=null;
   if(purchaseMode){if(!purchaseAvailable||!purchaseRows||firebaseAuth?.currentUser?.uid!==uid)throw Error("구매 기록을 먼저 확인해 주세요.");if(restoredPurchase)reverifyPurchasedSelection(restoredPurchase,purchaseRows);purchase=buildPurchasedSelection(purchaseRows,purchaseInputs,Number(doseG));}
   let reviewed=buildFullPlanReview({values:{brewMethod,doseG,contactWaterG:waterInputG,bypassWaterG:details.bypassWaterG,waterTempC:details.waterTempC,brewTimeSeconds:details.brewTimeSeconds,grinderSetting:details.grinderSetting,grinderScale:details.grinderChoice==="unselected"?details.grinderScale:details.grinderChoice,equipmentNote:details.equipmentNote},source:draft?.source??{kind:"manual"},grinderChoice:details.grinderChoice,stages:details.stages,captureRaw:true});
   if(supportedRuntimeSource(reviewed.analysis.source)&&reviewed.analysis.brewMethod==="POUR_OVER"&&reviewed.grind.choice!=="standard_d"&&reviewed.grind.choice!=="unselected"&&reviewed.grind.standardD!==null)reviewed=confirmStandardD(reviewed);
   const snapshot=reviewed.analysis;
   const optionalMeasurement=(v:string)=>{if(!v.trim())return null;if(!/^\d+(?:\.\d+)?$/.test(v.trim())||!Number.isFinite(Number(v)))throw Error("실측값은 일반 십진수로 입력해 주세요.");return Number(v);};
   if(snapshot.source.kind==="recommendation_reference"&&snapshot.bypassWaterG===null&&(beverageMassG.trim()||tdsPercent.trim()))throw Error("추천 조건의 바이패스가 미확정입니다. 현재는 실측값 없이 새 계획의 질량수지만 분석할 수 있습니다.");
   if(snapshot.bypassWaterG!==null&&snapshot.bypassWaterG>0&&(beverageMassG.trim()||tdsPercent.trim()))throw Error("바이패스가 있는 레시피는 접촉수 기준 질량수지와 희석 후 실측 분석을 구분해야 합니다. 현재는 실측값 없이 조건만 분석할 수 있습니다.");
   const next=previewExtractionMassBalance({
    brewMethod:snapshot.brewMethod,doseG:snapshot.doseG,waterInputG:snapshot.contactWaterG,
    measuredBeverageMassG:optionalMeasurement(beverageMassG),
    measuredTdsPercent:optionalMeasurement(tdsPercent)
   });
   scrollResult.current=true;setCalculatedPurchase(purchase);setCalculatedPlan(reviewed);setResult(next);setError("");
  }catch(reason){
   setResult(null);setCalculatedPlan(null);setCalculatedPurchase(null);
   setError(reason instanceof Error?reason.message:"분석을 계산하지 못했습니다.");
  }
 }
 const reference=draft?.source.kind==="recommendation_reference"?draft.source.reference:null;
 const measured=result?.measured??null;
 const prediction=result?.prediction??null;
 return <div className="brewiq-workspace iq-workspace">
  <CalculationHistoryPanel onSelect={onRestoreRuntimePlan}/>
  {!calculatedPlan&&<ActualBrewStartPanel plan={null} onOpen={onActualMotion} initialSelection={initialRuntimeSelection} onRestore={onRestoreRuntimePlan}/>}
  <div className="preview-notice">
   <strong>BrewIQ v0.1 · 미보정 연구 예측</strong>
   <span>미보정 예측 · 실측과 구분</span>
  </div>
  {draft&&<details className="iq-card iq-help"><summary>{initialPlan?"빠른 추출 상세 수정":"전달된 레시피 조건"} · 원본 확인</summary><p>{draft.source.kind==="saved_recipe"?draft.source.name+" · v"+draft.source.versionNo:draft.source.kind==="catalog_reference"?draft.source.name+" · 참고용":draft.source.kind==="recommendation_reference"?draft.source.reference.name+" · 추천 참고용":"일회성 Manual Recipe"}</p><p>바이패스 {draft.bypassWaterG===null?"미입력":draft.bypassWaterG+"g"} · 온도 {draft.waterTempC===null?"미입력":draft.waterTempC+"°C"} · 시간 {draft.brewTimeSeconds===null?"미입력":draft.brewTimeSeconds+"초"}</p><p>그라인더 {draft.grinderSetting??"미입력"} {draft.grinderScale??""}</p><p className="form-guidance">접촉수량만 질량수지 입력으로 사용합니다. 바이패스와 기타 조건은 별도 보존하며 저장 또는 실행 승인하지 않습니다. 아래 입력을 변경하면 새 분석이 필요합니다.</p></details>}
  {reference&&<details className="iq-card iq-help"><summary>추천 출처 및 새 분석 조건</summary><p>추천 시 BRI {reference.bri.toFixed(1)} · 유사도 {reference.similarity.toFixed(1)}% · {reference.rankingPolicy}</p><p>원본: {reference.originalDoseG}g / {reference.originalWater.value===null?"물량 미기록":reference.originalWater.value+" "+(reference.originalWater.unit??"단위 미확인")} ({reference.originalWater.basis})</p><p>원본 또는 사용자 확인 적용 범위: {reference.originalBeanScope==="general_applicable"?"일반 적용 참고":reference.originalComponents.map(c=>c.beanKey+" "+c.ratioBp/100+"%").join(" / ")}</p><p>새 분석 원두 구성: {reference.selectedComponents.map(c=>preferredComponentLabel(c.beanKey)+" "+c.ratioBp/100+"%").join(" / ")}</p><p>장비 계열: {reference.deviceFamily} · 실제 모델 미확정</p><p>{reference.originalConditionsNote}</p><p className="form-guidance">새 조건으로 분석합니다. 원본 추천점수는 당시 검색의 근거이며 수정 후 품질을 보장하지 않습니다. 이전 실측·평가·단계는 복사하지 않습니다.</p></details>}
  <section className="iq-main">
   <form ref={formRef} className="entry-form iq-form" onSubmit={calculate}>
    <div className="iq-mode" role="group" aria-label="BrewIQ 화면 모드"><button type="button" className="secondary-action" aria-pressed={!researchOpen} onClick={()=>setResearchOpen(false)}>기본 추출</button><button type="button" className="secondary-action" aria-pressed={researchOpen} onClick={()=>setResearchOpen(true)}>상세 연구</button></div><h2>추출 조건 및 예측</h2>
    {draft&&draft.source.kind!=="manual"&&<div className="iq-compact-source">원본 참고: {draft.source.kind==="saved_recipe"?draft.source.name:draft.source.kind==="catalog_reference"?draft.source.name:draft.source.reference.name}{initialTasteReference?.label?" · "+initialTasteReference.label:""}</div>}
    {(purchaseAvailable||purchaseMode)&&<section className="iq-card"><button type="button" aria-pressed={purchaseMode} disabled={!purchaseAvailable&&!purchaseMode} onClick={()=>{setPurchaseMode(v=>!v);setManualComposition(null);changePlan();}}>{purchaseMode?"구매 원두 구성 사용 중 · 해제":"실제 구매 원두로 추출 계획"}</button>{purchaseMode&&<><button type="button" onClick={()=>{setPurchaseRefresh(v=>v+1);changePlan();}}>구매 목록 새로고침</button>{purchaseError?<p role="alert">{purchaseError}</p>:!purchaseRows?<p>구매 목록 확인 필요</p>:<PurchasedBrewSelector rows={purchaseRows} inputs={purchaseInputs} totalDoseG={Number(doseG)} onChange={v=>{setPurchaseInputs(v);setRestoredPurchase(undefined);changePlan();}}/>}</>}</section>}
    {!purchaseMode&&brewMethod==="POUR_OVER"&&(!draft||draft.source.kind==="manual")&&<ManualBlendReview referenceLabel={initialTasteReference?.label} dose={doseG} onChange={x=>{setManualComposition(x);changePlan();}}/>}
    <section className="iq-card iq-core">
    <div className="iq-input-grid">
     <label>추출 방식<select value={brewMethod} disabled={!!reference} onChange={(event)=>{setBrewMethod(event.target.value as typeof brewMethod);setManualComposition(null);setPurchaseMode(false);changePlan();}}>{methods.map(method=><option key={method.value} value={method.value}>{method.label}</option>)}</select></label>
     <label>원두량 (g)<input inputMode="decimal" value={doseG} onChange={(event)=>{setDoseG(event.target.value);changePlan();}} /></label>
    {brewMethod==="POUR_OVER"&&<label>예측용 드리퍼<select value={estimateDripper} disabled={!!reference} onChange={e=>{setEstimateDripper(e.target.value as EstimateDripper|"");changePlan();}}><option value="">선택해 주세요</option><option value="bluebottle">Blue Bottle</option><option value="hario">Hario V60</option><option value="kalita">Kalita Wave</option></select></label>}
    <label>접촉수량 (g)<input inputMode="decimal" value={waterInputG} onChange={(event)=>{setWaterInputG(event.target.value);changePlan();}} /></label>
    </div>
    <div className="iq-ratios"><h3>물/원두 비율 {ratio===null?"미확정":"1 : "+ratio.toFixed(2)}</h3>
     <div className="iq-ratio-buttons">{RATIO_PRESETS.map(n=><button key={n} type="button" className="secondary-action" disabled={!canApplyRatio} aria-pressed={ratio!==null&&Math.abs(ratio-n)<0.00001} onClick={()=>applyRatio(n)}>1:{n}</button>)}</div>
     <button type="button" className="iq-small-action" aria-expanded={showSlider} onClick={()=>setShowSlider(v=>!v)}>{showSlider?"슬라이더 접기":"물량 미세 조정"}</button>{showSlider&&<label>접촉수량 슬라이더 (g)<input type="range" min="1" max="1000" step="0.1" value={sliderUsable?sliderWater:1} disabled={!sliderUsable} onChange={e=>{setWaterInputG(e.target.value);changePlan();}}/></label>}
     <details className="iq-help"><summary>비율 입력 안내</summary><p>비율 버튼을 누르면 원두량에 맞춰 접촉수량을 계산합니다. 원두량이나 접촉수량을 직접 수정하면 접촉수량을 우선 유지하고 비율을 다시 계산합니다. 슬라이더 범위 1~1000g; 범위 밖은 숫자로 직접 입력합니다.</p></details>
    </div></section>
    <FullPlanEditor details={details} method={brewMethod} dose={doseG} contactWater={waterInputG} onChange={changeDetails}/>
    <details className="iq-card iq-help" open={researchOpen||undefined}><summary>실측값 입력 (추출 후 · 선택)</summary><div className="form-grid two">
     <label>추출액 중량 (g) · 실측 선택<input inputMode="decimal" value={beverageMassG} onChange={(event)=>{setBeverageMassG(event.target.value);invalidate();}} placeholder="측정하지 않았다면 비워 둠" /></label>
     <label>TDS (%) · 굴절계 실측 선택<input inputMode="decimal" value={tdsPercent} onChange={(event)=>{setTdsPercent(event.target.value);invalidate();}} placeholder="측정하지 않았다면 비워 둠" /></label>
    </div></details>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <div className="iq-action"><button className="primary-action" type="submit">{brewMethod==="POUR_OVER"&&(!draft||supportedRuntimeSource(draft.source))&&details.grinderChoice!=="standard_d"&&details.grinderChoice!=="unselected"?"환산 확인 및 추출 예측 계산":"추출 예측 계산"}</button>{calculatedPlan&&result&&<button className="secondary-action" type="button" onClick={()=>resultRef.current?.scrollIntoView({block:"start",behavior:"auto"})}>분석 결과 바로 보기</button>}</div>
   </form>
  </section>
  {result&&calculatedDraft&&calculatedPlan&&<section ref={resultRef} className="iq-card iq-result bm-analysis-result">
   <div className="panel-heading"><div><p className="eyebrow">CALCULATION RESULT</p><h2>분석 결과</h2></div><span className="count-pill">계산 완료</span></div>
   <p className="iq-muted">분석 입력: {calculatedDraft.doseG}g / 접촉수 {calculatedDraft.contactWaterG}g · 원본 레시피 변경 없음</p>{reference&&(calculatedDraft.doseG!==draft?.doseG||calculatedDraft.contactWaterG!==draft?.contactWaterG)&&<p className="form-guidance">추천 전달 후 변경된 조건의 재분석입니다. 이전 BRI를 새 조건의 평가점수로 사용하지 않습니다.</p>}
   {prediction?.status==="CALIBRATED_ESTIMATE"?<p>검증 모델 {prediction.modelId} · EY 예측 {prediction.eyPercent.toFixed(2)}%</p>:null}
   {calculatedPlan.standardDConfirmed===true&&<p className="form-guidance">확인된 환산: {calculatedPlan.grind.choice} {calculatedPlan.grind.nativeSetting} → D{calculatedPlan.grind.standardD} · 표준 D 기준 단일 예측 · 원래 눈금 보존</p>}
   {research?<><label className="bm-roast-choice">배전도 참고 시나리오<select value={roast} onChange={e=>setRoast(e.target.value as TasteRoast)}>{TASTE_ROASTS.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label><QuickPredictionOverview prediction={research} temporal={temporal} reference={tasteReference} detailed expandResearch={researchOpen}/></>:prediction?.status!=="CALIBRATED_ESTIMATE"?<p>예측 불가: {brewMethod==="POUR_OVER"?"예측용 드리퍼 및 유효한 조건을 확인해 주세요.":"현재 이 추출 방식의 연구 모델이 연결되지 않았습니다."}</p>:null}
   <div className="recipe-metrics">
    <div><small>물/원두 비율</small><strong>{result.massBalance.waterRatioGPerG.toFixed(3)} : 1</strong></div>
    <div><small>물 투입량</small><strong>{result.massBalance.waterInputG} g</strong></div>
    <div><small>추출액 중량</small><strong>{result.massBalance.measuredBeverageMassG===null?"미측정":result.massBalance.measuredBeverageMassG+" g"}</strong></div>
   </div>
   <div className="iq-result-actions"><button type="button" className="secondary-action" onClick={()=>formRef.current?.scrollIntoView({block:"start",behavior:"auto"})}>조건 수정</button></div>
   {(!purchaseMode||(calculatedPurchase&&purchaseRows))&&temporal&&onPreviewMotion&&<div className="form-actions"><button type="button" className="primary-action" disabled={calculatedPlan.analysis.waterTempC===null||calculatedPlan.analysis.waterTempC<=0||calculatedPlan.stages.some(s=>s.addedG/s.pourS>20)} onClick={()=>{const preview=createMotionPreview(calculatedPlan,estimateDripper,manualComposition?.components,tasteReference);if(preview)onPreviewMotion(preview);}}>3D 계획 미리보기</button>{onLocalFallback&&<button type="button" className="secondary-action" disabled={calculatedPlan.analysis.waterTempC===null||calculatedPlan.analysis.waterTempC<=0||calculatedPlan.stages.some(s=>s.addedG/s.pourS>20)} onClick={()=>{if(!window.confirm("서버 Session을 생성하지 않는 별도 기기 안내입니다. 이미 실제 추출 요청을 보냈다면 새 추출을 시작하지 말고 기존 요청을 복구하세요. 기기 안내를 열까요?"))return;const preview=createMotionPreview(calculatedPlan,estimateDripper,manualComposition?.components,tasteReference);if(preview)onLocalFallback(preview);}}>서버 장애 시 기기 추출 안내</button>}<p className="form-guidance">현재 계획의 시각화만 열립니다. 수온 입력 및 지원 주입속도(20 g/s 이하)가 필요합니다. 저장·실제 추출 시작은 아닙니다.</p></div>}
   <details className="iq-card iq-help" open={researchOpen||undefined}><summary>검증한 추출 계획 (비저장)</summary><p>바이패스: {calculatedDraft.bypassWaterG===null?"미확정":calculatedDraft.bypassWaterG+"g"} · 수온: {calculatedDraft.waterTempC===null?"미확정":calculatedDraft.waterTempC+"°C"} · 전체 시간: {calculatedDraft.brewTimeSeconds===null?"미확정":calculatedDraft.brewTimeSeconds+"초"}</p><p>표준입자도: {calculatedPlan.grind.standardD===null?"미확정":"D"+calculatedPlan.grind.standardD} · 단계 {calculatedPlan.stages.length}개</p>{calculatedPlan.stageStatus==="complete"?<><p>단계 시간 합계 {calculatedPlan.stageTimeS}초{calculatedPlan.unallocatedTimeS!==null?" · 미배정 "+calculatedPlan.unallocatedTimeS+"초":""}</p><div className="record-list">{calculatedPlan.stages.map(s=><div key={s.sequence}><strong>{s.sequence}단계</strong><p>{s.startS}~{s.pourEndS}초 붓기 {s.addedG}g · {s.pourEndS}~{s.endS}초 대기 · 누적 {s.cumulativeG}g</p></div>)}</div></>:<p>단계 미입력 (자동 생성하지 않음)</p>}<PourPlanPreview plan={calculatedPlan}/><p className="form-guidance">계획 검토 결과이며 실행용 Snapshot은 아닙니다.</p></details>
   {result.massBalance.waterMinusBeverageMassG!==null&&<p className="form-guidance">물 투입량 − 추출액 중량: {result.massBalance.waterMinusBeverageMassG} g. 이는 원두 보수량만을 뜻하지 않는 복합 질량 차이입니다.</p>}
   <details className="iq-help" open={measured?.status==="MEASURED"||measured?.status==="MEASURED_TDS_ONLY"||researchOpen||undefined}>
    <summary>실측값</summary><div>
     {measured?.status==="MEASURED"?<p>실측 TDS {measured.tdsPercent}% · 계산 EY {measured.eyPercent.toFixed(2)}%</p>:
      measured?.status==="MEASURED_TDS_ONLY"?<p>실측 TDS {measured.tdsPercent}% · 추출액 중량이 없어 EY 계산 불가</p>:
      <p>실측 TDS/EY 자료가 입력되지 않았습니다.</p>}
    </div>
   </details>
   {purchaseMode&&calculatedPurchase&&<p className="form-guidance">구매 기반 {calculatedPurchase.brewType==="blend"?"블렌딩":"단일 원두"} · 서버와 같은 일반 연구 예측식 사용(원두별 보정 미적용). 서버 저장 확인 후 실제 BrewMotion 실행.</p>}{manualComposition&&<p className="form-guidance">수동 원두 구성 연구 분석은 실제 서버 추출 시작으로 전달하지 않습니다. 기존 실행 요청 복구는 가능합니다.</p>}<ActualBrewStartPanel plan={manualComposition||(purchaseMode&&(!calculatedPurchase||!purchaseRows))?null:calculatedPlan} purchased={purchaseMode?calculatedPurchase??undefined:undefined} reviewedDripper={research?estimateDripper:""} onOpen={onActualMotion} initialSelection={initialRuntimeSelection} onRestore={onRestoreRuntimePlan}/>
   <p className="form-guidance">위 분석 결과 자체는 비저장입니다. 실제 추출 연결은 별도의 검증된 저장 절차를 사용합니다.</p>
  </section>}
  <details className="iq-help"><summary>지원 범위 및 연구 안내</summary><p className="form-guidance">지원 방식: Pour-over, AeroPress, Moka Pot. 푸어오버에는 미보정 연구 추정값을 표시하며, 검증 모델과 구분합니다. AeroPress 및 Moka Pot은 별도 모델이 필요합니다. 물의 미네랄 구성은 이 분석 범위에 포함하지 않습니다.</p></details>
 </div>;
}
