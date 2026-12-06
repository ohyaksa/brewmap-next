// @vitest-environment jsdom
import {afterEach,describe,it,expect} from "vitest";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {estimatePourReview} from "./pourResearchEstimate";
import {buildFullPlanReview} from "./fullPlanReview";
import BrewIQPage from "./BrewIQPage";
afterEach(cleanup);
const input={brewMethod:"POUR_OVER",doseG:"20",contactWaterG:"300",bypassWaterG:"0",waterTempC:"93",brewTimeSeconds:"150",grinderSetting:"12",grinderScale:"",equipmentNote:""};
const plan=(overrides:Partial<typeof input>={})=>buildFullPlanReview({values:{...input,...overrides},source:{kind:"manual"},grinderChoice:"encore_original",stages:[]});
describe("uncalibrated pour research estimate",()=>{
 it("reproduces the v0.51 empirical terms and cup mass balance without TDS",()=>{
  const e=estimatePourReview(plan(),"bluebottle")!;
  expect(e.eyPercent).toBeCloseTo(19.2866666667);expect(e.beverageBeforeBypassG).toBeCloseTo(257.704);
  expect(e.tdsFinalPercent).toBeCloseTo(e.eyPercent*20/257.704);expect(e.status).toBe("UNCALIBRATED_ESTIMATE");expect(e.executionEligible).toBe(false);
 });
 it("keeps bypass dilution distinct and never converts unknown to zero",()=>{
  const a=estimatePourReview(plan(),"bluebottle")!,b=estimatePourReview(plan({bypassWaterG:"60"}),"bluebottle")!,u=estimatePourReview(plan({bypassWaterG:""}),"bluebottle")!;
  expect(b.eyPercent).toBe(a.eyPercent);expect(b.beverageFinalG).toBeCloseTo(a.beverageBeforeBypassG+60);expect(b.tdsFinalPercent!).toBeLessThan(a.tdsFinalPercent!);expect(u.tdsFinalPercent).toBeNull();expect(u.tdsBeforeBypassPercent).toBe(a.tdsBeforeBypassPercent);
 });
 it("responds to the input terms but labels fallback and rejects invalid scope",()=>{
  const a=estimatePourReview(plan(),"bluebottle")!;
  expect(estimatePourReview(plan({brewTimeSeconds:"180"}),"bluebottle")!.eyPercent-a.eyPercent).toBeCloseTo(.28);
  expect(estimatePourReview(plan({grinderSetting:"13"}),"bluebottle")!.eyPercent-a.eyPercent).toBeCloseTo(-.15);
  expect(estimatePourReview(plan(),"kalita")!.eyBasis).toBe("FIXED_REFERENCE");
  expect(estimatePourReview(plan({waterTempC:""}),"bluebottle")!.eyBasis).toBe("FIXED_REFERENCE");
  expect(estimatePourReview(plan(),"")).toBeNull();expect(estimatePourReview(plan({contactWaterG:"20"}),"bluebottle")).toBeNull();
  expect(estimatePourReview(plan({brewMethod:"AEROPRESS"}),"bluebottle")).toBeNull();
 });
 it("renders prediction separately from measured values, then invalidates on input change",()=>{
  render(<BrewIQPage/>);
  fireEvent.change(screen.getByLabelText("예측용 드리퍼"),{target:{value:"bluebottle"}});
  fireEvent.change(screen.getByLabelText("바이패스 물량 (g)"),{target:{value:"0"}});
  fireEvent.click(screen.getByRole("button",{name:"추출 예측 계산"}));
  expect(screen.getByText(/미보정 추정값 · 19.6% 기준 가정/)).toBeTruthy();expect(screen.getByText("예상 최종 TDS")).toBeTruthy();expect(screen.getByText("실측 TDS/EY 자료가 입력되지 않았습니다.")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("접촉수량 (g)"),{target:{value:"250"}});
  expect(screen.queryByText("예상 최종 TDS")).toBeNull();
 });
});
