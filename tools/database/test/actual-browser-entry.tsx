// Test-only entry. Never imported by production application or build.
import React,{useState} from "react";
import {createRoot} from "react-dom/client";
import {AuthProvider,useAuth} from "../../../src/auth/AuthProvider";
import {firebaseAuth,firebaseDemoEmulatorEnabled} from "../../../src/firebase";
import {browserStart,runtimeBase,type StartReceipt} from "../../../src/features/brewmotion/actualBrewRuntime";
import ActualBrewMotionPage from "../../../src/features/brewmotion/ActualBrewMotionPage";
import OwnerLibraryPanel from "../../../src/features/brewlog/OwnerLibraryPanel";
if(!import.meta.env.DEV||!firebaseDemoEmulatorEnabled||location.hostname!=="127.0.0.1"||runtimeBase()!=="https://brewmap-runtime.invalid")throw Error("TEST_ONLY_ENTRY");
function Fixture(){
 const {user,loading,login}=useAuth(),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[start,setStart]=useState<StartReceipt|null>(null),[error,setError]=useState(""),[library,setLibrary]=useState(false);
 if(loading)return <p>인증 확인 중</p>;
 if(!user)return <form onSubmit={e=>{e.preventDefault();void login(email,password).catch(()=>setError("시험 로그인 실패"));}}><label>시험 이메일<input value={email} onChange={e=>setEmail(e.target.value)}/></label><label>시험 비밀번호<input type="password" value={password} onChange={e=>setPassword(e.target.value)}/></label><button>시험 로그인</button>{error&&<p role="alert">{error}</p>}</form>;
 return <><p data-testid="test-uid">{user.uid}</p>{library?<OwnerLibraryPanel user={user} kind="results"/>:start?<ActualBrewMotionPage start={start} onReturn={()=>setStart(null)} onOpenBrewLog={()=>setLibrary(true)}/>:<button onClick={()=>void browserStart(firebaseAuth!,user.uid,runtimeBase()!).resume().then(setStart).catch(()=>setError("시험 세션 복구 실패"))}>시험 확정 세션 복구</button>}{error&&<p role="alert">{error}</p>}</>;
}
createRoot(document.getElementById("root")!).render(<AuthProvider><Fixture/></AuthProvider>);