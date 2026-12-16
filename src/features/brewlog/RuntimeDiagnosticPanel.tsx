import {useEffect,useRef,useState} from "react";
import type {User} from "firebase/auth";
import {firebaseAuth} from "../../firebase";
import FirstAccountPanel from "./FirstAccountPanel";
const endpoint="https://brewmap-runtime.ohchanwuk.workers.dev/v1/diagnostics/read-only";
const purchaseEndpoint="https://brewmap-runtime.ohchanwuk.workers.dev/v1/diagnostics/purchase-preflight";
const labels:Record<string,string>={NOT_CONFIGURED:"진단용 UID 또는 서버 인증 설정 미완료",DENIED:"진단 허용 계정 또는 접속 조건 불일치",AUTH_UNVERIFIED:"1단계: Firebase 토큰 검증 또는 인증 설정 확인 실패",ACCOUNT_LOOKUP_UNVERIFIED:"2단계: Firebase 사용자 조회 API 연결 실패 (상세 원인 미확인)",LOOKUP_KEY_INVALID:"2단계: Google이 API 키를 유효하지 않다고 판정",LOOKUP_KEY_RESTRICTED:"2단계: Google API 사용 제한 또는 서비스 비활성",LOOKUP_TOKEN_REJECTED:"2단계: Google 사용자 조회에서 토큰 또는 계정 거부",LOOKUP_RATE_LIMITED:"2단계: Google API 요청 한도 응답",ACCOUNT_STATE_UNVERIFIED:"3단계: Firebase 사용자 상태 또는 로그인 유효성 확인 실패",SERVICE_AUTH_UNVERIFIED:"4단계: 서버 서비스 계정 인증 확인 실패",FIRESTORE_READ_UNVERIFIED:"5단계: Firestore 읽기 권한 또는 응답 확인 실패",UNAVAILABLE:"진단 서버 연결 실패"};
export default function RuntimeDiagnosticPanel({user}:{user:User}){
 const [result,setResult]=useState(""),[busy,setBusy]=useState(false);
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>{active.current?.abort();active.current=null;},[user.uid]);
 async function check(purchases=false){
  if(active.current||firebaseAuth?.currentUser?.uid!==user.uid)return;
  const controller=new AbortController();active.current=controller;setBusy(true);setResult("");
  const timer=setTimeout(()=>controller.abort(),20000);
  try{
   const token=await user.getIdToken(!purchases);
   if(controller.signal.aborted||firebaseAuth?.currentUser?.uid!==user.uid)return;
   const res=await fetch(purchases?purchaseEndpoint:endpoint,{method:"GET",headers:{Authorization:"Bearer "+token},cache:"no-store",credentials:"omit",redirect:"error",signal:controller.signal});
   const body=await res.json();
   if(active.current!==controller||firebaseAuth?.currentUser?.uid!==user.uid)return;
   if(purchases){
    const counts=[body.purchaseCount,body.formSupportedCount,body.otherCount];
    if(res.ok&&body.status==="OWNER_PURCHASE_SCOPE_READ"&&body.scope==="EXISTING_PURCHASES_ONLY"&&body.deploymentVerification==="EXTERNAL_REQUIRED"&&body.historicalAbsence==="NOT_ESTABLISHED"&&body.initializationEligible===false&&body.writeCount===0&&counts.every(n=>Number.isSafeInteger(n)&&n>=0)&&counts[0]===counts[1]+counts[2])setResult("구매 자료 "+counts[0]+"건 · 지원 입력 형식 "+counts[1]+"건 · 기타 "+counts[2]+"건. 읽기만 완료. 운영 상태 및 정정 이력은 별도 검증 필요.");
    else setResult(body.status==="DISABLED"?"구매 자료 실사 기능은 아직 비활성 상태입니다.": "구매 자료 실사 미확인 · 저장하거나 변경하지 않았습니다.");
   }
   else if(res.ok&&body.status==="READ_VERIFIED"&&(body.identityRecord==="MISSING"||body.identityRecord==="PRESENT"))setResult("Firebase 인증 및 Firestore 읽기 성공 · "+(body.identityRecord==="MISSING"?"내부 사용자 연결 문서 없음":"내부 사용자 연결 문서 존재 (유효성 별도 검증)"));
   else setResult(labels[body.status]??labels.UNAVAILABLE);
  }catch{if(active.current===controller)setResult(labels.UNAVAILABLE);}
  finally{clearTimeout(timer);if(active.current===controller){active.current=null;setBusy(false);}}
 }
 return <section className="data-panel"><h2>서버 연결 진단</h2><p>허용된 로그인 계정만 실행할 수 있습니다. 실제 Firestore 읽기만 확인하며 저장·삭제는 하지 않습니다.</p><button className="secondary-action" type="button" disabled={busy} onClick={()=>void check()}>{busy?"확인 중":"읽기 전용 연결 확인"}</button><button className="secondary-action" type="button" disabled={busy} onClick={()=>void check(true)}>구매 자료 읽기 전용 실사</button>{result&&<p role="status">{result}</p>}<FirstAccountPanel key={user.uid} user={user}/></section>;
}
