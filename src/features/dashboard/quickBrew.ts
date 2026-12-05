import {ACTIVE_BEAN_OPTIONS} from "../recipes/activeBeanOptions";
import {preferredBeanLabel} from "../recipes/preferredVendorBeans";
import {ACTIVE_DRIPPER_RECIPE_CANDIDATES} from "../recipes/beanDripperRecipeCombinations";
import {buildFullPlanReview,decimal,type PlanReview} from "../brewiq/fullPlanReview";
import {createPersonalPourReference} from "../brewiq/pourPlanPreview";
import {estimatePourReview,type EstimateDripper} from "../brewiq/pourResearchEstimate";
import type {BeanMasterView,PurchaseRecordView,RecipeVersionView} from "../slice1/slice1Types";
import type {HistoryRecord} from "../brewlog/BrewLogPage";
import {normalizeAnalysisMethod,type AnalysisSource} from "../brewiq/analysisDraft";
import type {SavedApplicability} from "./quickBri";

export type QuickBean=Readonly<{key:string;label:string;kind:"catalog"|"purchase"|"registered"|"history";profileId?:string;purchaseDate?:string;brewDate?:string;brewCount?:number;localBrewDate?:string;localBrewCount?:number}>;
export type QuickGrinder="standard_d"|"encore_original"|"feima_600n";
export type QuickSettings=Readonly<{device:EstimateDripper;grinder:QuickGrinder;dose:string;favoriteKeys:readonly string[];lastKeys:readonly string[];personal:readonly PersonalPlan[];savedApplicability?:readonly SavedApplicability[]}>;
export type PersonalPlan=Readonly<{key:string;device:EstimateDripper;ratio:number;temp:number;time:number;d:number;bypass:number}>;
export const QUICK_DEVICES=[{id:"bluebottle",name:"Blue Bottle"},{id:"hario",name:"Hario V60"},{id:"kalita",name:"Kalita Wave"}] as const;
export const QUICK_GRINDERS=[{id:"standard_d",name:"BrewMap 표준 D"},{id:"encore_original",name:"Baratza Encore Original"},{id:"feima_600n",name:"FEIMA 600N"}] as const;
export const QUICK_CATALOG:readonly QuickBean[]=Object.freeze(ACTIVE_BEAN_OPTIONS.map(b=>({key:"catalog:"+b.key,label:preferredBeanLabel(b.key,b.name),kind:"catalog" as const,profileId:b.key})));
const dateOk=(x:string)=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x));
export function purchasedBeans(beans:readonly BeanMasterView[],purchases:readonly PurchaseRecordView[]):QuickBean[]{
 return beans.filter(b=>b.id&&b.name.trim()).map(b=>{
  const p=purchases.filter(x=>x.beanId===b.id&&dateOk(x.date)).sort((a,z)=>z.date.localeCompare(a.date)||z.id.localeCompare(a.id))[0];
  return {key:"master:"+b.id,label:b.name,kind:p?"purchase" as const:"registered" as const,...(p?{purchaseDate:p.date}:{})};
 }).sort((a,b)=>(b.purchaseDate??"").localeCompare(a.purchaseDate??"")||a.label.localeCompare(b.label));
}
// A recorded label is not a BeanMaster or a verified LOT. Never name-match it.
export function historyBeans(records:readonly HistoryRecord[]):QuickBean[]{
 const m=new Map<string,{label:string;date:string;count:number}>(),seen=new Set<string>();
 for(const r of records){const label=r.content.bean_label_raw?.trim();if(!label||!dateOk(r.recorded_date)||seen.has(r.historical_brew_id))continue;
  seen.add(r.historical_brew_id);const old=m.get(label);m.set(label,{label,date:old&&old.date>r.recorded_date?old.date:r.recorded_date,count:(old?.count??0)+1});
 }
 return [...m.values()].map(x=>({key:"history:"+x.label,label:x.label,kind:"history" as const,brewDate:x.date,brewCount:x.count})).sort((a,b)=>b.brewDate.localeCompare(a.brewDate)||b.brewCount-a.brewCount||a.label.localeCompare(b.label));
}
export const DEFAULT_QUICK:QuickSettings=Object.freeze({device:"bluebottle",grinder:"standard_d",dose:"20",favoriteKeys:[],lastKeys:[],personal:[]});
const validDevice=(v:unknown):v is EstimateDripper=>QUICK_DEVICES.some(x=>x.id===v);
const validGrinder=(v:unknown):v is QuickGrinder=>QUICK_GRINDERS.some(x=>x.id===v);
const range=(v:unknown,lo:number,hi:number):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=lo&&v<=hi;
const validPersonal=(v:any):v is PersonalPlan=>!!v&&typeof v.key==="string"&&v.key.length<=512&&validDevice(v.device)&&range(v.ratio,10,20)&&range(v.temp,80,100)&&range(v.time,140,600)&&range(v.d,10,20)&&Number.isInteger(v.d)&&range(v.bypass,0,500);
function keys(x:unknown){return Array.isArray(x)?[...new Set(x.filter((v):v is string=>typeof v==="string"&&v.length>0&&v.length<=512))].slice(0,30):[];}
export function quickStorageKey(uid:string){if(!uid)throw Error("ACCOUNT_REQUIRED");return "brewmap.quick-preferences.v1:"+encodeURIComponent(uid);}
export function readQuickSettings(uid:string,storage:Pick<Storage,"getItem">):QuickSettings{
 const raw=storage.getItem(quickStorageKey(uid));if(raw===null)return DEFAULT_QUICK;
 const x=JSON.parse(raw);
 if(!x||!validDevice(x.device)||!validGrinder(x.grinder)||typeof x.dose!=="string"||!range(decimal(x.dose),5,40)||!Array.isArray(x.personal))throw Error("PREFERENCES_INVALID");
 const personal=x.personal.filter(validPersonal).slice(0,60);
 return {device:x.device,grinder:x.grinder,dose:x.dose,favoriteKeys:keys(x.favoriteKeys),lastKeys:keys(x.lastKeys),personal,savedApplicability:Array.isArray(x.savedApplicability)?x.savedApplicability.filter((v:unknown)=>{if(!v||typeof v!=="object")return false;const q=v as SavedApplicability;return [q.beanKey,q.recipeId,q.versionId].every(k=>typeof k==="string"&&k.length>0&&k.length<=512)&&validDevice(q.device)&&Number.isSafeInteger(q.versionNo)&&q.versionNo>0;}).slice(0,100):[]};
}
export function nativeGrind(d:number,grinder:QuickGrinder):string|null{
 if(!Number.isInteger(d)||d<10||d>20)return null;
 if(grinder==="feima_600n")return d>=14&&d<=18?String(4+(d-14)/4):null;
 return String(d);
}
export type QuickParameters=Readonly<{ratio:number;temp:number;time:number;d:number;bypass:number}>;
export function quickDefaults(bean:QuickBean,settings:QuickSettings):{parameters:QuickParameters;basis:string;candidateId:string|null}{
 const saved=settings.personal.find(p=>p.key===bean.key&&p.device===settings.device);
 const candidate=bean.profileId?ACTIVE_DRIPPER_RECIPE_CANDIDATES.find(r=>r.beanProfileId===bean.profileId&&r.dripperId===settings.device):undefined;
 if(saved)return {parameters:{ratio:saved.ratio,temp:saved.temp,time:saved.time,d:saved.d,bypass:saved.bypass},basis:"내가 기억한 조건 · 이 기기",candidateId:candidate?.id??null};
 return {parameters:{ratio:range(candidate?.targetRatio,10,20)?candidate.targetRatio:15,temp:range(candidate?.effectiveTemperatureC,80,100)?candidate.effectiveTemperatureC:93,time:150,d:14,bypass:0},basis:candidate?"원두·드리퍼 참고 비율/수온 + 개인 4단계 참고 계획":"일반 시작 조건 + 개인 4단계 참고 계획 (원두별 보정 미확인)",candidateId:candidate?.id??null};
}
// Explicit application of a saved plan to the selected bean/device. A saved
// recipe does not prove its original bean or device identity. No automatic
// interpretation of a free-text grinder scale or original event timing.
export function savedQuickParameters(v:RecipeVersionView,base:QuickParameters):QuickParameters{
 if(normalizeAnalysisMethod(v.brewMethod)!=="POUR_OVER")throw Error("푸어오버 저장 레시피만 적용할 수 있습니다.");
 const dose=decimal(v.doseG),water=decimal(v.contactWaterG),temp=decimal(v.waterTempC),time=decimal(v.brewTimeSeconds),bypass=decimal(v.bypassWaterG);
 if(dose===null||dose<=0||water===null||!range(water/dose,10,20)||!range(temp,80,100)||!range(time,140,600)||!range(bypass,0,500))throw Error("비율·수온·140초 이상 시간·바이패스가 명시된 저장 레시피를 선택해 주세요.");
 return {ratio:water/dose,temp,time,bypass,d:base.d};
}
export function buildQuickPlan(bean:QuickBean,settings:QuickSettings,parameters:QuickParameters,sourceOverride?:AnalysisSource):{plan:PlanReview;prediction:NonNullable<ReturnType<typeof estimatePourReview>>;native:string;basis:string}{
 const dose=decimal(settings.dose),p=parameters;
 if(!range(dose,5,40)||Math.abs(dose*10-Math.round(dose*10))>1e-7||!validDevice(settings.device)||!validGrinder(settings.grinder)||!range(p.ratio,10,20)||!range(p.temp,80,100)||!range(p.time,140,600)||!range(p.bypass,0,500))throw Error("원두량 5~40g (0.1g 단위), 비율 10~20, 수온 80~100°C 및 추출시간 140~600초를 확인하세요.");
 const native=nativeGrind(p.d,settings.grinder);if(native===null)throw Error("선택한 그라인더에서 D 눈금 환산이 지원되지 않습니다. 표준 D 또는 다른 눈금을 선택하세요.");
 const water=Math.round(dose*p.ratio*10)/10;
 const preset=createPersonalPourReference(String(dose),String(water),String(p.time),"POUR_OVER");
 const ref=quickDefaults(bean,settings);
 const plan=buildFullPlanReview({values:{brewMethod:"POUR_OVER",doseG:String(dose),contactWaterG:String(water),waterTempC:String(p.temp),brewTimeSeconds:String(p.time),bypassWaterG:String(p.bypass),grinderSetting:native,grinderScale:settings.grinder,equipmentNote:settings.device},source:sourceOverride??(ref.candidateId?{kind:"catalog_reference",candidateId:"derived:"+ref.candidateId,name:bean.label+" · 빠른 추출 참고"}:{kind:"manual"}),grinderChoice:settings.grinder,stages:preset.stages});
 if(plan.stages.some(s=>s.addedG/s.pourS>20))throw Error("주입 속도 20g/s 초과: 상세 레시피에서 단계별 시간을 조정하세요.");
 const prediction=estimatePourReview(plan,settings.device);if(!prediction)throw Error("현재 조건의 예상값을 계산할 수 없습니다.");
 return {plan,prediction,native,basis:ref.basis};
}

// A voluntary "I brewed this" marker is for home sorting only. It is not a
// BrewSession, a confirmed result, a saved recipe, or a measurement.
const guidePrefix=(uid:string)=>quickStorageKey(uid)+":guide-confirmed:";
export function markQuickGuideBrewed(uid:string,guideId:string,beanKey:string,storage:Pick<Storage,"getItem"|"setItem">,now=new Date()){
 if(!/^[-A-Za-z0-9_]{1,100}$/.test(guideId)||!beanKey||beanKey.length>512||!Number.isFinite(now.getTime()))throw Error("GUIDE_MARKER_INVALID");
 const key=guidePrefix(uid)+guideId;
 const old=storage.getItem(key);
 if(old!==null){const x=JSON.parse(old);if(x.beanKey!==beanKey)throw Error("GUIDE_MARKER_CONFLICT");return false;}
 storage.setItem(key,JSON.stringify({beanKey,at:now.toISOString()}));return true;
}
export function readQuickGuideMarkers(uid:string,storage:Pick<Storage,"length"|"key"|"getItem">){
 const result=new Map<string,{count:number;date:string}>(),prefix=guidePrefix(uid);
 for(let i=0;i<storage.length;i++){
  const k=storage.key(i);if(!k?.startsWith(prefix))continue;
  try{const v=JSON.parse(storage.getItem(k)??"null");if(!v||typeof v.beanKey!=="string"||!v.beanKey||v.beanKey.length>512||typeof v.at!=="string"||!Number.isFinite(Date.parse(v.at)))continue;
   const old=result.get(v.beanKey);result.set(v.beanKey,{count:(old?.count??0)+1,date:old&&old.date>v.at?old.date:v.at});
  }catch{/* Leave original unchanged. */}
 }
 return result;
}
