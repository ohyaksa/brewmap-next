/**
 * BrewIQ Extraction Prediction Engine — schema-neutral model runtime.
 *
 * This module separates observed measurements from calibrated estimates.
 * It never invents TDS/EY when no validated method-specific model exists.
 */
import { cloneJsonValue, deepFreeze } from "./recipe-value.js";

export const BREWIQ_BREW_METHODS = Object.freeze([
  "POUR_OVER",
  "AEROPRESS",
  "MOKA_POT"
]);

const METHOD_SET = new Set(BREWIQ_BREW_METHODS);
const VALIDATION_METHODS = new Set(["HOLDOUT", "TIME_SPLIT", "K_FOLD_CV"]);

function fail(code, message = code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function requiredText(value, label) {
  if (typeof value !== "string" || value.trim() === "" || value !== value.trim()) {
    throw fail("BREWIQ_PREDICTION_INPUT_INVALID", label + " must be a non-empty, unpadded string");
  }
  return value;
}

function finiteNumber(value, label, { min = -Infinity, max = Infinity, exclusiveMin = false } = {}) {
  if (typeof value !== "number" || !Number.isFinite(value) ||
      (exclusiveMin ? value <= min : value < min) || value > max) {
    throw fail("BREWIQ_PREDICTION_INPUT_INVALID", label + " is outside its valid numeric range");
  }
  return value;
}

function nullableId(value, label) {
  if (value === null || value === undefined) return null;
  return requiredText(value, label);
}

function validateModel(model, expectedMethod) {
  if (!model || typeof model !== "object" || Array.isArray(model)) {
    throw fail("BREWIQ_MODEL_INVALID", "Prediction model must be an object");
  }
  if (model.status !== "VALIDATED") {
    return null;
  }
  requiredText(model.modelId, "model.modelId");
  requiredText(model.modelVersion, "model.modelVersion");
  if (model.brewMethod !== expectedMethod || !METHOD_SET.has(model.brewMethod)) {
    throw fail("BREWIQ_MODEL_INVALID", "Model brew method does not match the requested method");
  }
  const scope = model.scope;
  if (!scope || typeof scope !== "object" || Array.isArray(scope)) {
    throw fail("BREWIQ_MODEL_INVALID", "Model scope is required");
  }
  const beanProfileId = nullableId(scope.beanProfileId, "model.scope.beanProfileId");
  const grinderProfileId = nullableId(scope.grinderProfileId, "model.scope.grinderProfileId");

  finiteNumber(model.interceptEyPercent, "model.interceptEyPercent");
  if (!Array.isArray(model.terms) || model.terms.length === 0) {
    throw fail("BREWIQ_MODEL_INVALID", "A validated model requires at least one feature term");
  }
  const featureNames = new Set();
  const terms = model.terms.map((term, index) => {
    if (!term || typeof term !== "object" || Array.isArray(term)) {
      throw fail("BREWIQ_MODEL_INVALID", "Model term " + index + " is invalid");
    }
    const feature = requiredText(term.feature, "model.terms[" + index + "].feature");
    requiredText(term.unit, "model.terms[" + index + "].unit");
    if (featureNames.has(feature)) throw fail("BREWIQ_MODEL_INVALID", "Model feature terms must be unique");
    featureNames.add(feature);
    if (feature === "waterRatioGPerG") {
      // Brew ratio is derived from measured masses and cannot be overridden.
    }
    return {
      feature,
      unit: term.unit,
      center: finiteNumber(term.center, feature + ".center"),
      scale: finiteNumber(term.scale, feature + ".scale", { min: 0, exclusiveMin: true }),
      coefficientEyPercentagePoints: finiteNumber(
        term.coefficientEyPercentagePoints,
        feature + ".coefficientEyPercentagePoints"
      ),
      min: finiteNumber(term.min, feature + ".min"),
      max: finiteNumber(term.max, feature + ".max")
    };
  });
  if (terms.some((term) => term.max <= term.min)) {
    throw fail("BREWIQ_MODEL_INVALID", "Every feature domain must have max greater than min");
  }

  const validation = model.validation;
  if (!validation || typeof validation !== "object" || Array.isArray(validation)) {
    throw fail("BREWIQ_MODEL_INVALID", "Validation evidence is required");
  }
  requiredText(validation.datasetId, "model.validation.datasetId");
  if (!VALIDATION_METHODS.has(validation.method)) {
    throw fail("BREWIQ_MODEL_INVALID", "Validation method is not recognized");
  }
  if (!Number.isSafeInteger(validation.trainingSampleCount) || validation.trainingSampleCount < 1 ||
      !Number.isSafeInteger(validation.validationSampleCount) || validation.validationSampleCount < 1) {
    throw fail("BREWIQ_MODEL_INVALID", "Training and validation sample counts must be positive integers");
  }
  finiteNumber(validation.meanAbsoluteErrorEyPercentagePoints, "validation.meanAbsoluteErrorEyPercentagePoints", { min: 0 });
  finiteNumber(validation.rootMeanSquareErrorEyPercentagePoints, "validation.rootMeanSquareErrorEyPercentagePoints", { min: 0 });
  finiteNumber(validation.absoluteError90EyPercentagePoints, "validation.absoluteError90EyPercentagePoints", { min: 0 });
  requiredText(validation.validatedAt, "model.validation.validatedAt");
  if (!Number.isFinite(Date.parse(validation.validatedAt))) {
    throw fail("BREWIQ_MODEL_INVALID", "model.validation.validatedAt must be a valid date");
  }

  return {
    modelId: model.modelId,
    modelVersion: model.modelVersion,
    brewMethod: model.brewMethod,
    scope: { beanProfileId, grinderProfileId },
    interceptEyPercent: model.interceptEyPercent,
    terms,
    validation: cloneJsonValue(validation, "model validation")
  };
}

function modelSpecificity(model, beanProfileId, grinderProfileId) {
  const beanSpecific = model.scope.beanProfileId !== null;
  const grinderSpecific = model.scope.grinderProfileId !== null;
  if (beanSpecific && model.scope.beanProfileId !== beanProfileId) return -1;
  if (grinderSpecific && model.scope.grinderProfileId !== grinderProfileId) return -1;
  return Number(beanSpecific) + Number(grinderSpecific);
}

function resolveFeatureValues({ waterRatioGPerG, features }) {
  if (features === undefined || features === null) features = {};
  let safeFeatures;
  try {
    safeFeatures = cloneJsonValue(features, "prediction features");
  } catch (error) {
    throw fail("BREWIQ_PREDICTION_INPUT_INVALID", error.message);
  }
  if (!safeFeatures || typeof safeFeatures !== "object" || Array.isArray(safeFeatures)) {
    throw fail("BREWIQ_PREDICTION_INPUT_INVALID", "features must be a plain JSON object");
  }
  if (Object.hasOwn(safeFeatures, "waterRatioGPerG")) {
    throw fail("BREWIQ_PREDICTION_INPUT_INVALID", "waterRatioGPerG is derived from measured water and dose");
  }
  for (const [key, value] of Object.entries(safeFeatures)) {
    requiredText(key, "feature name");
    finiteNumber(value, "features." + key);
  }
  return { waterRatioGPerG, ...safeFeatures };
}

function chooseModel(models, brewMethod, beanProfileId, grinderProfileId, featureValues) {
  if (!Array.isArray(models)) {
    throw fail("BREWIQ_PREDICTION_INPUT_INVALID", "models must be an array");
  }
  const compatible = [];
  let methodModels = 0;
  let missingFeatures = new Set();
  let outOfDomain = new Set();

  for (const raw of models) {
    if (!raw || raw.status !== "VALIDATED" || raw.brewMethod !== brewMethod) continue;
    methodModels += 1;
    const model = validateModel(raw, brewMethod);
    const specificity = modelSpecificity(model, beanProfileId, grinderProfileId);
    if (specificity < 0) continue;

    const missing = model.terms.filter((term) => !Object.hasOwn(featureValues, term.feature));
    const outside = model.terms.filter((term) =>
      Object.hasOwn(featureValues, term.feature) &&
      (featureValues[term.feature] < term.min || featureValues[term.feature] > term.max)
    );
    for (const term of missing) missingFeatures.add(term.feature);
    for (const term of outside) outOfDomain.add(term.feature);
    if (missing.length === 0 && outside.length === 0) {
      compatible.push({ model, specificity });
    }
  }

  if (compatible.length === 0) {
    if (methodModels === 0) return { unavailableReason: "MODEL_NOT_CALIBRATED" };
    if (missingFeatures.size > 0) {
      return { unavailableReason: "REQUIRED_FEATURES_MISSING", features: [...missingFeatures].sort() };
    }
    if (outOfDomain.size > 0) {
      return { unavailableReason: "OUTSIDE_VALIDATED_DOMAIN", features: [...outOfDomain].sort() };
    }
    return { unavailableReason: "NO_COMPATIBLE_MODEL" };
  }

  compatible.sort((a, b) => b.specificity - a.specificity);
  const highest = compatible[0].specificity;
  const winners = compatible.filter((item) => item.specificity === highest);
  if (winners.length > 1) return { unavailableReason: "MODEL_SELECTION_AMBIGUOUS" };

  const selected = winners[0];
  const scopeFallback = selected.specificity === 2
    ? "BEAN_AND_GRINDER_SPECIFIC"
    : selected.specificity === 1
      ? (selected.model.scope.beanProfileId ? "BEAN_SPECIFIC" : "GRINDER_SPECIFIC")
      : "METHOD_DEFAULT";
  return { model: selected.model, scopeFallback };
}

function calculateMeasured({ doseG, measuredBeverageMassG, measuredTdsPercent }) {
  if (measuredTdsPercent === null || measuredTdsPercent === undefined) return null;
  const tds = finiteNumber(measuredTdsPercent, "measuredTdsPercent", {
    min: 0, max: 100, exclusiveMin: true
  });
  if (measuredBeverageMassG === null) {
    return deepFreeze({
      source: "MEASURED_TDS",
      tdsPercent: tds,
      eyPercent: null,
      status: "MEASURED_TDS_ONLY",
      missing: ["measuredBeverageMassG"]
    });
  }
  const ey = tds * measuredBeverageMassG / doseG;
  if (!Number.isFinite(ey) || ey <= 0 || ey > 100) {
    throw fail("BREWIQ_MEASUREMENT_INVALID", "Measured TDS and beverage mass imply an invalid extraction yield");
  }
  return deepFreeze({
    source: "MEASURED_TDS_AND_BEVERAGE_MASS",
    status: "MEASURED",
    tdsPercent: tds,
    eyPercent: ey
  });
}

/**
 * Calculate observed masses and, when possible, a calibrated EY/TDS estimate.
 *
 * A quantitative estimate is emitted only from a VALIDATED model whose
 * method/scope/features match the brew. There is no uncalibrated heuristic.
 */
export function predictExtraction({
  brewMethod,
  doseG,
  waterInputG,
  measuredBeverageMassG = null,
  measuredTdsPercent = null,
  beanProfileId = null,
  grinderProfileId = null,
  features = {},
  models = []
} = {}) {
  requiredText(brewMethod, "brewMethod");
  if (!METHOD_SET.has(brewMethod)) {
    throw fail("BREWIQ_BREW_METHOD_UNSUPPORTED", "Unsupported brew method: " + brewMethod);
  }
  const safeDoseG = finiteNumber(doseG, "doseG", { min: 0, exclusiveMin: true });
  const safeWaterG = finiteNumber(waterInputG, "waterInputG", { min: 0, exclusiveMin: true });
  const safeBeverageG = measuredBeverageMassG === null || measuredBeverageMassG === undefined
    ? null
    : finiteNumber(measuredBeverageMassG, "measuredBeverageMassG", { min: 0, exclusiveMin: true });
  const safeBeanProfileId = nullableId(beanProfileId, "beanProfileId");
  const safeGrinderProfileId = nullableId(grinderProfileId, "grinderProfileId");
  const waterRatioGPerG = safeWaterG / safeDoseG;
  const featureValues = resolveFeatureValues({ waterRatioGPerG, features });

  const measured = calculateMeasured({
    doseG: safeDoseG,
    measuredBeverageMassG: safeBeverageG,
    measuredTdsPercent
  });

  const massBalance = {
    source: "USER_WEIGHED_MASSES",
    doseG: safeDoseG,
    waterInputG: safeWaterG,
    measuredBeverageMassG: safeBeverageG,
    waterRatioGPerG,
    waterMinusBeverageMassG: safeBeverageG === null ? null : safeWaterG - safeBeverageG,
    waterMinusBeverageInterpretation: safeBeverageG === null
      ? "BEVERAGE_MASS_NOT_MEASURED"
      : "COMPOSITE_MASS_DIFFERENCE_NOT_PURE_GROUNDS_RETENTION"
  };

  let safeModels;
  try {
    safeModels = cloneJsonValue(models, "prediction models");
  } catch (error) {
    throw fail("BREWIQ_PREDICTION_INPUT_INVALID", error.message);
  }
  const selection = chooseModel(
    safeModels,
    brewMethod,
    safeBeanProfileId,
    safeGrinderProfileId,
    featureValues
  );

  if (!selection.model) {
    return deepFreeze({
      engine: "BrewIQExtractionPrediction",
      engineVersion: "0.1.0",
      brewMethod,
      massBalance,
      measured,
      prediction: {
        status: "UNAVAILABLE",
        reason: selection.unavailableReason,
        missingFeatures: selection.features ?? []
      },
      interpretation: [
        "No quantitative prediction is emitted without a validated model for this brew method and input domain.",
        "Water input minus beverage output is not a direct measurement of grounds water retention.",
        "TDS and EY must not be labeled as measured unless a valid TDS measurement and beverage mass are supplied."
      ]
    });
  }

  const { model, scopeFallback } = selection;
  let predictedEyPercent = model.interceptEyPercent;
  for (const term of model.terms) {
    const normalized = (featureValues[term.feature] - term.center) / term.scale;
    predictedEyPercent += term.coefficientEyPercentagePoints * normalized;
  }
  if (!Number.isFinite(predictedEyPercent) || predictedEyPercent <= 0 || predictedEyPercent > 100) {
    throw fail("BREWIQ_MODEL_OUTPUT_INVALID", "Validated model produced an out-of-range EY prediction");
  }

  const error90 = model.validation.absoluteError90EyPercentagePoints;
  const eyLow = Math.max(0, predictedEyPercent - error90);
  const eyHigh = Math.min(100, predictedEyPercent + error90);
  const predictedTdsPercent = safeBeverageG === null
    ? null
    : predictedEyPercent * safeDoseG / safeBeverageG;
  const tdsInterval90Percent = safeBeverageG === null
    ? null
    : {
        lower: eyLow * safeDoseG / safeBeverageG,
        upper: eyHigh * safeDoseG / safeBeverageG
      };

  if (predictedTdsPercent !== null &&
      (!Number.isFinite(predictedTdsPercent) || predictedTdsPercent <= 0 || predictedTdsPercent > 100)) {
    throw fail("BREWIQ_MODEL_OUTPUT_INVALID", "Predicted TDS is outside its physically valid range");
  }

  return deepFreeze({
    engine: "BrewIQExtractionPrediction",
    engineVersion: "0.1.0",
    brewMethod,
    massBalance,
    measured,
    prediction: {
      status: "CALIBRATED_ESTIMATE",
      modelId: model.modelId,
      modelVersion: model.modelVersion,
      scopeFallback,
      eyPercent: predictedEyPercent,
      eyInterval90Percent: { lower: eyLow, upper: eyHigh },
      tdsPercent: predictedTdsPercent,
      tdsInterval90Percent,
      tdsBasis: safeBeverageG === null ? "BEVERAGE_MASS_REQUIRED" : "MEASURED_BEVERAGE_MASS",
      uncertaintyBasis: "HELD_OUT_VALIDATION_ABSOLUTE_ERROR_90",
      validation: model.validation
    },
    interpretation: [
      "Predicted EY and TDS are model estimates, not measurements.",
      "The 90% interval is based on the model's held-out validation absolute-error quantile; it is not a Gaussian assumption.",
      "Water input minus beverage output remains a composite mass difference, not a direct grounds-retention measurement.",
      "Sensory descriptors are not inferred by this numeric extraction model."
    ]
  });
}
