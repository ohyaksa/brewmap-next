// @vitest-environment jsdom
import {afterEach,describe,it,expect} from "vitest";
import {cleanup,render,screen,fireEvent} from "@testing-library/react";
import {buildFullPlanReview} from "./fullPlanReview";
import {createPersonalPourReference} from "./pourPlanPreview";
import {estimatePourReview} from "./pourResearchEstimate";
import {predictCleverScenario,type CleverScenario} from "./cleverScenarioModel";
import {pourTemporalReview,cleverTemporalReview,projectResearchAtTime} from "./temporalResearchReview";
import TemporalResearchGraphs from "./TemporalResearchGraphs";
afterEach(cleanup);
const values={brewMethod:"POUR_OVER",doseG:"20",contactWaterG:"300",bypassWaterG:"60",waterTempC:"93",brewTimeSeconds:"150",grinderSetting:"12",grinderScale:"",equipmentNote:""};
const build=(stages=createPersonalPourReference("20","300","150","POUR_OVER").stages)=>buildFullPlanReview({values,source:{kind:"manual"},grinderChoice:"encore_original",stages});
const clever:CleverScenario={size:"S",roast:"medium",doseG:15,waterG:240,temperatureC:93,standardD:19,immersionS:120,drawdownS:60,bypassG:20};
describe("temporal research graphs",()=>{
 it("preserves undiluted endpoint, monotonic cup mass, and interval sum",()=>{
  const plan=build(),est=estimatePourReview(plan,"bluebottle")!,r=pourTemporalReview(plan,est)!;
  expect(r.points[0].cupMassG).toBe(0);expect(r.points.at(-1)!.cupMassG).toBe(est.beverageBeforeBypassG);
  expect(r.points.reduce((s,p)=>s+p.deltaCupG,0)).toBeCloseTo(est.beverageBeforeBypassG);
  expect(r.points.every((p,i)=>i===0||p.cupMassG>=r.points[i-1].cupMassG)).toBe(true);
  expect(r.points.filter(p=>p.deltaCupG===0).every(p=>p.taste===null)).toBe(true);
  const tastes=r.points.filter(p=>p.taste).map(p=>p.taste!);expect(tastes[0].acidity).toBeGreaterThan(tastes.at(-1)!.acidity);expect(tastes[0].sweetness).toBeLessThan(tastes.at(-1)!.sweetness);
  expect(pourTemporalReview(build([]),est)).toBeNull();
 });
 it("keeps Clever cup mass zero until valve opens, with nonzero immersion taste tendency and correct endpoint",()=>{
  const est=predictCleverScenario(clever),r=cleverTemporalReview(est);
  expect(r.points.filter(p=>p.seconds<=120).every(p=>p.cupMassG===0)).toBe(true);
  expect(r.points.find(p=>p.seconds===120)!.taste!.acidity).toBeGreaterThan(0);
  expect(r.points.at(-1)!.cupMassG).toBe(est.central.undilutedMassG);
  expect(r.points.reduce((s,p)=>s+p.deltaCupG,0)).toBeCloseTo(est.central.undilutedMassG);
  expect(r.points.at(-1)!.taste!.bitterness).toBeGreaterThan(r.points[1].taste!.bitterness);
 });
 it("projects the planned water and cup curves at arbitrary time without inventing scale measurements",()=>{
  const plan=build(),est=estimatePourReview(plan,"bluebottle")!,r=pourTemporalReview(plan,est)!;
  const p=projectResearchAtTime(r,7.5)!;expect(p.targetWaterG).toBeCloseTo(30);expect(p.expectedCupG).toBe(0);expect(p.actualWaterG).toBeNull();expect(p.actualCupG).toBeNull();expect(p.executionEligible).toBe(false);
  const end=projectResearchAtTime(r,150)!;expect(end.targetWaterG).toBe(300);expect(end.expectedCupG).toBe(est.beverageBeforeBypassG);expect(end.endpoint.tdsFinalPercent).toBe(est.tdsFinalPercent);
  expect(projectResearchAtTime(r,-1)).toBeNull();expect(projectResearchAtTime(r,151)).toBeNull();expect(projectResearchAtTime(r,NaN)).toBeNull();
  const c=cleverTemporalReview(predictCleverScenario(clever));expect(projectResearchAtTime(c,90)!.targetWaterG).toBeNull();expect(projectResearchAtTime(c,90)!.expectedCupG).toBe(0);expect(projectResearchAtTime(c,150)!.expectedCupG).toBeCloseTo(c.points.at(-1)!.cupMassG/2);
 });
 it("renders both charts and updates time selector without claiming actual evaluation",()=>{
  const review=cleverTemporalReview(predictCleverScenario(clever));
  render(<TemporalResearchGraphs review={review}/>);
  expect(screen.getByRole("img",{name:"시간별 예상 누적 추출액 그래프"})).toBeTruthy();
  expect(screen.getByRole("img",{name:"시간별 산미 단맛 쓴맛 상대 경향 그래프"})).toBeTruthy();
  fireEvent.change(screen.getByRole("slider"),{target:{value:"0"}});
  expect(screen.getByText("누적 예상 추출액")).toBeTruthy();expect(screen.getByText("저울 미연결")).toBeTruthy();expect(screen.getByText("최종 예상 EY")).toBeTruthy();expect(screen.getByText(/실제 평가점수 아님/)).toBeTruthy();
 });
});
