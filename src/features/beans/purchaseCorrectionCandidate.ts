// Isolated UI contract. No production repository, HTTP, storage or owner authority.
import type {PurchaseRecordView} from "../slice1/slice1Types";
import {purchaseInputPreview} from "./purchaseMetrics";
export type CorrectionValues={quantity:number;unit:"g"|"kg";amount:string;currency:string};
export type CorrectionDraft={quantity:string;unit:"g"|"kg";amount:string;currency:string;reason:string;confirmed:boolean};
export type CorrectionSnapshot={purchase:{id:string;beanId:string;form:PurchaseRecordView;weightG:number;price:number|null;currency:string;pricePer100:number|null};inventory:{id:string;beanId:string;status:string;weightG:number};correction:{revision:number;originalForm:PurchaseRecordView;latest:{reason:string;occurredAt:string}|null}};
export type CorrectionRequest={purchaseId:string;operationId:string;expectedRevision:number;changes:CorrectionValues;reason:string;confirmed:true};
const id=(s:unknown)=>typeof s==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(s);
const revision=(v:number)=>Number.isSafeInteger(v)&&v>=0&&v<=100;
const weight=(f:PurchaseRecordView)=>purchaseInputPreview({quantity:String(f.quantity),unit:f.unit,amount:f.amount})?.weightG;
export function matchingCorrectionInventory(purchase:{id:string;beanId:string;weightG:number;revision:number},inventory:{id:string;beanId:string;weightG:number;revision:number}|null){
 return !!inventory&&revision(purchase.revision)&&purchase.revision===inventory.revision&&id(purchase.id)&&purchase.id===inventory.id&&purchase.beanId===inventory.beanId&&Number.isFinite(purchase.weightG)&&purchase.weightG>0&&purchase.weightG===inventory.weightG;
}
export function correctionSnapshotValid(s:CorrectionSnapshot){
 if(!s||typeof s!=="object")return false;
 const p=s.purchase,c=s.correction,i=s.inventory;
 if(!p||!c||!i||!p.form||!c.originalForm)return false;
 for(const f of [p.form,c.originalForm]){
  if(typeof f.quantity!=="number"||typeof f.amount!=="string"||typeof f.currency!=="string"||! /^[A-Z]{3}$/.test(f.currency)||!["g","kg"].includes(f.unit)||!["date","seller","product","roastDate","bestBefore","memo"].every(k=>typeof f[k as keyof PurchaseRecordView]==="string"))return false;
  if(f.amount.trim()!==""&&(!/^\d+(?:\.\d+)?$/.test(f.amount.trim())||!Number.isFinite(Number(f.amount))||Number(f.amount)>1e12))return false;
 }
 const originalWeight=weight(c.originalForm),currentWeight=weight(p.form);
 return id(p.id)&&id(p.beanId)&&p.form.id===p.id&&p.form.beanId===p.beanId&&c.originalForm.id===p.id&&c.originalForm.beanId===p.beanId&&revision(c.revision)&&
  (c.revision===0?c.latest===null&&p.form.quantity===c.originalForm.quantity&&p.form.unit===c.originalForm.unit&&p.form.amount===c.originalForm.amount&&p.form.currency===c.originalForm.currency:!!c.latest&&typeof c.latest.reason==="string"&&!!c.latest.reason.trim()&&typeof c.latest.occurredAt==="string"&&Number.isFinite(Date.parse(c.latest.occurredAt)))&&
  originalWeight!==undefined&&currentWeight===p.weightG&&p.weightG>=originalWeight&&
  i.status==="user_recorded_review"&&matchingCorrectionInventory({...p,revision:c.revision},{...i,revision:c.revision})&&
  p.form.currency===p.currency&&p.price===(p.form.amount.trim()===""?null:Number(p.form.amount))&&
  p.pricePer100===(p.price===null?null:p.price*100/p.weightG)&&
  ["date","seller","product","coffeeLotId","roastDate","bestBefore","memo"].every(k=>p.form[k as keyof PurchaseRecordView]===c.originalForm[k as keyof PurchaseRecordView]);
}
export function initialCorrectionDraft(s:CorrectionSnapshot):CorrectionDraft{
 return {quantity:String(s.purchase.form.quantity),unit:s.purchase.form.unit==="kg"?"kg":"g",amount:s.purchase.form.amount,currency:s.purchase.form.currency,reason:"",confirmed:false};
}
export function prepareCorrection(s:CorrectionSnapshot,d:CorrectionDraft,operationId:string):{request:CorrectionRequest|null;error:string}{
 const fail=(error:string)=>({request:null,error});
 if(!correctionSnapshotValid(s)||!id(operationId)||operationId.length>128||s.correction.revision>=100)return fail("정정 자료 또는 버전을 다시 확인해 주세요.");
 const preview=purchaseInputPreview(d);
 if(!preview||!Number.isFinite(preview.weightG))return fail("구매량과 단위를 확인해 주세요.");
 if(preview.weightG<s.purchase.weightG)return fail("사용량 검증 전 구매 중량 감소는 허용되지 않습니다.");
 if(d.amount.trim()!==""&&(!/^\d+(?:\.\d+)?$/.test(d.amount.trim())||!Number.isFinite(Number(d.amount))||Number(d.amount)>1e12))return fail("구매가격을 확인해 주세요.");
 if(!/^[A-Z]{3}$/.test(d.currency))return fail("통화를 확인해 주세요.");
 const changes={quantity:Number(d.quantity),unit:d.unit,amount:d.amount,currency:d.currency};
 const p=s.purchase.form;
 if(changes.quantity===p.quantity&&changes.unit===p.unit&&changes.amount===p.amount&&changes.currency===p.currency)return fail("변경된 내용이 없습니다.");
 if(!d.reason.trim()||d.reason.length>500)return fail("수정 사유를 입력해 주세요.");
 if(!d.confirmed)return fail("정정 내용을 확인해 주세요.");
 return {request:{purchaseId:p.id,operationId,expectedRevision:s.correction.revision,changes,reason:d.reason,confirmed:true},error:""};
}
