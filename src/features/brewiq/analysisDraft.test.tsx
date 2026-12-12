// @vitest-environment jsdom
import {afterEach,describe,expect,it} from "vitest";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {buildAnalysisDraft,editAnalysisDraft,normalizeAnalysisMethod,explicitRecipeDripper} from "./analysisDraft";
import BrewIQPage from "./BrewIQPage";
import type {ManualRecipeInput} from "../recipes/recipeValidation";
afterEach(cleanup);
const input:ManualRecipeInput={brewMethod:"V60",doseG:"20",contactWaterG:"300",bypassWaterG:"60",waterTempC:"93",brewTimeSeconds:"150",grinderSetting:"4.0",grinderScale:"FEIMA 600N",equipmentNote:"synthetic"};
const source={kind:"saved_recipe" as const,recipeId:"recipe-test",recipeVersionId:"version-test",versionNo:2,name:"합성 레시피"};
describe("Recipe to BrewIQ analysis draft",()=>{
 it("retains immutable source reference and contact/bypass separation",()=>{const draft=buildAnalysisDraft(input,source);expect(draft.brewMethod).toBe("POUR_OVER");expect(draft.contactWaterG).toBe(300);expect(draft.bypassWaterG).toBe(60);expect(draft.source).toEqual(source);expect(Object.isFrozen(draft)).toBe(true);expect(Object.isFrozen(draft.source)).toBe(true);const changed=editAnalysisDraft(draft,{brewMethod:"POUR_OVER",doseG:"25",contactWaterG:"375"});expect(changed.doseG).toBe(25);expect(changed.contactWaterG).toBe(375);expect(changed.bypassWaterG).toBe(60);expect(draft.doseG).toBe(20);expect(input.contactWaterG).toBe("300");expect(changed.source).toEqual(source);});
 it("preserves absent optional fields and rejects unsupported, non-decimal or non-finite input",()=>{const d=buildAnalysisDraft({...input,bypassWaterG:"",waterTempC:"",brewTimeSeconds:"",grinderSetting:""},{kind:"manual"});expect(d.bypassWaterG).toBeNull();expect(d.waterTempC).toBeNull();expect(d.brewTimeSeconds).toBeNull();expect(d.grinderSetting).toBeNull();expect(normalizeAnalysisMethod("HARIO Switch")).toBeNull();expect(()=>buildAnalysisDraft({...input,brewMethod:"unknown"},{kind:"manual"})).toThrow();expect(()=>buildAnalysisDraft({...input,doseG:"0x14"},{kind:"manual"})).toThrow();expect(()=>buildAnalysisDraft({...input,doseG:"9".repeat(400)},{kind:"manual"})).toThrow();});
 it("uses transferred recipe in analysis and removes stale result when input changes",()=>{render(<BrewIQPage draft={buildAnalysisDraft(input,source)}/>);expect((screen.getByLabelText("원두량 (g)") as HTMLInputElement).value).toBe("20");expect((screen.getByLabelText("접촉수량 (g)") as HTMLInputElement).value).toBe("300");expect(screen.getByText(/바이패스 60g/)).toBeTruthy();fireEvent.click(screen.getByRole("button",{name:"추출 예측 계산"}));expect(screen.getByText("15.000 : 1")).toBeTruthy();expect(screen.getByText(/예측 불가:/)).toBeTruthy();fireEvent.change(screen.getByLabelText("접촉수량 (g)"),{target:{value:"320"}});expect(screen.queryByText("15.000 : 1")).toBeNull();fireEvent.click(screen.getByRole("button",{name:"추출 예측 계산"}));expect(screen.getByText("16.000 : 1")).toBeTruthy();});
 it("blocks ambiguous bypass measurements and discards previous measurements on plan changes",()=>{render(<BrewIQPage draft={buildAnalysisDraft(input,source)}/>);fireEvent.change(screen.getByLabelText("추출액 중량 (g) · 실측 선택"),{target:{value:"250"}});fireEvent.click(screen.getByRole("button",{name:"추출 예측 계산"}));expect(screen.getByRole("alert").textContent).toContain("바이패스");fireEvent.change(screen.getByLabelText("원두량 (g)"),{target:{value:"25"}});expect((screen.getByLabelText("추출액 중량 (g) · 실측 선택") as HTMLInputElement).value).toBe("");expect(screen.queryByRole("alert")).toBeNull();});
 it("only calculates EY from explicitly supplied measurement and never invents predictions",()=>{render(<BrewIQPage draft={buildAnalysisDraft({...input,bypassWaterG:""},source)}/>);fireEvent.change(screen.getByLabelText("추출액 중량 (g) · 실측 선택"),{target:{value:"250"}});fireEvent.change(screen.getByLabelText("TDS (%) · 굴절계 실측 선택"),{target:{value:"1.4"}});fireEvent.click(screen.getByRole("button",{name:"추출 예측 계산"}));expect(screen.getByText(/계산 EY 17.50%/)).toBeTruthy();expect(screen.getByText(/예측 불가:/)).toBeTruthy();fireEvent.change(screen.getByLabelText("TDS (%) · 굴절계 실측 선택"),{target:{value:""}});expect(screen.queryByText(/계산 EY 17.50%/)).toBeNull();});
});

it("accepts the Korean Blue Bottle label from a saved recipe without altering the source or inventing missing conditions",()=>{
 const raw={...input,brewMethod:"블루보틀",doseG:"30",contactWaterG:"360",bypassWaterG:"",waterTempC:"",grinderSetting:"16",grinderScale:"BaratzaEncore"};
 const draft=buildAnalysisDraft(raw,source);
 expect(draft.brewMethod).toBe("POUR_OVER");expect(draft.rawBrewMethod).toBe("블루보틀");
 expect(draft.source).toEqual(source);expect(draft.contactWaterG/draft.doseG).toBe(12);
 expect(draft.waterTempC).toBeNull();expect(draft.bypassWaterG).toBeNull();
 expect(explicitRecipeDripper(draft.rawBrewMethod)).toBe("bluebottle");
 expect(explicitRecipeDripper("하리오 V60")).toBe("hario");expect(explicitRecipeDripper("칼리타 웨이브")).toBe("kalita");
 expect(explicitRecipeDripper("핸드드립")).toBeUndefined();expect(explicitRecipeDripper("HARIO Switch")).toBeUndefined();
 expect(normalizeAnalysisMethod("블루보틀 또는 클레버")).toBeNull();
});
