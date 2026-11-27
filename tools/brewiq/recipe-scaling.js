/**
 * BrewIQ Slice 1 — isolated manual recipe mass scaling.
 *
 * This module performs deterministic proportional mass arithmetic only.
 * It does not predict extraction, recommend settings, or persist a BrewSession.
 */

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requirePositiveFiniteNumber(value, fieldName) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new TypeError(`${fieldName} must be a positive finite number (grams).`);
  }
}

function validateOptionalMass(recipe, fieldName) {
  if (!Object.hasOwn(recipe, fieldName) || recipe[fieldName] === null) return;

  const value = recipe[fieldName];
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new TypeError(`${fieldName} must be null or a finite non-negative number (grams).`);
  }
}

/**
 * Scale only explicitly identified recipe mass fields to a target coffee dose.
 *
 * Formula:
 *   scaleFactor = targetDoseG / sourceRecipe.dose_g
 *   scaledMassG = sourceMassG * scaleFactor
 *
 * @param {{ recipe: Record<string, unknown>, targetDoseG: number }} input
 * @returns {{
 *   recipe: Record<string, unknown>,
 *   transformation: {
 *     kind: "PROPORTIONAL_MASS_SCALING",
 *     factor: number,
 *     sourceDoseG: number,
 *     targetDoseG: number,
 *     scaledFields: string[]
 *   },
 *   unchangedFields: string[],
 *   limitations: string[]
 * }}
 */
export function scaleRecipeMasses({ recipe, targetDoseG } = {}) {
  if (!isRecord(recipe)) {
    throw new TypeError("recipe must be a non-null object.");
  }

  if (typeof recipe.brew_method !== "string" || recipe.brew_method.trim() === "") {
    throw new TypeError("recipe.brew_method must be a non-empty string.");
  }

  requirePositiveFiniteNumber(recipe.dose_g, "recipe.dose_g");
  requirePositiveFiniteNumber(recipe.contact_water_g, "recipe.contact_water_g");
  requirePositiveFiniteNumber(targetDoseG, "targetDoseG");
  validateOptionalMass(recipe, "bypass_water_g");

  const factor = targetDoseG / recipe.dose_g;
  const scaledRecipe = {
    ...recipe,
    dose_g: targetDoseG,
    contact_water_g: recipe.contact_water_g * factor
  };
  const scaledFields = ["dose_g", "contact_water_g"];

  if (typeof recipe.bypass_water_g === "number") {
    scaledRecipe.bypass_water_g = recipe.bypass_water_g * factor;
    scaledFields.push("bypass_water_g");
  }

  return Object.freeze({
    recipe: Object.freeze(scaledRecipe),
    transformation: Object.freeze({
      kind: "PROPORTIONAL_MASS_SCALING",
      factor,
      sourceDoseG: recipe.dose_g,
      targetDoseG,
      scaledFields: Object.freeze(scaledFields)
    }),
    unchangedFields: Object.freeze([
      "brew_method",
      "water_temp_c",
      "brew_time_s",
      "grinder_setting",
      "equipment_note",
      "pour_steps"
    ]),
    limitations: Object.freeze([
      "This is arithmetic proportional scaling, not an extraction recommendation.",
      "Brew time, water temperature, grinder setting, equipment context, and pour_steps are not transformed.",
      "The pour_steps structure and step-level mass semantics are not approved; step amounts are intentionally left unchanged.",
      "No TDS, Extraction Yield, beverage-mass, aroma, flavor, or sensory prediction is calculated.",
      "The caller must present the result as a user-reviewable manual input and obtain user confirmation before Start."
    ])
  });
}
