import {useEffect,useRef,useState} from "react";
import {isDemoNewPasswordValid} from "../../auth/memberPasswordPolicyCandidate";
// Unmounted isolated UI. The port must be supplied by a trusted test harness;
// browser scope is a rendering fence, never authorization.
type Action="RESET_PASSWORD"|"SUSPEND"|"REACTIVATE";
type Member={userId:string;status:"ACTIVE"|"SUSPENDED"|"ACTOR_LINK_PENDING";actorLinked:boolean};
type Request={action:"LIST"}|{action:"RESET_PASSWORD";userId:string;temporaryPassword:string}|{action:"SUSPEND"|"REACTIVATE";userId:string};
type Port=(input:Request)=>Promise<unknown>;
type Directory={members:Member[];unverifiedCount:number;truncated:boolean};
const success:Record<Action,string>={RESET_PASSWORD:"PASSWORD_RESET",SUSPEND:"ACCOUNT_SUSPENDED",REACTIVATE:"ACCOUNT_REACTIVATED"};
const labels:Record<Action,string>={RESET_PASSWORD:"비밀번호 재설정",SUSPEND:"회원 정지",REACTIVATE:"회원 재활성화"};
function directory(value:unknown):Directory{
 const x=value as Record<string,unknown>;
 if(!x||Object.keys(x).sort().join(",")!=="members,status,truncated,unverifiedCount"||x.status!=="DIRECTORY_READY"||!Array.isArray(x.members)||x.members.length>50||typeof x.truncated!=="boolean"||typeof x.unverifiedCount!=="number"||!Number.isSafeInteger(x.unverifiedCount)||x.unverifiedCount<0)throw Error("DIRECTORY_INVALID");
 const ids=new Set<string>();
 const members=x.members.map((m:Member)=>{
  if(!m||Object.keys(m).sort().join(",")!=="actorLinked,status,userId"||typeof m.userId!=="string"||!(/^[a-z0-9가-힣]{2,8}$/u.test(m.userId))||ids.has(m.userId)||!["ACTIVE","SUSPENDED","ACTOR_LINK_PENDING"].includes(m.status)||typeof m.actorLinked!=="boolean"||(m.status==="ACTIVE"&&!m.actorLinked)||(m.status==="ACTOR_LINK_PENDING"&&m.actorLinked))throw Error("MEMBER_INVALID");
  ids.add(m.userId);return {userId:m.userId,status:m.status,actorLinked:m.actorLinked};
 });
 return {members,unverifiedCount:x.unverifiedCount,truncated:x.truncated};
}
export default function MasterMemberDirectoryCandidate({verifiedMasterScope,request}:{verifiedMasterScope:string|null;request:Port}){
 if(!verifiedMasterScope)return null;
 return <ScopedDirectory key={verifiedMasterScope} request={request}/>;
}
function ScopedDirectory({request}:{request:Port}){
 const [data,setData]=useState<Directory|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[selection,setSelection]=useState<{member:Member;action:Action}|null>(null),[password,setPassword]=useState("");
 const live=useRef(true),lock=useRef(false),epoch=useRef(0);
 useEffect(()=>{live.current=true;return()=>{live.current=false;epoch.current++;};},[]);
 async function execute(input:Request){
  if(lock.current)return;
  lock.current=true;setBusy(true);setMessage("");setSelection(null);setPassword("");setData(null);
  const revision=++epoch.current;
  try{
   const out=await request(input);
   if(!live.current||epoch.current!==revision)return;
   if(input.action==="LIST"){setData(directory(out));return;}
   const r=out as {status?:unknown};
   if(r&&Object.keys(r).length===1&&r.status===success[input.action])setMessage("격리 시험 결과: "+labels[input.action]+" 완료 · 목록을 다시 조회하세요.");
   else setMessage("결과 미확정 또는 요청 차단 · 자동 재시도하지 않습니다. 목록을 다시 확인하세요.");
  }catch{if(live.current&&epoch.current===revision)setMessage("요청 확인 실패 · 자동 재시도하지 않습니다.");}
  finally{if(live.current&&epoch.current===revision){lock.current=false;setBusy(false);}}
 }
 function choose(member:Member,action:Action){
  if(busy||!data||data.truncated||data.unverifiedCount>0||!member.actorLinked)return;
  if(member.status==="ACTIVE"&&action==="REACTIVATE"||member.status==="SUSPENDED"&&action!=="REACTIVATE"||member.status==="ACTOR_LINK_PENDING")return;
  setMessage("");setPassword("");setSelection({member,action});
 }
 function confirm(){
  if(!selection||busy)return;
  const {member,action}=selection;
  if(action==="RESET_PASSWORD"){
   if(!isDemoNewPasswordValid(password)){setMessage("시험용 비밀번호 6~12자를 입력하세요.");return;}
   void execute({action,userId:member.userId,temporaryPassword:password});
  }else void execute({action,userId:member.userId});
 }
 const limited=!!data&&(data.truncated||data.unverifiedCount>0);
 return <section className="data-panel" aria-label="회원 목록 및 상태 관리 시험">
  <h2>MASTER · 회원 목록</h2><p>격리 시험 전용 · 운영 계정 변경 불가</p>
  <button type="button" disabled={busy} onClick={()=>void execute({action:"LIST"})}>회원 목록 조회</button>
  {data&&<><p>확인된 회원 {data.members.length}명 · 미확인 {data.unverifiedCount}명</p>
   {limited&&<p>일부 회원을 확인하지 못했습니다. 안전을 위해 계정 변경을 차단합니다.</p>}
   <ul>{data.members.map(m=><li key={m.userId}><strong>{m.userId}</strong> · {m.status==="ACTIVE"?"활성":m.status==="SUSPENDED"?"정지":"Actor 연결 대기"}
    {m.actorLinked&&m.status==="ACTIVE"&&<><button type="button" disabled={busy||limited} onClick={()=>choose(m,"RESET_PASSWORD")}>비밀번호 재설정</button><button type="button" disabled={busy||limited} onClick={()=>choose(m,"SUSPEND")}>회원 정지</button></>}
    {m.actorLinked&&m.status==="SUSPENDED"&&<button type="button" disabled={busy||limited} onClick={()=>choose(m,"REACTIVATE")}>회원 재활성화</button>}
   </li>)}</ul></>}
  {selection&&<div role="group" aria-label="대상 및 작업 확인"><p>{selection.member.userId} · {labels[selection.action]}</p>
   {selection.action==="RESET_PASSWORD"&&<label>시험용 비밀번호<input type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>}
   <button type="button" onClick={confirm}>확인 후 시험 실행</button><button type="button" onClick={()=>{setSelection(null);setPassword("");}}>취소</button>
  </div>}
  {message&&<p role="status">{message}</p>}
 </section>;
}
