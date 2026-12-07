import {useState,useRef,type FormEvent} from "react";
import {normalizeDemoMemberId} from "./memberLoginCandidate";
export default function MemberLoginForm({signIn,disabled=false}:{signIn:(id:string,password:string)=>Promise<void>;disabled?:boolean}){
 const [id,setId]=useState(""),[password,setPassword]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const lock=useRef(false);
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(lock.current||disabled)return;
  lock.current=true;setBusy(true);setError("");
  try{
   let canonical:string;
   try{canonical=normalizeDemoMemberId(id);}catch{setError("사용자 ID는 한글·영문·숫자 2~8자로 입력해 주세요.");return;}
   if(!password){setError("비밀번호를 입력해 주세요.");return;}
   await signIn(canonical,password);
  }catch{setError("사용자 ID 또는 비밀번호를 확인하거나 관리자에게 문의해 주세요.");}
  finally{setPassword("");setBusy(false);lock.current=false;}
 }
 return <form className="entry-form" onSubmit={submit} aria-label="Demo 회원 ID 로그인">
  <p className="form-guidance">시험용 회원 로그인 · 사전에 발급된 Demo 계정만 사용합니다. 운영 계정은 생성하거나 변경하지 않습니다.</p>
  <div className="form-grid two">
   <label>회원 사용자 ID<input autoComplete="username" value={id} onChange={e=>setId(e.target.value)} disabled={busy||disabled} required/></label>
   <label>회원 비밀번호<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} disabled={busy||disabled} required/></label>
  </div>
  {error&&<p className="form-error" role="alert">{error}</p>}
  <button className="primary-action" type="submit" disabled={busy||disabled}>{busy?"회원 인증 확인 중":"회원 ID 로그인"}</button>
 </form>;
}
