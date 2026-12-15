import {it,expect} from "vitest";
import {reconcileCorrectionStock} from "./purchaseCorrectionStockCandidate";
it("uses only matched complete purchase and inventory lists; rejects stale revision and duplicates",()=>{
 const form={id:"p",beanId:"b",date:"2026-12-01",quantity:500,unit:"g",seller:"s",product:"p",amount:"10000",currency:"KRW",roastDate:"",bestBefore:"",memo:""};
 const p={form,revision:1,weightG:500},i={id:"p",beanId:"b",weightG:500,revision:1,status:"user_recorded_review"};
 const base={complete:true,purchases:[p],inventory:[i],usage:[{id:"u",beanId:"b",purchaseId:"p",doseG:30}]};
 expect(reconcileCorrectionStock("b",base)).toMatchObject({consistent:true,stock:{weightG:500,estimateG:470}});
 for(const invalid of [{...base,complete:false},{...base,inventory:[{...i,revision:0}]},{...base,inventory:[]},{...base,purchases:[p,p]}])expect(reconcileCorrectionStock("b",invalid)).toMatchObject({consistent:false,stock:{estimateG:null}});
});
