import {useEffect,useRef,useState,type FormEvent,type RefObject} from "react";
import type {Slice1ScreenRepository,ProductLibraryView,ProductRegistrationInput,SelectedPurchaseInput,RegisteredProduct,CoffeeLotView,ProductProfileDetails,PurchaseRoastInput} from "../slice1/slice1Types";
import type {Slice1PendingOperationRequest,Slice1PendingOperationRecord,Slice1PendingOperationStore} from "../slice1/slice1-pending-operation-store";
import {purchaseMetrics} from "./purchaseMetrics";
import {getLocalDateInputValue,validatePurchase} from "./beanValidation";
type Request=Extract<Slice1PendingOperationRequest,{kind:"product.create"|"product.profile.append"|"lot.create"|"purchase.selected.create"}>;
type Pending=Slice1PendingOperationRecord&{request:Request};
export const isProductFlowPending=(r:Slice1PendingOperationRecord):r is Pending=>r.request.kind==="product.create"||r.request.kind==="product.profile.append"||r.request.kind==="lot.create"||r.request.kind==="purchase.selected.create";
const detailLabels=[["productNameEn","영문 상품명"],["qualityGrade","판매자 품질 등급"],["sellerRoastGroup","판매처 배전 분류"],["originGradeCriteria","원산지 등급 기준"],["sellerOrigin","판매처 산지 표기"],["sellerAltitude","판매처 재배 고도"],["sellerVariety","판매처 품종"],["sellerProcess","판매처 가공방식"],["growingSeason","수확 시기 표기"],["roastPoint","로스팅 포인트"],["roastStrategy","로스팅 전략"],["cuppingScore","커핑 점수 (원문 척도)"],["flavorTags","향미 태그 원문"],["tagline","상품 소개"],["description","산지·가공 상세 설명"],["acidity","산미 (판매자 원문 척도)"],["sweetness","단맛 (판매자 원문 척도)"],["bitterness","쓴맛 (판매자 원문 척도)"],["body","바디 (판매자 원문 척도)"],["aroma","아로마 (판매자 원문 척도)"],["balance","밸런스 (판매자 원문 척도)"]] as const;
const blank=()=>({vendorId:"",vendorName:"",productName:"",sku:"",packageWeightG:"",roastLevel:"",originGrade:"",cuppingNotes:""});
const blankRoast=()=>({mode:"none",id:"",roasterName:"",roastLevel:"",batchCode:""});
const blankPurchase=()=>({date:getLocalDateInputValue(),count:"1",total:"",lotId:"",price:"",currency:"KRW",roastDate:"",bestBefore:"",memo:""});
export type RegisteredPurchaseMode="checking"|"ready"|"unavailable";
type Props={repository:Slice1ScreenRepository;pendingStore:Slice1PendingOperationStore|null;pendingReady:boolean;beanId:string;beanName:string;availableBeanIds?:readonly string[];onSelectBean?:(id:string)=>boolean;onFlowMode?:(mode:RegisteredPurchaseMode)=>void;lots:readonly CoffeeLotView[];detailsReady:boolean;busy:boolean;saveLock:RefObject<boolean>;onBusy:(v:boolean)=>void;pending:readonly Pending[];onPending:(rows:Pending[])=>void;oldPending:boolean;onPurchaseSaved:()=>void; managementOnly?:boolean; runManagement?:(work:()=>Promise<void>,recovery:boolean)=>Promise<void>; onMutationCommitted?:()=>void};
export default function RegisteredProductsPanel({repository,pendingStore,pendingReady,beanId,beanName,availableBeanIds,onSelectBean,onFlowMode,lots,detailsReady,busy,saveLock,onBusy,pending,onPending,oldPending,onPurchaseSaved,managementOnly=false,runManagement,onMutationCommitted}:Props){
 const [loadedLibrary,setLoadedLibrary]=useState<{repository:Slice1ScreenRepository;data:ProductLibraryView}|null>(null);
 const library=loadedLibrary?.repository===repository?loadedLibrary.data:null;
 const [loading,setLoading]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState(""),[refresh,setRefresh]=useState(0);
 const [profileDetails,setProfileDetails]=useState<ProductProfileDetails>({}),[sourceUrl,setSourceUrl]=useState(""),[sourceExcerpt,setSourceExcerpt]=useState("");
 const [showLot,setShowLot]=useState(false),[lotForm,setLotForm]=useState({code:"",harvestYear:"",harvestPeriod:"",producerLotRef:"",processingLotRef:"",process:""});
 const [roastForm,setRoastForm]=useState(blankRoast);
 const [updatedDetails,setUpdatedDetails]=useState<ProductProfileDetails>({});
 const [editingProfile,setEditingProfile]=useState(false),[updatedNotes,setUpdatedNotes]=useState("");
 const [directTotal,setDirectTotal]=useState(false),[confirmLot,setConfirmLot]=useState(false);
 const [query,setQuery]=useState(""),[showForm,setShowForm]=useState(false),[form,setForm]=useState(blank),[selected,setSelected]=useState<RegisteredProduct|null>(null),[purchase,setPurchase]=useState(blankPurchase);
 const context=useRef({repository,pendingStore});context.current={repository,pendingStore};
 const epoch=useRef(0);
 const queuedProduct=useRef<{repository:Slice1ScreenRepository;product:RegisteredProduct}|null>(null);
 useEffect(()=>{
  let alive=true;setLoadedLibrary(null);setSelected(null);setLoading(true);setError("");setForm(blank());setPurchase(blankPurchase());setRoastForm(blankRoast());setProfileDetails({});setSourceUrl("");setSourceExcerpt("");
  if(!repository.listProductLibrary){setLoading(false);return;}
  repository.listProductLibrary().then(v=>{if(alive){setLoadedLibrary({repository,data:v});setLoading(false);}}).catch(()=>{if(alive){setLoading(false);setError("새 상품 등록 서버가 준비되지 않았거나 목록 조회에 실패했습니다. 기존 등록 기능은 유지됩니다.");}});
  return ()=>{alive=false;};
 },[repository,refresh]);
 useEffect(()=>{const queued=queuedProduct.current;queuedProduct.current=null;setSelected(queued?.repository===repository&&queued.product.beanId===beanId?queued.product:null);setEditingProfile(false);setUpdatedNotes("");setUpdatedDetails({});setPurchase(blankPurchase());setRoastForm(blankRoast());setForm(blank());setQuery("");setShowForm(false);setShowLot(false);setLotForm({code:"",harvestYear:"",harvestPeriod:"",producerLotRef:"",processingLotRef:"",process:""});setDirectTotal(false);setConfirmLot(false);setProfileDetails({});setSourceUrl("");setSourceExcerpt("");},[beanId]);
 useEffect(()=>{epoch.current++;return ()=>{epoch.current++;};},[repository,pendingStore]);
 const flowMode:RegisteredPurchaseMode=library?library.productWriteEnabled&&library.selectedPurchaseWriteEnabled&&!!repository.createProduct&&!!repository.createSelectedPurchase?"ready":"unavailable":loading?"checking":"unavailable";
 useEffect(()=>{onFlowMode?.(flowMode);},[flowMode,onFlowMode]);
 const q=query.normalize("NFKC").trim().toLowerCase();
 const matches=library?.products.filter(p=>p.beanId!==null&&(p.beanId===beanId||!!q&&!!onSelectBean&&availableBeanIds?.includes(p.beanId))&&[p.name,p.vendorName,p.originGrade,p.roastLevel,p.sku??""].join(" ").normalize("NFKC").toLowerCase().includes(q)).slice(0,50)??[];
 const current=selected?library?.products.find(p=>p.id===selected.id&&p.beanId===beanId)??null:null;
 const canCreate=!!library?.productWriteEnabled&&!!repository.createProduct&&pendingReady&&!!pendingStore&&!busy&&!oldPending&&!pending.length&&!!beanId;
 const canCreateLot=!!library?.lotWriteEnabled&&!!repository.createLot&&pendingReady&&!!pendingStore&&!busy&&!oldPending&&!pending.length&&!!beanId&&detailsReady;
 const canEditProfile=!!library?.profileWriteEnabled&&!!repository.appendProductProfile&&pendingReady&&!!pendingStore&&!busy&&!oldPending&&!pending.length&&!!current?.profileVersionId&&current.accessScope==="private";
 const roastChoices=library?.roasts?.filter(r=>r.beanId===beanId&&r.productId===current?.id&&r.lotId===(current?.lotId??(purchase.lotId||null)))??[];
 const canBuy=!managementOnly&&!!library?.selectedPurchaseWriteEnabled&&pendingReady&&!!pendingStore&&!busy&&!oldPending&&!pending.length&&!!current&&detailsReady&&(!current.lotId||confirmLot);
 const total=current?.packageWeightG!=null&&!directTotal?Number(purchase.count)*current.packageWeightG:Number(purchase.total);
 const derived=purchaseMetrics({date:purchase.date,quantity:total,unit:"g",amount:purchase.price,roastDate:purchase.roastDate,bestBefore:purchase.bestBefore});
 const pricePer100=derived.pricePer100;
 const patch=(k:keyof ReturnType<typeof blank>,v:string)=>setForm(f=>({...f,[k]:v}));
 const patchPurchase=(k:keyof ReturnType<typeof blankPurchase>,v:string)=>setPurchase(f=>({...f,[k]:v}));
 async function send(req:Request,existing?:Pending){
  if(managementOnly&&req.kind==="purchase.selected.create")return;
  try{if(runManagement)await runManagement(()=>sendWithin(req,existing),!!existing);else await sendWithin(req,existing);}
  catch{setError("구매 또는 상품 미확정 요청을 먼저 확인해 주세요.");}
 }
 async function sendWithin(req:Request,existing?:Pending){
  if(!pendingStore||!pendingReady||saveLock.current)return;
  const supported=req.kind==="product.create"?library?.productWriteEnabled:req.kind==="product.profile.append"?library?.profileWriteEnabled:req.kind==="lot.create"?library?.lotWriteEnabled:library?.selectedPurchaseWriteEnabled;
  if(req.kind==="purchase.selected.create"&&req.input.roast&&!library?.roastWriteEnabled)return;
  if(!supported||req.kind==="product.create"&&!repository.createProduct||req.kind==="purchase.selected.create"&&!repository.createSelectedPurchase||req.kind==="product.profile.append"&&!repository.appendProductProfile||req.kind==="lot.create"&&!repository.createLot)return;
  if(!existing&&(oldPending||pending.length))return;
  const at=epoch.current,still=()=>epoch.current===at&&context.current.repository===repository&&context.current.pendingStore===pendingStore;
  saveLock.current=true;onBusy(true);setError("");setNotice("");
  let record=existing;
  try{
   if(!record){
    const unresolved=await pendingStore.listRecoverable();
    if(!still())return;
    const related=unresolved.filter(isProductFlowPending);
    if(related.length||unresolved.some(r=>r.request.kind==="bean.create"||r.request.kind==="purchase.create")){
     onPending(related);setError("미확정 요청이 있습니다. 먼저 저장 결과를 확인하세요.");return;
    }
    const prepared=await pendingStore.prepare(crypto.randomUUID(),req);
    if(!isProductFlowPending(prepared.record))throw Error("저장 요청 형식 오류");
    record=prepared.record;
   }
   if(!still())return;
   onPending([...pending.filter(x=>x.operationId!==record!.operationId),record]);
   await pendingStore.markSubmitted(record.operationId,record.requestFingerprint);
   if(!still())return;
   let duplicate=false;
   if(record.request.kind==="product.create")duplicate=(await repository.createProduct!(record.request.input,record.operationId)).duplicateCandidate===true;
   else if(record.request.kind==="lot.create")duplicate=(await repository.createLot!(record.request.input,record.operationId)).duplicateCandidate;
   else if(record.request.kind==="product.profile.append")await repository.appendProductProfile!(record.request.input,record.operationId);
   else await repository.createSelectedPurchase!(record.request.input,record.operationId);
   await pendingStore.remove(record.operationId,record.requestFingerprint);
   if(!still())return;
   onPending(pending.filter(x=>x.operationId!==record!.operationId));onMutationCommitted?.();
   if(record.request.kind==="purchase.selected.create"){setPurchase(blankPurchase());setRoastForm(blankRoast());onPurchaseSaved();setNotice("구매 기록을 저장했습니다.");if(record.request.input.roast?.mode==="new")setRefresh(x=>x+1);}
   else if(record.request.kind==="lot.create"){setShowLot(false);setLotForm({code:"",harvestYear:"",harvestPeriod:"",producerLotRef:"",processingLotRef:"",process:""});onPurchaseSaved();setNotice(duplicate?"동일 LOT 후보가 있어 신규 저장하지 않았습니다. 기존 LOT를 확인하고 직접 선택하세요.":"LOT를 등록했습니다.");}
   else{setForm(blank());setShowForm(false);setEditingProfile(false);setUpdatedNotes("");setUpdatedDetails({});setRefresh(x=>x+1);if(duplicate)setNotice("동일 상품 후보가 있어 신규 저장하지 않았습니다. 기존 상품을 직접 선택하세요.");}
  }catch(e){
   if(still()){
    if(record?.request.kind==="product.profile.append"&&e instanceof Error&&(e as Error&{code?:string}).code==="PROFILE_SLOT_CONFLICT_NO_WRITE"){
     try{await pendingStore.remove(record.operationId,record.requestFingerprint);if(still()){onPending(pending.filter(x=>x.operationId!==record!.operationId));setEditingProfile(false);setRefresh(x=>x+1);setNotice("다른 기기에서 새 버전을 저장했습니다. 최신 프로필을 다시 선택하세요.");}return;}catch{/* retain recovery if the local removal fails */}
    }
    setError(e instanceof Error?e.message:"저장 결과를 확인하지 못했습니다. 같은 요청을 다시 확인해 주세요.");
    try{const rows=await pendingStore.listRecoverable();if(still())onPending(rows.filter(isProductFlowPending));}catch{if(still()&&record)onPending([...pending.filter(x=>x.operationId!==record!.operationId),record]);}
   }
  }finally{saveLock.current=false;onBusy(false);}
 }
 function register(e:FormEvent){
  e.preventDefault();if(!canCreate)return;
  const weight=form.packageWeightG.trim()===""?null:Number(form.packageWeightG);
  if(!form.vendorName.trim()||!form.productName.trim()||weight!==null&&(!Number.isFinite(weight)||weight<=0||weight>1000000)){setError("판매처·상품명 및 포장 중량을 확인하세요.");return;}
  const details=Object.fromEntries(Object.entries(profileDetails).map(([k,v])=>[k,v?.trim()??""]).filter(([,v])=>v)) as ProductProfileDetails;
  const url=sourceUrl.trim(),capturedText=sourceExcerpt.trim();
  if(!!url!==!!capturedText){setError("상품 URL과 확인한 원문 발췌를 함께 입력하세요.");return;}
  if(url){try{const u=new URL(url);if(!["https:","http:"].includes(u.protocol)||u.username||u.password)throw Error();}catch{setError("상품 URL을 확인하세요.");return;}}
  const input:ProductRegistrationInput={beanId,vendorId:form.vendorId||null,vendorName:form.vendorName.trim(),productName:form.productName.trim(),sku:form.sku.trim(),packageWeightG:weight,roastLevel:form.roastLevel.trim(),originGrade:form.originGrade.trim(),cuppingNotes:form.cuppingNotes.trim(),...(Object.keys(details).length?{details}:{}),...(url?{source:{url,capturedText}}:{})};
  if(new TextEncoder().encode(JSON.stringify({operationId:"x".repeat(36),input})).length>8192){setError("상세 정보가 너무 깁니다. 원문을 줄인 뒤 등록하세요.");return;}
  void send({kind:"product.create",input,createdAt:new Date().toISOString()});
 }
 function buy(e:FormEvent){
  e.preventDefault();if(!canBuy||!current)return;
  const count=current.packageWeightG!==null&&!directTotal?Number(purchase.count):null;
  if(count!==null&&(!Number.isSafeInteger(count)||count<=0)){setError("포장 개수를 양의 정수로 입력하세요.");return;}
  const validation=validatePurchase({date:purchase.date,quantity:String(total),amount:purchase.price,currency:purchase.currency,roastDate:purchase.roastDate,bestBefore:purchase.bestBefore});
  if(validation||!Number.isFinite(total)||total<=0||total>1000000){setError(validation||"총 구매 중량을 확인하세요.");return;}
  const lotId=current.lotId??(purchase.lotId||null);
  if(!current.lotId&&lotId&&!lots.some(l=>l.id===lotId&&l.beanId===beanId)){setError("현재 원두의 실제 LOT를 선택하세요.");return;}
  if((purchase.roastDate&&purchase.roastDate>purchase.date)||purchase.price.trim()&&!/^\d+(?:\.\d+)?$/.test(purchase.price.trim())){setError("구매 가격과 로스팅 날짜를 확인하세요.");return;}
  let roast:PurchaseRoastInput|undefined;
  if(roastForm.mode!=="none"){
   if(!library?.roastWriteEnabled||library.roastError||!purchase.roastDate){setError("실제 로스팅 날짜와 배치 등록 상태를 확인하세요.");return;}
   if(roastForm.mode==="existing"){const found=roastChoices.find(r=>r.id===roastForm.id);if(!found||found.roastDate!==purchase.roastDate){setError("선택한 배치의 LOT 및 로스팅 날짜를 확인하세요.");return;}roast={mode:"existing",id:found.id};}
   else{if(!roastForm.roasterName.trim()||!roastForm.roastLevel.trim()){setError("실제 로스터와 배전도를 입력하세요.");return;}roast={mode:"new",roasterName:roastForm.roasterName.trim(),roastLevel:roastForm.roastLevel.trim(),batchCode:roastForm.batchCode.trim()};}
  }
  const input:SelectedPurchaseInput={...(roast?{roast}:{}),vendorProductId:current.id,profileVersionId:current.profileVersionId,packageCount:count,purchase:{beanId,coffeeLotId:lotId,date:purchase.date,quantity:total,unit:"g",seller:current.vendorName,product:current.name,amount:purchase.price,currency:purchase.currency,roastDate:purchase.roastDate,bestBefore:purchase.bestBefore,memo:purchase.memo}};
  void send({kind:"purchase.selected.create",input,createdAt:new Date().toISOString()});
 }
 return <section className="registered-products">
  <div className="panel-heading"><div><p className="eyebrow">REGISTERED PRODUCTS</p><h2>사전등록 상품 · 재구매</h2></div></div>
  <p className="form-guidance">{beanName||"원두를 선택하세요."} · 상품 정보만 미리 등록하거나 기존 상품을 선택하여 구매합니다.</p>
  {loading&&<p role="status">상품 목록 조회 중</p>}{error&&<p className="form-error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {!loading&&!library&&<button type="button" className="secondary-action" disabled={busy} onClick={()=>setRefresh(v=>v+1)}>상품 목록 다시 조회</button>}
  {pending.length>0&&<div className="form-guidance" role="status"><strong>미확정 상품·구매 요청 {pending.length}건</strong>{pending.filter(row=>!managementOnly||row.request.kind!=="purchase.selected.create").map(r=><div key={r.operationId} className="pending-operation-row"><span>{r.request.kind==="product.create"?r.request.input.productName:r.request.kind==="product.profile.append"?"상품 프로필 수정":r.request.kind==="lot.create"?"LOT "+r.request.input.code:r.request.input.purchase.product}</span><button type="button" className="secondary-action" disabled={busy||!pendingReady||!(r.request.kind==="product.create"?library?.productWriteEnabled:r.request.kind==="product.profile.append"?library?.profileWriteEnabled:r.request.kind==="lot.create"?library?.lotWriteEnabled:library?.selectedPurchaseWriteEnabled)} onClick={()=>void send(r.request,r)}>같은 요청 다시 확인</button></div>)}</div>}
  {library&&<>{library.catalogError&&<p className="form-guidance">공용 상품 카탈로그 조회 실패 · 개인 상품은 이용할 수 있습니다.</p>}<p className="form-guidance">{library.productWriteEnabled&&library.selectedPurchaseWriteEnabled?"서버 저장 기능 확인됨":"일부 신규 저장 기능이 비활성 상태입니다. 승인된 서버 설정이 필요합니다."}</p>
  {beanId&&library.lotWriteEnabled&&<button type="button" className="secondary-action" disabled={!canCreateLot} onClick={()=>setShowLot(v=>!v)}>{showLot?"LOT 등록 접기":"실제 생산 LOT 등록"}</button>}
  {showLot&&<form className="entry-form" onSubmit={e=>{e.preventDefault();if(!canCreateLot)return;const input={beanId,...Object.fromEntries(Object.entries(lotForm).map(([k,v])=>[k,v.trim()]))} as {beanId:string}&typeof lotForm;if(!input.code&&!input.producerLotRef&&!input.processingLotRef){setError("실제 LOT 식별번호를 하나 이상 입력하세요.");return;}if(input.harvestYear&&(!/^\d{4}$/.test(input.harvestYear)||Number(input.harvestYear)<1900||Number(input.harvestYear)>2100)){setError("수확연도를 확인하세요.");return;}void send({kind:"lot.create",input,createdAt:new Date().toISOString()});}}>
   <p className="form-guidance">실제로 확인한 LOT 식별번호만 등록합니다. 미확인인 경우 구매에 연결하지 않습니다.</p>
   {([["code","생두 LOT 코드"],["producerLotRef","생산자 LOT 번호"],["processingLotRef","가공 LOT 번호"],["harvestYear","수확연도"],["harvestPeriod","수확 시기"],["process","가공방식"]] as const).map(([k,label])=><label key={k}>{label}<input maxLength={200} value={lotForm[k]} onChange={e=>setLotForm(v=>({...v,[k]:e.target.value}))}/></label>)}
   <button className="primary-action" disabled={!canCreateLot}>LOT 정보 저장</button>
  </form>}
  <label>등록 상품 검색<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="상품명·판매처·등급·SKU"/></label>
  {onSelectBean&&<small>상품명을 입력하면 다른 등록 원두의 상품도 찾습니다. 선택할 때만 해당 원두와 상품을 연결합니다.</small>}
  <div className="record-list">{matches.map(p=><button className={"bean-row "+(current?.id===p.id?"selected":"")} type="button" key={p.id} disabled={busy||!!pending.length||oldPending||!pendingReady} onClick={()=>{if(p.beanId!==beanId){if(!p.beanId||!onSelectBean)return;queuedProduct.current={repository,product:p};if(!onSelectBean(p.beanId)){queuedProduct.current=null;return;}}else setSelected(p);setPurchase(blankPurchase());setRoastForm(blankRoast());setShowForm(false);setEditingProfile(false);setUpdatedNotes("");setUpdatedDetails({});setDirectTotal(false);setConfirmLot(false);}}><span><strong>{p.name}</strong><small>{[p.vendorName,p.originGrade,p.roastLevel,p.packageWeightG===null?"규격 미확인":p.packageWeightG+"g",p.accessScope==="catalog"?"공용 카탈로그":""].filter(Boolean).join(" · ")}</small></span><span>{p.beanId===beanId?"선택":"원두·상품 선택"}</span></button>)}{matches.length===0&&<p className="empty-state">{q?"일치하는 등록 상품이 없습니다.":"원두를 선택하거나 상품명을 검색하세요."}</p>}</div>
  <button type="button" className="secondary-action" disabled={!canCreate} onClick={()=>{setShowForm(!showForm);setSelected(null);}}>{showForm?"상품 등록 접기":"구매 없이 상품 사전등록"}</button>
  {showForm&&<form className="entry-form" onSubmit={register}>
   <label>기존 판매처 선택<select value={form.vendorId} onChange={e=>{const v=library.vendors.find(x=>x.id===e.target.value);setForm(f=>({...f,vendorId:v?.id??"",vendorName:v?.name??""}));}}><option value="">새 판매처</option>{library.vendors.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
   <label>판매처명 · 필수<input value={form.vendorName} disabled={!!form.vendorId} onChange={e=>patch("vendorName",e.target.value)} maxLength={200}/></label>
   <label>상품명 · 필수<input value={form.productName} onChange={e=>patch("productName",e.target.value)} maxLength={200}/></label>
   <div className="form-grid two"><label>포장 중량(g)<input inputMode="decimal" value={form.packageWeightG} onChange={e=>patch("packageWeightG",e.target.value)}/></label><label>배전도<input value={form.roastLevel} onChange={e=>patch("roastLevel",e.target.value)} maxLength={200}/></label></div>
   <div className="form-grid two"><label>상품 코드<input value={form.sku} onChange={e=>patch("sku",e.target.value)} maxLength={200}/></label><label>원산지 등급<input value={form.originGrade} onChange={e=>patch("originGrade",e.target.value)} maxLength={200}/></label></div>
   <label>판매자 컵노트<textarea value={form.cuppingNotes} onChange={e=>patch("cuppingNotes",e.target.value)} maxLength={2000}/></label>
   <details><summary>상품 상세정보 · 판매자 자료 (선택)</summary><div className="entry-form">{detailLabels.map(([k,label])=><label key={k}>{label}<input value={profileDetails[k]??""} onChange={e=>setProfileDetails(v=>({...v,[k]:e.target.value}))} maxLength={k==="description"?2000:500}/></label>)}</div></details>
   <details><summary>상품 URL 및 원문 근거 (선택)</summary><div className="entry-form"><label>상품 URL<input type="url" value={sourceUrl} onChange={e=>setSourceUrl(e.target.value)} maxLength={2048}/></label><label>확인한 원문 발췌<textarea value={sourceExcerpt} onChange={e=>setSourceExcerpt(e.target.value)} maxLength={2000}/></label><p className="form-guidance">URL을 자동 검색하지 않으며 입력된 원문을 미검증 사용자 자료로 저장합니다.</p></div></details>
   <p className="form-guidance">사용자 입력으로 보존하며 출처 확인 전에는 확정 정보로 처리하지 않습니다.</p><button className="primary-action" disabled={!canCreate}>상품 정보만 저장</button>
  </form>}
  {current&&canEditProfile&&<button type="button" className="secondary-action" onClick={()=>{setEditingProfile(!editingProfile);setUpdatedNotes(current.cuppingNotes);setUpdatedDetails({});}}>판매자 컵노트 새 버전</button>}
  {current&&editingProfile&&<form className="entry-form" onSubmit={e=>{e.preventDefault();if(!canEditProfile||!current.profileVersionId)return;const details=Object.fromEntries(Object.entries(updatedDetails).map(([k,v])=>[k,v?.trim()??""]).filter(([,v])=>v)) as ProductProfileDetails;const notes=updatedNotes.trim()!==current.cuppingNotes?updatedNotes.trim():"";if(!notes&&!Object.keys(details).length)return;void send({kind:"product.profile.append",input:{productId:current.id,expectedProfileId:current.profileVersionId,cuppingNotes:notes,details},createdAt:new Date().toISOString()});}}>
   <p className="form-guidance">현재 버전 v{current.profileVersionNo??"?"} · 기존 구매 및 이전 프로필을 변경하지 않습니다. 등급·배전도·규격 변경은 별도 상품으로 등록합니다.</p>
   <label>변경된 판매자 컵노트<textarea maxLength={2000} value={updatedNotes} onChange={e=>setUpdatedNotes(e.target.value)}/></label>
   <details><summary>변경할 판매자 평가 정보</summary><div className="entry-form">{detailLabels.filter(([k])=>["cuppingScore","flavorTags","tagline","description","acidity","sweetness","bitterness","body","aroma","balance"].includes(k)).map(([k,label])=><label key={k}>{label}<input maxLength={k==="description"?2000:500} value={updatedDetails[k]??""} onChange={e=>setUpdatedDetails(v=>({...v,[k]:e.target.value}))}/></label>)}<p className="form-guidance">입력하지 않은 기존 상세 항목은 보존합니다.</p></div></details>
   <button className="primary-action" disabled={!canEditProfile||(!(updatedNotes.trim()&&updatedNotes.trim()!==current.cuppingNotes)&&!Object.values(updatedDetails).some(v=>v?.trim()))}>새 프로필 버전 저장</button>
  </form>}
  {managementOnly&&current&&<p className="form-guidance">기존 등록 상품 구매는 아래 통합 구매 등록에서 선택하세요.</p>}
  {!managementOnly&&current&&!editingProfile&&<form className="entry-form" onSubmit={buy}>
   <strong>구매 상품: {current.name}</strong><small>{current.vendorName} · {current.roastLevel||"배전도 미확인"}</small>{current.cuppingNotes&&<small>등록 컵노트: {current.cuppingNotes}</small>}
   {current.profileVersionId&&<details><summary>등록된 판매자 상세정보 · 출처</summary><div className="entry-form"><small>프로필 v{current.profileVersionNo??"?"} · {current.profileStatus==="published"?"게시된 프로필":current.profileStatus==="pending_review"?"검토 대기":"상태 미확인"} (동일 원두의 확인 근거와는 별개)</small>{detailLabels.map(([k,label])=>{const v=current.profileDetails?.[k];return v?<p key={k}><strong>{label}: </strong>{v.value}{v.unit?" "+v.unit:""} <small>원문 상태: {v.sourceStatus??"미확인"} · 적용 상태: {v.effectiveStatus??"미확인"}</small></p>:null;})}{current.evidence?.map(ev=><p key={ev.id}><strong>저장된 근거 · {ev.verificationStatus}</strong><small>{ev.url}</small><small>{ev.excerpt}</small></p>)}{(current.evidenceCount??0)>(current.evidence?.length??0)&&<small>전체 근거 {current.evidenceCount}건 중 일부는 조회되지 않았습니다.</small>}<small>등록 자료를 독립적으로 확인했다는 뜻은 아닙니다.</small></div></details>}
   <label>실제 구매일<input type="date" value={purchase.date} onChange={e=>patchPurchase("date",e.target.value)}/></label>
   {current.packageWeightG!==null&&<label><input type="checkbox" checked={directTotal} onChange={e=>setDirectTotal(e.target.checked)}/> 총 구매 중량 직접 입력</label>}
   {current.packageWeightG!==null&&!directTotal?<><label>구매 포장 개수<input inputMode="numeric" value={purchase.count} onChange={e=>patchPurchase("count",e.target.value)}/></label><strong>총 구매 중량: {Number.isFinite(total)?total:0}g</strong></>:<label>총 구매 중량(g) · 필수<input inputMode="decimal" value={purchase.total} onChange={e=>patchPurchase("total",e.target.value)}/></label>}
   {current.lotId?<label><input type="checkbox" checked={confirmLot} onChange={e=>setConfirmLot(e.target.checked)}/> 실제 구매한 원두가 이 상품의 연결 LOT와 동일함을 확인했습니다 ({current.lotId})</label>:<label>실제 생산 LOT<select value={purchase.lotId} onChange={e=>{patchPurchase("lotId",e.target.value);setRoastForm(blankRoast());}}><option value="">미확인 / 연결 안 함</option>{lots.filter(l=>l.beanId===beanId).map(l=><option key={l.id} value={l.id}>{l.code||l.id}</option>)}</select></label>}
   <div className="form-grid two"><label>실제 구매 가격<input inputMode="decimal" value={purchase.price} onChange={e=>patchPurchase("price",e.target.value)}/></label><label>통화<select value={purchase.currency} onChange={e=>patchPurchase("currency",e.target.value)}>{["KRW","USD","EUR","JPY"].map(v=><option key={v}>{v}</option>)}</select></label></div>
   {pricePer100!==null&&Number.isFinite(pricePer100)&&<small>100g당 구매 가격: {pricePer100.toLocaleString("ko-KR",{maximumFractionDigits:2})} {purchase.currency} (입력값 기준)</small>}
   <div className="form-grid two"><label>로스팅 날짜<input type="date" value={purchase.roastDate} onChange={e=>patchPurchase("roastDate",e.target.value)}/></label><label>소비 권장기한<input type="date" value={purchase.bestBefore} onChange={e=>patchPurchase("bestBefore",e.target.value)}/></label></div>
   {derived.purchaseDays!==null&&<small>구매 후 {derived.purchaseDays}일</small>}{derived.roastDays!==null&&<small>로스팅 후 {derived.roastDays}일</small>}{derived.bestBeforeDays!==null&&<small>{derived.bestBeforeDays>=0?"권장기한까지 "+derived.bestBeforeDays+"일":"권장기한 "+Math.abs(derived.bestBeforeDays)+"일 경과"}</small>}
   {library.roastWriteEnabled&&<details><summary>실제 로스팅 배치 연결 (선택)</summary><div className="entry-form">{library.roastError?<p role="alert">배치 목록 조회 실패 · 배치 연결 없이 구매 가능</p>:<><label>로스팅 배치<select value={roastForm.mode} onChange={e=>setRoastForm({...blankRoast(),mode:e.target.value})}><option value="none">연결 안 함 / 날짜만 기록</option><option value="existing">기존 실제 배치 선택</option><option value="new">새 실제 배치 등록</option></select></label>
    {roastForm.mode==="existing"&&<label>기존 배치 선택<select value={roastForm.id} onChange={e=>{const r=roastChoices.find(x=>x.id===e.target.value);setRoastForm(v=>({...v,id:e.target.value}));if(r)patchPurchase("roastDate",r.roastDate);}}><option value="">선택</option>{roastChoices.map(r=><option key={r.id} value={r.id}>{r.roasterName} · {r.roastDate} · {r.batchCode||"코드 미확인"}</option>)}</select></label>}
    {roastForm.mode==="new"&&([["roasterName","실제 로스터 · 필수"],["roastLevel","실제 배전도 · 필수"],["batchCode","로스팅 배치 번호"]] as const).map(([k,label])=><label key={k}>{label}<input maxLength={200} value={roastForm[k]} onChange={e=>setRoastForm(v=>({...v,[k]:e.target.value}))}/></label>)}
    <p className="form-guidance">날짜만 같은 경우에는 동일 배치로 추정하지 않습니다.</p></>}</div></details>}
   <label>구매 메모<textarea value={purchase.memo} onChange={e=>patchPurchase("memo",e.target.value)} maxLength={2000}/></label>
   <button className="primary-action" disabled={!canBuy}>선택 상품 구매 저장</button>
  </form>}</>}
 </section>;
}
