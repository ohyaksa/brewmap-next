import {useEffect,useRef,useState} from "react";
import {firebaseAuth,firebaseDemoEmulatorEnabled} from "../../firebase";
import {useAuth} from "../../auth/AuthProvider";
import {createProductionScreenRepository,productionScreenEnabled} from "../slice1/productionScreenRepository";
import type {PurchaseRecordView} from "../slice1/slice1Types";
import {reverifyPurchasedSelection,type PurchasedBrewSelection} from "./purchasedBrewSelection";
import type {PlanReview} from "../brewiq/fullPlanReview";
import {browserStart,eligibleRuntimePlan,reviewedManualRuntimeRequest,reviewedPurchasedRuntimeRequest,runtimeBase,runtimeDevicesForReview,type StartReceipt,type CancelTarget,type RuntimeSelection,type RestoredRuntimePlan} from "./actualBrewRuntime";
export default function ActualBrewStartPanel({plan,onOpen,onRestore,initialSelection,reviewedDripper="",purchased,freshPurchaseRows}:{freshPurchaseRows?:()=>Promise<PurchaseRecordView[]>;purchased?:PurchasedBrewSelection;reviewedDripper?:string;plan:PlanReview|null;onOpen?:(receipt:StartReceipt,plan?:PlanReview,deviceId?:string,beanId?:string,purchased?:PurchasedBrewSelection)=>void;onRestore?:(draft:RestoredRuntimePlan)=>void;initialSelection?:RuntimeSelection}){
 const {user}=useAuth(),base=runtimeBase();
 const uid=user?.uid??null,auth=firebaseAuth;
 const available=!!(uid&&auth&&base&&onOpen&&!firebaseDemoEmulatorEnabled);
 const [bean,setBean]=useState(initialSelection?.beanId??""),[device,setDevice]=useState(initialSelection?.deviceId??""),[pending,setPending]=useState<boolean|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[cancelTarget,setCancelTarget]=useState<CancelTarget|null>(null);
 const compatibleDevices=runtimeDevicesForReview(reviewedDripper);
 const selectedDevice=compatibleDevices.some(d=>d.id===device)?device:compatibleDevices.length===1?compatibleDevices[0].id:"";
 const active=useRef(false),lock=useRef(false);
 useEffect(()=>{active.current=true;setPending(null);setCancelTarget(null);if(available&&auth&&uid&&base){try{const flow=browserStart(auth,uid,base);void Promise.all([flow.hasPending(),flow.pendingCancellation()]).then(([p,c])=>{if(active.current&&auth.currentUser?.uid===uid){setPending(p);setCancelTarget(c);}}).catch(()=>{if(active.current)setError("이전 요청 확인 실패. 신규 실행을 차단했습니다.");});}catch{setError("안전한 실행 저장소를 사용할 수 없습니다.");}}return()=>{active.current=false;};},[available,auth,uid,base]);
 async function run(resume:boolean){
  if(!available||!auth||!uid||!base||!onOpen||lock.current)return;
  lock.current=true;setBusy(true);setError("");
  try{const flow=browserStart(auth,uid,base);let request:unknown;
   if(!resume){if(purchased){if(!user||!freshPurchaseRows&&!productionScreenEnabled())throw Error("구매 기록 검증 필요");const rows=freshPurchaseRows?await freshPurchaseRows():await createProductionScreenRepository(user).listAllPurchases!();if(!active.current||auth.currentUser?.uid!==uid)throw Error("계정 또는 계획 변경");request=reviewedPurchasedRuntimeRequest(plan!,reviewedDripper,selectedDevice,reverifyPurchasedSelection(purchased,rows));}else request=reviewedManualRuntimeRequest(plan!,reviewedDripper,selectedDevice,bean.trim());}
   const receipt=resume?await flow.resume():await flow.start(request);let restored:RestoredRuntimePlan|undefined;if(resume){try{restored=await flow.restorePlan({sessionId:receipt.receipt.sessionId,inputHash:receipt.inputHash});}catch{/* Invalid local plan never prevents confirmed-session recovery. */}}if(active.current&&auth.currentUser?.uid===uid)onOpen(receipt,resume?restored?.plan:plan??undefined,resume?restored?.selection.deviceId:selectedDevice,resume?restored?.selection.beanId:purchased?.components[0].beanId??bean.trim(),resume?restored?.selection.purchased:purchased);}
  catch{if(active.current){setError("저장 또는 서버 검증이 확인되지 않았습니다. 이전 요청을 복구하여 확인해 주세요.");try{const flow=browserStart(auth,uid,base);setPending(await flow.hasPending());setCancelTarget(await flow.pendingCancellation());}catch{setPending(null);}}}
  finally{lock.current=false;if(active.current)setBusy(false);}
 }
 async function retryCancel(){
  if(!available||!auth||!uid||!base||!cancelTarget||lock.current)return;
  lock.current=true;setBusy(true);setError("");
  try{const flow=browserStart(auth,uid,base);let restored:RestoredRuntimePlan|undefined;try{restored=await flow.restorePlan(cancelTarget);}catch{/* Still allow safe cancellation of a verified session. */}await flow.cancel(cancelTarget);if(active.current&&auth.currentUser?.uid===uid){setPending(false);setCancelTarget(null);if(restored&&onRestore)onRestore(restored);else if(!restored)setError("취소가 확인되었습니다. 이전 조건은 복원할 수 없어 직접 입력해 주세요.");}}
  catch{if(active.current&&auth.currentUser?.uid===uid){setError("취소 결과를 확인하지 못했습니다. 기존 요청은 보존됩니다.");try{const flow=browserStart(auth,uid,base);setPending(await flow.hasPending());setCancelTarget(await flow.pendingCancellation());}catch{setPending(null);}}}
  finally{lock.current=false;if(active.current)setBusy(false);}
 }
 async function verifyRemoteCancel(){
  if(!available||!auth||!uid||!base||lock.current)return;
  lock.current=true;setBusy(true);setError("");
  try{
   const flow=browserStart(auth,uid,base),target=await flow.pendingGateTarget();
   if(!target)throw Error("이전 세션이 확정되지 않았습니다.");
   let restored:RestoredRuntimePlan|undefined;try{restored=await flow.restorePlan(target);}catch{/* A local draft is optional. */}
   const result=await flow.verifyRemoteCancellation(target);
   if(active.current&&auth.currentUser?.uid===uid){
    if(result.released){setPending(false);setCancelTarget(null);if(restored&&onRestore)onRestore(restored);else setError("서버 취소 확인 완료. 추출 조건을 다시 입력해 주세요.");}
    else setError(result.gateStatus==="OPEN"?"서버에 취소가 확정되지 않았습니다. 기존 요청을 유지합니다.":"이미 추출이 시작되었습니다. 기존 추출을 복구하세요.");
   }
  }catch{if(active.current&&auth.currentUser?.uid===uid)setError("서버 취소 상태를 확인할 수 없습니다. 기존 요청을 유지합니다.");}
  finally{lock.current=false;if(active.current)setBusy(false);}
 }
 if(!onOpen)return null;
 if(!available)return plan?<section className="recipe-detail"><h3>실제 추출 시작</h3><button type="button" disabled>실제 추출 시작</button><p className="form-guidance">운영 Runtime 검증 및 연결 전에는 실제 추출을 시작할 수 없습니다. 미리보기는 계속 이용할 수 있습니다.</p></section>:null;
 if(!plan&&pending!==true&&!error)return null;
 const eligible=eligibleRuntimePlan(plan);
 return <section className="data-panel"><h3>실제 추출 시작 · 연결 후보</h3>{pending===true?<><p>이전 실행 요청이 있습니다. 새 Session을 생성하지 않고 복구합니다.</p>{cancelTarget?<button type="button" disabled={busy} onClick={()=>void retryCancel()}>이전 취소 확인 / 재시도</button>:<button type="button" disabled={busy} onClick={()=>void run(true)}>이전 추출 복구</button>}<button type="button" disabled={busy} onClick={()=>void verifyRemoteCancel()}>다른 기기 취소 확인</button></>:plan&&<><p>현재 지원 범위: {purchased?"구매 원두 구성":"단일 원두"}, 직접 입력 또는 저장 레시피 기반 푸어오버. 저장·추천 레시피도 직접 입력 또는 환산 확인한 표준 D와 단계 확정이 필요합니다. 실제 드리퍼는 예측용 드리퍼와 일치해야 합니다.</p>{plan.analysis.source.kind!=="manual"&&<p className="form-guidance">저장 원본 버전과 현재 조건을 서버에서 확인합니다. 추천 순위 자체는 서버 검증 대상이 아닙니다. 출처 확인된 공개 원본 및 원본 기반 파생 시작값은 실행 연결을 지원합니다. 파생값은 해당 원두·LOT의 실측이 아니며 단계는 사용자가 확정해야 합니다. 개인 과거 기록은 서버에 저장된 본인 원본, g 단위 기록량 및 정확한 구성 기록이 확인된 경우에만 새 계획으로 연결합니다. 별칭·미확인 기록 및 기타 공개 원본은 미리보기만 지원합니다.</p>}{purchased?<p>확정 구매 구성 {purchased.components.map(c=>c.doseG.toFixed(1)+"g ("+(c.ratioBp/100).toFixed(2)+"%)").join(" + ")} · 시작 전 구매 및 LOT 재확인</p>:<label>원두 Master ID<input value={bean} onChange={e=>setBean(e.target.value)} disabled={busy}/></label>}<label>실제 드리퍼<select value={selectedDevice} onChange={e=>setDevice(e.target.value)} disabled={busy||compatibleDevices.length<=1}><option value="">선택</option>{compatibleDevices.map(d=><option value={d.id} key={d.id}>{d.name}</option>)}</select></label><button type="button" className="primary-action" disabled={!eligible||(!purchased&&!bean.trim())||!selectedDevice||busy||pending!==false} onClick={()=>void run(false)}>확정 계획 저장 및 실제 추출 준비</button></>}{error&&<p role="alert">{error}</p>}</section>;
}
