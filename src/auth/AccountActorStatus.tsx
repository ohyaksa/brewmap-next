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
const DIAGNOSTIC_LABELS={REGISTRATION_RECEIPT:"등록 확인 기록",IDENTITY_UNIQUENESS:"회원 중복 여부",GOOGLE_RECHECK:"Google 계정 재검증",ACCOUNT_MAPPING:"회원 연결 정보",FIRESTORE_TRANSACTION:"Firestore 트랜잭션",VERIFICATION_INTERNAL:"서버 내부 검증",SERVER_CONFIG:"서버 설정",NETWORK_OR_RESPONSE:"통신 또는 응답",TIMEOUT:"응답시간 초과"} as const;
type Diagnostic=keyof typeof DIAGNOSTIC_LABELS;
type Status="checking"|"linked"|"pending"|"reauth"|"unavailable"|"hidden";
// Server response is informational only; all protected operations still verify
// the authenticated principal and its existing account ownership on the server.
export async function connectGoogleAccountActor({user,signal,currentUid,fetchImpl=fetch,onDiagnostic}:{user:Pick<User,"uid"|"getIdTokenResult">;signal:AbortSignal;currentUid:()=>string|null;fetchImpl?:typeof fetch;onDiagnostic?:(stage:Diagnostic)=>void}):Promise<Status>{
 const current=()=>!signal.aborted&&currentUid()===user.uid;
 if(!current())return "hidden";
 try{
  const credential=await user.getIdTokenResult();
  if(!current()||credential.signInProvider!=="google.com")return "hidden";
  const response=await fetchImpl(BASE+"/v1/account/access",{method:"GET",headers:{Authorization:"Bearer "+credential.token},cache:"no-store",credentials:"omit",redirect:"error",signal});
  if(!current())return "hidden";
  if(response.status===403||response.status===401)return "hidden";
  if(!response.ok){
   let stage:Diagnostic=response.status===503?"SERVER_CONFIG":"NETWORK_OR_RESPONSE";
   if(response.status===409){const body=await response.json().catch(()=>null);if(body?.status==="ACCOUNT_UNVERIFIED"&&typeof body.stage==="string"&&Object.hasOwn(DIAGNOSTIC_LABELS,body.stage))stage=body.stage as Diagnostic;}
   if(!current())return "hidden";onDiagnostic?.(stage);return "unavailable";
  }
  const body=await response.json();if(!current())return "hidden";
  if(body.status==="ACCOUNT_VERIFIED")return "linked";onDiagnostic?.("NETWORK_OR_RESPONSE");return "unavailable";
 }catch{if(!current())return "hidden";onDiagnostic?.("NETWORK_OR_RESPONSE");return "unavailable";}
}
export default function AccountActorStatus({user}:{user:User}){
 const [status,setStatus]=useState<Status>("hidden"),[attempt,setAttempt]=useState(0),[diagnostic,setDiagnostic]=useState<Diagnostic|null>(null);
 useEffect(()=>{
  if(!enabled())return;
  let mounted=true;
  const ctrl=new AbortController(),timer=setTimeout(()=>{ctrl.abort();if(mounted&&firebaseAuth?.currentUser?.uid===user.uid){setDiagnostic("TIMEOUT");setStatus("unavailable");}},25000);
  setDiagnostic(null);setStatus("checking");
  void connectGoogleAccountActor({user,signal:ctrl.signal,currentUid:()=>firebaseAuth?.currentUser?.uid??null,onDiagnostic:stage=>{if(mounted&&!ctrl.signal.aborted&&firebaseAuth?.currentUser?.uid===user.uid)setDiagnostic(stage);}}).then(result=>{
   if(firebaseAuth?.currentUser?.uid===user.uid&&!ctrl.signal.aborted)setStatus(result);
  }).finally(()=>clearTimeout(timer));
  return ()=>{mounted=false;clearTimeout(timer);ctrl.abort();};
 },[user,attempt]);
 if(!enabled()||status==="hidden"||firebaseAuth?.currentUser?.uid!==user.uid)return null;
 const labels={checking:"서버 계정 연결 확인 중…",linked:"서버 계정 연결 완료",pending:"서버 계정 연결 준비 중",reauth:"Google 로그아웃 후 다시 로그인해 주세요.",unavailable:"서버 계정 연결 미확인 · 기존 계정 유지"};
 return <div className="form-guidance" role="status">{labels[status]}{status==="unavailable"&&diagnostic&&<span> · 확인 단계: {DIAGNOSTIC_LABELS[diagnostic]}</span>}{status==="unavailable"&&<button type="button" className="secondary-action" onClick={()=>setAttempt(n=>n+1)}>연결 상태 확인</button>}</div>;
}
