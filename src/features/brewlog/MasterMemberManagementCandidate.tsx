import {useEffect,useRef,useState,type FormEvent} from "react";
import {normalizeDemoMemberId} from "../../auth/memberLoginCandidate";
import {isDemoNewPasswordValid} from "../../auth/memberPasswordPolicyCandidate";
// Unmounted isolated UI candidate. The caller must provide a verified server
// authority scoped to the current session, not a role taken from browser state.
type ReviewResult={status:"INVALID_REQUEST"|"MASTER_VERIFICATION_REQUIRED"|"INVALID_CREDENTIAL_POLICY"|"IDENTITY_CHECK_UNVERIFIED"|"EXISTING_IDENTITY_REVIEW_REQUIRED"|"READY_FOR_ISOLATED_ISSUANCE_REVIEW";writeAuthorized:false;writeCount:0};
type Props={verifiedMasterScope:string|null;review:(input:{userId:string;temporaryPassword:string})=>Promise<ReviewResult>};
const messages:Record<ReviewResult["status"],string>={
 INVALID_REQUEST:"요청 형식을 확인해 주세요.",
 MASTER_VERIFICATION_REQUIRED:"관리자 인증을 다시 확인해 주세요.",
 INVALID_CREDENTIAL_POLICY:"사용자 ID와 초기 비밀번호 정책을 확인해 주세요.",
 IDENTITY_CHECK_UNVERIFIED:"계정 중복 확인을 완료하지 못했습니다.",
 EXISTING_IDENTITY_REVIEW_REQUIRED:"기존 계정 확인이 필요합니다. 자동 발급하지 않습니다.",
 READY_FOR_ISOLATED_ISSUANCE_REVIEW:"격리 발급 사전검토 통과 · 실제 회원은 아직 발급되지 않았습니다."
};
export default function MasterMemberManagementCandidate({verifiedMasterScope,review}:Props){
 const [id,setId]=useState(""),[password,setPassword]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const lock=useRef(false),scope=useRef(verifiedMasterScope),revision=useRef(0);
 scope.current=verifiedMasterScope;
 useEffect(()=>{revision.current++;lock.current=false;setId("");setPassword("");setBusy(false);setMessage("");return()=>{revision.current++;};},[verifiedMasterScope]);
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  const initial=scope.current,rev=revision.current;
  if(!initial||lock.current)return;
  lock.current=true;setBusy(true);setMessage("");
  try{
   let canonical:string;
   try{canonical=normalizeDemoMemberId(id);}catch{setMessage("사용자 ID는 한글·영문·숫자 2~8자로 입력하세요.");return;}
   if(!isDemoNewPasswordValid(password)){setMessage("초기 비밀번호 6~12자를 입력하세요.");return;}
   const result=await review({userId:canonical,temporaryPassword:password});
   if(scope.current!==initial||revision.current!==rev)return;
   if(!result||result.writeAuthorized!==false||result.writeCount!==0||!Object.hasOwn(messages,result.status))throw Error("REVIEW_RESULT_INVALID");
   setMessage(messages[result.status]);
  }catch{if(scope.current===initial&&revision.current===rev)setMessage("사전검증 실패 · 다시 확인하세요.");}
  finally{if(scope.current===initial&&revision.current===rev){setPassword("");setBusy(false);lock.current=false;}}
 }
 if(!verifiedMasterScope)return null;
 return <section className="data-panel" aria-label="회원 관리 시험 후보">
  <h2>MASTER · 회원 관리</h2>
  <p className="form-guidance">격리 사전검토 전용. 이 화면은 실제 회원을 생성하거나 계정 상태를 변경하지 않습니다.</p>
  <form className="entry-form" onSubmit={submit} aria-label="회원 발급 사전검토">
   <div className="form-grid two">
    <label>신규 회원 ID<input autoComplete="off" value={id} disabled={busy} onChange={e=>setId(e.target.value)} required/></label>
    <label>초기 비밀번호<input type="password" autoComplete="new-password" value={password} disabled={busy} onChange={e=>setPassword(e.target.value)} required/></label>
   </div>
   <button type="submit" className="primary-action" disabled={busy}>{busy?"확인 중":"발급 사전검증"}</button>
  </form>
  {message&&<p role="status">{message}</p>}
  <p>회원 목록·계정 정지·비밀번호 재설정은 운영 권한과 서버 기능이 검증된 후 연결합니다.</p>
 </section>;
}
