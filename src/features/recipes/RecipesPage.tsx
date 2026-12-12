import {productionLibraryScreenEnabled} from "../slice1/productionScreenRepository";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { validateManualRecipeInput, validateRecipeInput, type RecipeInput } from "./recipeValidation";
import type { RecipeView, RecipeVersionView, Slice1ScreenRepository } from "../slice1/slice1Types";
import type { Slice1PendingOperationRecord, Slice1PendingOperationStore } from "../slice1/slice1-pending-operation-store";
import { buildAnalysisDraft, type AnalysisDraft, type AnalysisSource } from "../brewiq/analysisDraft";
import { previewRecipeScaling } from "../brewiq/brewiqRuntime";
import type {User} from "firebase/auth";
import RecipeRecommendationReview from "./RecipeRecommendationReview";
import OriginalRecipeCatalog from "./OriginalRecipeCatalog";
import BeanDripperRecipeCatalog from "./BeanDripperRecipeCatalog";
import { FEIMA_600N_TO_BREWMAP_D_ANCHORS, convertBaratzaEncoreToStandardD, convertFeima600NToStandardD, getFeima600NStandardDReferenceRows, type GrinderBrewMethod } from "./grinderDialReference";
type ManualRecipeInput = Omit<RecipeInput,"name">;
type RecipePendingRecord = Slice1PendingOperationRecord & { request:Extract<Slice1PendingOperationRecord["request"],{kind:"recipe.create"|"recipe.version.append"}> };
type Props = { repository:Slice1ScreenRepository|null; pendingStore:Slice1PendingOperationStore|null; repositoryLoading:boolean; repositoryError:string; onAnalyze?:(draft:AnalysisDraft)=>void; user?:User|null };
const emptyInput:RecipeInput={name:"",brewMethod:"",doseG:"15",contactWaterG:"225",bypassWaterG:"",waterTempC:"",brewTimeSeconds:"",grinderSetting:"",grinderScale:"",equipmentNote:""};
const emptyManualInput:ManualRecipeInput={brewMethod:"",doseG:"15",contactWaterG:"225",bypassWaterG:"",waterTempC:"",brewTimeSeconds:"",grinderSetting:"",grinderScale:"",equipmentNote:""};
const numberLabel=(value:string,unit:string)=>value?value+" "+unit:"—";
const grinderDialReferenceRows = getFeima600NStandardDReferenceRows();

function GrinderDialReference() {
 const [source,setSource]=useState<"feima"|"encore">("feima");
 const [method,setMethod]=useState<GrinderBrewMethod>("hand-drip");
 const [physicalSetting,setPhysicalSetting]=useState("4.0");
 const anchor=FEIMA_600N_TO_BREWMAP_D_ANCHORS.find((item)=>item.method===method);
 const converted=source==="feima"
  ?convertFeima600NToStandardD(method,Number(physicalSetting))
  :convertBaratzaEncoreToStandardD(Number(physicalSetting));
 return <details className="form-guidance">
  <summary>그라인더 눈금 → BrewMap 표준 입자도(D1~D40) 환산</summary>
  <p>BrewMap의 D1~D40은 특정 그라인더의 물리적 눈금이 아니라, 그라인더 종류와 독립적으로 사용하는 BrewMap 자체 표준 입자도입니다.</p>
  <div className="form-grid two">
   <label>그라인더 종류
    <select value={source} onChange={(event)=>{const next=event.target.value as "feima"|"encore";setSource(next);setPhysicalSetting(next==="feima"?"4.0":"14");}}>
     <option value="feima">FEIMA 600N</option>
     <option value="encore">Baratza Encore</option>
    </select>
   </label>
   {source==="feima"&&<label>환산 방식
    <select value={method} onChange={(event)=>{const next=event.target.value as GrinderBrewMethod;setMethod(next);const nextAnchor=FEIMA_600N_TO_BREWMAP_D_ANCHORS.find((item)=>item.method===next);if(nextAnchor)setPhysicalSetting(nextAnchor.feimaMin.toFixed(1));}}>
     {FEIMA_600N_TO_BREWMAP_D_ANCHORS.map((item)=><option key={item.method} value={item.method}>{item.label}</option>)}
    </select></label>}
   <label>{source==="feima"?"FEIMA 600N 실제 눈금":"Baratza Encore 실제 눈금"}
    <input type="number" inputMode="decimal" min={source==="feima"?anchor?.feimaMin:1} max={source==="feima"?anchor?.feimaMax:40} step={source==="feima"?"0.5":"1"} value={physicalSetting} onChange={(event)=>setPhysicalSetting(event.target.value)} />
   </label>
  </div>
  <p><strong>BrewMap 표준 입자도: {converted?converted.display:"입력값을 확인해 주세요."}</strong></p>
  <div style={{overflowX:"auto"}}>
   <table>
    <thead><tr><th scope="col">추출 방식</th><th scope="col">FEIMA 실제 눈금</th><th scope="col">BrewMap 표준 D</th><th scope="col">Encore 대응 눈금(편의 기준)</th></tr></thead>
    <tbody>{grinderDialReferenceRows.map((row)=><tr key={row.method+"-"+row.feima}><th scope="row">{row.method}</th><td>{row.feima}</td><td>{row.standardD}</td><td>{row.encoreReference}</td></tr>)}</tbody>
   </table>
  </div>
  <p>FEIMA 600N은 사용자가 제공한 추출 방식별 기준값 사이를 선형 보간하고, 0.5 눈금 단위로 표시합니다. D 결과가 D13.5처럼 소수이면 0.5를 올려 D14로 표시합니다. FEIMA 기준 범위 밖은 외삽하지 않습니다.</p>
  <p>Baratza Encore는 편의상 실제 다이얼 1~40을 BrewMap D1~D40에 같은 숫자로 대응시킵니다. 따라서 화면의 D 값은 Encore 제조사 눈금 자체를 뜻하지 않으며, BrewMap 표준 입자도 값입니다.</p>
 </details>;
}

function RecipeScalingPreview({values}:{values:RecipeInput}) {
 const [targetDoseG,setTargetDoseG]=useState("30");
 const [result,setResult]=useState<ReturnType<typeof previewRecipeScaling>|null>(null);
 const [previewError,setPreviewError]=useState("");
 const fingerprint=JSON.stringify(values);
 useEffect(()=>{setResult(null);setPreviewError("");},[fingerprint]);
 function runPreview(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  try{
   const next=previewRecipeScaling({values,targetDoseG});
   setResult(next);
   setPreviewError("");
  }catch(reason){
   setResult(null);
   setPreviewError(reason instanceof Error?reason.message:"스케일 미리보기를 계산하지 못했습니다.");
  }
 }
 const bypassValue=result&&Object.hasOwn(result.recipe,"bypass_water_g")
  ?(result.recipe.bypass_water_g===null?"미설정(null)":String(result.recipe.bypass_water_g)+" g")
  :"입력 없음";
 return <section className="data-panel scaling-preview">
  <div className="panel-heading"><div><p className="eyebrow">BREWIQ / RECIPE SCALING</p><h3>원두량 변경 미리보기</h3></div><span className="count-pill">저장 안 함</span></div>
  <p className="form-guidance">원두량과 명시된 물의 질량만 비례 계산합니다. 추출 시간·온도·분쇄도·붓기 단계는 자동 변경하거나 추천하지 않습니다.</p>
  <form className="entry-form" onSubmit={runPreview}>
   <div className="form-grid two">
    <label>목표량 (g)<input inputMode="decimal" value={targetDoseG} onChange={(event)=>setTargetDoseG(event.target.value)} /></label>
    <div className="form-actions"><button type="submit" className="secondary-action">스케일 미리보기</button></div>
   </div>
  </form>
  {previewError&&<p className="form-error" role="alert">{previewError}</p>}
  {result&&<div className="recipe-metrics" aria-live="polite">
   <div><small>변경 원두량</small><strong>{result.recipe.dose_g} g</strong></div>
   <div><small>접촉수량</small><strong>{result.recipe.contact_water_g} g</strong></div>
   <div><small>바이패스 물</small><strong>{bypassValue}</strong></div>
  </div>}
  {result&&<p className="form-guidance">배율 {result.transformation.factor.toPrecision(5)} · {result.candidateStatus==="REVIEW_REQUIRED"?"붓기 단계 검토 필요":"비례 계산 완료 · 사용자 검토 필요"} · 이 결과는 RecipeVersion으로 저장되지 않습니다.</p>}
 </section>;
}


export default function RecipesPage({repository,pendingStore,repositoryLoading,repositoryError,onAnalyze,user}:Props) {
 const [recipes,setRecipes]=useState<RecipeView[]>([]);
 const [selectedId,setSelectedId]=useState("");
 const [mode,setMode]=useState<"saved"|"manual"|"catalog"|"beanMatrix"|"recommend">("saved");
 const [editing,setEditing]=useState(false);
 const [form,setForm]=useState<RecipeInput>(emptyInput);
 const [error,setError]=useState("");
 const [manual,setManual]=useState<ManualRecipeInput>(emptyManualInput);
 const [manualError,setManualError]=useState("");
 const [manualValidated,setManualValidated]=useState(false);
 const [loading,setLoading]=useState(false);
 const [saving,setSaving]=useState(false);
 const [loadedRepository,setLoadedRepository]=useState<Slice1ScreenRepository|null>(null);
 const [pendingOperation,setPendingOperation]=useState(false);
 const [pendingStoreReady,setPendingStoreReady]=useState(false);
 const [pendingStoreError,setPendingStoreError]=useState("");
 const [pendingRecords,setPendingRecords]=useState<RecipePendingRecord[]>([]);
 const [discardConfirmId,setDiscardConfirmId]=useState("");
 const saveLock=useRef(false);
 const operationIntent=useRef<{fingerprint:string;operationId:string;parentId:string;input:RecipeInput;publishedAt:string;requestFingerprint:string}|null>(null);
 const [loadError,setLoadError]=useState("");
 const recipesReady=Boolean(repository&&loadedRepository===repository&&!loading);
 const selected=recipes.find((recipe)=>recipe.id===selectedId);
 const selectedVersions=selected?.versions??[];
 const latest=selectedVersions[selectedVersions.length-1];
 const totalVersions=useMemo(()=>recipes.reduce((sum,recipe)=>sum+(recipe.versions?.length??0),0),[recipes]);

 useEffect(()=>{
  let active=true;
  if(!repository){setRecipes([]);setSelectedId("");setLoadedRepository(null);setLoading(false);return;}
  setLoadedRepository(null);setLoading(true);setLoadError("");
  repository.listRecipes().then((rows)=>{
   if(!active)return;
   setRecipes(rows);setSelectedId((previous)=>rows.some((item)=>item.id===previous)?previous:"");
   setLoadedRepository(repository);setLoading(false);
  }).catch((reason:unknown)=>{
   if(!active)return;
   setLoadError(reason instanceof Error?reason.message:"레시피 목록을 불러오지 못했습니다.");setLoading(false);
  });
  return ()=>{active=false;};
 },[repository]);

 useEffect(()=>{
  let active=true;
  setPendingStoreReady(false);setPendingStoreError("");
  if(!repository||!pendingStore){setPendingRecords([]);return;}
  pendingStore.listRecoverable().then((rows)=>{
   if(!active)return;
   setPendingRecords(rows.filter((row)=>row.request.kind==="recipe.create"||row.request.kind==="recipe.version.append") as RecipePendingRecord[]);
   setPendingStoreReady(true);
  }).catch((reason:unknown)=>{
   if(!active)return;
   setPendingStoreError(reason instanceof Error?reason.message:"이전 레시피 요청을 복구하지 못했습니다. 안전을 위해 신규 저장을 차단했습니다.");
   setPendingStoreReady(false);
  });
  return ()=>{active=false;};
 },[repository,pendingStore]);

 async function discardPreparedPending(record:RecipePendingRecord){
  if(!pendingStore||record.state!=="PREPARED")return;
  try{
   await pendingStore.discardPrepared(record.operationId,record.requestFingerprint);
   setPendingRecords((rows)=>rows.filter((row)=>row.operationId!==record.operationId));
   if(operationIntent.current?.operationId===record.operationId){operationIntent.current=null;setPendingOperation(false);}
   setDiscardConfirmId("");setPendingStoreError("");
  }catch(reason){
   setPendingStoreError(reason instanceof Error?reason.message:"준비 단계 레시피 요청 폐기에 실패했습니다.");
  }
 }

 function restorePendingRecipe(record:RecipePendingRecord){
  const request=record.request;
  const parentId=request.kind==="recipe.version.append"?request.parentId:"";
  const input={...request.input};
  operationIntent.current={
   fingerprint:JSON.stringify({parentId:parentId||null,form:input}),
   operationId:record.operationId,
   parentId,
   input,
   publishedAt:request.publishedAt,
   requestFingerprint:record.requestFingerprint
  };
  setSelectedId(parentId);setForm(input);setMode("saved");setEditing(true);setPendingOperation(true);
  setError("이전에 중단된 레시피 저장 요청을 복원했습니다. 저장을 누르면 같은 요청 ID와 원래 내용으로 결과를 확인합니다.");
 }

 function beginNew(){if(pendingRecords.length>0)return;operationIntent.current=null;setEditing(true);setSelectedId("");setForm(emptyInput);setError("");}
 function beginVersion(recipe:RecipeView){
  if(pendingOperation||pendingRecords.length>0)return;
  const current=recipe.versions?.[recipe.versions.length-1];
  if(!current){setSelectedId(recipe.id);setEditing(false);setError("이 레시피에는 RecipeVersion이 없습니다. 데이터 정합성을 확인해야 합니다.");return;}
  operationIntent.current=null;
  const editableInput:RecipeInput={
   name:recipe.name,
   brewMethod:current.brewMethod,
   doseG:current.doseG,
   contactWaterG:current.contactWaterG,
   bypassWaterG:current.bypassWaterG,
   waterTempC:current.waterTempC,
   brewTimeSeconds:current.brewTimeSeconds,
   grinderSetting:current.grinderSetting,
   grinderScale:current.grinderScale,
   equipmentNote:current.equipmentNote
  };
  setSelectedId(recipe.id);setForm(editableInput);setEditing(true);setError("");
 }
 async function saveVersion(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(saveLock.current)return;
  if(!recipesReady||repositoryLoading){setError("레시피 최초 조회가 끝난 뒤 저장할 수 있습니다.");return;}
  if(!pendingStore||!pendingStoreReady){setError("복구 저장소가 준비되지 않았습니다. 신규 저장을 차단했습니다.");return;}
  if(pendingRecords.length>0&&!operationIntent.current){setError("먼저 미확정 레시피 저장 요청 중 하나를 복원해 처리해 주세요.");return;}
  const validation=validateRecipeInput(form);
  if(validation){setError(validation);return;}
  if(!repository){setError("인증 및 소유자 확인이 완료되어야 저장할 수 있습니다.");return;}
  const fingerprint=JSON.stringify({parentId:selectedId||null,form});
  if(operationIntent.current&&operationIntent.current.fingerprint!==fingerprint){
   setError("이전 레시피 저장 요청의 결과가 아직 확인되지 않았습니다. 원래 입력을 복원한 뒤 동일 요청을 재시도해 주세요.");
   return;
  }
  saveLock.current=true;setSaving(true);setError("");
  try{
   if(!operationIntent.current){
    const operationId=crypto.randomUUID();
    const publishedAt=new Date().toISOString();
    const parentId=selectedId;
    const request=parentId
      ?{kind:"recipe.version.append" as const,parentId,input:{...form},publishedAt}
      :{kind:"recipe.create" as const,input:{...form},publishedAt};
    const prepared=await pendingStore.prepare(operationId,request);
    const preparedRequest=prepared.record.request;
    let preparedParentId:string;
    let preparedInput:RecipeInput;
    let preparedPublishedAt:string;
    if(preparedRequest.kind==="recipe.create"){
     preparedParentId="";
     preparedInput=preparedRequest.input;
     preparedPublishedAt=preparedRequest.publishedAt;
    }else if(preparedRequest.kind==="recipe.version.append"){
     preparedParentId=preparedRequest.parentId;
     preparedInput=preparedRequest.input;
     preparedPublishedAt=preparedRequest.publishedAt;
    }else{
     throw new Error("SLICE1_PENDING_RECIPE_REQUEST_KIND_INVALID");
    }
    operationIntent.current={
     fingerprint:JSON.stringify({parentId:preparedParentId||null,form:preparedInput}),
     operationId,
     parentId:preparedParentId,
     input:{...preparedInput},
     publishedAt:preparedPublishedAt,
     requestFingerprint:prepared.record.requestFingerprint
    };
   }
   const intent=operationIntent.current;
   if(!intent)throw new Error("SLICE1_PENDING_INTENT_MISSING");
   setPendingOperation(true);
   await pendingStore.markSubmitted(intent.operationId,intent.requestFingerprint);
   if(intent.parentId){
    const version:RecipeVersionView=await repository.appendRecipeVersion(intent.parentId,intent.input,intent.operationId,intent.publishedAt);
    setRecipes((current)=>current.map((recipe)=>recipe.id===intent.parentId
      ?{...recipe,versions:recipe.versions.some(v=>v.id===version.id)?recipe.versions:[...recipe.versions,version]}
      :recipe));
   }else{
    const recipe=await repository.createRecipe(intent.input,intent.operationId,intent.publishedAt);
    setRecipes((current)=>current.some(r=>r.id===recipe.id)?current:[...current,recipe]);setSelectedId(recipe.id);
   }
   await pendingStore.remove(intent.operationId,intent.requestFingerprint);
   setPendingRecords((current)=>current.filter((row)=>row.operationId!==intent.operationId));
   operationIntent.current=null;setPendingOperation(false);
   setEditing(false);setError("");
  }catch(reason){
   setPendingOperation(Boolean(operationIntent.current));
   setError(reason instanceof Error?reason.message:"레시피 저장 결과를 확인하지 못했습니다. 동일 요청을 다시 시도해 주세요.");
  }finally{saveLock.current=false;setSaving(false);}
 }
 function update<K extends keyof RecipeInput>(key:K,value:RecipeInput[K]){
  setForm((current)=>({...current,[key]:value}));
 }
 function updateManual<K extends keyof ManualRecipeInput>(key:K,value:ManualRecipeInput[K]){
  setManual((current)=>({...current,[key]:value}));setManualError("");setManualValidated(false);
 }
 function sendAnalysis(values:ManualRecipeInput|RecipeInput,source:AnalysisSource){
  try{const draft=buildAnalysisDraft(values,source);onAnalyze?.(draft);}
  catch(reason){const message=reason instanceof Error?reason.message:"분석 입력을 확인해 주세요.";if(source.kind==="manual"){setManualError(message);setManualValidated(false);}else setLoadError(message);}
 }
 function validateManual(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const validation=validateManualRecipeInput(manual);
  setManualError(validation??"입력값이 유효합니다. 이 결과는 미리보기이며 저장되지는 않습니다.");
  setManualValidated(validation===null);
 }
 const recipeFields=(values:RecipeInput,change:<K extends keyof RecipeInput>(key:K,value:RecipeInput[K])=>void,includeName:boolean)=>(
  <>
   {includeName&&<label>레시피 이름 · 필수<input value={values.name} onChange={(event)=>change("name",event.target.value)} placeholder="예: 매일 마시는 V60" disabled={Boolean(selectedId)}/></label>}
   <div className="form-grid two">
    <label>추출 방식 · 직접 입력<input value={values.brewMethod} onChange={(event)=>change("brewMethod",event.target.value)} placeholder="예: Pour-over / V60"/></label>
    <label>원두량 (g) · 필수<input inputMode="decimal" value={values.doseG} onChange={(event)=>change("doseG",event.target.value)}/></label>
   </div>
   <div className="form-grid three">
    <label>접촉수량 (g) · 필수<input inputMode="decimal" value={values.contactWaterG} onChange={(event)=>change("contactWaterG",event.target.value)}/></label>
    <label>바이패스 물 (g)<input inputMode="decimal" value={values.bypassWaterG} onChange={(event)=>change("bypassWaterG",event.target.value)} placeholder="선택"/></label>
    <label>물 온도 (°C)<input inputMode="decimal" value={values.waterTempC} onChange={(event)=>change("waterTempC",event.target.value)} placeholder="선택"/></label>
   </div>
   <div className="form-grid three">
    <label>추출 시간 (초)<input inputMode="numeric" value={values.brewTimeSeconds} onChange={(event)=>change("brewTimeSeconds",event.target.value)} placeholder="선택"/></label>
    <label>그라인더 설정<input value={values.grinderSetting} onChange={(event)=>change("grinderSetting",event.target.value)} placeholder="예: 실제 눈금 또는 BrewMap D 값"/></label>
    <label>그라인더 눈금 체계<input value={values.grinderScale} onChange={(event)=>change("grinderScale",event.target.value)} placeholder="예: 장비 모델 및 실제 눈금 체계"/></label>
   </div>
   <GrinderDialReference />
   <label>장비 및 기타 메모<textarea rows={2} value={values.equipmentNote} onChange={(event)=>change("equipmentNote",event.target.value)} placeholder="드리퍼, 필터, 주전자 등"/></label>
  </>
 );

 return <div className="recipes-workspace">
  <div className="preview-notice">
   <strong>{repository?(productionLibraryScreenEnabled()?"운영 Firestore 연결 · 본인 레시피":"Demo Emulator · Firestore 저장 연결"):"저장 차단 · 승인된 저장소 연결 대기"}</strong>
   <span>{repository?(productionLibraryScreenEnabled()?"현재 양식으로 저장한 레시피와 불변 버전 이력을 조회합니다. 다른 이전 레시피는 위 서버 조회 영역에서 확인합니다.":"레시피와 불변 버전이 Demo Firestore에 저장됩니다. 다시 접속하면 버전 이력을 다시 불러옵니다."):"일반 배포 환경의 Production 저장 어댑터는 아직 연결·승인되지 않았습니다. Manual Recipe 검증만 미리보기로 사용할 수 있으며 저장은 차단됩니다."}</span>
  </div>
  {(repositoryLoading||loading)&&<p className="form-guidance" role="status">레시피 데이터를 불러오는 중입니다.</p>}
  {(repositoryError||loadError)&&<p className="form-error" role="alert">{repositoryError||loadError}</p>}
  {pendingStoreError&&<p className="form-error" role="alert">{pendingStoreError}</p>}
  {!pendingStoreReady&&repository&&<p className="form-guidance" role="status">이전 저장 요청 복구 상태를 확인하는 중입니다.</p>}
  {pendingRecords.length>0&&<div className="form-guidance" role="status">
   <strong>미확정 레시피 저장 요청 {pendingRecords.length}건</strong>
   <p>이전 요청의 서버 저장 여부가 확인되지 않았습니다. 요청을 복원해 같은 ID·같은 입력으로 결과를 확인하세요.</p>
   {pendingRecords.map((row)=>{
    const label=row.request.kind==="recipe.create"?"새 레시피":"레시피 버전";
    const name=row.request.input.name;
    return <div className="pending-operation-row" key={row.operationId}>
     <button type="button" className="secondary-action" disabled={saving} onClick={()=>restorePendingRecipe(row)}>요청 복원: {name} · {label} · {new Date(row.createdAtMs).toLocaleString("ko-KR")}</button>
     {row.state==="PREPARED"?(discardConfirmId===row.operationId?<><span>서버 전송 전 요청임을 확인했습니다. 이 레시피 요청을 폐기할까요?</span><button type="button" className="secondary-action" disabled={saving} onClick={()=>void discardPreparedPending(row)}>확인 후 폐기</button><button type="button" className="secondary-action" disabled={saving} onClick={()=>setDiscardConfirmId("")}>취소</button></>:<button type="button" className="secondary-action" disabled={saving} onClick={()=>setDiscardConfirmId(row.operationId)}>요청 폐기</button>):<span>서버 전송 단계 · 폐기 불가</span>}
    </div>;
   })}
  </div>}
  <div className="recipe-tabs" aria-label="레시피 유형 선택">
   <button type="button" disabled={pendingOperation} className={mode==="recommend"?"active":""} aria-pressed={mode==="recommend"} onClick={()=>{operationIntent.current=null;setMode("recommend");setEditing(false);}}>유사 레시피 추천 (검토)</button>
   <button type="button" disabled={pendingOperation} className={mode==="saved"?"active":""} aria-pressed={mode==="saved"} onClick={()=>{operationIntent.current=null;setMode("saved");setEditing(false);}}>내 저장 레시피</button>
   <button type="button" disabled={pendingOperation} className={mode==="catalog"?"active":""} aria-pressed={mode==="catalog"} onClick={()=>{operationIntent.current=null;setMode("catalog");setEditing(false);}}>공식·바리스타 원본</button>
   <button type="button" disabled={pendingOperation} className={mode==="beanMatrix"?"active":""} aria-pressed={mode==="beanMatrix"} onClick={()=>{operationIntent.current=null;setMode("beanMatrix");setEditing(false);}}>원두×드리퍼 조합</button>
   <button type="button" disabled={pendingOperation} className={mode==="manual"?"active":""} aria-pressed={mode==="manual"} onClick={()=>{operationIntent.current=null;setMode("manual");setEditing(false);}}>일회성 Manual Recipe</button>
  </div>
  {mode==="saved"?<div className="recipe-layout">
   <section className="data-panel">
    <div className="panel-heading"><div><p className="eyebrow">SAVED RECIPES</p><h2>나의 레시피</h2></div><span className="count-pill">{recipes.length}개 · {totalVersions} 버전</span></div>
    <button type="button" className="primary-action full-action" onClick={beginNew} disabled={!repository||!pendingStore||!pendingStoreReady||repositoryLoading||!recipesReady||pendingOperation||pendingRecords.length>0}>＋ 새 레시피 등록</button>
    {recipes.length===0?<p className="empty-state large">저장된 레시피가 없습니다. 인증 후 새 레시피를 등록할 수 있습니다.</p>:
     <div className="record-list">{recipes.map((recipe)=>{
      const current=recipe.versions?.[recipe.versions.length-1];
      return <button type="button" key={recipe.id} disabled={pendingOperation} className={"recipe-row "+(selectedId===recipe.id?"selected":"")} aria-pressed={selectedId===recipe.id} onClick={()=>{if(pendingOperation)return;operationIntent.current=null;setSelectedId(recipe.id);setEditing(false);}}>
       <span><strong>{recipe.name}</strong><small>{current?current.brewMethod+" · "+current.doseG+"g / "+current.contactWaterG+"g":"버전 정보 없음 · 데이터 확인 필요"}</small></span><span className="recipe-version">{current?"v"+current.versionNo:"확인"}</span>
      </button>;
     })}</div>}
    {selected&&!latest&&<p className="form-error" role="alert">선택한 레시피에 RecipeVersion이 없습니다. 데이터 정합성을 확인해야 하며, 새 버전 발행은 차단됩니다.</p>}
    {selected&&latest&&<div className="recipe-detail">
     <div className="detail-heading"><div><p className="eyebrow">CURRENT PUBLISHED VERSION</p><h3>{selected.name}</h3></div><span className="count-pill">v{latest.versionNo}</span></div>
     <div className="recipe-metrics"><div><small>원두량</small><strong>{numberLabel(latest.doseG,"g")}</strong></div><div><small>접촉수량</small><strong>{numberLabel(latest.contactWaterG,"g")}</strong></div><div><small>추출 시간</small><strong>{numberLabel(latest.brewTimeSeconds,"초")}</strong></div></div>
     <p className="detail-note">{latest.brewMethod} · 물 {numberLabel(latest.waterTempC,"°C")} · 그라인더 {latest.grinderSetting||"—"} {latest.grinderScale}</p>
     <button type="button" className="secondary-action" disabled={pendingOperation||!latest} onClick={()=>beginVersion(selected)}>새 버전 만들기</button>
     {onAnalyze&&<button type="button" className="secondary-action" disabled={!recipesReady||repositoryLoading||pendingOperation} onClick={()=>sendAnalysis(latest,{kind:"saved_recipe",recipeId:selected.id,recipeVersionId:latest.id,versionNo:latest.versionNo,name:selected.name})}>현재 버전으로 BrewIQ 분석</button>}
     <div className="version-history" aria-label="RecipeVersion 발행 이력"><strong>버전 이력 <span className="history-count">{selectedVersions.length}개</span></strong>
      {[...selectedVersions].reverse().map((version,index)=><div className="version-history-row" key={version.id}><span>v{version.versionNo}</span><small><time dateTime={version.publishedAt}>{new Date(version.publishedAt).toLocaleString("ko-KR")}</time><span className="version-spec">{version.doseG}g 원두 · 물 {version.contactWaterG}g · {version.brewMethod}</span></small><em>{index===0?"현재 버전":"이전 버전 · 수정 불가"}</em></div>)}
     </div>
    </div>}
   </section>
   {editing&&<section className="data-panel">
    <div className="panel-heading"><div><p className="eyebrow">{selectedId?"PUBLISH NEW VERSION":"CREATE RECIPE"}</p><h2>{selectedId?"새 버전 발행":"새 레시피 등록"}</h2></div></div>
    <p className="form-guidance">{selectedId?"현재 버전은 보존됩니다. 새 불변 버전을 추가합니다.":"저장 시 Recipe와 첫 번째 RecipeVersion이 하나의 Firestore transaction으로 생성됩니다."}</p>
    <form className="entry-form" onSubmit={saveVersion}>
     {recipeFields(form,update,true)}
     <RecipeScalingPreview values={form} />
     {pendingOperation&&<p className="form-guidance" role="status">이전 저장 요청의 결과를 확인 중입니다. 원래 입력·요청 ID·발행 시각을 그대로 사용합니다.</p>}{error&&<p className="form-error" role="alert">{error}</p>}
     <div className="form-actions">
     {pendingOperation&&operationIntent.current&&operationIntent.current.fingerprint!==JSON.stringify({parentId:selectedId||null,form})&&<button type="button" className="secondary-action" onClick={()=>{const intent=operationIntent.current!;setSelectedId(intent.parentId);setForm({...intent.input});setEditing(true);setMode("saved");setError("");}}>이전 레시피 요청 입력 복원</button>}
     <button type="button" className="secondary-action" disabled={pendingOperation} onClick={()=>{operationIntent.current=null;setEditing(false);}}>취소</button><button className="primary-action" disabled={!repository||!pendingStore||!pendingStoreReady||saving||repositoryLoading||!recipesReady||pendingRecords.length>0&&!pendingOperation}>{saving?"저장 중…":selectedId?"새 RecipeVersion 발행":"레시피 저장 및 v1 발행"}</button></div>
    </form>
   </section>}
  </div>:mode==="manual"?<section className="data-panel manual-panel">
   <div className="panel-heading"><div><p className="eyebrow">ONE-OFF BREW</p><h2>일회성 Manual Recipe</h2></div><span className="count-pill">저장 레시피와 독립</span></div>
   <p className="form-guidance">이번 추출에 사용할 조건을 입력하고 BrewIQ에서 예측을 검토하세요. 실제 추출 세션과 Snapshot은 지원 조건을 충족하고 서버에서 확정된 경우에 생성됩니다.</p>
   <form className="entry-form" onSubmit={validateManual}>
    {recipeFields({...manual,name:""},(key,value)=>{if(key!=="name")updateManual(key as keyof ManualRecipeInput,value);},false)}
    <RecipeScalingPreview values={{...manual,name:""}} />
    {manualError&&<p className={manualValidated?"action-notice":"form-error"} role="status">{manualError}</p>}
    <div className="manual-summary"><strong>이번 추출 입력 요약</strong><span>{manual.brewMethod||"추출 방식 미입력"} · 원두 {manual.doseG||"—"}g · 접촉수량 {manual.contactWaterG||"—"}g</span><small>Recipe / RecipeVersion은 생성되지 않습니다.</small></div>
    <div className="form-actions"><button type="submit" className="primary-action">입력값 검증</button>{onAnalyze&&<button type="button" className="secondary-action" disabled={!manualValidated} onClick={()=>sendAnalysis(manual,{kind:"manual"})}>검증된 입력으로 BrewIQ 분석</button>}</div>
   </form>
  </section>:mode==="catalog"?<OriginalRecipeCatalog/>:mode==="recommend"?<RecipeRecommendationReview user={user} savedRecipes={recipesReady?recipes:[]} savedAvailable={recipesReady} onAnalyze={onAnalyze}/>:<BeanDripperRecipeCatalog/>}
 </div>;
}
