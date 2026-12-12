import {describe,it,expect} from "vitest";
import {purchaseMetrics,purchaseInputPreview} from "./purchaseMetrics";
const base={date:"2026-12-01",quantity:.25,unit:"kg",amount:"10000",roastDate:"2026-11-28",bestBefore:"2026-12-10"};
describe("purchase derived fields",()=>{
 it("normalizes kg and derives unit price and elapsed calendar days",()=>expect(purchaseMetrics(base,"2026-12-06")).toEqual({weightG:250,pricePer100:4000,purchaseDays:5,roastDays:8,bestBeforeDays:4}));
 it("preserves unknown amounts and dates",()=>expect(purchaseMetrics({...base,amount:"",roastDate:"",bestBefore:""},"2026-12-06")).toMatchObject({pricePer100:null,roastDays:null,bestBeforeDays:null}));
 it("does not invent past elapsed days for future or invalid dates",()=>expect(purchaseMetrics({...base,date:"2026-12-08",roastDate:"2026-02-30",bestBefore:"2026-12-05"},"2026-12-06")).toMatchObject({purchaseDays:null,roastDays:null,bestBeforeDays:-1}));
 it("keeps zero price distinct from missing",()=>expect(purchaseMetrics({...base,amount:"0"},"2026-12-06").pricePer100).toBe(0));
});

it("previews exact entered units and price without guessing or changing a purchase",()=>{
 expect(purchaseInputPreview({quantity:"10",unit:"kg",amount:"50000"})).toEqual({weightG:10000,weightKg:10,pricePer100:500});
 expect(purchaseInputPreview({quantity:"1000",unit:"g",amount:"50000"})).toEqual({weightG:1000,weightKg:1,pricePer100:5000});
 expect(purchaseInputPreview({quantity:".25",unit:"kg",amount:""})).toEqual({weightG:250,weightKg:.25,pricePer100:null});
 expect(purchaseInputPreview({quantity:"1",unit:"kg",amount:"0"})?.pricePer100).toBe(0);
 for(const quantity of ["","0","-1","0x10","Infinity","1001"])expect(purchaseInputPreview({quantity,unit:"kg",amount:""})).toBeNull();
 expect(purchaseInputPreview({quantity:"1",unit:"oz",amount:""})).toBeNull();
});
