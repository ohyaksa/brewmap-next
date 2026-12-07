// Pure selection from authenticated owner-library purchase views. No writes,
// no stock decrement, no authorization. Server re-verifies owner/bean/LOT.
import type {PurchaseRecordView} from "../slice1/slice1Types";
export type PurchasedComponent={componentId:string;beanId:string;purchaseRecordId:string;lotId:string|null;ratioBp:number;doseG:number};
export type PurchasedBrewSelection={brewType:"single"|"blend";totalDoseG:number;components:PurchasedComponent[]};
export type PurchasedDoseInput={purchaseId:string;doseText:string};
const id=(x:unknown):x is string=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const tenths=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)&&v>0&&Number.isSafeInteger(Math.round(v*10))&&Math.abs(v*10-Math.round(v*10))<1e-8&&v<=10000;
const exact=(x:unknown,keys:readonly string[])=>!!x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const fail=()=>{throw Error("실제 구매 원두 및 0.1g 단위 배합량을 확인해 주세요.");};
export function validatePurchasedSelection(v:unknown,totalDoseG:number):PurchasedBrewSelection{
 const x=v as PurchasedBrewSelection;
 if(!exact(x,["brewType","totalDoseG","components"])||!tenths(totalDoseG)||x.totalDoseG!==totalDoseG||!Array.isArray(x.components)||x.components.length<1||x.components.length>3||x.brewType!==(x.components.length===1?"single":"blend"))return fail();
 const purchases=new Set<string>();let bp=0,mass=0;
 const components=x.components.map((c,i)=>{
  if(!exact(c,["componentId","beanId","purchaseRecordId","lotId","ratioBp","doseG"])||c.componentId!=="purchase-"+(i+1)||!id(c.beanId)||!id(c.purchaseRecordId)||purchases.has(c.purchaseRecordId)||!(c.lotId===null||id(c.lotId))||!Number.isSafeInteger(c.ratioBp)||c.ratioBp<=0||c.ratioBp>10000||!tenths(c.doseG)||Math.abs(c.doseG-totalDoseG*c.ratioBp/10000)>0.050000001)return fail();
  purchases.add(c.purchaseRecordId);bp+=c.ratioBp;mass+=Math.round(c.doseG*10);
  return {componentId:c.componentId,beanId:c.beanId,purchaseRecordId:c.purchaseRecordId,lotId:c.lotId,ratioBp:c.ratioBp,doseG:c.doseG};
 });
 if(bp!==10000||mass!==Math.round(totalDoseG*10))return fail();
 return {brewType:x.brewType,totalDoseG,components};
}
export function buildPurchasedSelection(rows:readonly PurchaseRecordView[],inputs:readonly PurchasedDoseInput[],totalDoseG:number):PurchasedBrewSelection{
 if(!tenths(totalDoseG)||inputs.length<1||inputs.length>3)return fail();
 const available=new Map<string,PurchaseRecordView>();
 for(const p of rows){if(!id(p.id)||available.has(p.id)||!id(p.beanId)||!(p.coffeeLotId===null||id(p.coffeeLotId)))return fail();available.set(p.id,p);}
 const total=Math.round(totalDoseG*10);
 const components=inputs.map((r,i)=>{
  const p=available.get(r.purchaseId),text=r.doseText.trim();
  if(!p||!/^\d+(?:\.\d)?$/.test(text)||!tenths(Number(text)))return fail();
  const d=Math.round(Number(text)*10),numerator=d*10000;
  return {componentId:"purchase-"+(i+1),beanId:p.beanId,purchaseRecordId:p.id,lotId:p.coffeeLotId??null,doseG:d/10,ratioBp:Math.floor(numerator/total),remainder:numerator%total};
 });
 if(components.reduce((sum,c)=>sum+Math.round(c.doseG*10),0)!==total)return fail();
 // Largest remainder, stable input order for ties; no change to user mass.
 const ranked=components.map((c,i)=>({i,r:c.remainder})).sort((a,b)=>b.r-a.r||a.i-b.i);
 const missing=10000-components.reduce((s,c)=>s+c.ratioBp,0);
 if(missing<0||missing>components.length)return fail();
 for(const {i} of ranked.slice(0,missing))components[i].ratioBp++;
 return validatePurchasedSelection({brewType:components.length===1?"single":"blend",totalDoseG,components:components.map(({remainder:_,...c})=>c)},totalDoseG);
}
// An old local draft is not proof of current purchase ownership. Rebuild from
// the freshly loaded owner list and require an exact match of every component.
export function reverifyPurchasedSelection(selection:PurchasedBrewSelection,rows:readonly PurchaseRecordView[]){
 const old=validatePurchasedSelection(selection,selection.totalDoseG);
 const fresh=buildPurchasedSelection(rows,old.components.map(c=>({purchaseId:c.purchaseRecordId,doseText:c.doseG.toFixed(1)})),old.totalDoseG);
 if(JSON.stringify(old)!==JSON.stringify(fresh))throw Error("구매 또는 LOT 연결이 변경되었습니다. 다시 선택해 주세요.");
 return fresh;
}
