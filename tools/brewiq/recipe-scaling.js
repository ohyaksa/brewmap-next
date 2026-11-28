/**
 * BrewIQ Slice 1 — deterministic proportional recipe mass scaling.
 *
 * This is arithmetic only. It does not recommend an optimal brew or predict
 * extraction/sensory outcomes. Recipe step masses are deliberately untouched.
 */
import { cloneJsonValue, deepFreeze } from "./recipe-value.js";

function isPlainRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function requirePositiveFiniteNumber(value, fieldName) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new TypeError(fieldName + " must be a positive finite number (grams).");
  }
}

function validateOptionalMass(recipe, fieldName) {
  if (!Object.hasOwn(recipe, fieldName) || recipe[fieldName] === null) return;
  const value = recipe[fieldName];
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new TypeError(fieldName + " must be null or a finite non-negative number (grams).");
  }
}

/**
 * Scale only the explicitly defined total mass fields.
 *
 * factor = targetDoseG / recipe.dose_g
 * contact_water_g = source contact_water_g * factor
 * bypass_water_g = source bypass_water_g * factor, only when numeric
 *
 * No rounding or method enum is applied. Source JSON is copied before output.
 */
export function scaleRecipeMasses({ recipe, targetDoseG } = {}) {
  if (!isPlainRecord(recipe)) throw new TypeError("recipe must be a plain JSON object.");

  const source = cloneJsonValue(recipe, "recipe");
  if (typeof source.brew_method !== "string" || source.brew_method.trim() === "") {
    throw new TypeError("recipe.brew_method must be a non-empty string.");
  }

  requirePositiveFiniteNumber(source.dose_g, "recipe.dose_g");
  requirePositiveFiniteNumber(source.contact_water_g, "recipe.contact_water_g");
  requirePositiveFiniteNumber(targetDoseG, "targetDoseG");
  validateOptionalMass(source, "bypass_water_g");

  const factor = targetDoseG / source.dose_g;
  if (!Number.isFinite(factor) || factor <= 0) {
    throw new RangeError("Scaling factor underflow/overflow; no result was produced.");
  }

  const scaledContactWaterG = source.contact_water_g * factor;
  if (!Number.isFinite(scaledContactWaterG) || scaledContactWaterG <= 0) {
    throw new RangeError("Derived contact_water_g underflow/overflow; no result was produced.");
  }

  const scaledRecipe = {
    ...source,
    dose_g: targetDoseG,
    contact_water_g: scaledContactWaterG
  };
  const scaledFields = ["dose_g", "contact_water_g"];

  if (typeof source.bypass_water_g === "number") {
    const scaledBypassWaterG = source.bypass_water_g * factor;
    if (!Number.isFinite(scaledBypassWaterG) || scaledBypassWaterG < 0) {
      throw new RangeError("Derived bypass_water_g underflow/overflow; no result was produced.");
    }
    scaledRecipe.bypass_water_g = scaledBypassWaterG;
    scaledFields.push("bypass_water_g");
  }

  const requiresManualPourStepReview =
    Object.hasOwn(source, "pour_steps") &&
    source.pour_steps !== null &&
    source.pour_steps !== undefined &&
    !(Array.isArray(source.pour_steps) && source.pour_steps.length === 0);

  return deepFreeze({
    recipe: scaledRecipe,
    transformation: {
      kind: "PROPORTIONAL_MASS_SCALING",
      factor,
      sourceDoseG: source.dose_g,
      targetDoseG,
      scaledFields
    },
    unchangedFields: [
      "brew_method",
      "water_temp_c",
      "brew_time_s",
      "grinder_setting",
      "equipment_note",
      "pour_steps"
    ],
    requiresManualPourStepReview,
    candidateStatus: requiresManualPourStepReview ? "REVIEW_REQUIRED" : "READY_FOR_REVIEW",
    limitations: [
      "This is arithmetic proportional scaling, not an extraction recommendation.",
      "Brew time, water temperature, grinder setting, equipment context, and pour_steps are not transformed.",
      "When pour_steps are present, their structure and mass semantics are not approved; manual review is required before saving a new RecipeVersion.",
      "No TDS, Extraction Yield, beverage-mass, aroma, flavor, or sensory prediction is calculated.",
      "The user must review and confirm the complete candidate before Start."
    ]
  });
}
