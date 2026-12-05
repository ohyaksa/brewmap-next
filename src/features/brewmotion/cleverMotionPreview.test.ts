import {describe,it,expect} from "vitest";
import {createCleverMotionPreview,projectCleverMotion} from "./cleverMotionPreview";
const x={size:"L",roast:"medium",doseG:25,waterG:375,temperatureC:93,standardD:19,immersionS:120,drawdownS:60,bypassG:20} as const;
describe("Clever independent local motion",()=>{
 it("keeps valve closed until exact immersion boundary, then opens and drains",()=>{
  const p=createCleverMotionPreview(x),start=projectCleverMotion(p,0,true)!,before=projectCleverMotion(p,119.9,true)!,at=projectCleverMotion(p,120,true)!,middle=projectCleverMotion(p,150,true)!,end=projectCleverMotion(p,180,true)!;
  expect(start.frame.cleverFillFraction).toBe(1);expect(before.phase).toBe("IMMERSION");expect(before.frame.cleverValveOpen).toBe(false);expect(before.projection.expectedCupG).toBe(0);
  expect(at.phase).toBe("DRAWDOWN");expect(at.frame.cleverValveOpen).toBe(true);expect(at.projection.expectedCupG).toBe(0);
  expect(middle.frame.cleverFillFraction).toBeCloseTo(.5);expect(middle.projection.expectedCupG).toBeCloseTo(p.result.central.undilutedMassG/2);
  expect(end.phase).toBe("COMPLETE");expect(end.frame.cleverFillFraction).toBe(0);expect(end.frame.isRunning).toBe(false);expect(end.frame.activeDrip).toBe(false);
  expect(end.projection.expectedCupG).toBeCloseTo(p.result.central.undilutedMassG);expect(end.projection.endpoint.beverageFinalG).toBeCloseTo(end.projection.expectedCupG+20);
 });
 it("never creates actual readings or server execution, and rejects invalid time/inputs",()=>{
  const p=createCleverMotionPreview(x),paused=projectCleverMotion(p,150,false)!;
  expect(paused.frame.activeDrip).toBe(false);expect(paused.frame.isPouring).toBe(false);expect(paused.projection.targetWaterG).toBeNull();expect(paused.projection.actualWaterG).toBeNull();expect(paused.frame.executionEligible).toBe(false);
  expect(projectCleverMotion(p,-1,true)).toBeNull();expect(projectCleverMotion(p,181,true)).toBeNull();expect(()=>createCleverMotionPreview({...x,waterG:500})).toThrow();
 });
});
