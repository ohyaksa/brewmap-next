import type {TasteReference} from "./features/brewiq/basicTastePreview";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from "firebase/auth";
import LoginPage from "./auth/LoginPage";
import MemberLoginForm from "./auth/MemberLoginForm";
import {signInDemoMember} from "./auth/memberLoginCandidate";
import { useAuth } from "./auth/AuthProvider";
import AccountActorStatus from "./auth/AccountActorStatus";
import { firebaseAuth, firebaseDemoEmulatorEnabled } from "./firebase";
import { useSlice1Runtime } from "./features/slice1/Slice1RuntimeProvider";
import { isPageId, navigationItems, type PageId } from "./lib/navigation";
import BeansPage from "./features/beans/BeansPage";
import {createIsolatedBeanEditSession} from "./features/beans/beanEditSessionCandidate";
import {createRuntimeIntegrityDispatchCandidate} from "./features/beans/runtimeIntegrityDispatchCandidate";
import {createCoherentPurchaseReadView,createCoherentPurchaseRepository,coherentPurchaseForms} from "./features/beans/coherentPurchaseReadCandidate";
import {createIsolatedCorrectionSession,type IsolatedCorrectionSession} from "./features/beans/purchaseCorrectionSessionCandidate";
import {createFirebaseAuthScopedSlice1PendingOperationStore} from "./features/slice1/slice1-pending-operation-store";
import RecipesPage from "./features/recipes/RecipesPage";
import BrewMotionPage from "./features/brewmotion/BrewMotionPage";
import ActualBrewMotionPage from "./features/brewmotion/ActualBrewMotionPage";
import type {PurchasedBrewSelection} from "./features/brewmotion/purchasedBrewSelection";
import type {StartReceipt,CancelReceipt,RuntimeSelection,RestoredRuntimePlan} from "./features/brewmotion/actualBrewRuntime";
import BrewIQPage from "./features/brewiq/BrewIQPage";
import {explicitRecipeDripper,type AnalysisDraft} from "./features/brewiq/analysisDraft";
import type {MotionPreview} from "./features/brewmotion/planMotionPreview";
import BrewLogPage from "./features/brewlog/BrewLogPage";
import RuntimeDiagnosticPanel from "./features/brewlog/RuntimeDiagnosticPanel";
import DeviceBackupPanel from "./features/brewlog/DeviceBackupPanel";
import OwnerLibraryPanel, {ownerLibraryConfigured} from "./features/brewlog/OwnerLibraryPanel";
import LegacyPreservationPanel from "./features/brewlog/LegacyPreservationPanel";
import QuickBrewHome from "./features/dashboard/QuickBrewHome";
import {calibrationPlan,saveLocalObservation,type LocalObservation} from "./features/brewiq/localCalibration";
import {markQuickGuideBrewed,type QuickBean} from "./features/dashboard/quickBrew";
import type {PlanReview} from "./features/brewiq/fullPlanReview";
import type {EstimateDripper} from "./features/brewiq/pourResearchEstimate";

const pageCopy: Record<PageId, { title: string; description: string }> = {
  dashboard: { title: "나의 커피 워크스페이스", description: "원두와 용량을 선택하고 바로 추출하세요." },
  beans: { title: "원두 관리", description: "Bean Master와 구매 이력을 연결해 관리합니다." },
  recipes: { title: "추출 레시피", description: "드리퍼와 원두에 맞는 나만의 레시피를 관리합니다." },
  brewlog: { title: "추출 기록", description: "실제 추출 과정과 결과, 커피 노트를 축적합니다." },
  brewiq: { title: "BrewIQ", description: "질량수지, 미보정 추출 예측 및 실측값을 구분합니다." },
  vault: { title: "BrewVault", description: "커피 데이터를 안전하게 백업하고 복구합니다." },
  brewmotion: { title: "BrewMotion", description: "3D 브루잉 장면을 시각화하고 드리퍼를 선택합니다." }
};

// An explicit test entry may supply a local dispatch; the normal main.tsx
// supplies nothing. No production endpoint, flag or credentials are introduced.
const noSubscribe=()=>()=>{};const noWriteState=()=>0;
type IsolatedBeanEdit = {enabled:boolean;dispatch:(request:Request)=>Promise<Response>};
type IsolatedPurchaseCorrection = {enabled:boolean;dispatch:(request:Request)=>Promise<Response>};
export default function App({isolatedBeanEdit,isolatedPurchaseCorrection,isolatedRuntimeIntegrity}: {isolatedBeanEdit?:IsolatedBeanEdit;isolatedPurchaseCorrection?:IsolatedPurchaseCorrection;isolatedRuntimeIntegrity?:{enabled:boolean;dispatch:(request:Request)=>Promise<Response>}} = {}) {
  const [page, setPage] = useState<PageId>("dashboard");
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton=useRef<HTMLButtonElement>(null),closeMenuButton=useRef<HTMLButtonElement>(null);
  const sidebar=useRef<HTMLElement>(null);
  const [mobileMenu,setMobileMenu]=useState(()=>typeof window.matchMedia==="function"&&window.matchMedia("(max-width:640px)").matches);
  useEffect(()=>{if(typeof window.matchMedia!=="function")return;const media=window.matchMedia("(max-width:640px)");const change=()=>{setMobileMenu(media.matches);setMenuOpen(false);};media.addEventListener("change",change);return()=>media.removeEventListener("change",change);},[]);
  useEffect(()=>{if(!menuOpen||!mobileMenu)return;closeMenuButton.current?.focus();const previous=document.body.style.overflow;document.body.style.overflow="hidden";function key(e:KeyboardEvent){if(e.key==="Escape"){e.preventDefault();setMenuOpen(false);menuButton.current?.focus();}else if(e.key==="Tab"){const items=Array.from(sidebar.current?.querySelectorAll<HTMLButtonElement>("button:not([disabled])")??[]);const first=items[0],last=items.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}}document.addEventListener("keydown",key);return()=>{document.body.style.overflow=previous;document.removeEventListener("keydown",key);};},[menuOpen,mobileMenu]);
  useEffect(()=>{window.scrollTo({top:0,behavior:"auto"});},[page]);
  function closeMenu(){setMenuOpen(false);menuButton.current?.focus();}
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const { user, loading, logout } = useAuth();
  const slice1 = useSlice1Runtime();
  const uid=user?.uid??null;
  const runtimeDispatch=useMemo(()=>import.meta.env.DEV&&firebaseDemoEmulatorEnabled&&isolatedRuntimeIntegrity?.enabled&&["localhost","127.0.0.1","[::1]"].includes(window.location.hostname)?createRuntimeIntegrityDispatchCandidate(isolatedRuntimeIntegrity.dispatch):undefined,[isolatedRuntimeIntegrity?.dispatch,isolatedRuntimeIntegrity?.enabled,firebaseDemoEmulatorEnabled]);
  const beanPort=isolatedRuntimeIntegrity?{enabled:!!runtimeDispatch,dispatch:runtimeDispatch}:isolatedBeanEdit;
  const purchasePort=isolatedRuntimeIntegrity?{enabled:!!runtimeDispatch,dispatch:runtimeDispatch}:isolatedPurchaseCorrection;
  const isolatedDispatch=import.meta.env.DEV&&firebaseDemoEmulatorEnabled&&
    ["localhost","127.0.0.1","[::1]"].includes(window.location.hostname)&&
    beanPort?.enabled===true&&!loading&&!slice1.loading&&!slice1.error&&slice1.repository&&
    uid&&firebaseAuth?.currentUser?.uid===uid?beanPort.dispatch:undefined;
  // A retained session cannot send subsequent requests after the gate, account
  // or repository changes. The server independently checks ownership per call.
  const scope=useMemo(()=>({uid,dispatch:isolatedDispatch,repository:slice1.repository}),[uid,isolatedDispatch,slice1.repository]);
  const editScope=useRef<typeof scope|null>(scope);
  editScope.current=scope;
  useEffect(()=>{editScope.current=scope;return()=>{if(editScope.current===scope)editScope.current=null;};},[scope]);
  const beanEditSession=useMemo(()=>{
    if(!uid||!isolatedDispatch||!slice1.repository)return undefined;
    const currentUid=()=>editScope.current===scope?firebaseAuth?.currentUser?.uid??null:null;
    return createIsolatedBeanEditSession({mode:"isolated_bean_edit_test",uid,currentUid,
      getToken:async()=>{const current=firebaseAuth?.currentUser;if(!current||currentUid()!==uid)throw Error("BEAN_EDIT_AUTH_SCOPE_CHANGED");return current.getIdToken();},
      dispatch:isolatedDispatch});
  },[uid,isolatedDispatch,slice1.repository,scope]);
  // The correction rehearsal owns its purchase display and pending namespace.
  // Never fall back to original-only purchase or stock reads inside it.
  const correctionLocal=import.meta.env.DEV&&firebaseDemoEmulatorEnabled&&["localhost","127.0.0.1","[::1]"].includes(window.location.hostname);
  const correctionLatch=useRef<string|null>(null);
  if(correctionLatch.current!==uid)correctionLatch.current=null;
  if(correctionLocal&&uid&&purchasePort!==undefined)correctionLatch.current=uid;
  const correctionView=correctionLocal&&(purchasePort!==undefined||!!uid&&correctionLatch.current===uid);
  const correctionDispatch=correctionView&&purchasePort?.enabled===true&&
    !loading&&!slice1.loading&&!slice1.error&&slice1.repository&&uid&&firebaseAuth?.currentUser?.uid===uid
    ?purchasePort.dispatch:undefined;
  const correctionScope=useMemo(()=>({uid,dispatch:correctionDispatch,repository:slice1.repository,ordinaryStore:slice1.pendingStore}),[uid,correctionDispatch,slice1.repository,slice1.pendingStore]);
  const correctionScopeRef=useRef<typeof correctionScope|null>(correctionScope);
  correctionScopeRef.current=correctionScope;
  const [correctionState,setCorrectionState]=useState<{scope:typeof correctionScope;session:IsolatedCorrectionSession}|null>(null);
  useEffect(()=>{
    correctionScopeRef.current=correctionScope;
    setCorrectionState(null);
    if(!uid||!correctionDispatch||!firebaseAuth||!correctionScope.repository)return;
    const currentUid=()=>correctionScopeRef.current===correctionScope?firebaseAuth?.currentUser?.uid??null:null;
    try{
      // Dedicated namespace: never place correction intents in the normal
      // demo/production purchase-create pending store.
      const store=createFirebaseAuthScopedSlice1PendingOperationStore({namespace:"correction-candidate",
        auth:{get currentUser(){const current=firebaseAuth?.currentUser;return current&&currentUid()===uid?current:null;}}});
      const session=createIsolatedCorrectionSession({mode:"isolated_test",uid,currentUid,store,dispatch:correctionDispatch,
        externalPending:async()=>!!correctionScope.ordinaryStore&&(await correctionScope.ordinaryStore.listRecoverable()).some(row=>["purchase.create","purchase.selected.create","bean.create","product.create","product.profile.append","lot.create"].includes(row.request.kind)),
        getToken:async()=>{const current=firebaseAuth?.currentUser;if(!current||currentUid()!==uid)throw Error("CORRECTION_AUTH_SCOPE_CHANGED");return current.getIdToken();}});
      setCorrectionState({scope:correctionScope,session});
      return()=>{if(correctionScopeRef.current===correctionScope)correctionScopeRef.current=null;void store.close();};
    }catch{/* unavailable scoped recovery storage: no edit session or fallback */}
  },[correctionScope,correctionDispatch,uid]);
  const purchaseCorrectionSession=correctionState?.scope===correctionScope?correctionState.session:undefined;
  const purchaseWriteState=useSyncExternalStore(purchaseCorrectionSession?.subscribe??noSubscribe,purchaseCorrectionSession?.getWriteState??noWriteState,noWriteState);
  const [purchaseReadEpoch,setPurchaseReadEpoch]=useState(0);
  const invalidatePurchaseRead=useMemo(()=>()=>setPurchaseReadEpoch(v=>v+1),[]);
  // A view is invalid as soon as account, page, write generation or explicit
  // freshness request changes. All consumers share its verified read promise.
  const readScope=useMemo(()=>({session:purchaseCorrectionSession,uid,page,purchaseWriteState,purchaseReadEpoch,correctionView}),[purchaseCorrectionSession,uid,page,purchaseWriteState,purchaseReadEpoch,correctionView]);
  const readScopeRef=useRef<typeof readScope|null>(readScope);readScopeRef.current=readScope;
  useEffect(()=>{readScopeRef.current=readScope;return()=>{if(readScopeRef.current===readScope)readScopeRef.current=null;};},[readScope]);
  const purchaseView=useMemo(()=>correctionView?createCoherentPurchaseReadView(purchaseCorrectionSession,()=>readScopeRef.current===readScope&&firebaseAuth?.currentUser?.uid===uid):undefined,[readScope,purchaseCorrectionSession,uid,correctionView]);
  const coherentRepository=useMemo(()=>purchaseView&&slice1.repository?createCoherentPurchaseRepository(slice1.repository,purchaseView):slice1.repository,[slice1.repository,purchaseView]);
  const freshPurchaseRows=useMemo(()=>purchaseView?async()=>coherentPurchaseForms(await purchaseView.fresh()):undefined,[purchaseView]);
  const current = pageCopy[page];
  const [analysisTransfer,setAnalysisTransfer]=useState<{uid:string;draft:AnalysisDraft;revision:number;initialPlan?:PlanReview;initialDevice?:EstimateDripper;initialTasteReference?:TasteReference;runtimeSelection?:RuntimeSelection}|null>(null);
  const analysisDraft=user&&analysisTransfer?.uid===user.uid?analysisTransfer.draft:null;
  const [motionTransfer,setMotionTransfer]=useState<{uid:string;preview:MotionPreview;quickGuide?:boolean;guideBeanKey?:string;guideId?:string}|null>(null);
  const motionPreview=user&&motionTransfer?.uid===user.uid?motionTransfer.preview:null;
  const [actualTransfer,setActualTransfer]=useState<{uid:string;start:StartReceipt}|null>(null);
  const actualStart=user&&actualTransfer?.uid===user.uid?actualTransfer.start:null;
  const [actualDepartureSafe,setActualDepartureSafe]=useState(false);
  const canLeaveActual=()=>!actualStart||page!=="brewmotion"||actualDepartureSafe||window.confirm("실제 추출 화면을 벗어나도 서버 타이머가 자동 종료되지는 않습니다. 추출 종료와 기록 저장을 확인하셨나요? 이동하시겠습니까?");
  function restoreRuntimeDraft({plan,selection}:RestoredRuntimePlan){
    if(!user||firebaseAuth?.currentUser?.uid!==user.uid||plan.status!=="ANALYSIS_ONLY"||plan.executionEligible!==false)return;
    const device:EstimateDripper|undefined=selection.deviceId==="DEV-BLUE-BOTTLE-DRIPPER"?"bluebottle":selection.deviceId==="DEV-HARIO-V60-CLASSIC"?"hario":selection.deviceId.startsWith("DEV-KALITA-WAVE-")?"kalita":undefined;
    setAnalysisTransfer(previous=>({uid:user.uid,draft:plan.analysis,initialPlan:plan,initialDevice:device,runtimeSelection:selection,revision:(previous?.revision??0)+1}));
  }
  function openActualMotion(start:StartReceipt,plan?:PlanReview,deviceId?:string,beanId?:string,purchased?:PurchasedBrewSelection){if(!user||firebaseAuth?.currentUser?.uid!==user.uid||start.receipt.status!=="COMMITTED")return;if(plan&&deviceId&&beanId)restoreRuntimeDraft({plan,selection:{deviceId,beanId,...(purchased?{purchased}:{})}});else setAnalysisTransfer(null);setActualDepartureSafe(false);setActualTransfer({uid:user.uid,start});setMotionTransfer(null);setPage("brewmotion");setMenuOpen(false);}

  useEffect(()=>{setMenuOpen(false);setActualDepartureSafe(false);setAnalysisTransfer(previous=>previous?.uid===user?.uid?previous:null);setMotionTransfer(previous=>previous?.uid===user?.uid?previous:null);setActualTransfer(previous=>previous?.uid===user?.uid?previous:null);},[user?.uid]);

  function returnAfterCancel(receipt:Pick<CancelReceipt,"status"|"sessionId">){
    if(!user||firebaseAuth?.currentUser?.uid!==user.uid||actualTransfer?.uid!==user.uid||receipt.status!=="CANCELLED"||receipt.sessionId!==actualStart?.receipt.sessionId)return;
    setActualTransfer(null);setMotionTransfer(null);setActualDepartureSafe(false);setPage("brewiq");setMenuOpen(false);
  }
  const showingAnalysisPreview=page==="brewmotion"&&!!motionPreview&&motionTransfer?.quickGuide!==true;
  function returnToAnalysis(){
    if(!canLeaveActual()){closeMenu();return;}
    setMotionTransfer(null);
    setActualTransfer(null);
    setActualDepartureSafe(false);
    setPage("brewiq");
    setMenuOpen(false);
  }
  function navigate(value: string) {
    if (isPageId(value)) {
      if(value===page){setMenuOpen(false);return;}
      if(value==="brewiq"&&page==="brewmotion"){returnToAnalysis();return;}
      if(!canLeaveActual()){closeMenu();return;}
      setAnalysisTransfer(null);setMotionTransfer(null);setActualTransfer(null);setPage(value);}
    setMenuOpen(false);
  }
  function analyzeRecipe(draft:AnalysisDraft){
    if(!user)return;
    setAnalysisTransfer(previous=>({uid:user.uid,draft,initialDevice:draft.brewMethod==="POUR_OVER"?explicitRecipeDripper(draft.rawBrewMethod):undefined,revision:(previous?.revision??0)+1}));setPage("brewiq");setMenuOpen(false);
  }
  function analyzeQuickPlan(plan:PlanReview,device:EstimateDripper,tasteReference?:TasteReference){
    if(!user||plan.status!=="ANALYSIS_ONLY"||plan.executionEligible!==false)return;
    setAnalysisTransfer(previous=>({uid:user.uid,draft:plan.analysis,initialPlan:plan,initialDevice:device,initialTasteReference:tasteReference,revision:(previous?.revision??0)+1}));setPage("brewiq");setMenuOpen(false);
  }
  function previewMotion(preview:MotionPreview,quickGuide=false,bean?:QuickBean){
    if(!user||preview.kind!=="LOCAL_PLAN_PREVIEW"||preview.executionEligible!==false)return;
    setActualTransfer(null);setMotionTransfer({uid:user.uid,preview,quickGuide,...(quickGuide&&bean?{guideBeanKey:bean.key,guideId:crypto.randomUUID()}:{} )});setPage("brewmotion");setMenuOpen(false);
  }
  function saveGuideObservation(row:LocalObservation){
    if(!user||firebaseAuth?.currentUser?.uid!==user.uid||motionTransfer?.uid!==user.uid||!motionTransfer.quickGuide||!motionTransfer.guideId||!motionTransfer.guideBeanKey||row.id!==motionTransfer.guideId||JSON.stringify(row.plan)!==JSON.stringify(calibrationPlan(motionTransfer.preview,motionTransfer.guideBeanKey)))throw Error("현재 안내 계획을 확인하지 못했습니다.");
    saveLocalObservation(user.uid,row,localStorage);
  }
  function confirmGuideBrewed(){
    if(!user||firebaseAuth?.currentUser?.uid!==user.uid||motionTransfer?.uid!==user.uid||!motionTransfer.quickGuide||!motionTransfer.guideId||!motionTransfer.guideBeanKey)throw Error("현재 계정의 안내를 확인하지 못했습니다.");
    markQuickGuideBrewed(user.uid,motionTransfer.guideId,motionTransfer.guideBeanKey,localStorage);
  }
  async function authenticate(mode: "signin" | "signup", event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!firebaseAuth) return;
    setAuthBusy(true);
    setAuthError("");
    try {
      if (mode === "signup") await createUserWithEmailAndPassword(firebaseAuth, email.trim(), password);
      else await signInWithEmailAndPassword(firebaseAuth, email.trim(), password);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "Auth Emulator 인증에 실패했습니다.");
    } finally {
      setAuthBusy(false);
    }
  }
  async function leaveDemo() {
    if (firebaseAuth) await signOut(firebaseAuth);
  }

  if (loading) {
    return <main className="auth-page"><section className="auth-card auth-loading">BrewMap 인증 상태를 확인하고 있습니다...</section></main>;
  }
  if (!user && !firebaseDemoEmulatorEnabled) return <LoginPage />;

  return <div className="app-shell">
    {menuOpen&&mobileMenu&&<div className="mobile-menu-scrim" onClick={closeMenu} aria-hidden="true"/>}
    <aside ref={sidebar} id="main-navigation" className={"sidebar " + (menuOpen ? "sidebar-open" : "")} inert={mobileMenu&&!menuOpen} role={mobileMenu&&menuOpen?"dialog":undefined} aria-modal={mobileMenu&&menuOpen?true:undefined} aria-label="BrewMap 주 메뉴">
      {mobileMenu&&<button ref={closeMenuButton} type="button" className="mobile-menu-close" onClick={closeMenu} aria-label="메뉴 닫기">닫기 ×</button>}
      <div className="brand"><div className="brand-mark">B</div><div><strong>BrewMap</strong><span>PERSONAL COFFEE OS</span></div></div>
      <nav aria-label="주 메뉴">
        {["워크스페이스", "커피 데이터", "도구"].map((group) => <section className="nav-group" key={group}>
          <p>{group}</p>
          {navigationItems.filter((item) => item.group === group).map((item) => <button className={"nav-item " + (page === item.id ? "active" : "")} key={item.id} onClick={() => navigate(item.id)} aria-current={page===item.id?"page":undefined} type="button"><span className="nav-dot" />{item.label}</button>)}
        </section>)}
      </nav>
      <div className="sidebar-bottom"><span className="version-tag">BM NEXT · v{__APP_VERSION__}</span><span className="sidebar-caption">기록하고, 추출하고, 발견하다.</span></div>
    </aside>
    <main className="main-area" inert={mobileMenu&&menuOpen}>
      <header className="topbar">
        <button ref={menuButton} className="menu-toggle" onClick={() => setMenuOpen((open) => !open)} type="button" aria-label="메뉴 열기" aria-expanded={menuOpen} aria-controls="main-navigation">☰</button>
        <div className="breadcrumb">BrewMap <span>/</span> {current.title}</div>
        <div className="account-area">{user ? <><span className="account-email">{firebaseDemoEmulatorEnabled&&/^id-[0-9a-f]+@brewmap\.local$/.test(user.email??"")?"Demo 회원":user.email??"Google 계정"}</span>{!firebaseDemoEmulatorEnabled && <button className="logout-action" type="button" onClick={() => {if(canLeaveActual())void logout();}}>로그아웃</button>}</> : <span className="account-email">LOCAL DEMO</span>}</div>
      </header>
      <div className="content">
        {user&&<AccountActorStatus key={"account-status-"+user.uid} user={user}/>}
        {firebaseDemoEmulatorEnabled && <section className="data-panel demo-auth-panel">
          <div className="panel-heading"><div><p className="eyebrow">LOCAL AUTH EMULATOR</p><h2>Demo Emulator 로그인</h2></div><span className="count-pill">운영 Firebase 미사용</span></div>
          {user ? <div className="form-actions"><span>인증 UID: {user.uid}</span><button className="secondary-action" type="button" onClick={leaveDemo}>로그아웃</button><button className="secondary-action" type="button" onClick={slice1.retry}>소유자 연결 재확인</button></div> :
            <form className="entry-form" onSubmit={(event) => authenticate("signin", event)}>
              <div className="form-grid two">
                <label>이메일<input type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
                <label>비밀번호<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
              </div>
              {authError && <p className="form-error" role="alert">{authError}</p>}
              <div className="form-actions"><button className="primary-action" type="submit" disabled={authBusy}>로그인</button><button className="secondary-action" type="button" disabled={authBusy || !firebaseAuth} onClick={async () => {
                if (!firebaseAuth) return;
                setAuthBusy(true); setAuthError("");
                try { await createUserWithEmailAndPassword(firebaseAuth, email.trim(), password); }
                catch (error) { setAuthError(error instanceof Error ? error.message : "계정 생성에 실패했습니다."); }
                finally { setAuthBusy(false); }
              }}>Demo 계정 생성</button></div>
              <p className="form-guidance">계정 생성 후 Demo IdentityCrosswalk / USER_ACCOUNT 시드를 별도 실행해야 저장 권한이 열립니다.</p>
            </form>}
          {!user&&<MemberLoginForm disabled={authBusy} signIn={async(id,pwd)=>{setAuthBusy(true);setAuthError("");try{await signInDemoMember(firebaseAuth,id,pwd,signInWithEmailAndPassword);}finally{setAuthBusy(false);}}}/>}
          {user && slice1.loading && <p className="form-guidance">소유자 연결 확인 중입니다.</p>}
          {user && slice1.error && <p className="form-error" role="alert">{slice1.error}</p>}
        </section>}
        <div className={"page-heading"+(page==="dashboard"&&user?" quick-dashboard-heading":"")}><div><p className="eyebrow">BREWMAP NEXT / {page.toUpperCase()}</p><h1>{current.title}</h1><p className="page-description">{current.description}</p></div><div className="today-chip">MY COFFEE JOURNAL</div></div>
        {(page==="brewiq"||showingAnalysisPreview)&&<div hidden={showingAnalysisPreview}>
          <BrewIQPage
            key={(user?.uid??"signed-out")+":"+(analysisDraft?analysisTransfer?.revision??0:0)}
            draft={analysisDraft}
            initialPlan={analysisDraft?analysisTransfer?.initialPlan:undefined}
            initialDevice={analysisDraft?analysisTransfer?.initialDevice:undefined}
            initialTasteReference={analysisDraft?analysisTransfer?.initialTasteReference:undefined}
            initialRuntimeSelection={analysisDraft?analysisTransfer?.runtimeSelection:undefined}
            purchaseRepository={correctionView?coherentRepository:undefined}
            freshPurchaseRows={freshPurchaseRows} onPurchaseRefresh={correctionView?invalidatePurchaseRead:undefined}
            onRestoreRuntimePlan={user?restoreRuntimeDraft:undefined}
            onPreviewMotion={user?previewMotion:undefined}
            onActualMotion={user?openActualMotion:undefined}
          />
        </div>}
        {page === "beans" ? <>{user&&<><OwnerLibraryPanel key={"beans-"+user.uid} user={user} kind="beans"/>{!correctionView&&<OwnerLibraryPanel key={"purchases-"+user.uid} user={user} kind="purchases"/>}</>}<BeansPage key={user?.uid ?? "signed-out"} repository={slice1.repository} pendingStore={slice1.pendingStore} repositoryLoading={slice1.loading} repositoryError={slice1.error} beanEditSession={beanEditSession} correctionView={correctionView} purchaseCorrectionSession={purchaseCorrectionSession} purchaseView={purchaseView} onPurchaseViewRefresh={invalidatePurchaseRead} /></> : page === "recipes" ? <>{user&&<OwnerLibraryPanel key={"recipes-"+user.uid} user={user} kind="recipes"/>}<RecipesPage key={user?.uid ?? "signed-out"} repository={slice1.repository} pendingStore={slice1.pendingStore} repositoryLoading={slice1.loading} repositoryError={slice1.error} onAnalyze={user?analyzeRecipe:undefined} user={user} /></> : page === "brewmotion" ? (actualStart?<ActualBrewMotionPage key={actualStart.receipt.sessionId} start={actualStart} onSafeToLeave={setActualDepartureSafe} onCancelled={returnAfterCancel} onReturn={returnToAnalysis} onOpenBrewLog={ownerLibraryConfigured()?()=>navigate("brewlog"):undefined}/>:<BrewMotionPage key={user?.uid??"signed-out"} preview={motionPreview} quickGuide={!!motionPreview&&motionTransfer?.quickGuide===true} onConfirmBrew={motionTransfer?.quickGuide?confirmGuideBrewed:undefined} onReturnHome={()=>navigate("dashboard")} onReturnToAnalysis={showingAnalysisPreview?returnToAnalysis:undefined} observationId={motionPreview&&motionTransfer?.quickGuide?motionTransfer.guideId:undefined} observationBeanKey={motionPreview&&motionTransfer?.quickGuide?motionTransfer.guideBeanKey:undefined} onSaveObservation={motionPreview&&motionTransfer?.quickGuide?saveGuideObservation:undefined} />) : page === "brewiq" ? null : page === "brewlog" ? <BrewLogPage key={user?.uid ?? "signed-out"} user={user} /> : page === "dashboard" && user ? <QuickBrewHome key={user.uid} user={user} repository={coherentRepository} purchaseView={purchaseView} repositoryLoading={slice1.loading} repositoryError={slice1.error} onNavigate={navigate} onPreview={(p,bean)=>previewMotion(p,true,bean)} onEdit={analyzeQuickPlan}/> : page === "dashboard" ? <>
          <section className="welcome-panel"><div><p className="eyebrow light">YOUR COFFEE, ORGANIZED</p><h2>좋은 커피 경험을<br />차곡차곡 기록하세요.</h2><p>원두부터 구매, 레시피, 추출 노트까지 하나의 흐름으로 관리합니다.</p></div><div className="cup-art" aria-hidden="true"><div className="cup-steam">～</div><div className="cup">B</div><div className="cup-shadow" /></div></section>
          <section className="summary-grid">
            <article className="summary-card"><span>BEAN MASTER</span><strong>원두 관리</strong><p>원두 기본 정보와 구매 로트를 연결합니다.</p><button onClick={() => navigate("beans")} type="button">원두 관리 열기 ↗</button></article>
            <article className="summary-card"><span>BREW RECIPES</span><strong>레시피 관리</strong><p>나에게 맞는 추출 조건을 저장합니다.</p><button onClick={() => navigate("recipes")} type="button">레시피 열기 ↗</button></article>
            <article className="summary-card"><span>BREW LOG</span><strong>추출 기록</strong><p>추출 결과와 감각 평가를 축적합니다.</p><button onClick={() => navigate("brewlog")} type="button">기록 열기 ↗</button></article>
          </section>
        </> : page==="vault"&&user ? <><DeviceBackupPanel key={user.uid} user={user}/><LegacyPreservationPanel/></> : <section className="placeholder-panel"><div className="placeholder-icon">05</div><div><p className="eyebrow">IMPLEMENTATION QUEUE</p><h2>{current.title} 화면 기반 준비 완료</h2><p>공통 앱 프레임에 연결된 화면입니다. 실제 데이터 입력과 저장 기능은 기존 데이터 구조 및 승인된 계약을 확인한 뒤 순서대로 구현합니다.</p></div></section>}
        {page==="vault"&&user&&!firebaseDemoEmulatorEnabled&&window.location.origin==="https://ohyaksa.github.io"&&<RuntimeDiagnosticPanel key={user.uid} user={user}/>}
        <footer className="content-footer"><span>BREWMAP NEXT v{__APP_VERSION__}</span><span>생성일시 {__BUILD_DATETIME__} KST</span></footer>
      </div>
    </main>
  </div>;
}
