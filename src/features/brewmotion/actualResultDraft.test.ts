import {describe,it,expect} from "vitest";
import {emptyActualInput,reviewActualInput} from "./actualResultDraft";
describe("actual result draft",()=>{
 it("uses measured final beverage mass and TDS only; missing values remain null",()=>{
  const a=emptyActualInput();expect(reviewActualInput(a).eyPercent).toBeNull();
  a.doseG="20";a.beverageG="260";a.tdsPercent="1.5";a.bypassWaterG="20";a.scores.acidity="3.7";
  const r=reviewActualInput(a);expect(r.eyPercent).toBeCloseTo(19.5);expect(r.scores.acidity).toBe(3.7);expect(r.scores.sweetness).toBeNull();expect(r.saveStatus).toBe("LOCAL_DRAFT_ONLY");
 });
 it("rejects impossible EY, fractional sensory increments, and malformed input",()=>{
  const a=emptyActualInput();a.scores.overall_rating="3.75";expect(()=>reviewActualInput(a)).toThrow();
  a.scores.overall_rating="4.0";a.doseG="1";a.beverageG="100";a.tdsPercent="2";expect(()=>reviewActualInput(a)).toThrow();
  a.tdsPercent="1e-2";expect(()=>reviewActualInput(a)).toThrow();
 });
});

it("preserves raw Brix separately without substituting it for TDS or EY",()=>{
 const a=emptyActualInput();a.doseG="20";a.beverageG="280";a.brixDegrees="1.8";
 const r=reviewActualInput(a);expect(r.brixDegrees).toBe(1.8);expect(r.tdsPercent).toBeNull();expect(r.eyPercent).toBeNull();
 expect(reviewActualInput({...a,brixDegrees:undefined}).brixDegrees).toBeNull();
 expect(()=>reviewActualInput({...a,brixDegrees:"101"})).toThrow();
});
