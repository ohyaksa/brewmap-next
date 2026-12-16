import ReferenceBeanPanel from "./ReferenceBeanPanel";
import BeanEditPanelCandidate from "./BeanEditPanelCandidate";
import type {BeanEditSession} from "./beanEditSessionCandidate";
import {mixedBeanStock,type MixedCorrectionRead} from "./purchaseCorrectionMixedViewCandidate";
import type {CoherentPurchaseView} from "./coherentPurchaseReadCandidate";
import type {IsolatedCorrectionSession} from "./purchaseCorrectionSessionCandidate";
import PurchaseCorrectionHistoryCandidate from "./PurchaseCorrectionHistoryCandidate";
import RegisteredProductsPanel,{isProductFlowPending,type RegisteredPurchaseMode} from "./RegisteredProductsPanel";
import {purchaseMetrics,purchaseInputPreview} from "./purchaseMetrics";
import {estimateBeanStock,stockLabel,type StockFilter} from "./beanStock";
import {findReportedCandidates,filterRegisteredBeans,beanFieldSuggestions,hasReportedIdentityCandidate,type SuggestionField} from "./beanIdentity";
import {productionLibraryScreenEnabled} from "../slice1/productionScreenRepository";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { getLocalDateInputValue, validateExistingLotSelection, validatePurchase } from "./beanValidation";
import type { Slice1ScreenRepository, InventoryInputs } from "../slice1/slice1Types";
import type { Slice1PendingOperationRecord, Slice1PendingOperationStore } from "../slice1/slice1-pending-operation-store";

const noSubscribe=()=>()=>{};const noWriteState=()=>0;
type Bean = { id:string; name:string; country:string; region:string; farm:string; producer:string; varieties:string; process:string; altitude:string; subregion?:string; cooperative?:string; mill?:string; species?:string };
type CoffeeLot = { id:string; beanId:string; code:string; harvestYear:string; cropSeason:string; variety:string; process:string };
type Purchase = { id:string; beanId:string; coffeeLotId?:string|null; date:string; quantity:number; unit:string; seller:string; product:string; amount:string; currency:string; roastDate:string; bestBefore:string; memo:string };
type BeanPendingRecord = Slice1PendingOperationRecord & { request:Extract<Slice1PendingOperationRecord["request"],{kind:"bean.create"}> };
type PurchasePendingRecord = Slice1PendingOperationRecord & { request:Extract<Slice1PendingOperationRecord["request"],{kind:"purchase.create"}> };
const filterProductPending=(rows:readonly Slice1PendingOperationRecord[])=>rows.filter(isProductFlowPending);
type BeanInput = Omit<Bean,"id">;
type PurchaseInput = Omit<Purchase,"id">;
type Props = { repository:Slice1ScreenRepository|null; pendingStore:Slice1PendingOperationStore|null; repositoryLoading:boolean; repositoryError:string; beanEditSession?:BeanEditSession; correctionView?:boolean; purchaseCorrectionSession?:IsolatedCorrectionSession; purchaseView?:CoherentPurchaseView; onPurchaseViewRefresh?:()=>void };

export default function BeansPage({repository,pendingStore,repositoryLoading,repositoryError,beanEditSession,correctionView=false,purchaseCorrectionSession,purchaseView,onPurchaseViewRefresh}:Props) {
  const correctionWriteState=useSyncExternalStore(purchaseCorrectionSession?.subscribe??noSubscribe,purchaseCorrectionSession?.getWriteState??noWriteState,noWriteState);
  const [correctionPending,setCorrectionPending]=useState<{session:IsolatedCorrectionSession;state:number;count:number}|null>(null);
  useEffect(()=>{let live=true;if(purchaseCorrectionSession){void purchaseCorrectionSession.pendingAll().then(rows=>{if(live)setCorrectionPending({session:purchaseCorrectionSession,state:correctionWriteState,count:rows.length});},()=>{if(live)setCorrectionPending({session:purchaseCorrectionSession,state:correctionWriteState,count:1});});}else setCorrectionPending(null);return()=>{live=false;};},[purchaseCorrectionSession,correctionWriteState]);
  const correctionBlocked=correctionView&&(!purchaseCorrectionSession||correctionWriteState%2===1||correctionPending?.session!==purchaseCorrectionSession||correctionPending.state!==correctionWriteState||correctionPending.count>0);
  const [beans,setBeans]=useState<Bean[]>([]);
  const [beanQuery,setBeanQuery]=useState("");
  const [stockFilter,setStockFilter]=useState<StockFilter>("all");
  const [stockData,setStockData]=useState<{repository:Slice1ScreenRepository;data:InventoryInputs}|null>(null);
  const [stockError,setStockError]=useState(false);
  const [mixedStock,setMixedStock]=useState<{view:CoherentPurchaseView;data:MixedCorrectionRead}|null>(null);
  const [catalogBeans,setCatalogBeans]=useState<Bean[]>([]);
  const [catalogRepo,setCatalogRepo]=useState<Slice1ScreenRepository|null>(null);
  const [catalogError,setCatalogError]=useState(false);
  const [lots,setLots]=useState<CoffeeLot[]>([]);
  const [purchases,setPurchases]=useState<Purchase[]>([]);
  const [selected,setSelected]=useState("");
  const [selectedLotId,setSelectedLotId]=useState("");
  const [bean,setBean]=useState<BeanInput>({name:"",country:"",region:"",farm:"",producer:"",varieties:"",process:"",altitude:""});
  const [purchase,setPurchase]=useState({date:getLocalDateInputValue(),quantity:"200",unit:"g",seller:"",product:"",amount:"",currency:"KRW",roastDate:"",bestBefore:"",memo:""});
  const [beanError,setBeanError]=useState("");
  const [purchaseError,setPurchaseError]=useState("");
  const [lotSelectionError,setLotSelectionError]=useState("");
  const [loadError,setLoadError]=useState("");
  const [pendingStoreError,setPendingStoreError]=useState("");
  const [saving,setSaving]=useState(false);
  const saveLock=useRef(false);
  const beanIntent=useRef<{fingerprint:string;operationId:string;input:BeanInput;createdAt:string;requestFingerprint:string}|null>(null);
  const purchaseIntent=useRef<{fingerprint:string;operationId:string;input:typeof purchase;beanId:string;coffeeLotId:string|null;createdAt:string;requestFingerprint:string}|null>(null);
  const [dataLoading,setDataLoading]=useState(false);
  const [loadedRepository,setLoadedRepository]=useState<Slice1ScreenRepository|null>(null);
  const [detailDataLoading,setDetailDataLoading]=useState(false);
  const [loadedDetail,setLoadedDetail]=useState<{repository:Slice1ScreenRepository;beanId:string}|null>(null);
  const [pendingBeanIntent,setPendingBeanIntent]=useState(false);
  const [pendingPurchaseIntent,setPendingPurchaseIntent]=useState(false);
  const [pendingStoreReady,setPendingStoreReady]=useState(false);
  const [pendingBeanRecords,setPendingBeanRecords]=useState<BeanPendingRecord[]>([]);
  const [pendingPurchaseRecords,setPendingPurchaseRecords]=useState<PurchasePendingRecord[]>([]);
  const [productPending,setProductPending]=useState<ReturnType<typeof filterProductPending>>([]);
  const [purchaseRefresh,setPurchaseRefresh]=useState(0);
  const [flowState,setFlowState]=useState<{repository:Slice1ScreenRepository;mode:RegisteredPurchaseMode}|null>(null);
  const flowMode:RegisteredPurchaseMode=repository?.listProductLibrary?(flowState?.repository===repository?flowState.mode:"checking"):"unavailable";
  const onFlowMode=useCallback((mode:RegisteredPurchaseMode)=>{if(repository)setFlowState({repository,mode});},[repository]);
  const [stockRefresh,setStockRefresh]=useState(0);
  const [beanRefresh,setBeanRefresh]=useState(0);
  const [separateBeanConfirmation,setSeparateBeanConfirmation]=useState("");
  const [activeSuggestion,setActiveSuggestion]=useState<SuggestionField|null>(null);
  const [discardConfirmId,setDiscardConfirmId]=useState("");

  const beanDataReady=Boolean(repository&&loadedRepository===repository&&!dataLoading);
  const purchaseDataReady=Boolean(repository&&selected&&loadedDetail&&loadedDetail.repository===repository&&loadedDetail.beanId===selected&&!detailDataLoading);
  const visibleCatalog=catalogRepo===repository?catalogBeans:[];
  const allBeans=[...beans,...visibleCatalog.filter(b=>!beans.some(x=>x.id===b.id))];
  const active=allBeans.find((item)=>item.id===selected);
  const records=purchases.filter((item)=>item.beanId===selected);
  const beanLots=lots.filter((lot)=>lot.beanId===selected);
  const selectedLot=beanLots.find((lot)=>lot.id===selectedLotId);

  useEffect(()=>{
    let current=true;
    if(!repository){setBeans([]);setLots([]);setPurchases([]);setSelected("");setSelectedLotId("");setLoadedRepository(null);setLoadedDetail(null);setDataLoading(false);setDetailDataLoading(false);return;}
    setLoadedRepository(previous=>previous===repository?previous:null);setLoadedDetail(null);setDataLoading(true);setLoadError("");
    repository.listBeans().then((rows)=>{
      if(!current)return;
      setBeans(rows);
      setSelected((previous)=>rows.some((item)=>item.id===previous)?previous:"");
      setLoadedRepository(repository);
      setDataLoading(false);
    }).catch((error:unknown)=>{
      if(!current)return;
      setLoadedRepository(null);setLoadError(error instanceof Error?error.message:"원두 목록을 불러오지 못했습니다.");
      setDataLoading(false);
    });
    return ()=>{current=false;};
  },[repository,beanRefresh]);

  useEffect(()=>{
    let current=true;setCatalogRepo(null);setCatalogBeans([]);setCatalogError(false);
    if(repository?.listCatalogBeans)repository.listCatalogBeans().then(rows=>{if(current){setCatalogBeans(rows);setCatalogRepo(repository);}}).catch(()=>{if(current)setCatalogError(true);});
    return ()=>{current=false;};
  },[repository]);

  useEffect(()=>{
    let current=true;setStockData(null);setStockError(false);setStockFilter("all");
    if(!correctionView&&repository?.listInventoryInputs)repository.listInventoryInputs().then(data=>{if(current)setStockData({repository,data});}).catch(()=>{if(current)setStockError(true);});
    return ()=>{current=false;};
  },[repository,purchaseRefresh,stockRefresh,correctionView]);

  useEffect(()=>{
    let current=true;setMixedStock(null);setStockError(false);
    if(correctionView&&purchaseView)purchaseView.read().then(data=>{if(current)setMixedStock({view:purchaseView,data});}).catch(()=>{if(current)setStockError(true);});
    return ()=>{current=false;};
  },[correctionView,purchaseView]);
  useEffect(()=>{
    let current=true;
    if(!repository||!selected){setLots([]);setPurchases([]);setSelectedLotId("");setLoadedDetail(null);setDetailDataLoading(false);return;}
    setLoadedDetail(null);setDetailDataLoading(true);setLoadError("");
    Promise.all([repository.listLots(selected),correctionView?Promise.resolve([]):repository.listPurchases(selected)]).then(([lotRows,purchaseRows])=>{
      if(!current)return;
      setLots(lotRows);setPurchases(purchaseRows);
      setSelectedLotId((previous)=>lotRows.some((item)=>item.id===previous)?previous:"");
      setLoadedDetail({repository,beanId:selected});
      setDetailDataLoading(false);
    }).catch((error:unknown)=>{
      if(!current)return;
      setLoadError(error instanceof Error?error.message:"구매 및 LOT 이력을 불러오지 못했습니다.");
      setDetailDataLoading(false);
    });
    return ()=>{current=false;};
  },[repository,selected,purchaseRefresh,beanRefresh,correctionView]);

  useEffect(()=>{
    let current=true;
    setPendingStoreReady(false);setPendingStoreError("");setProductPending([]);
    if(!repository||!pendingStore){setPendingBeanRecords([]);setPendingPurchaseRecords([]);setProductPending([]);return;}
    pendingStore.listRecoverable().then((rows)=>{
      if(!current)return;
      setPendingBeanRecords(rows.filter((row)=>row.request.kind==="bean.create") as BeanPendingRecord[]);
      setPendingPurchaseRecords(rows.filter((row)=>row.request.kind==="purchase.create") as PurchasePendingRecord[]);
      setProductPending(filterProductPending(rows));
      setPendingStoreReady(true);
    }).catch((error:unknown)=>{
      if(!current)return;
      setPendingStoreError(error instanceof Error?error.message:"이전 저장 요청을 복구하지 못했습니다. 안전을 위해 신규 저장을 차단했습니다.");
      setPendingStoreReady(false);
    });
    return ()=>{current=false;};
  },[repository,pendingStore]);

  async function discardPreparedPending(record:BeanPendingRecord|PurchasePendingRecord){
    if(!pendingStore||record.state!=="PREPARED")return;
    try{
      await pendingStore.discardPrepared(record.operationId,record.requestFingerprint);
      if(record.request.kind==="bean.create"){
        setPendingBeanRecords((rows)=>rows.filter((row)=>row.operationId!==record.operationId));
        if(beanIntent.current?.operationId===record.operationId){beanIntent.current=null;setPendingBeanIntent(false);}
      }else{
        setPendingPurchaseRecords((rows)=>rows.filter((row)=>row.operationId!==record.operationId));
        if(purchaseIntent.current?.operationId===record.operationId){purchaseIntent.current=null;setPendingPurchaseIntent(false);}
      }
      setDiscardConfirmId("");setPendingStoreError("");
    }catch(reason){
      setPendingStoreError(reason instanceof Error?reason.message:"준비 단계 요청 폐기에 실패했습니다.");
    }
  }

  function restoreBeanPending(record:BeanPendingRecord){
    const input={...record.request.input};
    beanIntent.current={
      fingerprint:JSON.stringify(input),
      operationId:record.operationId,
      input,
      createdAt:record.request.createdAt,
      requestFingerprint:record.requestFingerprint
    };
    setBean(input);setPendingBeanIntent(true);setBeanError("이전에 중단된 원두 저장 요청을 복원했습니다. 저장을 누르면 같은 요청 ID와 원래 내용으로 결과를 확인합니다.");
  }

  function restorePurchasePending(record:PurchasePendingRecord){
    const input=record.request.input;
    const purchaseInput={
      date:input.date,quantity:String(input.quantity),unit:input.unit,seller:input.seller,product:input.product,
      amount:input.amount,currency:input.currency,roastDate:input.roastDate,bestBefore:input.bestBefore,memo:input.memo
    };
    purchaseIntent.current={
      fingerprint:JSON.stringify(input),
      operationId:record.operationId,
      input:purchaseInput,
      beanId:input.beanId,
      coffeeLotId:input.coffeeLotId??null,
      createdAt:record.request.createdAt,
      requestFingerprint:record.requestFingerprint
    };
    setSelected(input.beanId);setSelectedLotId(input.coffeeLotId??"");
    setPurchase(purchaseInput);setPendingPurchaseIntent(true);
    setPurchaseError("이전에 중단된 구매 저장 요청을 복원했습니다. 저장을 누르면 같은 요청 ID와 원래 내용으로 결과를 확인합니다.");
  }

  async function addBean(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(saveLock.current)return;
    if(correctionBlocked&&!beanIntent.current){setBeanError("구매·정정 확인 중입니다.");return;}
    if(productPending.length&&!beanIntent.current){setBeanError("먼저 미확정 상품 또는 선택 구매 요청을 확인해 주세요.");return;}
    if(!bean.name.trim()){setBeanError("원두명은 필수입니다.");return;}
    if(!repository){setBeanError("인증 및 소유자 확인이 완료되어야 저장할 수 있습니다.");return;}
    if(!pendingStore||!pendingStoreReady){setBeanError("복구 저장소가 준비되지 않았습니다. 신규 저장을 차단했습니다.");return;}
    if(pendingBeanRecords.length>0&&!beanIntent.current){setBeanError("먼저 미확정 원두 저장 요청 중 하나를 복원해 처리해 주세요.");return;}
    if(!beanDataReady||repositoryLoading){setBeanError("원두 최초 조회가 끝난 뒤 저장할 수 있습니다.");return;}
    const fingerprint=JSON.stringify(bean);
    const similar=hasReportedIdentityCandidate(bean,allBeans);
    if(!beanIntent.current&&similar&&separateBeanConfirmation!==fingerprint){setBeanError("기존 원두 후보를 확인하고 별도 원두 등록을 선택하세요.");return;}
    if(beanIntent.current&&beanIntent.current.fingerprint!==fingerprint){
      setBeanError("이전 저장 요청의 결과가 아직 확인되지 않았습니다. 원래 입력으로 복원한 뒤 동일 요청을 재시도해 주세요.");
      return;
    }
    saveLock.current=true;setSaving(true);setBeanError("");
    try{
      if(!beanIntent.current){
        const operationId=crypto.randomUUID();
        const input={...bean};
        const createdAt=new Date().toISOString();
        const prepared=await pendingStore.prepare(operationId,{kind:"bean.create",input,createdAt});
        beanIntent.current={
          fingerprint:JSON.stringify(input),operationId,
          input:{...((prepared.record.request.kind==="bean.create")?prepared.record.request.input:input)},
          createdAt:prepared.record.request.kind==="bean.create"?prepared.record.request.createdAt:createdAt,
          requestFingerprint:prepared.record.requestFingerprint
        };
      }
      const intent=beanIntent.current;
      if(!intent)throw new Error("SLICE1_PENDING_INTENT_MISSING");
      setPendingBeanIntent(true);
      await pendingStore.markSubmitted(intent.operationId,intent.requestFingerprint);
      const saved=await repository.createBean(intent.input,intent.operationId,intent.createdAt);
      await pendingStore.remove(intent.operationId,intent.requestFingerprint);
      beanIntent.current=null;setPendingBeanIntent(false);
      setPendingBeanRecords((current)=>current.filter((row)=>row.operationId!==intent.operationId));
      setBeans((current)=>current.some(x=>x.id===saved.id)?current:[...current,saved]);setSelected(saved.id);setSelectedLotId("");
      setBean({name:"",country:"",region:"",farm:"",producer:"",varieties:"",process:"",altitude:""});
      setSeparateBeanConfirmation("");setBeanError("");
    }catch(error){
      if(error instanceof Error&&(error as Error&{code?:string}).code==="BEAN_DUPLICATE_CANDIDATE_NO_WRITE"&&beanIntent.current){
        const intent=beanIntent.current;
        try{
          await pendingStore.remove(intent.operationId,intent.requestFingerprint);
          beanIntent.current=null;setPendingBeanIntent(false);setPendingBeanRecords(rows=>rows.filter(r=>r.operationId!==intent.operationId));setSeparateBeanConfirmation("");
          try{setBeans(await repository.listBeans());}catch{/* keep prior verified list if refresh fails */}
          setBeanError(error.message);return;
        }catch{/* retain original pending if local recovery fails */}
      }
      setPendingBeanIntent(Boolean(beanIntent.current));
      setBeanError(error instanceof Error?error.message:"원두 저장 결과를 확인하지 못했습니다. 동일 요청을 다시 시도해 주세요.");
    }finally{saveLock.current=false;setSaving(false);}
  }

  function selectExistingLot(lotId:string){
    const validationError=validateExistingLotSelection(lotId,beanLots.map((lot)=>lot.id));
    if(validationError){setLotSelectionError(validationError);return;}
    setSelectedLotId(lotId);setLotSelectionError("");
  }

  async function addPurchase(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(saveLock.current)return;
    if(productPending.length&&!purchaseIntent.current){setPurchaseError("먼저 미확정 상품 또는 선택 구매 요청을 확인해 주세요.");return;}
    if(!active){setPurchaseError("먼저 원두를 선택해 주세요.");return;}
    if(!repository){setPurchaseError("인증 및 소유자 확인이 완료되어야 저장할 수 있습니다.");return;}
    if(!pendingStore||!pendingStoreReady){setPurchaseError("복구 저장소가 준비되지 않았습니다. 신규 저장을 차단했습니다.");return;}
    if(pendingPurchaseRecords.length>0&&!purchaseIntent.current){setPurchaseError("먼저 미확정 구매 저장 요청 중 하나를 복원해 처리해 주세요.");return;}
    if(!purchaseDataReady||repositoryLoading){setPurchaseError("선택한 원두의 LOT·구매 이력 조회가 끝난 뒤 저장할 수 있습니다.");return;}
    if(!purchaseIntent.current&&repository.listProductLibrary){
      if(flowMode!=="unavailable"){setPurchaseError("신규 구매는 등록 상품 선택 경로를 이용하세요.");return;}
      if(!purchase.seller.trim()||!purchase.product.trim()){setPurchaseError("새 구매는 상품명과 판매처명이 필수입니다.");return;}
    }
    const validationError=validatePurchase({
      date:purchase.date,quantity:purchase.quantity,amount:purchase.amount,currency:purchase.currency,
      roastDate:purchase.roastDate,bestBefore:purchase.bestBefore
    });
    if(validationError){setPurchaseError(validationError);return;}
    const payload:PurchaseInput={
      beanId:selected,coffeeLotId:selectedLotId||null,date:purchase.date,quantity:Number(purchase.quantity),
      unit:purchase.unit,seller:purchase.seller,product:purchase.product,amount:purchase.amount,
      currency:purchase.currency,roastDate:purchase.roastDate,bestBefore:purchase.bestBefore,memo:purchase.memo
    };
    const fingerprint=JSON.stringify(payload);
    if(purchaseIntent.current&&purchaseIntent.current.fingerprint!==fingerprint){
      setPurchaseError("이전 구매 저장 요청의 결과가 아직 확인되지 않았습니다. 원래 입력과 원두·LOT 선택을 복원한 뒤 동일 요청을 재시도해 주세요.");
      return;
    }
    saveLock.current=true;setSaving(true);setPurchaseError("");
    try{
      if(!purchaseIntent.current){
        const operationId=crypto.randomUUID();
        const createdAt=new Date().toISOString();
        const prepared=await pendingStore.prepare(operationId,{kind:"purchase.create",input:payload,createdAt});
        purchaseIntent.current={
          fingerprint:JSON.stringify(prepared.record.request.input),
          operationId,
          input:{...purchase},
          beanId:selected,
          coffeeLotId:selectedLotId||null,
          createdAt:prepared.record.request.kind==="purchase.create"?prepared.record.request.createdAt:createdAt,
          requestFingerprint:prepared.record.requestFingerprint
        };
      }
      const intent=purchaseIntent.current;
      if(!intent)throw new Error("SLICE1_PENDING_INTENT_MISSING");
      setPendingPurchaseIntent(true);
      await pendingStore.markSubmitted(intent.operationId,intent.requestFingerprint);
      const saved=await repository.createPurchase(payload,intent.operationId,intent.createdAt);
      await pendingStore.remove(intent.operationId,intent.requestFingerprint);
      purchaseIntent.current=null;setPendingPurchaseIntent(false);
      setPendingPurchaseRecords((current)=>current.filter((row)=>row.operationId!==intent.operationId));
      setPurchases((current)=>current.some(x=>x.id===saved.id)?current:[...current,saved]);
      setStockRefresh(x=>x+1);
      setPurchase((current)=>({...current,seller:"",product:"",amount:"",roastDate:"",bestBefore:"",memo:""}));
      setPurchaseError("");
    }catch(error){
      setPendingPurchaseIntent(Boolean(purchaseIntent.current));
      setPurchaseError(error instanceof Error?error.message:"구매 저장 결과를 확인하지 못했습니다. 동일 요청을 다시 시도해 주세요.");
    }finally{saveLock.current=false;setSaving(false);}
  }

  const purchasePreview=purchaseInputPreview(purchase);
  const candidates=beanDataReady?findReportedCandidates(bean,allBeans):[];
  const inventory=!correctionView&&stockData?.repository===repository?stockData.data:null;
  const mixed=correctionView&&mixedStock?.view===purchaseView?mixedStock?.data:null;
  const stockReady=correctionView?!!mixed:!!inventory;
  const stockFor=(id:string)=>correctionView?mixedBeanStock(id,mixed):estimateBeanStock(id,inventory);
  const needsSeparateConfirmation=beanDataReady&&hasReportedIdentityCandidate(bean,allBeans);
  const visibleBeans=filterRegisteredBeans(allBeans,beanQuery).filter(b=>!stockReady||stockFilter==="all"||stockFor(b.id).state===stockFilter);
  const field=(label:string,key:keyof BeanInput,placeholder="")=>{
    const suggest=key!=="name"&&beanDataReady&&!pendingBeanIntent;
    const options=suggest?beanFieldSuggestions(bean,allBeans,key as SuggestionField):[];
    return <div className="bean-field"><label>{label}<input value={bean[key]??""} onFocus={()=>setActiveSuggestion(key==="name"?null:key as SuggestionField)} onChange={event=>{setBean(current=>({...current,[key]:event.target.value}));setActiveSuggestion(key==="name"?null:key as SuggestionField);}} placeholder={placeholder}/></label>
      {suggest&&options.length>0&&<button type="button" className="secondary-action" disabled={saving} onClick={()=>setActiveSuggestion(v=>v===key?null:key as SuggestionField)}>{activeSuggestion===key?"추천 접기":"등록 DB 추천 "+options.length+"개"}</button>}
      {suggest&&activeSuggestion===key&&options.length>0&&<div className="record-list"><small>기존 DB 표기 · 선택할 때만 입력</small>{options.map(option=><button key={option.value} type="button" className="secondary-action" disabled={saving} onClick={()=>{setBean(current=>({...current,[key]:option.value}));setActiveSuggestion(null);}}>{option.value} ({option.count})</button>)}</div>}
    </div>;
  };

  return <div className="beans-workspace">
    <div className="preview-notice">
      <strong>{repository?(productionLibraryScreenEnabled()?"운영 Firestore 연결 · 본인 기록":"Demo Emulator · Firestore 저장 연결"):"저장 차단 · 승인된 저장소 연결 대기"}</strong>
      <span>{repository?(productionLibraryScreenEnabled()?"운영 저장 요청은 서버에서 소유권을 검증합니다. 현재 양식과 호환되는 구매 기록은 여기에서 표시하며 다른 이전 기록은 서버 조회 영역에서 확인합니다.":"원두와 구매 기록은 Demo Firestore Emulator에 저장되며 다시 접속해도 조회됩니다."):"일반 배포 환경의 Production 저장 어댑터는 아직 연결·승인되지 않았습니다. Demo Emulator 또는 승인된 저장소가 연결되기 전까지 데이터 읽기·쓰기를 차단합니다."}</span>
    </div>
    {(repositoryLoading||!beanDataReady)&&<p className="form-guidance" role="status">원두 데이터를 불러오는 중입니다.</p>}
    {(repositoryError||loadError)&&<p className="form-error" role="alert">{repositoryError||loadError}</p>}
    {pendingStoreError&&<p className="form-error" role="alert">{pendingStoreError}</p>}
    {!pendingStoreReady&&repository&&<p className="form-guidance" role="status">이전 저장 요청 복구 상태를 확인하는 중입니다.</p>}
    <ReferenceBeanPanel/>
    <div className="bean-layout">
      <section className="data-panel">
        <div className="panel-heading"><div><p className="eyebrow">BEAN MASTER</p><h2>원두 기본 정보</h2></div><span className="count-pill">{beans.length}개</span></div>
        {pendingBeanRecords.length>0&&<div className="form-guidance" role="status">
          <strong>미확정 원두 저장 요청 {pendingBeanRecords.length}건</strong>
          <p>이전 요청의 서버 저장 여부가 확인되지 않았습니다. 아래 요청을 복원해 같은 ID와 내용으로 결과를 확인하세요.</p>
          {pendingBeanRecords.map((row)=><div className="pending-operation-row" key={row.operationId}>
            <button type="button" className="secondary-action" disabled={saving} onClick={()=>restoreBeanPending(row)}>요청 복원: {row.request.input.name||"원두명 미입력"} · {new Date(row.createdAtMs).toLocaleString("ko-KR")}</button>
            {row.state==="PREPARED"?(discardConfirmId===row.operationId?<><span>서버 전송 전 요청임을 확인했습니다. 이 입력 요청을 폐기할까요?</span><button type="button" className="secondary-action" disabled={saving} onClick={()=>void discardPreparedPending(row)}>확인 후 폐기</button><button type="button" className="secondary-action" disabled={saving} onClick={()=>setDiscardConfirmId("")}>취소</button></>:<button type="button" className="secondary-action" disabled={saving} onClick={()=>setDiscardConfirmId(row.operationId)}>요청 폐기</button>):<span>서버 전송 단계 · 폐기 불가</span>}
          </div>)}
        </div>}
        <p className="form-guidance">구매 전 원두 정보만 등록할 수 있습니다. 구매 기록은 별도로 저장됩니다. 국가·지역을 입력하면 해당 범위의 기존 DB 값이 추천됩니다. 자동 확정하거나 기존 입력을 지우지 않습니다.</p>
        <form className="entry-form" onSubmit={addBean}>
          {field("원두명 · 필수","name","예: 에티오피아 구지")}
          <div className="form-grid two">{field("국가","country")}{field("지역","region")}</div>
          <div className="form-grid two">{field("농장","farm")}{field("생산자","producer")}</div>
          {field("품종 · 쉼표로 구분","varieties","74110, 74112")}
          {repository?.listCatalogBeans&&<details><summary>원두 상세 생산 정보 (선택)</summary><div className="form-grid two">{field("세부 산지","subregion")}{field("협동조합","cooperative")}{field("가공소","mill")}{field("커피 종","species","예: 아라비카")}</div></details>}
          <div className="form-grid two">{field("재배 고도 (m)","altitude","예: 1800–2200")}{field("가공방식","process","워시드")}</div>
          {candidates.length>0&&!pendingBeanIntent&&<div className="record-list"><strong>기존 원두 비교 후보</strong><p className="form-guidance">현재 조회한 개인 및 카탈로그 원두 기준입니다. 출처 정보가 없는 후보는 동일 원두로 확정하지 않습니다.</p>{candidates.map(c=><div key={c.bean.id} className="bean-row"><span><strong>{c.bean.name}</strong><small>Level {c.level} · {c.level===2?"동일 가능":c.level===3?"유사/미확인":"입력값 차이"}</small><small>일치 {c.matched.length} · 차이 {c.conflicts.length} · 미확인 {c.unknown.length}</small></span><button type="button" className="secondary-action" disabled={saving||pendingPurchaseIntent||c.level===4} onClick={()=>{setSelected(c.bean.id);setSelectedLotId("");setPurchaseError("");setLotSelectionError("");}}>기존 원두 선택</button></div>)}</div>}
          {needsSeparateConfirmation&&!pendingBeanIntent&&<label><input type="checkbox" checked={separateBeanConfirmation===JSON.stringify(bean)} onChange={e=>setSeparateBeanConfirmation(e.target.checked?JSON.stringify(bean):"")}/> 기존 후보를 확인했으며 별도 원두로 등록합니다.</label>}
          {pendingBeanIntent&&<p className="form-guidance" role="status">이전 저장 요청의 결과를 확인 중입니다. 원래 입력과 요청 ID를 그대로 사용합니다.</p>}{beanError&&<p className="form-error" role="alert">{beanError}</p>}
          {pendingBeanIntent&&beanIntent.current&&beanIntent.current.fingerprint!==JSON.stringify(bean)&&<button type="button" className="secondary-action" onClick={()=>{setBean({...beanIntent.current!.input});setBeanError("원래 저장 요청 입력을 복원했습니다. 같은 요청 ID로 다시 확인할 수 있습니다.");}}>이전 원두 요청 입력 복원</button>}
          <button className="primary-action" disabled={!repository||!pendingStore||!pendingStoreReady||correctionBlocked&&!pendingBeanIntent||pendingBeanRecords.length>0&&!pendingBeanIntent||productPending.length>0&&!pendingBeanIntent||saving||repositoryLoading||!beanDataReady}>{saving?"저장 중…":"원두 마스터 저장"}</button>
        </form>
        <div className="record-list">
          <div className="list-heading">등록한 원두 <span>{allBeans.length}</span></div>
          {catalogError&&<p className="form-guidance">공용 카탈로그 목록을 조회하지 못했습니다. 개인 원두 등록·구매 기능은 계속 이용할 수 있습니다.</p>}
          <label>등록 원두 검색<input value={beanQuery} onChange={e=>setBeanQuery(e.target.value)} placeholder="원두명·국가·가공방식"/></label>
          {(correctionView||repository?.listInventoryInputs)&&<><label>원두 보유 기록 분류<select value={stockFilter} onChange={e=>setStockFilter(e.target.value as StockFilter)} disabled={!stockReady}><option value="all">전체</option><option value="estimated-positive">보유 추정</option><option value="unrecorded">연결된 구매 이력 없음</option><option value="estimated-empty">소진 추정</option><option value="unknown">미확인</option></select></label>
          <p className="form-guidance">{stockError?"재고 자료 조회 실패 · 미확인으로 표시":!stockReady?"재고 자료 조회 중":"기록된 구매량−연결된 실측 원두량. 폐기·분실·미기록 사용량은 반영하지 않으며 실제 재고와 다를 수 있습니다."}</p></>}
          {allBeans.length>0&&visibleBeans.length===0&&<p className="empty-state">일치하는 원두가 없습니다.</p>}
          {allBeans.length===0?<p className="empty-state">등록된 원두가 없습니다. 인증 및 소유자 확인 후 첫 원두를 등록해 보세요.</p>:
            visibleBeans.map((item)=><button type="button" key={item.id} disabled={pendingPurchaseIntent} className={"bean-row "+(selected===item.id?"selected":"")} onClick={()=>{setSelected(item.id);setSelectedLotId("");setPurchaseError("");setLotSelectionError("");}}>
              <span><strong>{item.name}</strong><small>{[item.country,item.region,item.process].filter(Boolean).join(" · ")||"추가 정보 없음"}{visibleCatalog.some(b=>b.id===item.id)?" · 공용 카탈로그":""}</small>{(correctionView||repository?.listInventoryInputs)&&<small>{stockLabel(stockFor(item.id))}</small>}</span><span className="row-chevron">›</span>
            </button>)}
        </div>
      </section>
      {correctionView?<section className="data-panel">
        <div className="panel-heading"><div><p className="eyebrow">PURCHASE CORRECTION · ISOLATED</p><h2>구매 이력 정정</h2></div></div>
        {active&&<div className="selected-bean"><span>선택 원두</span><strong>{active.name}</strong></div>}
        {active&&beanEditSession&&repository&&loadedRepository===repository&&beans.some(row=>row.id===active.id)&&<BeanEditPanelCandidate disabled={!beanDataReady||repositoryLoading||correctionBlocked||saving} session={beanEditSession} beanId={active.id} newOperationId={()=>crypto.randomUUID()} onSaved={()=>setBeanRefresh(x=>x+1)}/>}
        {purchaseCorrectionSession&&repository?.listProductLibrary&&active&&<RegisteredProductsPanel managementOnly repository={repository} pendingStore={pendingStore}
          pendingReady={pendingStoreReady&&beanDataReady} beanId={active.id} beanName={active.name} availableBeanIds={beanDataReady?allBeans.map(x=>x.id):[]} onSelectBean={id=>{if(!beanDataReady||saving||correctionBlocked||!allBeans.some(x=>x.id===id))return false;setSelected(id);setSelectedLotId("");return true;}} lots={purchaseDataReady?beanLots:[]} detailsReady={purchaseDataReady}
          busy={saving||correctionBlocked} saveLock={saveLock} onBusy={setSaving} pending={productPending.filter(row=>row.request.kind!=="purchase.selected.create")}
          onPending={rows=>setProductPending(previous=>[...previous.filter(row=>row.request.kind==="purchase.selected.create"),...rows.filter(row=>row.request.kind!=="purchase.selected.create")])}
          oldPending={correctionBlocked||!!(pendingBeanRecords.length||pendingPurchaseRecords.length||pendingBeanIntent||pendingPurchaseIntent||productPending.some(row=>row.request.kind==="purchase.selected.create"))}
          onPurchaseSaved={()=>setPurchaseRefresh(x=>x+1)} onMutationCommitted={onPurchaseViewRefresh} runManagement={purchaseCorrectionSession.runManagement}/>}
        {correctionView&&(pendingPurchaseRecords.length>0||productPending.some(row=>row.request.kind==="purchase.selected.create"))&&<p role="alert">전환 전 미확정 구매가 있습니다. 기존 원본 저장 경로로 자동 재전송하지 않습니다. 기준 전환 전 동일 요청을 확인해야 합니다.</p>}
        {purchaseCorrectionSession?<PurchaseCorrectionHistoryCandidate session={purchaseCorrectionSession} beanId={beanDataReady?selected:""} purchaseView={purchaseView} onPurchaseViewRefresh={onPurchaseViewRefresh}/>:<p role="status">구매 정정 비활성 · 인증 또는 격리 복구 저장소 확인 필요</p>}
      </section>:<section className="data-panel">
        <div className="panel-heading"><div><p className="eyebrow">PURCHASE RECORDS</p><h2>구매 이력</h2></div><span className="count-pill">{records.length}건</span></div>
        {pendingPurchaseRecords.length>0&&<div className="form-guidance" role="status">
          <strong>미확정 구매 저장 요청 {pendingPurchaseRecords.length}건</strong>
          <p>이전 요청의 서버 저장 여부가 확인되지 않았습니다. 요청을 복원해 같은 ID와 내용으로 결과를 확인하세요.</p>
          {pendingPurchaseRecords.map((row)=><div className="pending-operation-row" key={row.operationId}>
            <button type="button" className="secondary-action" disabled={saving} onClick={()=>restorePurchasePending(row)}>요청 복원: {row.request.input.product||row.request.input.seller||row.request.input.date} · {row.request.input.quantity}{row.request.input.unit}</button>
            {row.state==="PREPARED"?(discardConfirmId===row.operationId?<><span>서버 전송 전 요청임을 확인했습니다. 이 구매 요청을 폐기할까요?</span><button type="button" className="secondary-action" disabled={saving} onClick={()=>void discardPreparedPending(row)}>확인 후 폐기</button><button type="button" className="secondary-action" disabled={saving} onClick={()=>setDiscardConfirmId("")}>취소</button></>:<button type="button" className="secondary-action" disabled={saving} onClick={()=>setDiscardConfirmId(row.operationId)}>요청 폐기</button>):<span>서버 전송 단계 · 폐기 불가</span>}
          </div>)}
        </div>}
    {repository?.listProductLibrary&&<RegisteredProductsPanel repository={repository} pendingStore={pendingStore} pendingReady={pendingStoreReady&&beanDataReady} beanId={active?.id??""} beanName={active?.name??""} availableBeanIds={beanDataReady?allBeans.map(x=>x.id):[]} onFlowMode={onFlowMode} onSelectBean={id=>{if(!beanDataReady||saving||pendingPurchaseIntent||!allBeans.some(x=>x.id===id))return false;setSelected(id);setSelectedLotId("");setPurchaseError("");setLotSelectionError("");return true;}} lots={purchaseDataReady?beanLots:[]} detailsReady={purchaseDataReady} busy={saving} saveLock={saveLock} onBusy={setSaving} pending={beanDataReady&&pendingStoreReady?productPending:[]} onPending={setProductPending} oldPending={!!(pendingBeanRecords.length||pendingPurchaseRecords.length||pendingBeanIntent||pendingPurchaseIntent)} onPurchaseSaved={()=>setPurchaseRefresh(x=>x+1)}/>}
        {!active?<p className="empty-state large">구매 이력을 입력하려면 먼저 원두를 등록하고 선택해 주세요.</p>:<>
          <div className="selected-bean"><span>선택 원두</span><strong>{active.name}</strong></div>
          {beanEditSession&&repository&&loadedRepository===repository&&beans.some(row=>row.id===active.id)&&<BeanEditPanelCandidate disabled={!beanDataReady||repositoryLoading} session={beanEditSession} beanId={active.id} newOperationId={()=>crypto.randomUUID()} onSaved={()=>setBeanRefresh(x=>x+1)}/>}
          {flowMode==="ready"&&!pendingPurchaseIntent&&<p className="form-guidance">신규 구매는 위 등록 상품 선택 방식으로 저장합니다. 기존 구매 이력은 아래에서 확인할 수 있습니다.</p>}
          {flowMode==="checking"&&!pendingPurchaseIntent&&<p className="form-guidance">새 상품 저장 기능 확인 중 · 이전 요청 복구는 유지합니다.</p>}
          {(flowMode==="unavailable"||pendingPurchaseIntent)&&<>
          {repository?.listProductLibrary&&<p className="form-guidance">{pendingPurchaseIntent?"기존 저장 요청 복구 양식":"새 상품 저장 기능이 비활성 상태여서 기존 직접 구매 양식을 사용합니다. 상품명·판매처명은 필수입니다."}</p>}
          <div className="lot-info">
            <strong>기존 CoffeeLot 선택</strong>
            <p>선택한 LOT는 구매 기록에 함께 저장됩니다. 새 LOT 등록은 위 상품·LOT 관리에서 지원되는 경우 이용할 수 있습니다.</p>
            <span>{beanLots.length}개 기존 LOT</span>
            {beanLots.length===0?<p className="empty-state">현재 선택한 원두에 등록된 LOT가 없습니다. LOT 연결 없이 구매 기록을 입력할 수 있습니다.</p>:
              <div className="record-list">{beanLots.map((lot)=><button type="button" key={lot.id} disabled={pendingPurchaseIntent} className={"bean-row "+(selectedLotId===lot.id?"selected":"")} onClick={()=>selectExistingLot(lot.id)}>
                <span><strong>{lot.code||"LOT 코드 없음"}</strong><small>{[lot.harvestYear,lot.cropSeason,lot.variety,lot.process].filter(Boolean).join(" · ")||"추가 정보 없음"}</small></span>
                <span className="row-chevron">{selectedLotId===lot.id?"선택됨":"선택"}</span>
              </button>)}</div>}
            {selectedLot&&<p className="action-notice">연결할 LOT: {selectedLot.code||"LOT 코드 없음"} · 구매 저장 시 CoffeeLot 관계도 확인합니다.</p>}
            {selectedLotId&&<button type="button" className="secondary-action" disabled={pendingPurchaseIntent} onClick={()=>selectExistingLot("")}>LOT 선택 해제</button>}
            {lotSelectionError&&<p className="form-error" role="alert">{lotSelectionError}</p>}
          </div>
          <form className="entry-form" onSubmit={addPurchase}>
            <div className="form-grid two">
              <label>구매일 · 필수<input type="date" value={purchase.date} onChange={(event)=>setPurchase((current)=>({...current,date:event.target.value}))}/></label>
              <label>구매량 · 필수<div className="inline-input"><input inputMode="decimal" value={purchase.quantity} onChange={(event)=>setPurchase((current)=>({...current,quantity:event.target.value}))}/><select value={purchase.unit} onChange={(event)=>setPurchase((current)=>({...current,unit:event.target.value}))}><option value="g">g</option><option value="kg">kg</option></select></div></label>
            </div>
            <div className="form-grid two">
              <label>판매처명{repository?.listProductLibrary&&!pendingPurchaseIntent?" · 필수":""}<input value={purchase.seller} onChange={(event)=>setPurchase((current)=>({...current,seller:event.target.value}))}/></label>
              <label>상품명{repository?.listProductLibrary&&!pendingPurchaseIntent?" · 필수":""}<input value={purchase.product} onChange={(event)=>setPurchase((current)=>({...current,product:event.target.value}))}/></label>
            </div>
            <div className="form-grid two">
              <label>구매 가격<input inputMode="decimal" value={purchase.amount} onChange={(event)=>setPurchase((current)=>({...current,amount:event.target.value}))}/></label>
              <label>통화<select value={purchase.currency} onChange={(event)=>setPurchase((current)=>({...current,currency:event.target.value}))}><option value="KRW">KRW</option><option value="USD">USD</option><option value="EUR">EUR</option><option value="JPY">JPY</option></select></label>
            </div>
            <div className="form-grid two">
              <label>로스팅 날짜<input type="date" value={purchase.roastDate} onChange={(event)=>setPurchase((current)=>({...current,roastDate:event.target.value}))}/></label>
              <label>소비 권장기한<input type="date" value={purchase.bestBefore} onChange={(event)=>setPurchase((current)=>({...current,bestBefore:event.target.value}))}/></label>
            </div>
            {purchasePreview&&<div className="form-guidance" role="status"><strong>저장 전 구매량 확인: {purchasePreview.weightG.toLocaleString("ko-KR",{maximumFractionDigits:6})}g ({purchasePreview.weightKg.toLocaleString("ko-KR",{maximumFractionDigits:9})}kg)</strong>{purchasePreview.pricePer100!==null&&<p>100g당 {purchasePreview.pricePer100.toLocaleString("ko-KR",{maximumFractionDigits:2})} {purchase.currency}</p>}<small>입력한 수량·단위를 그대로 환산한 값입니다. 실제 구매량과 일치하는지 확인해 주세요.</small></div>}
            <label>메모<textarea rows={2} value={purchase.memo} onChange={(event)=>setPurchase((current)=>({...current,memo:event.target.value}))}/></label>
            {pendingPurchaseIntent&&<p className="form-guidance" role="status">이전 구매 저장 요청의 결과를 확인 중입니다. 원래 입력과 요청 ID를 그대로 사용합니다.</p>}{purchaseError&&<p className="form-error" role="alert">{purchaseError}</p>}
            {pendingPurchaseIntent&&purchaseIntent.current&&purchaseIntent.current.fingerprint!==JSON.stringify({beanId:selected,coffeeLotId:selectedLotId||null,date:purchase.date,quantity:Number(purchase.quantity),unit:purchase.unit,seller:purchase.seller,product:purchase.product,amount:purchase.amount,currency:purchase.currency,roastDate:purchase.roastDate,bestBefore:purchase.bestBefore,memo:purchase.memo})&&<button type="button" className="secondary-action" onClick={()=>{const intent=purchaseIntent.current!;setSelected(intent.beanId);setSelectedLotId(intent.coffeeLotId??"");setPurchase({...intent.input});setPurchaseError("원래 저장 요청 입력을 복원했습니다. 같은 요청 ID로 다시 확인할 수 있습니다.");}}>이전 구매 요청 입력 복원</button>}
            <button className="primary-action" disabled={!repository||!pendingStore||!pendingStoreReady||pendingPurchaseRecords.length>0&&!pendingPurchaseIntent||productPending.length>0&&!pendingPurchaseIntent||saving||repositoryLoading||!purchaseDataReady}>{saving?"저장 중…":"구매 이력 저장"}</button>
          </form></>}
          <div className="record-list"><div className="list-heading">구매 기록 <span>{records.length}</span></div>
            {records.map((record)=>{const metrics=purchaseMetrics(record);return <article className="purchase-row" key={record.id}><div><strong>{record.product||"구매 상품"}</strong><small>{record.date} · {record.seller||"판매처 미입력"}{record.roastDate?" · 로스팅 "+record.roastDate:""}{record.bestBefore?" · 권장기한 "+record.bestBefore:""}{record.memo?" · "+record.memo:""}</small>{record.coffeeLotId&&<small>LOT 연결: {record.coffeeLotId}</small>}{metrics.roastDays!==null&&<small>로스팅 후 {metrics.roastDays}일</small>}{metrics.purchaseDays!==null&&<small>구매 후 {metrics.purchaseDays}일</small>}{metrics.bestBeforeDays!==null&&<small>{metrics.bestBeforeDays>=0?"권장기한까지 "+metrics.bestBeforeDays+"일":"권장기한 "+Math.abs(metrics.bestBeforeDays)+"일 경과"}</small>}</div><div className="purchase-value">{record.quantity} {record.unit}{record.amount!==""&&<small>{Number(record.amount).toLocaleString()} {record.currency}</small>}{metrics.pricePer100!==null&&<small>100g당 {metrics.pricePer100.toLocaleString("ko-KR",{maximumFractionDigits:2})} {record.currency}</small>}</div></article>})}
          </div>
        </>}
      </section>}
    </div>
  </div>;
}
