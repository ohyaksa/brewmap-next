import test from "node:test";
import assert from "node:assert/strict";
import { scaleRecipeMasses } from "../recipe-scaling.js";

const baseRecipe = Object.freeze({
  brew_method: "POUR_OVER",
  dose_g: 15,
  contact_water_g: 250,
  water_temp_c: 93,
  brew_time_s: 150,
  grinder_setting: "Model-X / 18",
  equipment_note: "V60",
  pour_steps: Object.freeze([
    Object.freeze({ note: "Bloom", amount_g: 45 }),
    Object.freeze({ note: "Main pour", amount_g: 205 })
  ])
});

test("scales dose and contact water proportionally", () => {
  const result = scaleRecipeMasses({ recipe: baseRecipe, targetDoseG: 30 });

  assert.equal(result.recipe.dose_g, 30);
  assert.equal(result.recipe.contact_water_g, 500);
  assert.equal(result.transformation.factor, 2);
  assert.deepEqual(result.transformation.scaledFields, ["dose_g", "contact_water_g"]);
  assert.equal(result.transformation.kind, "PROPORTIONAL_MASS_SCALING");
});

test("scales bypass water when it is explicitly supplied", () => {
  const recipe = { ...baseRecipe, bypass_water_g: 60 };
  const result = scaleRecipeMasses({ recipe, targetDoseG: 22.5 });

  assert.equal(result.recipe.dose_g, 22.5);
  assert.equal(result.recipe.contact_water_g, 375);
  assert.equal(result.recipe.bypass_water_g, 90);
  assert.deepEqual(result.transformation.scaledFields, [
    "dose_g",
    "contact_water_g",
    "bypass_water_g"
  ]);
});

test("does not invent or add an absent bypass-water field", () => {
  const result = scaleRecipeMasses({ recipe: baseRecipe, targetDoseG: 30 });
  assert.equal(Object.hasOwn(result.recipe, "bypass_water_g"), false);
});

test("preserves non-mass fields and leaves pour steps untouched", () => {
  const result = scaleRecipeMasses({ recipe: baseRecipe, targetDoseG: 30 });

  assert.equal(result.recipe.brew_method, baseRecipe.brew_method);
  assert.equal(result.recipe.water_temp_c, baseRecipe.water_temp_c);
  assert.equal(result.recipe.brew_time_s, baseRecipe.brew_time_s);
  assert.equal(result.recipe.grinder_setting, baseRecipe.grinder_setting);
  assert.equal(result.recipe.equipment_note, baseRecipe.equipment_note);
  assert.deepEqual(result.recipe.pour_steps, baseRecipe.pour_steps);
  assert.deepEqual(result.unchangedFields, [
    "brew_method",
    "water_temp_c",
    "brew_time_s",
    "grinder_setting",
    "equipment_note",
    "pour_steps"
  ]);
});

test("does not mutate the source recipe", () => {
  const source = { ...baseRecipe, bypass_water_g: 30 };
  const before = structuredClone(source);

  scaleRecipeMasses({ recipe: source, targetDoseG: 30 });

  assert.deepEqual(source, before);
});

test("allows explicit null bypass water without treating it as zero", () => {
  const recipe = { ...baseRecipe, bypass_water_g: null };
  const result = scaleRecipeMasses({ recipe, targetDoseG: 30 });

  assert.equal(result.recipe.bypass_water_g, null);
  assert.deepEqual(result.transformation.scaledFields, ["dose_g", "contact_water_g"]);
});

test("rejects missing or invalid recipe objects", () => {
  assert.throws(() => scaleRecipeMasses(), TypeError);
  assert.throws(() => scaleRecipeMasses({ recipe: null, targetDoseG: 20 }), TypeError);
  assert.throws(() => scaleRecipeMasses({ recipe: [], targetDoseG: 20 }), TypeError);
});

test("rejects missing brew method and invalid required masses", () => {
  assert.throws(() => scaleRecipeMasses({
    recipe: { ...baseRecipe, brew_method: "" },
    targetDoseG: 20
  }), /brew_method/);

  for (const dose of [0, -1, NaN, Infinity, "15", null]) {
    assert.throws(() => scaleRecipeMasses({
      recipe: { ...baseRecipe, dose_g: dose },
      targetDoseG: 20
    }), /dose_g/);
  }

  for (const water of [0, -1, NaN, Infinity, "250", null]) {
    assert.throws(() => scaleRecipeMasses({
      recipe: { ...baseRecipe, contact_water_g: water },
      targetDoseG: 20
    }), /contact_water_g/);
  }
});

test("rejects invalid target dose and invalid supplied bypass mass", () => {
  for (const target of [0, -1, NaN, Infinity, "30", null]) {
    assert.throws(() => scaleRecipeMasses({
      recipe: baseRecipe,
      targetDoseG: target
    }), /targetDoseG/);
  }

  for (const bypass of [-1, NaN, Infinity, "60", undefined]) {
    assert.throws(() => scaleRecipeMasses({
      recipe: { ...baseRecipe, bypass_water_g: bypass },
      targetDoseG: 30
    }), /bypass_water_g/);
  }
});
