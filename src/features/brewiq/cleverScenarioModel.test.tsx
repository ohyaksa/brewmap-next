// @vitest-environment jsdom
import {afterEach,describe,it,expect,vi} from "vitest";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {CLEVER_DERIVED_COUNT,findCleverDerived,cleverDerivedScenario,cleverDerivedAnalysis} from "../recipes/cleverDerivedCatalog";
import {predictCleverScenario,cleverTasteTendencies} from "./cleverScenarioModel";
import {reviewGrind} from "./fullPlanReview";
import BrewIQPage from "./BrewIQPage";
import RecipeRecommendationReview from "../recipes/RecipeRecommendationReview";
import type {User} from "firebase/auth";
afterEach(cleanup);
const item=findCleverDerived("ethiopia_koke_honey","S","light_medium")!;
const base=cleverDerivedScenario(item);
describe("Clever uncalibrated prediction and recipe handoff",()=>{
 it("preserves the 240 candidates, original references, exact roast/size selection and derived identity",()=>{
  expect(CLEVER_DERIVED_COUNT).toBe(240);expect(base.size).toBe("S");expect(base.roast).toBe("light_medium");expect(base.doseG).toBe(15);expect(base.waterG).toBe(240);expect(base.standardD).toBe(19);
  expect(findCleverDerived("ethiopia_koke_honey","L","dark")?.recipe.device_id).toBe("DEV-CLEVER-DRIPPER-L");
  expect(findCleverDerived("missing","S","light")).toBeNull();expect(item.version.data_provenance.parent_recipe_version_id).toBe("BM-REC-CLEVER-OZONE-S-V1");
  expect(cleverDerivedAnalysis(item).brewMethod).toBe("CLEVER");
 });
 it("conserves solids and water and distinguishes cup EY from total dissolved EY and mass recovery",()=>{
  const r=predictCleverScenario(base);const c=r.central;
  expect(r.status).toBe("UNCALIBRATED_SCENARIO");expect(r.executionEligible).toBe(false);
  expect(c.cupEyPercent).toBeCloseTo(c.tdsPercent*c.beverageMassG/base.doseG,12);
  expect(c.totalDissolvedEyPercent).toBeGreaterThan(c.cupEyPercent);
  expect(c.beverageMassG+c.retainedSolutionG).toBeCloseTo(base.waterG+base.doseG*c.totalDissolvedEyPercent/100,12);
  expect(c.waterRecoveryPercent).toBeLessThan(c.beverageRecoveryPercent);
  expect(r.range.tdsPercent[0]).toBeLessThan(c.tdsPercent);expect(r.range.tdsPercent[1]).toBeGreaterThan(c.tdsPercent);
 });
 it("responds to grinder, ratio, roast, temperature, contact and drain duration, and post-brew dilution",()=>{
  const c=predictCleverScenario(base).central;
  const changed=(patch:Partial<typeof base>)=>predictCleverScenario({...base,...patch}).central;
  expect(changed({standardD:base.standardD-1}).tdsPercent).toBeGreaterThan(c.tdsPercent);
  expect(changed({temperatureC:base.temperatureC+1}).cupEyPercent).toBeGreaterThan(c.cupEyPercent);
  expect(changed({roast:"dark"}).totalDissolvedEyPercent).toBeGreaterThan(c.totalDissolvedEyPercent);
  expect(changed({waterG:250}).tdsPercent).toBeLessThan(c.tdsPercent);
  expect(changed({immersionS:base.immersionS+30}).cupEyPercent).toBeGreaterThan(c.cupEyPercent);
  expect(changed({drawdownS:base.drawdownS+30}).cupEyPercent).toBeGreaterThan(c.cupEyPercent);
  expect(changed({bypassG:20}).tdsPercent).toBeLessThan(c.tdsPercent);expect(changed({bypassG:20}).cupEyPercent).toBeCloseTo(c.cupEyPercent,12);
  expect(cleverTasteTendencies({...base,standardD:17},base).status).toBe("QUALITATIVE_HYPOTHESIS");
 });
 it("rejects out of domain and uses existing model-specific FEIMA Clever mapping",()=>{
  for(const p of [{waterG:251},{temperatureC:100},{standardD:9},{immersionS:NaN},{bypassG:-1},{doseG:0}])expect(()=>predictCleverScenario({...base,...p})).toThrow();
  expect(reviewGrind("feima_600n","5.5","CLEVER").standardD).toBe(20);expect(()=>reviewGrind("feima_600n","4.5","CLEVER")).toThrow();
 });
 it("hands selected derived recipe into separate Clever analysis and invalidates results when changing inputs",()=>{
  const send=vi.fn();render(<RecipeRecommendationReview user={{uid:"synthetic"} as User} savedRecipes={[]} historyApi="" onAnalyze={send}/>);
  fireEvent.change(screen.getByLabelText("원두"),{target:{value:"ethiopia_koke_honey"}});
  fireEvent.change(screen.getByLabelText("드리퍼 계열"),{target:{value:"DEV-CLEVER-DRIPPER-S"}});
  fireEvent.click(screen.getByRole("button",{name:"클레버 실험 예측으로 이동"}));expect(send).toHaveBeenCalledTimes(1);
  const d=send.mock.calls[0][0];expect(d.brewMethod).toBe("CLEVER");cleanup();
  render(<BrewIQPage draft={d}/>);expect(screen.getByText("BrewIQ · Clever 침지·여과 연구 모델")).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"클레버 연구 예측 계산"}));
  expect(screen.getByText("연구용 추정 결과 (미보정)")).toBeTruthy();expect(screen.getByText("예상 TDS")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("입수 온도 (°C)"),{target:{value:"94"}});
  expect(screen.queryByText("연구용 추정 결과 (미보정)")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"클레버 연구 예측 계산"}));expect(screen.getByText("예상 맛의 변화 방향 (정성 가설)")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("클레버 규격"),{target:{value:"L"}});expect(screen.queryByText("연구용 추정 결과 (미보정)")).toBeNull();
 });
});
