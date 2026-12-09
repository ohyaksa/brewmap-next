import {useEffect,useState} from "react";
import type {User} from "firebase/auth";
import {firebaseAuth,firebaseDemoEmulatorEnabled} from "../firebase";
const BASE="https://brewmap-runtime.ohchanwuk.workers.dev";
// Account verification is independently deployable; never switch on the shared
// library/calculation/actual extraction UI solely to connect an account.
export function accountActorUiEnabled({origin,emulator,accountFlag,runtimeFlag,runtimeUrl}:{origin:string;emulator:boolean;accountFlag?:string;runtimeFlag?:string;runtimeUrl?:string}){
 return !emulator&&origin==="https://ohyaksa.github.io"&&(accountFlag==="true"||(runtimeFlag==="true"&&runtimeUrl===BASE));
}
const enabled=()=>accountActorUiEnabled({origin:window.location.origin,emulator:firebaseDemoEmulatorEnabled,accountFlag:import.meta.env.VITE_BREWMAP_ACCOUNT_ACTOR_UI_ENABLED,runtimeFlag:import.meta.env.VITE_BREWMAP_RUNTIME_UI_ENABLED,runtimeUrl:import.meta.env.VITE_BREWMAP_RUNTIME_API_URL});
type Status="checking"|"linked"|"pending"|"reauth"|"unavailable"|"hidden";
// Server response is informational only; all protected operations still verify
// the authenticated principal and its owner Actor on the server.
export async function connectGoogleAccountActor({user,signal,currentUid,fetchImpl=fetch}:{user:Pick<User,"uid"|"getIdTokenResult">;signal:AbortSignal;currentUid:()=>string|null;fetchImpl?:typeof fetch}):Promise<Status>{
 const current=()=>!signal.aborted&&currentUid()===user.uid;
 if(!current())return "hidden";
 try{
  const credential=await user.getIdTokenResult();
  if(!current()||credential.signInProvider!=="google.com")return "hidden";
  const request=async(method:"GET"|"POST")=>{
   if(!current())throw Error("STALE");
   const response=await fetchImpl(BASE+"/v1/account/actor",{method,headers:{Authorization:"Bearer "+credential.token},cache:"no-store",credentials:"omit",redirect:"error",signal});
   const body=await response.json();if(!current())throw Error("STALE");return {response,body};
  };
  const read=await request("GET");
  if(read.response.status===403||read.response.status===401)return "hidden";
  if(read.response.status===503)return "unavailable";
  if(!read.response.ok)return "unavailable";
  if(read.body.status==="LINK_VERIFIED"&&read.body.replayed===true)return "linked";
  if(read.body.status!=="ACTOR_LINK_REQUIRED")return "unavailable";
  if(read.body.canConnect!==true)return "pending";
  // One attempt per login/session review; never retry automatically after an
  // ambiguous commit. A later explicit retry first reads the same account.
  const write=await request("POST");
  if(write.response.ok&&write.body.status==="LINK_VERIFIED"&&typeof write.body.replayed==="boolean")return "linked";
  if(write.body.status==="GOOGLE_REAUTH_REQUIRED")return "reauth";
  return "unavailable";
 }catch{return current()?"unavailable":"hidden";}
}
export default function AccountActorStatus({user}:{user:User}){
 const [status,setStatus]=useState<Status>("hidden"),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  if(!enabled())return;
  let mounted=true;
  const ctrl=new AbortController(),timer=setTimeout(()=>{ctrl.abort();if(mounted&&firebaseAuth?.currentUser?.uid===user.uid)setStatus("unavailable");},25000);
  setStatus("checking");
  void connectGoogleAccountActor({user,signal:ctrl.signal,currentUid:()=>firebaseAuth?.currentUser?.uid??null}).then(result=>{
   if(firebaseAuth?.currentUser?.uid===user.uid&&!ctrl.signal.aborted)setStatus(result);
  }).finally(()=>clearTimeout(timer));
  return ()=>{mounted=false;clearTimeout(timer);ctrl.abort();};
 },[user,attempt]);
 if(!enabled()||status==="hidden"||firebaseAuth?.currentUser?.uid!==user.uid)return null;
 const labels={checking:"서버 계정 연결 확인 중…",linked:"서버 계정 연결 완료",pending:"서버 계정 연결 준비 중",reauth:"Google 로그아웃 후 다시 로그인해 주세요.",unavailable:"서버 계정 연결 미확인 · 기존 계정 유지"};
 return <div className="form-guidance" role="status">{labels[status]}{status==="unavailable"&&<button type="button" className="secondary-action" onClick={()=>setAttempt(n=>n+1)}>연결 상태 확인</button>}</div>;
}
