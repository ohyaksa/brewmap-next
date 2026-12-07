// @vitest-environment jsdom
import {afterEach,describe,expect,it} from "vitest";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {buildFullPlanReview,currentRatio,ratioWater,reviewGrind,reviewStages,RATIO_PRESETS} from "./fullPlanReview";
import BrewIQPage from "./BrewIQPage";
afterEach(cleanup);
const manual={brewMethod:"POUR_OVER",doseG:"20",contactWaterG:"300.1",bypassWaterG:"20",waterTempC:"93",brewTimeSeconds:"150",grinderSetting:"4.5",grinderScale:"feima_600n",equipmentNote:"synthetic"};
const stages=[{amountG:"50.1",pourS:"10",waitS:"30"},{amountG:"250",pourS:"60",waitS:"45"}];
describe("full extraction planning review",()=>{
 it("uses approved preset ratios and contact-water priority without mixing bypass",()=>{
  expect(RATIO_PRESETS).toEqual([10,12,14,15,16,17]);expect(ratioWater("20",15)).toBe("300");expect(currentRatio("25","300")).toBe(12);expect(ratioWater("",15)).toBeNull();expect(currentRatio("0","300")).toBeNull();
 });
 it("uses model-specific D anchors; retains raw D and refuses extrapolation",()=>{
  expect(reviewGrind("encore_original","14","POUR_OVER").standardD).toBe(14);
  for(const [setting,d] of [["4",14],["4.5",16],["5",18]] as const)expect(reviewGrind("feima_600n",setting,"POUR_OVER").standardD).toBe(d);
  expect(reviewGrind("feima_600n","2.5","AEROPRESS").standardD).toBe(12);
  expect(reviewGrind("c40_mk4_standard","21","POUR_OVER").standardD).toBe(13);
  const c=reviewGrind("c3_classic","14","POUR_OVER");expect(c.rawD).toBeCloseTo(11.666667);expect(c.standardD).toBe(12);expect(c.basis).toBe("public_starting_point");
  const d=reviewGrind("standard_d","14","POUR_OVER");expect(d.nativeSetting).toBeNull();expect(d.standardD).toBe(14);
  expect(reviewGrind("unselected","4.5","POUR_OVER","unknown").standardD).toBeNull();
  for(const [choice,n] of [["encore_original","41"],["feima_600n","3.9"],["c40_mk4_standard","41"],["c3_classic","14.5"],["standard_d","0"]] as const)expect(()=>reviewGrind(choice,n,"POUR_OVER")).toThrow();
 });
 it("reconstructs all documented 32+22 public-starting-point native rows, including endpoints",()=>{
  for(let n=9;n<=40;n++){const r=reviewGrind("c40_mk4_standard",String(n),"POUR_OVER");expect(r.standardD).toBeGreaterThanOrEqual(1);expect(r.standardD).toBeLessThanOrEqual(34);}
  for(let n=7;n<=28;n++){const r=reviewGrind("c3_classic",String(n),"POUR_OVER");expect(r.standardD).toBeGreaterThanOrEqual(1);expect(r.standardD).toBeLessThanOrEqual(34);}
 });
 it("validates exact stage masses and timings, retaining unscheduled time and no-stage status",()=>{
  const p=buildFullPlanReview({values:manual,source:{kind:"manual"},grinderChoice:"feima_600n",stages});
  expect(p.analysis.contactWaterG).toBe(300.1);expect(p.analysis.bypassWaterG).toBe(20);expect(p.grind.standardD).toBe(16);expect(p.stageTimeS).toBe(145);expect(p.unallocatedTimeS).toBe(5);
  expect(p.stages[1]).toEqual({sequence:2,addedG:250,cumulativeG:300.1,pourS:60,waitS:45,startS:40,pourEndS:100,endS:145});expect(Object.isFrozen(p.stages[1])).toBe(true);expect(p.executionEligible).toBe(false);
  expect(reviewStages([],300,null,"POUR_OVER").stageStatus).toBe("not_entered");
 });
 it("rejects incomplete stages, mismatched mass, insufficient total time, unsupported method and invalid temperature",()=>{
  expect(()=>reviewStages(stages,300,150,"POUR_OVER")).toThrow("합계");
  expect(()=>reviewStages(stages,300.1,144.9,"POUR_OVER")).toThrow("짧을");
  expect(()=>reviewStages(stages,300.1,150,"MOKA_POT")).toThrow("푸어오버");
  expect(()=>reviewStages([{amountG:"",pourS:"10",waitS:"0"}],300,null,"POUR_OVER")).toThrow();
  expect(()=>reviewStages([{amountG:"300",pourS:"0",waitS:"0"}],300,null,"POUR_OVER")).toThrow();
  expect(()=>buildFullPlanReview({values:{...manual,waterTempC:"101"},source:{kind:"manual"},grinderChoice:"feima_600n",stages})).toThrow("수온");
 });
 it("UI updates ratio using contact mass, clears stale results and validates the explicit D selection",()=>{
  render(<BrewIQPage/>);fireEvent.click(screen.getByRole("button",{name:"1:14"}));expect((screen.getByLabelText("접촉수량 (g)") as HTMLInputElement).value).toBe("210");
  fireEvent.change(screen.getByLabelText("원두량 (g)"),{target:{value:"20"}});expect((screen.getByLabelText("접촉수량 (g)") as HTMLInputElement).value).toBe("210");expect(screen.getByText("물/원두 비율 1 : 10.50")).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"표준 D14 직접 적용"}));expect(screen.getByText(/표준입자도: D14 \(raw D 14\)/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"추출 예측 계산"}));expect(screen.getByText("10.500 : 1")).toBeTruthy();expect(screen.getByText("검증한 추출 계획 (비저장)")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("수온 (°C)"),{target:{value:"94"}});expect(screen.queryByText("검증한 추출 계획 (비저장)")).toBeNull();
 });
 it("UI accepts user-entered stages only, blocks mismatched water, and clears measured inputs on edits",()=>{
  render(<BrewIQPage/>);fireEvent.change(screen.getByLabelText("접촉수량 (g)"),{target:{value:"300"}});
  fireEvent.change(screen.getByLabelText("TDS (%) · 굴절계 실측 선택"),{target:{value:"1.4"}});
  fireEvent.click(screen.getByRole("button",{name:"단계 편집 열기"}));fireEvent.click(screen.getByRole("button",{name:"주입 단계 추가"}));
  expect((screen.getByLabelText("TDS (%) · 굴절계 실측 선택") as HTMLInputElement).value).toBe("");
  fireEvent.change(screen.getByLabelText("1단계 주입량 (g)"),{target:{value:"290"}});
  fireEvent.change(screen.getByLabelText("1단계 붓기 (초)"),{target:{value:"100"}});
  fireEvent.change(screen.getByLabelText("1단계 대기 (초)"),{target:{value:"20"}});
  fireEvent.click(screen.getByRole("button",{name:"추출 예측 계산"}));expect(screen.getByRole("alert").textContent).toContain("합계");
  fireEvent.change(screen.getByLabelText("1단계 주입량 (g)"),{target:{value:"300"}});
  fireEvent.click(screen.getByRole("button",{name:"추출 예측 계산"}));expect(screen.getByText("검증한 추출 계획 (비저장)")).toBeTruthy();expect(screen.getByText("0~100초 붓기 300g · 100~120초 대기 · 누적 300g")).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"1단계 삭제"}));expect(screen.queryByText("검증한 추출 계획 (비저장)")).toBeNull();
 });
});

import {redistributeStageWater} from "./fullPlanReview";
it("explicit stage redistribution preserves source, timing and exact water total",()=>{
 const source=[{amountG:"40",pourS:"10",waitS:"10"},{amountG:"86.7",pourS:"15",waitS:"25"},{amountG:"86.6",pourS:"15",waitS:"25"},{amountG:"86.7",pourS:"15",waitS:"25"}];
 const next=redistributeStageWater(source,"350.1");
 expect(reviewStages(next,350.1,150,"POUR_OVER").stages.at(-1)?.cumulativeG).toBe(350.1);
 expect(next.map(({pourS,waitS})=>[pourS,waitS])).toEqual(source.map(({pourS,waitS})=>[pourS,waitS]));
 expect(source[0].amountG).toBe("40");
 expect(()=>redistributeStageWater(source,"0.1")).toThrow();
 expect(()=>redistributeStageWater(source,"350.12")).toThrow();
});

it("compact base keeps two-column field groups and stage editing preserves values across modes",()=>{
 render(<BrewIQPage/>);
 expect(screen.queryByLabelText("접촉수량 슬라이더 (g)")).toBeNull();
 expect(screen.getByRole("button",{name:"기본 추출"}).getAttribute("aria-pressed")).toBe("true");
 fireEvent.change(screen.getByLabelText("원두량 (g)"),{target:{value:"25"}});
 fireEvent.click(screen.getByRole("button",{name:"1:16"}));
 expect((screen.getByLabelText("접촉수량 (g)") as HTMLInputElement).value).toBe("400");
 fireEvent.click(screen.getByRole("button",{name:"개인 4단계 참고 계획 적용"}));
 expect(screen.getByRole("table",{name:"단계별 추출 조건"})).toBeTruthy();
 expect((screen.getByLabelText("1단계 주입량 (g)") as HTMLInputElement).value).toBe("50");
 fireEvent.click(screen.getByRole("button",{name:"단계 편집 접기"}));
 expect(screen.queryByLabelText("1단계 주입량 (g)")).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"상세 연구"}));
 fireEvent.click(screen.getByRole("button",{name:"기본 추출"}));
 fireEvent.click(screen.getByRole("button",{name:"단계 편집 열기"}));
 expect((screen.getByLabelText("1단계 주입량 (g)") as HTMLInputElement).value).toBe("50");
});

it("explicit native conversion predicts exactly one standard D result and invalidates on dial edits",()=>{
 render(<BrewIQPage/>);
 fireEvent.change(screen.getByLabelText("예측용 드리퍼"),{target:{value:"bluebottle"}});
 fireEvent.change(screen.getByLabelText("그라인더"),{target:{value:"feima_600n"}});
 fireEvent.change(screen.getByLabelText("그라인더 원래 눈금"),{target:{value:"4.50"}});
 fireEvent.change(screen.getByLabelText("수온 (°C)"),{target:{value:"93"}});
 fireEvent.change(screen.getByLabelText("전체 추출시간 (초)"),{target:{value:"150"}});
 fireEvent.change(screen.getByLabelText("바이패스 물량 (g)"),{target:{value:"0"}});
 fireEvent.click(screen.getByRole("button",{name:"환산 확인 및 추출 예측 계산"}));
 expect(screen.getByText(/확인된 환산: feima_600n 4.50 → D16/)).toBeTruthy();
 expect(document.querySelectorAll("[data-quick-ey]")).toHaveLength(1);
 expect(document.querySelectorAll("[data-quick-tds]")).toHaveLength(1);
 fireEvent.change(screen.getByLabelText("그라인더 원래 눈금"),{target:{value:"4.0"}});
 expect(document.querySelectorAll("[data-quick-ey]")).toHaveLength(0);
 expect(screen.queryByText(/확인된 환산:/)).toBeNull();
});
