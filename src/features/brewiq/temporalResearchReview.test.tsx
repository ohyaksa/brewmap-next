// @vitest-environment jsdom
import {afterEach,describe,it,expect} from "vitest";
import {cleanup,render,screen,fireEvent} from "@testing-library/react";
import {buildFullPlanReview} from "./fullPlanReview";
import {createPersonalPourReference} from "./pourPlanPreview";
import {estimatePourReview} from "./pourResearchEstimate";
import {predictCleverScenario,type CleverScenario} from "./cleverScenarioModel";
import {pourTemporalReview,cleverTemporalReview,projectResearchAtTime,projectTasteTrend} from "./temporalResearchReview";
import TemporalResearchGraphs from "./TemporalResearchGraphs";
import {buildCumulativeTaste,cumulativeTasteAt} from "./cumulativeTastePreview";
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
 it("joins missing taste intervals continuously without relabeling the raw interval taste",()=>{
  const plan=build(),est=estimatePourReview(plan,"bluebottle")!,r=pourTemporalReview(plan,est)!;
  const raw=r.points.filter(p=>p.taste!==null),first=raw[0],last=raw.at(-1)!;
  expect(projectTasteTrend(r,0)).toBeNull();
  expect(projectTasteTrend(r,first.seconds/2)).toBeNull();
  expect(projectTasteTrend(r,first.seconds)?.taste).toEqual(first.taste);
  expect(projectTasteTrend(r,150)?.taste).toEqual(last.taste);
  const gap=r.points.find(p=>p.taste===null&&p.seconds>first.seconds&&p.seconds<last.seconds);
  if(gap){expect(projectResearchAtTime(r,gap.seconds)?.taste).toBeNull();expect(projectTasteTrend(r,gap.seconds)?.basis).toBe("INTERPOLATED");}
  for(const p of r.points){const v=projectTasteTrend(r,p.seconds);if(p.seconds<first.seconds){expect(v).toBeNull();continue;}expect(Object.values(v!.taste).every(n=>Number.isFinite(n)&&n>=0&&n<=100)).toBe(true);}
  expect(projectTasteTrend(r,-1)).toBeNull();expect(projectTasteTrend(r,151)).toBeNull();
  render(<TemporalResearchGraphs review={r}/>);
  const chart=screen.getByRole("img",{name:"시간별 산미 단맛 쓴맛 상대 경향 그래프"});
  expect(chart.querySelectorAll("polyline[data-taste-trend]")).toHaveLength(3);
  for(const line of chart.querySelectorAll("polyline[data-taste-trend]")){const coords=line.getAttribute("points")!.split(" ");expect(coords.length).toBeGreaterThan(1);expect(Number(coords[0].split(",")[0])).toBeGreaterThan(38);}
  for(const k of ["acidity","sweetness","bitterness"])expect(chart.parentElement?.querySelector(`[data-final-taste="${k}"]`)?.textContent).toBe(chart.parentElement?.querySelector(`[data-current-taste="${k}"]`)?.textContent);
 });
 it("B type remains blank before cup discharge and freezes when no additional mass arrives",()=>{
  const plan=build(),r=pourTemporalReview(plan,estimatePourReview(plan,"bluebottle")!)!,b=buildCumulativeTaste(r);
  expect(b.points[0].taste).toBeNull();expect(cumulativeTasteAt(b,0)).toBeNull();
  for(let i=1;i<b.points.length;i++){const p=b.points[i],prev=b.points[i-1];if(p.cupG===0)expect(p.taste).toBeNull();if(p.cupG===prev.cupG)expect(p.taste).toEqual(prev.taste);if(p.taste)expect(Object.values(p.taste).every(n=>n>=0&&n<=5)).toBe(true);}
  expect(cumulativeTasteAt(b,r.durationS)).toEqual(b.finalTaste);expect(buildCumulativeTaste(r,"dark").finalTaste).not.toEqual(buildCumulativeTaste(r,"light").finalTaste);
 });
 it("renders both charts and updates time selector without claiming actual evaluation",()=>{
  const review=cleverTemporalReview(predictCleverScenario(clever));
  render(<TemporalResearchGraphs review={review}/>);
  expect(screen.getByRole("img",{name:"시간별 예상 누적 추출액 그래프"})).toBeTruthy();
  expect(screen.getByRole("img",{name:"시간별 산미 단맛 쓴맛 상대 경향 그래프"})).toBeTruthy();
  fireEvent.change(screen.getByRole("slider"),{target:{value:"0"}});
  expect(projectTasteTrend(review,0)).toBeNull();expect(buildCumulativeTaste(review).points.filter(p=>p.seconds<=120).every(p=>p.taste===null)).toBe(true);expect(screen.getAllByText("미산출").length).toBeGreaterThanOrEqual(3);expect(screen.getByText("누적 예상 추출액")).toBeTruthy();expect(screen.getByText("저울 미연결")).toBeTruthy();expect(screen.getByText("최종 예상 EY")).toBeTruthy();expect(screen.getByText(/실제 평가점수 아님/)).toBeTruthy();
 });
});
