import {describe,it,expect} from "vitest";
import {buildFullPlanReview} from "./fullPlanReview";
import {estimatePourReview,BGC_REFERENCE} from "./pourResearchEstimate";
import {createPersonalPourReference} from "./pourPlanPreview";
import {createMotionPreview} from "../brewmotion/planMotionPreview";
const plan=buildFullPlanReview({values:{brewMethod:"POUR_OVER",doseG:"25",contactWaterG:"375",bypassWaterG:"0",waterTempC:"93",brewTimeSeconds:"150",grinderSetting:"14",grinderScale:"",equipmentNote:""},source:{kind:"manual"},grinderChoice:"standard_d",stages:createPersonalPourReference("25","375","150","POUR_OVER").stages});
const match=[{beanKey:"legacy:ethiopia_koke_honey",ratioBp:7500},{beanKey:"legacy:colombia",ratioBp:2500}];
describe("local blend prediction",()=>{
 it("applies only existing exact limited research profile and carries same endpoint to motion",()=>{
  const r=estimatePourReview(plan,"bluebottle",match)!;
  expect(r.bgcK).toBe(2.20425);
  expect(r.executionEligible).toBe(false);
  expect(createMotionPreview(plan,"bluebottle",match)?.review.endpoint.beverageFinalG).toBe(r.beverageFinalG);
  expect(estimatePourReview(plan,"hario",match)?.bgcK).toBe(BGC_REFERENCE.hario);
  expect(estimatePourReview(plan,"bluebottle")?.bgcK).toBe(BGC_REFERENCE.bluebottle);
 });
 it("uses general model for unmatched blends, rejects invalid composition",()=>{
  const r=estimatePourReview(plan,"bluebottle",[{beanKey:"a",ratioBp:6000},{beanKey:"b",ratioBp:2500},{beanKey:"c",ratioBp:1500}])!;
  expect(r.bgcK).toBe(BGC_REFERENCE.bluebottle);expect(r.notes.some(n=>n.includes("일반 드리퍼 모델"))).toBe(true);
  expect(estimatePourReview(plan,"bluebottle",[{beanKey:"a",ratioBp:9000}])).toBeNull();
  expect(estimatePourReview(plan,"bluebottle",[{beanKey:"a",ratioBp:5000},{beanKey:"a",ratioBp:5000}])).toBeNull();
 });
});
