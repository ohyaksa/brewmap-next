import {it,expect} from "vitest";
import {mixedBeanStock,validMixedCorrectionRead,type MixedCorrectionRead} from "./purchaseCorrectionMixedViewCandidate";
const base:MixedCorrectionRead={scope:"verified-account-record-scope",complete:true,purchases:[{id:"p",beanId:"b",label:"Legacy",form:null}],inventory:[{id:"p",beanId:"b",status:"user_recorded_review",weightG:500}],usage:[{id:"u",beanId:"b",purchaseId:"p",doseG:30}],projections:[]};
it("keeps legacy purchase weight, calculates measured recorded estimate, suppresses incomplete or empty consumption",()=>{
 expect(validMixedCorrectionRead(base)).toBe(true);
 expect(mixedBeanStock("b",base).estimateG).toBe(470);
 expect(mixedBeanStock("b",{...base,usage:[]}).estimateG).toBeNull();
 expect(mixedBeanStock("b",{...base,usage:[{...base.usage[0],doseG:null}]}).estimateG).toBeNull();
 expect(mixedBeanStock("b",{...base,usage:[{...base.usage[0],doseG:600}]}).estimateG).toBeNull();
 expect(mixedBeanStock("b",{...base,inventory:[]}).estimateG).toBeNull();
 expect(validMixedCorrectionRead({...base,inventory:[{...base.inventory[0],correctionRevision:2}]})).toBe(false);
});
