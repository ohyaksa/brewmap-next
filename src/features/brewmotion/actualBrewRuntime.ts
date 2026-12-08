import publicIds from "../recipes/verifiedPublicRecipeIds.json";
import type {Auth} from "firebase/auth";
import {validatePurchasedSelection,type PurchasedBrewSelection} from "./purchasedBrewSelection";
import {buildFullPlanReview,confirmStandardD,type PlanReview} from "../brewiq/fullPlanReview";
// @ts-expect-error Existing browser-only JavaScript coordinator has no TS declarations.
import {createCalculatedBrewStart} from "../../../tools/host-session-client/src/calculated-brew-start.mjs";

export type StartReceipt={receipt:{status:"COMMITTED";sessionId:string;gateStatus:"OPEN"|"START_COMMITTED";replay:boolean};requestId:string;inputHash:string};
export type CancelTarget={sessionId:string;inputHash:string};
export type CancelReceipt={status:"CANCELLED";sessionId:string;operationId:string;reason:"USER_CANCELLED";committedAtMs:number;replay:boolean};
export type GateReceipt={sessionId:string;inputHash:string;gateStatus:"OPEN"|"START_COMMITTED"|"CANCEL_COMMITTED";released:boolean};
export type RuntimeSelection={deviceId:string;beanId:string;purchased?:PurchasedBrewSelection};
export type RestoredRuntimePlan={plan:PlanReview;selection:RuntimeSelection};
type Journal={load:()=>Promise<unknown>;save:(x:unknown)=>Promise<void>};
export function runtimeBase():string|null{
 if(import.meta.env.VITE_BREWMAP_RUNTIME_UI_ENABLED!=="true")return null;
 try{const u=new URL(import.meta.env.VITE_BREWMAP_RUNTIME_API_URL??"");return u.protocol==="https:"&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname==="/"?u.origin:null;}catch{return null;}
}
export function scopedJournal(auth:Auth,uid:string,name:string){
 const guard=()=>{if(auth.currentUser?.uid!==uid)throw Error("로그인 계정이 변경되었습니다.");};
 if(!navigator.locks||typeof navigator.locks.request!=="function")throw Error("이 브라우저는 안전한 중복 요청 방지를 지원하지 않습니다.");
 const key="brewmap.runtime.v1:"+encodeURIComponent(uid)+":"+name;
 const store:Journal={async load(){guard();const raw=localStorage.getItem(key);return raw===null?null:JSON.parse(raw);},async save(x){guard();if(x===null)localStorage.removeItem(key);else localStorage.setItem(key,JSON.stringify(x));}};
 return {store,withLock:<T,>(work:()=>Promise<T>)=>navigator.locks.request(key,async()=>{guard();return work();}),assertScope:guard};
}
export function browserStart(auth:Auth,uid:string,baseUrl:string){
 const journal=scopedJournal(auth,uid,"start");
 const flow=createCalculatedBrewStart({baseUrl,authUid:uid,getCurrentUid:()=>auth.currentUser?.uid??null,getIdToken:()=>{journal.assertScope();return auth.currentUser!.getIdToken();},...journal}) as {start:(request:unknown)=>Promise<StartReceipt>;resume:()=>Promise<StartReceipt>;hasPending:()=>Promise<boolean>;pendingCancellation:()=>Promise<CancelTarget|null>;pendingGateTarget:()=>Promise<CancelTarget|null>;verifyRemoteCancellation:(target:CancelTarget,beforeRelease?:()=>Promise<void>)=>Promise<GateReceipt>;readPendingRequest:(target:CancelTarget)=>Promise<unknown>;cancel:(target:CancelTarget)=>Promise<CancelReceipt>;releaseAfterResult:(result:{status:string;sessionId:string;inputHash:string;measurementId:string})=>Promise<boolean>};
 return {...flow,async verifyRemoteCancellation(target:CancelTarget){
  const timer=scopedJournal(auth,uid,"timer:"+target.sessionId);
  return timer.withLock(async()=>{
   timer.assertScope();const pending=await timer.store.load();
   if(pending===null)return flow.verifyRemoteCancellation(target);
   const q=pending as Record<string,unknown>;
   if(!q||typeof q!=="object"||Array.isArray(q)||Object.keys(q).sort().join(",")!=="command,expectedSequence,operationId,sessionId"||q.sessionId!==target.sessionId||q.command!=="START"||q.expectedSequence!==0||typeof q.operationId!=="string"||!/^[-A-Za-z0-9_]{1,128}$/.test(q.operationId))throw Error("이전 Timer 명령을 먼저 복구해 주세요.");
   return flow.verifyRemoteCancellation(target,async()=>{
    timer.assertScope();const current=await timer.store.load();
    if(!current||typeof current!=="object"||Object.keys(current).length!==4||!Object.entries(q).every(([k,v])=>(current as Record<string,unknown>)[k]===v))throw Error("Timer 명령이 변경되었습니다.");
    // Timer first. If start journal release fails, it remains retryable.
    await timer.store.save(null);timer.assertScope();
   });
  });
 },async restorePlan(target:CancelTarget){return restoreRuntimePlan(await flow.readPendingRequest(target));},async cancel(target:CancelTarget){
  const timer=scopedJournal(auth,uid,"timer:"+target.sessionId);
  return timer.withLock(async()=>{timer.assertScope();if(await timer.store.load()!==null)throw Error("이전 Timer 명령을 먼저 복구해 주세요.");return flow.cancel(target);});
 }};
}
export const runtimeDevices=[{id:"DEV-BLUE-BOTTLE-DRIPPER",name:"Blue Bottle"},{id:"DEV-HARIO-V60-CLASSIC",name:"Hario V60 Classic"},{id:"DEV-KALITA-WAVE-155",name:"Kalita Wave 155"},{id:"DEV-KALITA-WAVE-185",name:"Kalita Wave 185"}] as const;
export function runtimeDevicesForReview(family:string){
 return runtimeDevices.filter(d=>family==="bluebottle"?d.id==="DEV-BLUE-BOTTLE-DRIPPER":family==="hario"?d.id==="DEV-HARIO-V60-CLASSIC":family==="kalita"?d.id.startsWith("DEV-KALITA-WAVE-"):false);
}
export function supportedRuntimeSource(source:PlanReview["analysis"]["source"]){return source.kind==="manual"||source.kind==="saved_recipe"||source.kind==="recommendation_reference"&&(source.reference.candidateKind==="saved_recipe"||source.reference.candidateKind==="personal_history"&&/^history:hbr1_[a-f0-9]{64}$/.test(source.reference.candidateId)||source.reference.candidateKind==="public_reference"&&publicIds.includes(source.reference.candidateId));}
export function eligibleRuntimePlan(plan:PlanReview|null){return !!plan&&supportedRuntimeSource(plan.analysis.source)&&plan.analysis.brewMethod==="POUR_OVER"&&(plan.grind.choice==="standard_d"||plan.standardDConfirmed===true)&&Number.isInteger(plan.grind.standardD)&&plan.stageStatus==="complete";}
export function reviewedManualRuntimeRequest(plan:PlanReview,reviewedDripper:string,deviceId:string,beanId:string){
 if(!runtimeDevicesForReview(reviewedDripper).some(d=>d.id===deviceId))throw Error("예측한 드리퍼와 실제 드리퍼를 일치시켜 주세요.");
 return manualRuntimeRequest(plan,deviceId,beanId);
}
export function manualRuntimeRequest(plan:PlanReview,deviceId:string,beanId:string){
 if(plan.standardDConfirmed===true)confirmStandardD(plan);
 if(!eligibleRuntimePlan(plan)||plan.analysis.brewMethod!=="POUR_OVER"||(plan.grind.choice!=="standard_d"&&plan.standardDConfirmed!==true)||!Number.isInteger(plan.grind.standardD)||plan.stageStatus!=="complete"||!plan.stages.length||plan.analysis.waterTempC===null||plan.analysis.waterTempC<=0||plan.stages.some(s=>s.addedG/s.pourS>20)||!runtimeDevices.some(d=>d.id===deviceId)||!/^[-A-Za-z0-9_]{1,150}$/.test(beanId))throw Error("지원되는 수동 푸어오버 계획, 표준 D, 실제 원두 ID 및 드리퍼를 확인해 주세요.");
 const source=plan.analysis.source;
 if(source.kind==="recommendation_reference"&&!runtimeDevicesForReview(source.reference.deviceFamily).some(d=>d.id===deviceId))throw Error("추천 출처의 드리퍼를 확인해 주세요.");
 return {confirmation:source.kind==="manual"?"CONFIRMED_MANUAL_INPUT":"CONFIRMED_RECIPE_INPUT",stageOrigin:"explicit_manual",plan,deviceId,selection:{brewType:"single",totalDoseG:plan.analysis.doseG,components:[{componentId:"single",beanId,ratioBp:10000,doseG:plan.analysis.doseG}]}};
}
export function purchasedRuntimeRequest(plan:PlanReview,deviceId:string,selection:PurchasedBrewSelection){
 const verified=validatePurchasedSelection(selection,plan.analysis.doseG);
 return {...manualRuntimeRequest(plan,deviceId,verified.components[0].beanId),selection:verified};
}
export function reviewedPurchasedRuntimeRequest(plan:PlanReview,reviewedDripper:string,deviceId:string,selection:PurchasedBrewSelection){
 if(!runtimeDevicesForReview(reviewedDripper).some(d=>d.id===deviceId))throw Error("예측한 드리퍼와 실제 드리퍼를 일치시켜 주세요.");
 return purchasedRuntimeRequest(plan,deviceId,selection);
}
// Local request data is only a draft, never server-confirmed execution authority.
export function restoreRuntimePlan(raw:unknown):RestoredRuntimePlan{
 const invalid=()=>Error("이전 추출 조건을 복원할 수 없습니다. 직접 입력해 주세요.");
 if(!raw||typeof raw!=="object")throw invalid();
 const x=raw as ReturnType<typeof manualRuntimeRequest>|ReturnType<typeof purchasedRuntimeRequest>;
 const p=x.plan,a=p?.analysis,selection=x.selection,c=selection?.components?.[0];
 if(!a?.source||!supportedRuntimeSource(a.source)||x.confirmation!==(a.source.kind==="manual"?"CONFIRMED_MANUAL_INPUT":"CONFIRMED_RECIPE_INPUT")||x.stageOrigin!=="explicit_manual"||p?.status!=="ANALYSIS_ONLY"||p.executionEligible!==false||a.brewMethod!=="POUR_OVER"||(p.grind?.choice!=="standard_d"&&p.standardDConfirmed!==true)||!Array.isArray(p.stages)||p.stages.length>30||!Array.isArray(selection?.components)||typeof c?.beanId!=="string"||typeof x.deviceId!=="string")throw invalid();
 const numberText=(n:unknown)=>{if(n===null)return "";if(typeof n!=="number"||!Number.isFinite(n))throw invalid();return String(n);};
 const optionalText=(v:unknown)=>{if(v===null)return "";if(typeof v!=="string")throw invalid();return v;};
 const rawInput=p.rawInput;
 const reviewed=buildFullPlanReview({values:{brewMethod:optionalText(a.rawBrewMethod),doseG:rawInput?.doseG??numberText(a.doseG),contactWaterG:rawInput?.contactWaterG??numberText(a.contactWaterG),bypassWaterG:rawInput?.bypassWaterG??numberText(a.bypassWaterG),waterTempC:rawInput?.waterTempC??numberText(a.waterTempC),brewTimeSeconds:rawInput?.brewTimeSeconds??numberText(a.brewTimeSeconds),grinderSetting:rawInput?.grinderSetting??optionalText(a.grinderSetting),grinderScale:optionalText(a.grinderScale),equipmentNote:optionalText(a.equipmentNote)},source:a.source,grinderChoice:p.grind.choice,captureRaw:rawInput!==undefined,stages:rawInput?.stages??p.stages.map(row=>({amountG:numberText(row.addedG),pourS:numberText(row.pourS),waitS:numberText(row.waitS)}))});
 const plan=p.standardDConfirmed===true?confirmStandardD(reviewed):reviewed;
 const purchased=c.componentId!=="single"?validatePurchasedSelection(selection,plan.analysis.doseG):undefined;
 const reconstructed=purchased?purchasedRuntimeRequest(plan,x.deviceId,purchased):manualRuntimeRequest(plan,x.deviceId,c.beanId);
 const canonical=(v:unknown):string=>{if(v===null||typeof v!=="object")return JSON.stringify(v)??"undefined";if(Array.isArray(v))return "["+v.map(canonical).join(",")+"]";return "{"+Object.entries(v).sort(([k],[l])=>k<l?-1:k>l?1:0).map(([k,w])=>JSON.stringify(k)+":"+canonical(w)).join(",")+"}";};
 if(canonical(raw)!==canonical(reconstructed))throw invalid();
 return {plan,selection:{deviceId:x.deviceId,beanId:c.beanId,...(purchased?{purchased}:{})}};
}
export async function publicRuntimeModule(name:string){
 const url=new URL(import.meta.env.BASE_URL+name,window.location.href);
 return import(/* @vite-ignore */ url.href);
}
