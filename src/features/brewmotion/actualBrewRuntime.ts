import type {Auth} from "firebase/auth";
import type {PlanReview} from "../brewiq/fullPlanReview";
// @ts-expect-error Existing browser-only JavaScript coordinator has no TS declarations.
import {createCalculatedBrewStart} from "../../../tools/host-session-client/src/calculated-brew-start.mjs";

export type StartReceipt={receipt:{status:"COMMITTED";sessionId:string;gateStatus:"OPEN"|"START_COMMITTED";replay:boolean};requestId:string;inputHash:string};
export type CancelTarget={sessionId:string;inputHash:string};
export type CancelReceipt={status:"CANCELLED";sessionId:string;operationId:string;reason:"USER_CANCELLED";committedAtMs:number;replay:boolean};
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
 const flow=createCalculatedBrewStart({baseUrl,authUid:uid,getCurrentUid:()=>auth.currentUser?.uid??null,getIdToken:()=>{journal.assertScope();return auth.currentUser!.getIdToken();},...journal}) as {start:(request:unknown)=>Promise<StartReceipt>;resume:()=>Promise<StartReceipt>;hasPending:()=>Promise<boolean>;pendingCancellation:()=>Promise<CancelTarget|null>;cancel:(target:CancelTarget)=>Promise<CancelReceipt>;releaseAfterResult:(result:{status:string;sessionId:string;inputHash:string;measurementId:string})=>Promise<boolean>};
 return {...flow,async cancel(target:CancelTarget){
  const timer=scopedJournal(auth,uid,"timer:"+target.sessionId);
  return timer.withLock(async()=>{timer.assertScope();if(await timer.store.load()!==null)throw Error("이전 Timer 명령을 먼저 복구해 주세요.");return flow.cancel(target);});
 }};
}
export const runtimeDevices=[{id:"DEV-BLUE-BOTTLE-DRIPPER",name:"Blue Bottle"},{id:"DEV-HARIO-V60-CLASSIC",name:"Hario V60 Classic"},{id:"DEV-KALITA-WAVE-155",name:"Kalita Wave 155"},{id:"DEV-KALITA-WAVE-185",name:"Kalita Wave 185"}] as const;
export function manualRuntimeRequest(plan:PlanReview,deviceId:string,beanId:string){
 if(plan.analysis.source.kind!=="manual"||plan.analysis.brewMethod!=="POUR_OVER"||plan.grind.choice!=="standard_d"||!Number.isInteger(plan.grind.standardD)||plan.stageStatus!=="complete"||!plan.stages.length||plan.analysis.waterTempC===null||plan.analysis.waterTempC<=0||plan.stages.some(s=>s.addedG/s.pourS>20)||!runtimeDevices.some(d=>d.id===deviceId)||!/^[-A-Za-z0-9_]{1,150}$/.test(beanId))throw Error("지원되는 수동 푸어오버 계획, 표준 D, 실제 원두 ID 및 드리퍼를 확인해 주세요.");
 return {confirmation:"CONFIRMED_MANUAL_INPUT",stageOrigin:"explicit_manual",plan,deviceId,selection:{brewType:"single",totalDoseG:plan.analysis.doseG,components:[{componentId:"single",beanId,ratioBp:10000,doseG:plan.analysis.doseG}]}};
}
export async function publicRuntimeModule(name:string){
 const url=new URL(import.meta.env.BASE_URL+name,window.location.href);
 return import(/* @vite-ignore */ url.href);
}
