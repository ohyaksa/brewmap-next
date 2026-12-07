import {describe,it,expect} from "vitest";
import {distinctHistory,historyDraft} from "./CalculationHistoryPanel";
const row={requestId:"request1",inputHash:"a".repeat(64),conditionKey:"c".repeat(64),revision:1,createdAt:"2026-12-07T00:00:00Z",deviceId:"DEV-BLUE-BOTTLE-DRIPPER",brewType:"single",beanId:"bean1",parameters:{dose:20,water_total:300,bypass_water:0,water_temperature:93,target_total_time:150,grind:14},pourEvents:[{type:"POUR",amountG:300,durationS:30},{type:"WAIT",amountG:0,durationS:120}],lineageSelectable:true,modelVersion:"BM-POUR-RESEARCH-0.1.0",engineVersion:"BM-COMMON-RESEARCH-RUN-0.1.0",predictionStatus:"uncalibrated_research",ey:19.6,tds:1.5,cupG:260};
describe("stored condition comparison",()=>{
 it("shows only one matching prediction for identical effective conditions even with distinct input hashes, but retains different conditions",()=>{
  const b={...row,requestId:"request2",inputHash:"d".repeat(64)},c={...row,requestId:"request3",inputHash:"b".repeat(64),conditionKey:"e".repeat(64),parameters:{...row.parameters,water_temperature:94}};
  expect(distinctHistory([row,b,c])).toEqual({rows:[row,c],conflicts:0});
  expect(distinctHistory([row,{...b,ey:20},c])).toEqual({rows:[c],conflicts:1});
 });
 it("restores supported conditions only as a fresh editable analysis draft",()=>{
  const r=historyDraft(row);
  expect(r.plan.status).toBe("ANALYSIS_ONLY");expect(r.plan.executionEligible).toBe(false);
  expect(r.plan.analysis.doseG).toBe(20);expect(r.plan.analysis.bypassWaterG).toBe(0);expect(r.plan.grind.standardD).toBe(14);expect(r.plan.stageTimeS).toBe(150);
  expect(r.selection).toEqual({deviceId:row.deviceId,beanId:row.beanId});
  expect(()=>historyDraft({...row,lineageSelectable:false})).toThrow();
  expect(()=>historyDraft({...row,brewType:"blend"})).toThrow();
  expect(()=>historyDraft({...row,pourEvents:[{type:"WAIT",amountG:0,durationS:10}]})).toThrow();
 });
});
