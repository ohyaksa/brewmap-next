// @vitest-environment jsdom
import {afterEach,describe,it,expect,vi} from "vitest";
import {cleanup,renderHook,waitFor} from "@testing-library/react";
import {buildQuickPlan,DEFAULT_QUICK,quickDefaults,QUICK_CATALOG} from "../dashboard/quickBrew";
import {createMotionPreview,projectMotionPreview} from "./planMotionPreview";
import {guidePresentation,guideVisualFrame} from "./guidePresentation";
import {useGuideWakeLock} from "./guideAssist";
const bean=QUICK_CATALOG[0],settings={...DEFAULT_QUICK,dose:"25"};
const plan=buildQuickPlan(bean,settings,quickDefaults(bean,settings).parameters).plan;
const preview=createMotionPreview(plan,settings.device)!;
const project=(s:number,playing=true)=>projectMotionPreview(preview,s,playing)!;
afterEach(()=>{cleanup();vi.restoreAllMocks();});
describe("Quick guide presentation",()=>{
 it("shows current and end targets separately and changes action at exact stage boundaries",()=>{
  const stage=plan.stages[0],s=stage.pourS/2;
  const g=guidePresentation(preview,project(s),s);
  expect(g.phaseLabel).toContain("물 붓기");expect(g.target).toBeCloseTo(stage.addedG/2);expect(g.endTarget).toBe(stage.cumulativeG);expect(g.remaining).toBeCloseTo(stage.pourS/2);expect(g.nextLabel).toContain("대기");
  const wait=guidePresentation(preview,project(stage.pourEndS),stage.pourEndS);expect(wait.phaseLabel).toContain("대기");expect(wait.target).toBe(stage.cumulativeG);expect(wait.nextLabel).toContain("2단계");
  const finish=guidePresentation(preview,project(preview.review.durationS),preview.review.durationS);expect(finish.remaining).toBe(0);expect(finish.waterProgress).toBe(100);expect(finish.phaseLabel).toBe("안내 완료");
 });
 it("uses animation-only settling and preserves authority, target and expected volume",()=>{
  const s=plan.stages[0].pourEndS,at=project(s),late=project(s+7);
  const a=guideVisualFrame(at,preview,s),b=guideVisualFrame(late,preview,s+7);
  expect(a.bedShape.dome).toBeGreaterThan(b.bedShape.dome);
  expect(b.slurryGrams).toBe(0);expect(b.currentWaterG).toBe(late.frame.currentWaterG);
  expect(a.extractedVolumeMl).toBe(at.frame.extractedVolumeMl);expect(a.executionEligible).toBe(false);
  expect(guideVisualFrame(project(0),preview,0).slurryGrams).toBe(0);
  expect(guideVisualFrame(project(preview.review.durationS),preview,preview.review.durationS).showSteam).toBe(false);
 });
 it("acquires wake lock only during active guide and releases when paused",async()=>{
  const original=Object.getOwnPropertyDescriptor(navigator,"wakeLock"),hidden=Object.getOwnPropertyDescriptor(document,"hidden");
  const release=vi.fn(async()=>{}),request=vi.fn(async()=>({released:false,release,addEventListener:vi.fn()}));
  Object.defineProperty(navigator,"wakeLock",{configurable:true,value:{request}});
  Object.defineProperty(document,"hidden",{configurable:true,value:false});
  try{
   const h=renderHook(({active})=>useGuideWakeLock(active),{initialProps:{active:false}});
   expect(request).not.toHaveBeenCalled();h.rerender({active:true});await waitFor(()=>expect(h.result.current).toBe("active"));expect(request).toHaveBeenCalledWith("screen");
   h.rerender({active:false});await waitFor(()=>expect(release).toHaveBeenCalledTimes(1));expect(h.result.current).toBe("inactive");
  }finally{cleanup();if(original)Object.defineProperty(navigator,"wakeLock",original);else Reflect.deleteProperty(navigator,"wakeLock");if(hidden)Object.defineProperty(document,"hidden",hidden);else Reflect.deleteProperty(document,"hidden");}
 });
});
