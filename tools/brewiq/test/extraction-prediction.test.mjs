import test from "node:test";
import assert from "node:assert/strict";
import {
  BREWIQ_BREW_METHODS,
  predictExtraction
} from "../extraction-prediction.mjs";

function validatedModel(overrides = {}) {
  return {
    modelId: "pour-over-generic-01",
    modelVersion: "1.0.0",
    status: "VALIDATED",
    brewMethod: "POUR_OVER",
    scope: { beanProfileId: null, grinderProfileId: null },
    interceptEyPercent: 20,
    terms: [
      {
        feature: "waterRatioGPerG",
        unit: "g water / g dry coffee",
        center: 16,
        scale: 1,
        coefficientEyPercentagePoints: 0.5,
        min: 12,
        max: 20
      },
      {
        feature: "waterTempC",
        unit: "°C",
        center: 93,
        scale: 1,
        coefficientEyPercentagePoints: 0.2,
        min: 85,
        max: 98
      }
    ],
    validation: {
      datasetId: "fixture-dataset-01",
      method: "HOLDOUT",
      trainingSampleCount: 100,
      validationSampleCount: 25,
      meanAbsoluteErrorEyPercentagePoints: 0.7,
      rootMeanSquareErrorEyPercentagePoints: 0.9,
      absoluteError90EyPercentagePoints: 1.5,
      validatedAt: "2026-11-01T00:00:00.000Z"
    },
    ...overrides
  };
}

function basicInput(overrides = {}) {
  return {
    brewMethod: "POUR_OVER",
    doseG: 20,
    waterInputG: 300,
    measuredBeverageMassG: 280,
    features: { waterTempC: 94 },
    ...overrides
  };
}

test("publishes the supported method-specific model families", () => {
  assert.deepEqual(BREWIQ_BREW_METHODS, ["POUR_OVER", "AEROPRESS", "MOKA_POT"]);
});

test("calculates measured EY only from measured TDS, beverage mass and dose", () => {
  const result = predictExtraction({
    ...basicInput(),
    measuredTdsPercent: 1.3
  });
  assert.equal(result.measured.status, "MEASURED");
  assert.equal(result.measured.tdsPercent, 1.3);
  assert.equal(result.measured.eyPercent, 18.2);
  assert.equal(result.prediction.status, "UNAVAILABLE");
  assert.equal(result.prediction.reason, "MODEL_NOT_CALIBRATED");
});

test("keeps measured TDS separate when beverage mass is not measured", () => {
  const result = predictExtraction({
    brewMethod: "POUR_OVER",
    doseG: 20,
    waterInputG: 300,
    measuredTdsPercent: 1.3
  });
  assert.equal(result.measured.status, "MEASURED_TDS_ONLY");
  assert.equal(result.measured.tdsPercent, 1.3);
  assert.equal(result.measured.eyPercent, null);
});

test("does not invent numeric TDS or EY when no validated model exists", () => {
  const result = predictExtraction(basicInput({ models: [] }));
  assert.equal(result.prediction.status, "UNAVAILABLE");
  assert.equal(result.prediction.eyPercent, undefined);
  assert.equal(result.prediction.tdsPercent, undefined);
});

test("ignores draft models and never emits their coefficients as predictions", () => {
  const draft = validatedModel({ status: "DRAFT" });
  const result = predictExtraction(basicInput({ models: [draft] }));
  assert.equal(result.prediction.status, "UNAVAILABLE");
  assert.equal(result.prediction.reason, "MODEL_NOT_CALIBRATED");
});

test("computes a calibrated EY estimate and TDS from measured beverage mass", () => {
  const result = predictExtraction(basicInput({ models: [validatedModel()] }));
  assert.equal(result.prediction.status, "CALIBRATED_ESTIMATE");
  // 20 + 0.5 * (15 - 16) + 0.2 * (94 - 93) = 19.7
  assert.ok(Math.abs(result.prediction.eyPercent - 19.7) < 1e-12);
  assert.ok(Math.abs(result.prediction.tdsPercent - (19.7 * 20 / 280)) < 1e-12);
  assert.equal(result.prediction.uncertaintyBasis, "HELD_OUT_VALIDATION_ABSOLUTE_ERROR_90");
  assert.equal(result.prediction.eyInterval90Percent.lower, 18.2);
  assert.equal(result.prediction.eyInterval90Percent.upper, 21.2);
});

test("does not emit predicted TDS until beverage mass is measured", () => {
  const result = predictExtraction({
    brewMethod: "POUR_OVER",
    doseG: 20,
    waterInputG: 300,
    features: { waterTempC: 94 },
    models: [validatedModel()]
  });
  assert.equal(result.prediction.status, "CALIBRATED_ESTIMATE");
  assert.ok(Number.isFinite(result.prediction.eyPercent));
  assert.equal(result.prediction.tdsPercent, null);
  assert.equal(result.prediction.tdsInterval90Percent, null);
  assert.equal(result.prediction.tdsBasis, "BEVERAGE_MASS_REQUIRED");
});

test("uses the most specific matching bean and grinder model", () => {
  const generic = validatedModel({ modelId: "generic", interceptEyPercent: 19 });
  const beanOnly = validatedModel({
    modelId: "bean-only",
    scope: { beanProfileId: "bean-a", grinderProfileId: null },
    interceptEyPercent: 20
  });
  const exact = validatedModel({
    modelId: "bean-grinder",
    scope: { beanProfileId: "bean-a", grinderProfileId: "grinder-a" },
    interceptEyPercent: 21
  });
  const result = predictExtraction(basicInput({
    beanProfileId: "bean-a",
    grinderProfileId: "grinder-a",
    models: [generic, beanOnly, exact]
  }));
  assert.equal(result.prediction.modelId, "bean-grinder");
  assert.equal(result.prediction.scopeFallback, "BEAN_AND_GRINDER_SPECIFIC");
});

test("falls back to a method model when a more specific model lacks an input feature", () => {
  const specific = validatedModel({
    modelId: "specific-requires-pressure",
    scope: { beanProfileId: "bean-a", grinderProfileId: "grinder-a" },
    terms: [
      { feature: "waterRatioGPerG", unit: "g/g", center: 16, scale: 1,
        coefficientEyPercentagePoints: 0.2, min: 12, max: 20 },
      { feature: "pressureBar", unit: "bar", center: 1, scale: 1,
        coefficientEyPercentagePoints: 0.1, min: 0, max: 2 }
    ]
  });
  const generic = validatedModel({ modelId: "generic-available" });
  const result = predictExtraction(basicInput({
    beanProfileId: "bean-a",
    grinderProfileId: "grinder-a",
    models: [specific, generic]
  }));
  assert.equal(result.prediction.modelId, "generic-available");
  assert.equal(result.prediction.scopeFallback, "METHOD_DEFAULT");
});

test("does not cross-fallback between pour-over, AeroPress and Moka Pot", () => {
  const result = predictExtraction(basicInput({
    brewMethod: "AEROPRESS",
    models: [validatedModel()]
  }));
  assert.equal(result.prediction.status, "UNAVAILABLE");
  assert.equal(result.prediction.reason, "MODEL_NOT_CALIBRATED");
});

test("reports missing required model features instead of fabricating them", () => {
  const result = predictExtraction({
    brewMethod: "POUR_OVER",
    doseG: 20,
    waterInputG: 300,
    models: [validatedModel()]
  });
  assert.equal(result.prediction.reason, "REQUIRED_FEATURES_MISSING");
  assert.deepEqual(result.prediction.missingFeatures, ["waterTempC"]);
});

test("rejects model predictions outside the calibrated feature domain", () => {
  const result = predictExtraction(basicInput({
    features: { waterTempC: 101 },
    models: [validatedModel()]
  }));
  assert.equal(result.prediction.status, "UNAVAILABLE");
  assert.equal(result.prediction.reason, "OUTSIDE_VALIDATED_DOMAIN");
  assert.deepEqual(result.prediction.missingFeatures, ["waterTempC"]);
});

test("rejects ambiguous equally specific calibrated models", () => {
  const modelA = validatedModel({ modelId: "bean-a", scope: { beanProfileId: "bean-a", grinderProfileId: null } });
  const modelB = validatedModel({ modelId: "grinder-a", scope: { beanProfileId: null, grinderProfileId: "grinder-a" } });
  const result = predictExtraction(basicInput({
    beanProfileId: "bean-a",
    grinderProfileId: "grinder-a",
    models: [modelA, modelB]
  }));
  assert.equal(result.prediction.status, "UNAVAILABLE");
  assert.equal(result.prediction.reason, "MODEL_SELECTION_AMBIGUOUS");
});

test("does not mislabel water-minus-beverage mass as grounds retention", () => {
  const result = predictExtraction(basicInput());
  assert.equal(result.massBalance.waterMinusBeverageMassG, 20);
  assert.equal(
    result.massBalance.waterMinusBeverageInterpretation,
    "COMPOSITE_MASS_DIFFERENCE_NOT_PURE_GROUNDS_RETENTION"
  );
});

test("rejects unsupported methods and impossible measurement inputs", () => {
  assert.throws(
    () => predictExtraction(basicInput({ brewMethod: "FRENCH_PRESS" })),
    (error) => error.code === "BREWIQ_BREW_METHOD_UNSUPPORTED"
  );
  assert.throws(
    () => predictExtraction(basicInput({ doseG: 0 })),
    (error) => error.code === "BREWIQ_PREDICTION_INPUT_INVALID"
  );
  assert.throws(
    () => predictExtraction(basicInput({ measuredTdsPercent: 0 })),
    (error) => error.code === "BREWIQ_PREDICTION_INPUT_INVALID"
  );
});

test("rejects a malformed validated model rather than silently using it", () => {
  const invalid = validatedModel({
    validation: { ...validatedModel().validation, validationSampleCount: 0 }
  });
  assert.throws(
    () => predictExtraction(basicInput({ models: [invalid] })),
    (error) => error.code === "BREWIQ_MODEL_INVALID"
  );
});

test("does not predict EY above the valid physical range by clamping silently", () => {
  const extreme = validatedModel({
    interceptEyPercent: 99,
    terms: [
      { feature: "waterRatioGPerG", unit: "g/g", center: 16, scale: 1,
        coefficientEyPercentagePoints: -10, min: 12, max: 20 },
      { feature: "waterTempC", unit: "°C", center: 93, scale: 1,
        coefficientEyPercentagePoints: 0, min: 85, max: 98 }
    ]
  });
  assert.throws(
    () => predictExtraction(basicInput({ models: [extreme] })),
    (error) => error.code === "BREWIQ_MODEL_OUTPUT_INVALID"
  );
});
