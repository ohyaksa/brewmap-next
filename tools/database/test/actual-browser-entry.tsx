// Test-only entry. Never imported by production application or build.
import React,{useState} from "react";
import {createRoot} from "react-dom/client";
import {AuthProvider,useAuth} from "../../../src/auth/AuthProvider";
import {firebaseAuth,firebaseDemoEmulatorEnabled} from "../../../src/firebase";
import {runtimeBase} from "../../../src/features/brewmotion/actualBrewRuntime";
import {productionScreenEnabled} from "../../../src/features/slice1/productionScreenRepository";
import {Slice1RuntimeProvider,useSlice1Runtime} from "../../../src/features/slice1/Slice1RuntimeProvider";
import App from "../../../src/App";
import "../../../src/styles.css";
const integrityDispatch=async(request:Request)=>{
 const u=new URL(request.url);
 if(u.origin!=="https://integrity-runtime.invalid"||u.pathname!=="/v1/library-integrity/correction/read-mixed"||request.method!=="POST"||u.search||u.hash)throw Error("BROWSER_TEST_INTEGRITY_READ_ONLY");
 return fetch("https://brewmap-runtime.invalid"+u.pathname,{method:"POST",headers:request.headers,body:await request.text(),cache:"no-store",redirect:"error"});
};
if(!import.meta.env.DEV||!firebaseDemoEmulatorEnabled||location.hostname!=="127.0.0.1"||runtimeBase()!=="https://brewmap-runtime.invalid"||!productionScreenEnabled())throw Error("TEST_ONLY_ENTRY");
function Fixture(){
 const {user,loading,login}=useAuth(),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[error,setError]=useState("");
 const runtime=useSlice1Runtime();
 if(loading)return <p>인증 확인 중</p>;
 if(!user)return <form onSubmit={e=>{e.preventDefault();void login(email,password).catch(()=>setError("시험 로그인 실패"));}}><label>시험 이메일<input value={email} onChange={e=>setEmail(e.target.value)}/></label><label>시험 비밀번호<input type="password" value={password} onChange={e=>setPassword(e.target.value)}/></label><button>시험 로그인</button>{error&&<p role="alert">{error}</p>}</form>;
 return <><p data-testid="test-uid">{user.uid}</p><p data-testid="test-repository-ready">{runtime.repository?"READY":runtime.loading?"LOADING":runtime.error?"ERROR":"UNAVAILABLE"}</p><App isolatedRuntimeIntegrity={{enabled:true,dispatch:integrityDispatch}}/>{error&&<p role="alert">{error}</p>}</>;
}
createRoot(document.getElementById("root")!).render(<AuthProvider><Slice1RuntimeProvider><Fixture/></Slice1RuntimeProvider></AuthProvider>);