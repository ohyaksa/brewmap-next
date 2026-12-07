import {describe,it,expect} from "vitest";
import {buildPurchasedSelection,validatePurchasedSelection,reverifyPurchasedSelection} from "./purchasedBrewSelection";
import type {PurchaseRecordView} from "../slice1/slice1Types";
const p=(id:string,beanId:string,coffeeLotId:string|null):PurchaseRecordView=>({id,beanId,coffeeLotId,date:"2026-12-08",quantity:100,unit:"g",seller:"test",product:"test",amount:"",currency:"KRW",roastDate:"",bestBefore:"",memo:""});
const rows=[p("p1","bean-a","lot1"),p("p2","bean-b",null),p("p3","bean-a","lot2")];
const dose=(purchaseId:string,doseText:string)=>({purchaseId,doseText});
describe("purchased brew selection",()=>{
 it("preserves actual purchase, bean and LOT references with exact planned 75:25 mass",()=>{
  const s=buildPurchasedSelection(rows,[dose("p1","15.0"),dose("p2","5")],20);
  expect(s).toEqual({brewType:"blend",totalDoseG:20,components:[{componentId:"purchase-1",beanId:"bean-a",purchaseRecordId:"p1",lotId:"lot1",ratioBp:7500,doseG:15},{componentId:"purchase-2",beanId:"bean-b",purchaseRecordId:"p2",lotId:null,ratioBp:2500,doseG:5}]});
  expect(reverifyPurchasedSelection(s,rows)).toEqual(s);
 });
 it("supports single and distinct purchases of the same bean, exact largest-remainder percentages",()=>{
  expect(buildPurchasedSelection(rows,[dose("p1","20")],20).components[0].ratioBp).toBe(10000);
  const s=buildPurchasedSelection(rows,[dose("p1","6.7"),dose("p2","6.7"),dose("p3","6.6")],20);
  expect(s.components.map(c=>c.ratioBp)).toEqual([3350,3350,3300]);
  const t=buildPurchasedSelection(rows,[dose("p1","1"),dose("p2","1"),dose("p3","1")],3);
  expect(t.components.map(c=>c.ratioBp)).toEqual([3334,3333,3333]);
  expect(t.components[0].beanId).toBe(t.components[2].beanId);
 });
 it("rejects unknown purchases, duplicate purchase, missing LOT evidence, zero or excessive precision, mismatched total and invalid component count",()=>{
  for(const x of [[dose("unknown","20")],[dose("p1","10"),dose("p1","10")],[dose("p1","19.95")],[dose("p1","0")],[dose("p1","19.9")],[],[dose("p1","5"),dose("p2","5"),dose("p3","5"),dose("p1","5")]])expect(()=>buildPurchasedSelection(rows,x,20)).toThrow();
  expect(()=>buildPurchasedSelection([{...rows[0],coffeeLotId:undefined}],[dose("p1","20")],20)).toThrow();
  expect(()=>buildPurchasedSelection([...rows,rows[0]],[dose("p1","20")],20)).toThrow();
 });
 it("revalidates stale purchase or LOT selection and rejects forged ratios and extra keys",()=>{
  const s=buildPurchasedSelection(rows,[dose("p1","15"),dose("p2","5")],20);
  expect(()=>reverifyPurchasedSelection(s,rows.slice(1))).toThrow();
  expect(()=>reverifyPurchasedSelection(s,[{...rows[0],coffeeLotId:"newlot"},...rows.slice(1)])).toThrow();
  expect(()=>validatePurchasedSelection({...s,components:[{...s.components[0],ratioBp:7499},s.components[1]]},20)).toThrow();
  expect(()=>validatePurchasedSelection({...s,ownerId:"fake"},20)).toThrow();
  expect(()=>validatePurchasedSelection(s,21)).toThrow();
 });
});
