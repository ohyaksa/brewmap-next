import {useState,type FormEvent} from "react";

// Not mounted in the live LoginPage. The eventual trusted alias adapter must be
// integrated first. Do not infer authorization from this form.
export default function IdLoginFormCandidate({loginById}:{loginById:(id:string,password:string)=>Promise<void>}){
 const [id,setId]=useState(""),[password,setPassword]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(busy)return;setError("");
  const canonical=id.normalize("NFC").toLowerCase();
  if(/[^A-Za-z0-9가-힣\u1100-\u1112\u1161-\u1175\u11A8-\u11C2]/u.test(id)||!/^[a-z0-9가-힣]{2,8}$/u.test(canonical)){setError("ID는 한글·영문·숫자 2~8자로 입력해 주세요.");return;}
  // No new password maximum on login; legacy credentials must remain usable.
  if(!password){setError("비밀번호를 입력해 주세요.");return;}
  setBusy(true);
  try{await loginById(canonical,password);}catch{setError("ID 또는 비밀번호를 확인해 주세요.");}finally{setPassword("");setBusy(false);}
 }
 return <form className="auth-form" onSubmit={submit}>
  <label>사용자 ID<input autoComplete="username" value={id} onChange={e=>setId(e.target.value)} placeholder="한글·영문·숫자 2~8자" required disabled={busy}/></label>
  <label>비밀번호<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required disabled={busy}/></label>
  {error&&<p className="auth-error" role="alert">{error}</p>}
  <button className="auth-primary" disabled={busy} type="submit">{busy?"처리 중...":"ID로 로그인"}</button>
 </form>;
}
