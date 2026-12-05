import {useRef,useState} from "react";
import type {User} from "firebase/auth";
import {firebaseAuth} from "../../firebase";
import {createDeviceBackup,inspectDeviceBackup,MAX_BACKUP_BYTES} from "./deviceBackup";
export default function DeviceBackupPanel({user}:{user:User}){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[review,setReview]=useState<Awaited<ReturnType<typeof inspectDeviceBackup>>|null>(null);
 const active=useRef(false);
 const same=()=>firebaseAuth?.currentUser?.uid===user.uid;
 async function exportFile(){
  if(active.current||!same())return;active.current=true;setBusy(true);setMessage("");setReview(null);
  try{const pkg=await createDeviceBackup(user.uid,localStorage);if(!same())return;
   const raw=JSON.stringify(pkg,null,2); // Verify the actual serialized download before offering it.
   const checked=await inspectDeviceBackup(raw,user.uid,localStorage);if(!same())return;
   if(checked.missing||checked.conflict)throw Error("DATA_CHANGED");
   const url=URL.createObjectURL(new Blob([raw],{type:"application/json"}));
   try{const a=document.createElement("a");a.href=url;a.download="BrewMap-Next-device-"+pkg.payload.createdAt.slice(0,10)+".json";document.body.append(a);a.click();a.remove();}finally{window.setTimeout(()=>URL.revokeObjectURL(url),1000);}
   setReview(checked);setMessage("백업 파일 생성 및 다운로드 요청 완료 · 기기 파일 목록을 확인하세요.");
  }catch{if(same())setMessage("백업 생성 불가 · 저장소 접근, 파일 크기 또는 기록 변경을 확인하세요.");}
  finally{active.current=false;setBusy(false);}
 }
 async function inspectFile(file:File){
  if(active.current||!same())return;active.current=true;setBusy(true);setMessage("");setReview(null);
  try{if(file.size>MAX_BACKUP_BYTES)throw Error("SIZE");const raw=await file.text();const checked=await inspectDeviceBackup(raw,user.uid,localStorage);if(!same())return;setReview(checked);setMessage("파일 체크섬 및 현재 계정 식별 일치 · 복구 전 비교만 수행했습니다.");}
  catch(e){if(same())setMessage(e instanceof Error&&e.message==="BACKUP_ACCOUNT_MISMATCH"?"현재 로그인 계정의 백업 파일이 아닙니다.":"백업 파일 검증 실패 · 원본 데이터를 변경하지 않았습니다.");}
  finally{active.current=false;setBusy(false);}
 }
 return <section className="data-panel"><h2>이 기기의 커피 데이터 백업</h2><p>현재 로그인 계정의 기기 내 개인 설정, 추출 가이드 사용 기록, 연구 관측, 단계별 기록 및 결과 초안을 JSON 파일로 보존합니다. 서버 DB와 기존 v1.655 / Coffee Notes는 이 파일에 포함되지 않습니다.</p><p className="form-guidance">개인 커피 기록을 포함한 암호화되지 않은 파일입니다. 안전한 장소에 보관하세요. 로그인 토큰 및 인증 저장소는 백업하지 않습니다. 원본 기록을 삭제하거나 수정하지 않습니다.</p><div className="form-actions"><button type="button" className="primary-action" disabled={busy} onClick={()=>void exportFile()}>이 기기 백업 파일 만들기</button></div><label>백업 파일 검증 및 복구 전 비교<input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void inspectFile(file);}}/></label>{message&&<p role="status">{message}</p>}{review&&<><p>백업 시각: {new Date(review.createdAt).toLocaleString("ko-KR")}</p><div className="recipe-metrics">{(["preferences","guide","observation","stage","result"] as const).map((k,i)=><div key={k}><small>{["개인 설정","가이드 사용","연구 관측","단계 기록","결과 기록"][i]}</small><strong>{review.counts[k]}건</strong></div>)}<div><small>동일 / 없는 기록 / 충돌</small><strong>{review.identical} / {review.missing} / {review.conflict}</strong></div></div>{review.invalidJson>0&&<p>JSON 형식 이상 {review.invalidJson}건 · 원문 보존, 복구 불가 검토 필요</p>}<p className="form-guidance">체크섬은 파일 손상 검사용이며 원본의 진위 또는 모든 레코드의 스키마 유효성을 보증하지 않습니다. 복구 쓰기는 아직 지원하지 않습니다.</p></>}</section>;
}
