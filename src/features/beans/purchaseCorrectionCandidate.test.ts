import {describe,it,expect} from "vitest";
import {correctionSnapshotValid,initialCorrectionDraft,prepareCorrection,matchingCorrectionInventory,type CorrectionSnapshot} from "./purchaseCorrectionCandidate";
const form={id:"purchase-1",beanId:"bean-1",coffeeLotId:null,date:"2026-12-01",quantity:.25,unit:"kg",seller:"seller",product:"product",amount:"10000",currency:"KRW",roastDate:"",bestBefore:"",memo:""};
const fixture=():CorrectionSnapshot=>({purchase:{id:form.id,beanId:form.beanId,form:{...form},weightG:250,price:10000,currency:"KRW",pricePer100:4000},inventory:{id:form.id,beanId:form.beanId,status:"user_recorded_review",weightG:250},correction:{revision:0,originalForm:{...form},latest:null}});
describe("isolated correction UI preparation",()=>{
 it("prepares exactly permitted fields, original purchase ID, revision and stable operation ID",()=>{
  const s=fixture(),d={...initialCorrectionDraft(s),quantity:"500",unit:"g" as const,reason:"입력 정정",confirmed:true};
  expect(prepareCorrection(s,d,"operation-1").request).toEqual({purchaseId:form.id,operationId:"operation-1",expectedRevision:0,changes:{quantity:500,unit:"g",amount:"10000",currency:"KRW"},reason:"입력 정정",confirmed:true});
  expect(s.purchase.form).toEqual(form);
 });
 it("blocks decreases, stale mismatched snapshot, invalid price, missing reason and confirmation",()=>{
  const s=fixture(),d={...initialCorrectionDraft(s),amount:"9000",reason:"수정",confirmed:true};
  for(const invalid of [{...d,quantity:".1"},{...d,amount:"-1"},{...d,reason:" "},{...d,confirmed:false}])expect(prepareCorrection(s,invalid,"op").request).toBeNull();
  expect(prepareCorrection({...s,inventory:{...s.inventory,weightG:500}},d,"op").request).toBeNull();
  expect(prepareCorrection(s,{...d,amount:""},"op").request?.changes.amount).toBe("");
  expect(prepareCorrection(s,{...d,amount:"0"},"op").request?.changes.amount).toBe("0");
 });
 it("fails closed across independent reads with mismatched revision even if weight matches",()=>{
  const p={id:"p",beanId:"b",weightG:250,revision:1};
  expect(matchingCorrectionInventory(p,{...p})).toBe(true);
  expect(matchingCorrectionInventory(p,{...p,revision:0})).toBe(false);
  expect(matchingCorrectionInventory(p,null)).toBe(false);
  const s=fixture();expect(correctionSnapshotValid(s)).toBe(true);
  expect(correctionSnapshotValid({...s,correction:{...s.correction,revision:2}})).toBe(false);
 });
});

it("rejects malformed projections and revision zero that differs from original",()=>{
 const s=fixture();expect(correctionSnapshotValid(null as unknown as CorrectionSnapshot)).toBe(false);
 expect(correctionSnapshotValid({...s,purchase:{...s.purchase,form:{...s.purchase.form,amount:"-10"},price:-10,pricePer100:-4}})).toBe(false);
 expect(correctionSnapshotValid({...s,purchase:{...s.purchase,form:{...s.purchase.form,amount:"9000"},price:9000,pricePer100:3600}})).toBe(false);
});
