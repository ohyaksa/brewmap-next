// @vitest-environment jsdom
import {afterEach,describe,it,expect} from "vitest";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {createPersonalPourReference,buildPourPlanPreview} from "./pourPlanPreview";
import {buildFullPlanReview} from "./fullPlanReview";
import BrewIQPage from "./BrewIQPage";
afterEach(cleanup);
const values={brewMethod:"POUR_OVER",doseG:"20",contactWaterG:"300.1",bypassWaterG:"20",waterTempC:"93",brewTimeSeconds:"150",grinderSetting:"14",grinderScale:"",equipmentNote:""};
describe("explicit personal pour reference and target preview",()=>{
 it("allocates the exact tenth-gram total without bypass or rounding drift",()=>{
  const p=createPersonalPourReference("20","300.1","","POUR_OVER");
  expect(p.stages.map(s=>s.amountG)).toEqual(["40","86.7","86.7","86.7"]);expect(p.brewTimeSeconds).toBe("150");expect(p.executionEligible).toBe(false);
  const r=createPersonalPourReference("20","300","150","POUR_OVER");expect(r.stages.map(s=>s.amountG)).toEqual(["40","86.7","86.7","86.6"]);
 });
 it("rejects missing or incompatible input, unsupported method and insufficient time",()=>{
  for(const a of [["","300","150","POUR_OVER"],["20","40","150","POUR_OVER"],["20","300.01","150","POUR_OVER"],["20","300","139.9","POUR_OVER"],["20","300","150","CLEVER"]] as const)expect(()=>createPersonalPourReference(a[0],a[1],a[2],a[3])).toThrow();
 });
 it("uses validated plan rows, shows constant cumulative water during waits and leaves 10s unallocated",()=>{
  const preset=createPersonalPourReference("20","300.1","150","POUR_OVER");
  const plan=buildFullPlanReview({values,source:{kind:"manual"},grinderChoice:"standard_d",stages:preset.stages});
  const p=buildPourPlanPreview(plan)!;
  expect(p.scheduledSeconds).toBe(140);expect(p.unallocatedSeconds).toBe(10);expect(p.totalG).toBe(300.1);expect(p.rows[0].averageFlowGPerS).toBe(4);
  expect(p.points.slice(0,3)).toEqual([{seconds:0,waterG:0},{seconds:10,waterG:40},{seconds:20,waterG:40}]);
  expect(p.points.at(-1)).toEqual({seconds:140,waterG:300.1});expect(p.executionEligible).toBe(false);
  expect(buildPourPlanPreview(buildFullPlanReview({values,source:{kind:"manual"},grinderChoice:"standard_d",stages:[]}))).toBeNull();
 });
 it("UI only creates stages on explicit click, prevents overwriting and invalidates stale graph",()=>{
  render(<BrewIQPage/>);
  expect(screen.queryByLabelText("1단계 주입량 (g)")).toBeNull();
  fireEvent.change(screen.getByLabelText("원두량 (g)"),{target:{value:"20"}});
  fireEvent.change(screen.getByLabelText("접촉수량 (g)"),{target:{value:"300.1"}});
  fireEvent.click(screen.getByRole("button",{name:"개인 4단계 참고 계획 적용"}));
  expect((screen.getByLabelText("1단계 주입량 (g)") as HTMLInputElement).value).toBe("40");
  expect((screen.getByRole("button",{name:"개인 4단계 참고 계획 적용"}) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button",{name:"추출 예측 계산"}));
  fireEvent.click(screen.getByText("검증한 추출 계획 (비저장)",{exact:true}));
  expect(screen.getByRole("img",{name:"시간별 계획 누적 주입량 그래프"})).toBeTruthy();
  expect(screen.getByRole("table",{name:/단계별 계획 요약/})).toBeTruthy();
  expect(screen.getByRole("cell",{name:"4.00"})).toBeTruthy();
  fireEvent.change(screen.getByLabelText("접촉수량 (g)"),{target:{value:"300"}});
  expect(screen.queryByRole("img",{name:"시간별 계획 누적 주입량 그래프"})).toBeNull();
 });
});
