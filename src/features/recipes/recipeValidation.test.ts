import { describe, expect, it } from "vitest";
import { validateManualRecipeInput, validateRecipeInput, type RecipeInput, type ManualRecipeInput } from "./recipeValidation";

const valid: RecipeInput = { name: "V60 daily", brewMethod: "Pour-over", doseG: "15", contactWaterG: "225", bypassWaterG: "", waterTempC: "92", brewTimeSeconds: "150", grinderSetting: "18", grinderScale: "Comandante clicks", equipmentNote: "" };
const validManual: ManualRecipeInput = { brewMethod: "Pour-over", doseG: "15", contactWaterG: "225", bypassWaterG: "", waterTempC: "92", brewTimeSeconds: "150", grinderSetting: "18", grinderScale: "Comandante clicks", equipmentNote: "" };

describe("Saved Recipe input validation", () => {
  it("accepts a valid saved recipe", () => { expect(validateRecipeInput(valid)).toBeNull(); });
  it("requires recipe name and brew method", () => {
    expect(validateRecipeInput({ ...valid, name: " " })).toContain("레시피 이름");
    expect(validateRecipeInput({ ...valid, brewMethod: "" })).toContain("추출 방식");
  });
  it("requires positive dose and contact water", () => {
    expect(validateRecipeInput({ ...valid, doseG: "0" })).toContain("원두량");
    expect(validateRecipeInput({ ...valid, contactWaterG: "-1" })).toContain("접촉수량");
  });
  it("allows omitted optional values but rejects negative optional values", () => {
    expect(validateRecipeInput({ ...valid, bypassWaterG: "", waterTempC: "", brewTimeSeconds: "" })).toBeNull();
    expect(validateRecipeInput({ ...valid, bypassWaterG: "-2" })).toContain("바이패스");
  });
  it("rejects non-decimal numeric formats and whitespace-only values", () => {
    expect(validateRecipeInput({ ...valid, doseG: "0x10" })).toContain("원두량");
    expect(validateRecipeInput({ ...valid, contactWaterG: " " })).toContain("접촉수량");
    expect(validateRecipeInput({ ...valid, waterTempC: "1e2" })).toContain("물 온도");
  });
});

describe("One-off Manual Recipe input validation", () => {
  it("validates required brew fields without requiring a saved recipe name", () => {
    expect(validateManualRecipeInput(validManual)).toBeNull();
  });
  it("rejects missing brew method and invalid required quantities", () => {
    expect(validateManualRecipeInput({ ...validManual, brewMethod: " " })).toContain("추출 방식");
    expect(validateManualRecipeInput({ ...validManual, doseG: "0" })).toContain("원두량");
  });
});
