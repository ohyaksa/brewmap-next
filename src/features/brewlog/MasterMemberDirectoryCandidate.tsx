import {useEffect,useRef,useState} from "react";
import {isDemoNewPasswordValid} from "../../auth/memberPasswordPolicyCandidate";
import type {MasterManagementRequest} from "../../auth/masterGoogleManagementPort";
// Unmounted isolated UI. The port must be supplied by a trusted test harness;
// browser scope is a rendering fence, never authorization.
type Action="RESET_PASSWORD"|"SUSPEND"|"REACTIVATE";
type Member={userId:string;status:"ACTIVE"|"SUSPENDED"};
type Request=MasterManagementRequest;
type Port=(input:Request)=>Promise<unknown>;
type Directory={members:Member[];unverifiedCount:number;truncated:boolean};
const success:Record<Action,string>={RESET_PASSWORD:"PASSWORD_RESET",SUSPEND:"ACCOUNT_SUSPENDED",REACTIVATE:"ACCOUNT_REACTIVATED"};
const labels:Record<Action,string>={RESET_PASSWORD:"비밀번호 재설정",SUSPEND:"회원 정지",REACTIVATE:"회원 재활성화"};
function directory(value:unknown):Directory{
 const x=value as Record<string,unknown>;
 if(!x||Object.keys(x).sort().join(",")!=="members,status,truncated,unverifiedCount"||x.status!=="DIRECTORY_READY"||!Array.isArray(x.members)||x.members.length>50||typeof x.truncated!=="boolean"||typeof x.unverifiedCount!=="number"||!Number.isSafeInteger(x.unverifiedCount)||x.unverifiedCount<0)throw Error("DIRECTORY_INVALID");
 const ids=new Set<string>();
 const members=x.members.map((m:Member)=>{
  if(!m||Object.keys(m).sort().join(",")!=="status,userId"||typeof m.userId!=="string"||!(/^[a-z0-9가-힣]{2,8}$/u.test(m.userId))||ids.has(m.userId)||!["ACTIVE","SUSPENDED"].includes(m.status))throw Error("MEMBER_INVALID");
  ids.add(m.userId);return {userId:m.userId,status:m.status};
 });
 return {members,unverifiedCount:x.unverifiedCount,truncated:x.truncated};
}
export default function MasterMemberDirectoryCandidate({verifiedMasterScope,request,enableIssuance=false,createRequestId=()=> "prv_"+crypto.randomUUID()}:{verifiedMasterScope:string|null;request:Port;enableIssuance?:boolean;createRequestId?:()=>string}){
 if(!verifiedMasterScope)return null;
 return <ScopedDirectory key={verifiedMasterScope} request={request} enableIssuance={enableIssuance} createRequestId={createRequestId}/>;
}
function ScopedDirectory({request,enableIssuance,createRequestId}:{request:Port;enableIssuance:boolean;createRequestId:()=>string}){
 const [data,setData]=useState<Directory|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[selection,setSelection]=useState<{member:Member;action:Action}|null>(null),[password,setPassword]=useState("");
 const [issueUser,setIssueUser]=useState(""),[issuePassword,setIssuePassword]=useState(""),[issueConfirmation,setIssueConfirmation]=useState(false),[pendingIssue,setPendingIssue]=useState<{userId:string;requestId:string}|null>(null);
 const live=useRef(true),lock=useRef(false),epoch=useRef(0);
 useEffect(()=>{live.current=true;return()=>{live.current=false;epoch.current++;};},[]);
 async function execute(input:Request){
  if(lock.current)return;
  lock.current=true;setBusy(true);setMessage("");setSelection(null);setPassword("");setIssueConfirmation(false);setIssuePassword("");setData(null);
  const revision=++epoch.current;
  try{
   const out=await request(input);
   if(!live.current||epoch.current!==revision)return;
   if(input.action==="LIST"){setData(directory(out));return;}
   const r=out as {status?:unknown};
   if(input.action==="ISSUE"){
    if(r&&Object.keys(r).length===1&&r.status==="MEMBER_ISSUED"){setPendingIssue(null);setIssueUser("");setMessage("격리 시험 결과: 회원 발급 완료 · 목록을 다시 조회하세요.");}
    else setMessage("발급 결과 미확정 · 기존 요청번호로만 재확인하세요. 자동 재시도하지 않습니다.");
    return;
   }
   if(r&&Object.keys(r).length===1&&r.status===success[input.action])setMessage("격리 시험 결과: "+labels[input.action]+" 완료 · 목록을 다시 조회하세요.");
   else setMessage("결과 미확정 또는 요청 차단 · 자동 재시도하지 않습니다. 목록을 다시 확인하세요.");
  }catch{if(live.current&&epoch.current===revision)setMessage("요청 확인 실패 · 자동 재시도하지 않습니다.");}
  finally{if(live.current&&epoch.current===revision){lock.current=false;setBusy(false);}}
 }
 function choose(member:Member,action:Action){
  if(busy||issueConfirmation||!data||data.truncated||data.unverifiedCount>0)return;
  if(member.status==="ACTIVE"&&action==="REACTIVATE"||member.status==="SUSPENDED"&&action!=="REACTIVATE")return;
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
 const issueId=issueUser.normalize("NFC").trim().toLowerCase();
 const canIssue=enableIssuance&&!!data&&!limited&&!busy&&!selection&&/^[a-z0-9가-힣]{2,8}$/u.test(issueId)&&!data.members.some(m=>m.userId===issueId)&&isDemoNewPasswordValid(issuePassword)&&(!pendingIssue||pendingIssue.userId===issueId);
 function confirmIssue(){
  if(!canIssue||!issueConfirmation||lock.current)return;
  const existing=pendingIssue??{userId:issueId,requestId:createRequestId()};
  if(!/^prv_[a-f0-9-]{36}$/.test(existing.requestId))return;
  setPendingIssue(existing);setIssueConfirmation(false);setIssuePassword("");
  void execute({action:"ISSUE",userId:existing.userId,requestId:existing.requestId,temporaryPassword:issuePassword,confirmed:true});
 }
 return <section className="data-panel" aria-label="회원 목록 및 상태 관리 시험">
  <h2>MASTER · 회원 목록</h2><p>격리 시험 전용 · 운영 계정 변경 불가</p>
  <button type="button" disabled={busy} onClick={()=>void execute({action:"LIST"})}>회원 목록 조회</button>
  {data&&<><p>확인된 회원 {data.members.length}명 · 미확인 {data.unverifiedCount}명</p>
   {limited&&<p>일부 회원을 확인하지 못했습니다. 안전을 위해 계정 변경을 차단합니다.</p>}
   <ul>{data.members.map(m=><li key={m.userId}><strong>{m.userId}</strong> · {m.status==="ACTIVE"?"활성":"정지"}
    {m.status==="ACTIVE"&&<><button type="button" disabled={busy||limited} onClick={()=>choose(m,"RESET_PASSWORD")}>비밀번호 재설정</button><button type="button" disabled={busy||limited} onClick={()=>choose(m,"SUSPEND")}>회원 정지</button></>}
    {m.status==="SUSPENDED"&&<button type="button" disabled={busy||limited} onClick={()=>choose(m,"REACTIVATE")}>회원 재활성화</button>}
   </li>)}</ul></>}
  {enableIssuance&&<fieldset disabled={busy||!!selection||limited||!data}><legend>신규 회원 발급 (격리 시험)</legend>
   <label>신규 회원 ID<input value={issueUser} disabled={!!pendingIssue||issueConfirmation} onChange={e=>setIssueUser(e.target.value)}/></label>
   <label>신규 회원 비밀번호<input type="password" autoComplete="new-password" value={issuePassword} disabled={issueConfirmation} onChange={e=>setIssuePassword(e.target.value)}/></label>
   {pendingIssue&&<p>기존 발급 요청번호: {pendingIssue.requestId} · 재확인 시 같은 요청번호 유지</p>}
   {!issueConfirmation?<button type="button" disabled={!canIssue} onClick={()=>setIssueConfirmation(true)}>신규 회원 발급 확인</button>:<div role="group" aria-label="신규 회원 발급 확인"><p>{issueId} · 신규 회원 발급</p><button type="button" disabled={!canIssue} onClick={confirmIssue}>확인 후 발급 시험 실행</button><button type="button" onClick={()=>{setIssueConfirmation(false);setIssuePassword("");}}>취소</button></div>}
  </fieldset>}
  {selection&&<div role="group" aria-label="대상 및 작업 확인"><p>{selection.member.userId} · {labels[selection.action]}</p>
   {selection.action==="RESET_PASSWORD"&&<label>시험용 비밀번호<input type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>}
   <button type="button" onClick={confirm}>확인 후 시험 실행</button><button type="button" onClick={()=>{setSelection(null);setPassword("");}}>취소</button>
  </div>}
  {message&&<p role="status">{message}</p>}
 </section>;
}
