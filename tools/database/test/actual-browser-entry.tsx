// Test-only entry. Never imported by production application or build.
import React,{useState} from "react";
import {createRoot} from "react-dom/client";
import {AuthProvider,useAuth} from "../../../src/auth/AuthProvider";
import {firebaseAuth,firebaseDemoEmulatorEnabled} from "../../../src/firebase";
import {runtimeBase,type StartReceipt} from "../../../src/features/brewmotion/actualBrewRuntime";
import ActualBrewMotionPage from "../../../src/features/brewmotion/ActualBrewMotionPage";
import {productionScreenEnabled} from "../../../src/features/slice1/productionScreenRepository";
import {Slice1RuntimeProvider,useSlice1Runtime} from "../../../src/features/slice1/Slice1RuntimeProvider";
import RecipesPage from "../../../src/features/recipes/RecipesPage";
import BrewIQPage from "../../../src/features/brewiq/BrewIQPage";
import type {AnalysisDraft} from "../../../src/features/brewiq/analysisDraft";
import OwnerLibraryPanel from "../../../src/features/brewlog/OwnerLibraryPanel";
if(!import.meta.env.DEV||!firebaseDemoEmulatorEnabled||location.hostname!=="127.0.0.1"||runtimeBase()!=="https://brewmap-runtime.invalid"||!productionScreenEnabled())throw Error("TEST_ONLY_ENTRY");
function Fixture(){
 const {user,loading,login}=useAuth(),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[start,setStart]=useState<StartReceipt|null>(null),[error,setError]=useState(""),[library,setLibrary]=useState(false),[draft,setDraft]=useState<AnalysisDraft|null>(null);
 const runtime=useSlice1Runtime();
 if(loading)return <p>인증 확인 중</p>;
 if(!user)return <form onSubmit={e=>{e.preventDefault();void login(email,password).catch(()=>setError("시험 로그인 실패"));}}><label>시험 이메일<input value={email} onChange={e=>setEmail(e.target.value)}/></label><label>시험 비밀번호<input type="password" value={password} onChange={e=>setPassword(e.target.value)}/></label><button>시험 로그인</button>{error&&<p role="alert">{error}</p>}</form>;
 return <><p data-testid="test-uid">{user.uid}</p><p data-testid="test-repository-ready">{runtime.repository?"READY":runtime.loading?"LOADING":runtime.error?"ERROR":"UNAVAILABLE"}</p>{library?<OwnerLibraryPanel user={user} kind="results"/>:start?<ActualBrewMotionPage start={start} onReturn={()=>setStart(null)} onOpenBrewLog={()=>setLibrary(true)}/>:draft?<BrewIQPage draft={draft} onActualMotion={setStart}/>:<RecipesPage repository={runtime.repository} pendingStore={runtime.pendingStore} repositoryLoading={runtime.loading} repositoryError={runtime.error} user={user} onAnalyze={setDraft}/>}{error&&<p role="alert">{error}</p>}</>;
}
createRoot(document.getElementById("root")!).render(<AuthProvider><Slice1RuntimeProvider><Fixture/></Slice1RuntimeProvider></AuthProvider>);