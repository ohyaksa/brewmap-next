// Isolated aggregate contract. Complete scoped lists must come from a trusted
// adapter; this helper cannot prove completeness of arbitrary input arrays.
import type {InventoryInputs,PurchaseRecordView} from "../slice1/slice1Types";
import {matchingCorrectionInventory} from "./purchaseCorrectionCandidate";
import {estimateBeanStock} from "./beanStock";
type PurchaseRow={form:PurchaseRecordView;revision:number;weightG:number};
type InventoryRow=InventoryInputs["purchases"][number]&{revision:number};
export function reconcileCorrectionStock(beanId:string,lists:{complete:boolean;purchases:PurchaseRow[];inventory:InventoryRow[];usage:InventoryInputs["usage"]}){
 const unknown=()=>({consistent:false as const,stock:estimateBeanStock(beanId,null)});
 if(lists.complete!==true)return unknown();
 const purchases=new Map(lists.purchases.map(p=>[p.form.id,p])),inventory=new Map(lists.inventory.map(p=>[p.id,p]));
 if(purchases.size!==lists.purchases.length||inventory.size!==lists.inventory.length||purchases.size!==inventory.size)return unknown();
 for(const [id,p] of purchases){
  const i=inventory.get(id);
  const w=p.form.quantity*(p.form.unit==="kg"?1000:1);
  if(!["g","kg"].includes(p.form.unit)||w!==p.weightG||!i||i.weightG===null||i.beanId===null||!matchingCorrectionInventory({id,beanId:p.form.beanId,weightG:p.weightG,revision:p.revision},{id:i.id,beanId:i.beanId,weightG:i.weightG,revision:i.revision}))return unknown();
 }
 return {consistent:true as const,stock:estimateBeanStock(beanId,{purchases:lists.inventory,usage:lists.usage})};
}
