import { describe, expect, it } from "vitest";
import {
  previewExtractionMassBalance,
  previewRecipeScaling
} from "./brewiqRuntime";

const recipeInput = {
  brewMethod: "POUR_OVER",
  doseG: "15",
  contactWaterG: "225",
  bypassWaterG: "30",
  waterTempC: "92",
  brewTimeSeconds: "150",
  grinderSetting: "18",
  grinderScale: "Baratza Encore",
  equipmentNote: "V60"
};

describe("BrewIQ browser adapter — Recipe Scaling", () => {
  it("scales only explicit recipe mass fields and preserves non-mass fields", () => {
    const result = previewRecipeScaling({ values: recipeInput, targetDoseG: "30" });

    expect(result.recipe.dose_g).toBe(30);
    expect(result.recipe.contact_water_g).toBe(450);
    expect(result.recipe.bypass_water_g).toBe(60);
    expect(result.recipe.water_temp_c).toBe("92");
    expect(result.recipe.brew_time_s).toBe("150");
    expect(result.recipe.grinder_setting).toBe("18");
    expect(result.recipe.grinder_scale).toBe("Baratza Encore");
    expect(result.recipe.equipment_note).toBe("V60");
    expect(result.transformation.kind).toBe("PROPORTIONAL_MASS_SCALING");
    expect(result.requiresManualPourStepReview).toBe(false);
    expect(result.candidateStatus).toBe("READY_FOR_REVIEW");
  });

  it("does not mutate the form values passed by the React screen", () => {
    const source = { ...recipeInput };
    previewRecipeScaling({ values: source, targetDoseG: "30" });
    expect(source).toEqual(recipeInput);
  });

  it("requires valid source and target masses", () => {
    expect(() => previewRecipeScaling({ values: recipeInput, targetDoseG: "" })).toThrow();
    expect(() => previewRecipeScaling({
      values: { ...recipeInput, doseG: "0" },
      targetDoseG: "30"
    })).toThrow(/dose_g/);
    expect(() => previewRecipeScaling({
      values: { ...recipeInput, contactWaterG: "not-a-number" },
      targetDoseG: "30"
    })).toThrow();
  });
});

describe("BrewIQ browser adapter — measured mass balance and prediction boundary", () => {
  it("returns mass balance and does not invent EY/TDS without a validated model", () => {
    const result = previewExtractionMassBalance({
      brewMethod: "POUR_OVER",
      doseG: 15,
      waterInputG: 225
    });

    expect(result.massBalance.waterRatioGPerG).toBe(15);
    expect(result.massBalance.waterInputG).toBe(225);
    expect(result.massBalance.measuredBeverageMassG).toBeNull();
    expect(result.measured).toBeNull();
    expect(result.prediction.status).toBe("UNAVAILABLE");
    expect(result.prediction.reason).toBe("MODEL_NOT_CALIBRATED");
    expect(result.prediction.eyPercent).toBeUndefined();
    expect(result.prediction.tdsPercent).toBeUndefined();
  });

  it("calculates EY only from an explicitly supplied measured TDS and beverage mass", () => {
    const result = previewExtractionMassBalance({
      brewMethod: "POUR_OVER",
      doseG: 20,
      waterInputG: 300,
      measuredBeverageMassG: 280,
      measuredTdsPercent: 1.3
    });

    expect(result.measured.status).toBe("MEASURED");
    expect(result.measured.tdsPercent).toBe(1.3);
    expect(result.measured.eyPercent).toBeCloseTo(18.2, 10);
    expect(result.prediction.status).toBe("UNAVAILABLE");
  });

  it("keeps measured TDS without claiming EY when beverage mass is absent", () => {
    const result = previewExtractionMassBalance({
      brewMethod: "POUR_OVER",
      doseG: 20,
      waterInputG: 300,
      measuredTdsPercent: 1.3
    });

    expect(result.measured.status).toBe("MEASURED_TDS_ONLY");
    expect(result.measured.eyPercent).toBeNull();
  });

  it("does not cross-fallback to a model from another brew method", () => {
    const result = previewExtractionMassBalance({
      brewMethod: "AEROPRESS",
      doseG: 15,
      waterInputG: 225
    });

    expect(result.prediction.status).toBe("UNAVAILABLE");
    expect(result.prediction.reason).toBe("MODEL_NOT_CALIBRATED");
  });
});
