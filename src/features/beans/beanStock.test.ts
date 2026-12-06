import {describe,it,expect} from "vitest";
import {estimateBeanStock,stockLabel} from "./beanStock";
import type {InventoryInputs} from "../slice1/slice1Types";
const p={id:"p",beanId:"b",status:"user_recorded_review",weightG:200};
const usage={id:"s",beanId:"b",purchaseId:"p",doseG:20};
describe("record-based stock estimate",()=>{
 it("does not equate an unavailable dataset with no purchase history",()=>expect(estimateBeanStock("b",null).state).toBe("unknown"));
 it("uses linked actual dose only",()=>{const s=estimateBeanStock("b",{purchases:[p],usage:[usage]});expect(s.estimateG).toBe(180);expect(s.state).toBe("estimated-positive");expect(stockLabel(s)).toContain("실재고 미확인");});
 it("labels zero and negative balances as estimates, not confirmed depletion",()=>{const s=estimateBeanStock("b",{purchases:[p],usage:[{...usage,doseG:210}]});expect(s.estimateG).toBe(-10);expect(s.state).toBe("estimated-empty");});
 it("does not subtract unlinked or unmeasured records",()=>{const s=estimateBeanStock("b",{purchases:[p],usage:[usage,{...usage,id:"s2",purchaseId:null,doseG:null}]});expect(s.estimateG).toBe(180);expect(s.state).toBe("unknown");expect(s.incomplete).toBe(true);});
 it("does not treat unknown status or weight as zero",()=>expect(estimateBeanStock("b",{purchases:[{...p,weightG:null}],usage:[]}).estimateG).toBeNull());
 it("distinguishes no linked history from missing bean references",()=>{expect(estimateBeanStock("x",{purchases:[p],usage:[]}).state).toBe("unrecorded");expect(estimateBeanStock("x",{purchases:[{...p,beanId:null}],usage:[]}).state).toBe("unknown");});
 it("does not silently attribute blends",()=>{const input:InventoryInputs={purchases:[p],usage:[{...usage,beanId:null,purchaseId:null,doseG:null}]};expect(estimateBeanStock("b",input).state).toBe("unknown");});
});
