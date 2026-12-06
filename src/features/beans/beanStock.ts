import type {InventoryInputs} from "../slice1/slice1Types";
export type StockFilter="all"|"unrecorded"|"estimated-positive"|"estimated-empty"|"unknown";
export type BeanStock={state:Exclude<StockFilter,"all">;purchaseCount:number|null;weightG:number|null;usedG:number;estimateG:number|null;incomplete:boolean};
const valid=(n:number|null):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>0;
export function estimateBeanStock(beanId:string,inputs:InventoryInputs|null):BeanStock{
 const unknown:BeanStock={state:"unknown",purchaseCount:null,weightG:null,usedG:0,estimateG:null,incomplete:true};
 if(!inputs)return unknown;
 // A record with no bean reference is not assigned to any bean by analogy.
 const rows=inputs.purchases.filter(p=>p.beanId===beanId);
 const globalUnknown=inputs.purchases.some(p=>p.beanId===null)||inputs.usage.some(u=>u.beanId===null);
 const count=rows.length;
 if(!count)return {...unknown,state:globalUnknown?"unknown":"unrecorded",purchaseCount:0};
 const ids=new Set(rows.map(p=>p.id));let used=0,incomplete=globalUnknown;
 const seen=new Set<string>();
 for(const u of inputs.usage){
  if(seen.has(u.id)){incomplete=true;continue;}seen.add(u.id);
  if(u.beanId!==beanId)continue;
  if(!u.purchaseId||!ids.has(u.purchaseId)||!valid(u.doseG)){incomplete=true;continue;}
  used+=u.doseG;
 }
 if(rows.some(p=>p.status!=="user_recorded_review"||!valid(p.weightG)))return {...unknown,purchaseCount:count,usedG:used};
 const weight=rows.reduce((sum,p)=>sum+(p.weightG??0),0),estimate=weight-used;
 if(!Number.isFinite(weight)||!Number.isFinite(used))return {...unknown,purchaseCount:count};
 return {state:incomplete?"unknown":estimate>0.000001?"estimated-positive":"estimated-empty",purchaseCount:count,weightG:weight,usedG:used,estimateG:estimate,incomplete};
}
export function stockLabel(s:BeanStock){
 if(s.state==="unrecorded")return "연결된 구매 이력 없음";
 if(s.estimateG===null)return s.purchaseCount===null?"재고 자료 미확인":"구매 "+s.purchaseCount+"건 · 잔량 미확인";
 return "기록 기준 추정 "+s.estimateG.toLocaleString("ko-KR",{maximumFractionDigits:1})+"g"+(s.incomplete?" · 미연결/미측정 포함":" · 실재고 미확인");
}
