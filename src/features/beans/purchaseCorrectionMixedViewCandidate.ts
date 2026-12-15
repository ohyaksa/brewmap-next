// Isolated mixed-read presentation. No writes or actual stock claims.
import type {InventoryInputs,PurchaseRecordView,SelectedPurchaseInput} from "../slice1/slice1Types";
import {correctionSnapshotValid,type CorrectionSnapshot} from "./purchaseCorrectionCandidate";
import {purchaseMetrics} from "./purchaseMetrics";
import {estimateBeanStock} from "./beanStock";
type PurchaseRow={id:string;beanId:string|null;label:string;form:PurchaseRecordView|null;correctionRevision?:number;selectedInput?:SelectedPurchaseInput};
type InventoryRow=InventoryInputs["purchases"][number]&{correctionRevision?:number};
export type MixedCorrectionRead={scope:"verified-account-record-scope";complete:true;purchases:PurchaseRow[];inventory:InventoryRow[];usage:InventoryInputs["usage"];projections:CorrectionSnapshot[]};
const id=(v:unknown):v is string=>typeof v==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(v);
const nullableId=(v:unknown)=>v===null||id(v);
const positiveOrNull=(v:unknown)=>v===null||typeof v==="number"&&Number.isFinite(v)&&v>0;
const unique=(rows:{id:string}[])=>rows.every(r=>!!r&&id(r.id))&&new Set(rows.map(r=>r.id)).size===rows.length;
const sameForm=(a:PurchaseRecordView,b:PurchaseRecordView)=>["id","beanId","coffeeLotId","date","quantity","unit","seller","product","amount","currency","roastDate","bestBefore","memo"].every(k=>a[k as keyof PurchaseRecordView]===b[k as keyof PurchaseRecordView]);
export function validMixedCorrectionRead(value:unknown):value is MixedCorrectionRead{
 const r=value as MixedCorrectionRead;
 if(!r||r.scope!=="verified-account-record-scope"||r.complete!==true||!Array.isArray(r.purchases)||!Array.isArray(r.inventory)||!Array.isArray(r.usage)||!Array.isArray(r.projections))return false;
 if(!unique(r.purchases)||!unique(r.inventory)||!unique(r.usage)||r.purchases.length!==r.inventory.length||!r.projections.every(correctionSnapshotValid))return false;
 const inv=new Map(r.inventory.map(i=>[i.id,i])),projections=new Map(r.projections.map(s=>[s.purchase.id,s]));
 if(projections.size!==r.projections.length)return false;
 for(const p of r.purchases){
  const i=inv.get(p.id),s=projections.get(p.id);
  if(!i||!nullableId(p.beanId)||i.beanId!==p.beanId||typeof p.label!=="string"||typeof i.status!=="string"||!positiveOrNull(i.weightG))return false;
  if(s){
   if(!p.form||!sameForm(p.form,s.purchase.form)||p.beanId!==s.purchase.beanId||i.weightG!==s.inventory.weightG||i.status!==s.inventory.status||i.correctionRevision!==s.correction.revision||(p.correctionRevision??0)!==s.correction.revision)return false;
   projections.delete(p.id);
  }else{
   if(p.correctionRevision!==undefined||i.correctionRevision!==undefined)return false;
   if(p.form){
    const f=p.form;
    if(f.id!==p.id||f.beanId!==p.beanId||!["date","seller","product","amount","currency","roastDate","bestBefore","memo"].every(k=>typeof f[k as keyof PurchaseRecordView]==="string")||!nullableId(f.coffeeLotId)||! /^[A-Z]{3}$/.test(f.currency)||!["g","kg"].includes(f.unit))return false;
    const metrics=purchaseMetrics(f);
    if(metrics.weightG===null||!Number.isFinite(metrics.weightG)||i.weightG!==null&&metrics.weightG!==i.weightG)return false;
   }
   if(p.selectedInput){
    const input=p.selectedInput;
    if(!p.form||!id(input.vendorProductId)||!nullableId(input.profileVersionId)||!(input.packageCount===null||Number.isSafeInteger(input.packageCount)&&input.packageCount>0)||!input.purchase||!sameForm(p.form,{...input.purchase,id:p.id}))return false;
   }
  }
 }
 return projections.size===0&&r.usage.every(u=>nullableId(u.beanId)&&nullableId(u.purchaseId)&&positiveOrNull(u.doseG));
}
export function mixedBeanStock(beanId:string,value:unknown){
 if(!validMixedCorrectionRead(value))return estimateBeanStock(beanId,null);
 const stock=estimateBeanStock(beanId,{purchases:value.inventory,usage:value.usage});
 // Missing, inconsistent or negative recorded consumption cannot justify a
 // displayed remainder. Even a valid recorded estimate is not physical stock.
 const hasMeasured=value.usage.some(u=>u.beanId===beanId&&u.doseG!==null&&u.purchaseId!==null);
 return stock.incomplete||!hasMeasured||stock.estimateG===null||stock.estimateG<0?{...stock,state:"unknown" as const,estimateG:null,incomplete:true}:stock;
}
