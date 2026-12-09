import {useEffect,useRef,useState} from "react";
import type {User} from "firebase/auth";
import {firebaseAuth} from "../../firebase";
import {inspectLocalActor} from "./localActorInspection";
import {exportLocalActorBackup} from "../../../tools/local-actor/src/local-actor-browser-backup.mjs";
const allowedEndpoint="https://brewmap-first-account-bootstrap.ohchanwuk.workers.dev/v1/bootstrap/existing-google";
const preflightEndpoint="https://brewmap-first-account-bootstrap.ohchanwuk.workers.dev/v1/bootstrap/preflight";
const phases=new Set(["IDENTITY_PREPARE","SERVICE_ACCOUNT_OAUTH","TRANSACTION_BEGIN","DOCUMENT_READ","DUPLICATE_QUERY","TRANSACTION_COMMIT","TRANSACTION_ROLLBACK"]);
const reasons=new Set(["FIRESTORE_ACCESS_DENIED","FIRESTORE_FREE_QUOTA_EXCEEDED","FIRESTORE_TRANSACTION_ABORTED","FIRESTORE_DOCUMENT_NOT_FOUND","FIRESTORE_REST_FAILURE","FIRESTORE_OAUTH_TOKEN_REQUEST_FAILED","FIRESTORE_OAUTH_TOKEN_RESPONSE_INVALID","SERVICE_ACCOUNT_PRIVATE_KEY_INVALID","IDENTITY_CONFLICT","RESPONSE_INVALID","UNCLASSIFIED"]);
const configured=import.meta.env.VITE_BREWMAP_BOOTSTRAP_URL===allowedEndpoint;
export default function FirstAccountPanel({user}:{user:User}){
 const [local,setLocal]=useState(""),[status,setStatus]=useState(""),[busy,setBusy]=useState(false);
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>{active.current?.abort();active.current=null;},[user.uid]);
 function inspect(){
  const r=inspectLocalActor(()=>window.localStorage.getItem("brewmap_local_actors_v1"));
  setLocal(r==="PRESENT"?"기존 Local Actor 발견 (소유권 연결은 별도 검증)":r==="MISSING"?"이 브라우저에 Local Actor 없음 · 다른 기기/백업 확인 필요":"Local Actor 확인 불가 · 원본 유지");
 }
 async function downloadActorBackup(){
  if(active.current||firebaseAuth?.currentUser?.uid!==user.uid)return;
  const ctrl=new AbortController();active.current=ctrl;setBusy(true);
  try{
   const pkg=await exportLocalActorBackup({storage:window.localStorage});
   if(ctrl.signal.aborted||firebaseAuth?.currentUser?.uid!==user.uid)return;
   const url=URL.createObjectURL(new Blob([JSON.stringify(pkg,null,2)],{type:"application/json"}));
   try{const a=document.createElement("a");a.href=url;a.download="brewmap-local-actor-backup.json";a.click();}
   finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
   setLocal("Local Actor 백업 파일 내보내기 요청 완료 · 소유권과 복원 검증은 별도");
  }catch{if(!ctrl.signal.aborted)setLocal("Local Actor 백업 불가 · 원본 유지");}
  finally{if(active.current===ctrl){active.current=null;setBusy(false);}}
 }
 async function register(preflight=false){
  if(!configured||active.current||firebaseAuth?.currentUser?.uid!==user.uid)return;
  const ctrl=new AbortController();active.current=ctrl;setBusy(true);setStatus("");
  const timeout=setTimeout(()=>ctrl.abort(),25000);
  try{
   const token=await user.getIdToken(true);
   if(ctrl.signal.aborted||firebaseAuth?.currentUser?.uid!==user.uid)return;
   const res=await fetch(preflight?preflightEndpoint:allowedEndpoint,{method:"POST",headers:{Authorization:"Bearer "+token},cache:"no-store",credentials:"omit",redirect:"error",signal:ctrl.signal});
   const body=await res.json();
   if(active.current!==ctrl||firebaseAuth?.currentUser?.uid!==user.uid)return;
   const diagnostic=body.status==="REGISTRATION_UNVERIFIED_RETRY_SAME_REQUEST"&&phases.has(body.phase)&&reasons.has(body.reason)?" · "+body.phase+" / "+body.reason:"";
   setStatus(preflight&&res.ok&&body.writePerformed===false&&body.actorProofRequired===true&&body.status==="PREFLIGHT_READY"?"등록 전 읽기 검증 성공 · 문서 생성 권한/실제 등록은 별도":preflight&&res.ok&&body.writePerformed===false&&body.actorProofRequired===true&&body.status==="PREFLIGHT_EXISTING"?"기존 동일 등록 문서 확인 · 데이터 변경 없음":!preflight&&res.ok&&["CREATED","REPLAY"].includes(body.status)&&body.actorProofRequired===true?"내부 계정 등록 확인 · Actor 연결은 아직 별도 필요":body.status==="GOOGLE_REAUTH_REQUIRED"?"Google 로그아웃 후 다시 로그인하여 동일 요청을 재시도하세요.":body.status==="BOOTSTRAP_DISABLED"||body.status==="BOOTSTRAP_NOT_CONFIGURED"?"운영 등록 준비 미완료":body.status==="BODY_NOT_ALLOWED"?"요청 본문 형식 오류 · 등록 실행되지 않음":body.status==="DENIED"?"등록 요청 인증 또는 접근 거부":"등록 확인 불가 · 동일 요청 재확인 필요"+diagnostic);
  }catch{if(active.current===ctrl)setStatus("등록 확인 불가 · 새 ID를 만들지 말고 동일 요청을 재확인하세요.");}
  finally{clearTimeout(timeout);if(active.current===ctrl){active.current=null;setBusy(false);}}
 }
 return <div className="recipe-detail"><h3>내부 사용자 연결 준비</h3><button className="secondary-action" type="button" onClick={inspect}>이 기기의 기존 Local Actor 확인</button><button className="secondary-action" type="button" disabled={busy} onClick={()=>void downloadActorBackup()}>Local Actor 백업 파일 저장</button><p className="form-guidance">이 브라우저의 Actor 정보만 별도로 저장합니다. 새 Actor를 발급하거나 서버에 보내지 않습니다. 개인 백업 파일은 공개 저장소에 올리지 마세요.</p>{local&&<p role="status">{local}</p>}{configured?<><p className="form-guidance">관리자가 지정한 기존 Google 계정만 등록할 수 있습니다. 기존 UID를 유지하며 이 작업은 Actor 연결 또는 데이터 이전이 아닙니다.</p><button className="secondary-action" type="button" disabled={busy} onClick={()=>void register(true)}>등록 전 읽기 진단</button><button className="secondary-action" type="button" disabled={busy} onClick={()=>void register()}>{busy?"등록 확인 중":"기존 Google 계정 등록"}</button>{status&&<p role="status">{status}</p>}</>:<p className="form-guidance">운영 등록 서비스 미활성화 · 읽기 확인만 가능</p>}</div>;
}
