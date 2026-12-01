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
  assert.equal(result.candidateStatus, "REVIEW_REQUIRED");
});

test("scales bypass water only when a numeric value is explicitly supplied", () => {
  const result = scaleRecipeMasses({ recipe: { ...baseRecipe, bypass_water_g: 60 }, targetDoseG: 22.5 });
  assert.equal(result.recipe.dose_g, 22.5);
  assert.equal(result.recipe.contact_water_g, 375);
  assert.equal(result.recipe.bypass_water_g, 90);
  assert.deepEqual(result.transformation.scaledFields, ["dose_g", "contact_water_g", "bypass_water_g"]);
});

test("does not invent an absent bypass field and preserves explicit null", () => {
  const absent = scaleRecipeMasses({ recipe: { brew_method:"POUR_OVER", dose_g:15, contact_water_g:250 }, targetDoseG:30 });
  assert.equal(Object.hasOwn(absent.recipe, "bypass_water_g"), false);
  const explicitNull = scaleRecipeMasses({ recipe: { brew_method:"POUR_OVER", dose_g:15, contact_water_g:250, bypass_water_g:null }, targetDoseG:30 });
  assert.equal(explicitNull.recipe.bypass_water_g, null);
});

test("numeric zero bypass remains numeric zero and is included as a scaled field", () => {
  const result = scaleRecipeMasses({ recipe: { brew_method:"POUR_OVER", dose_g:15, contact_water_g:250, bypass_water_g:0 }, targetDoseG:30 });
  assert.equal(result.recipe.bypass_water_g, 0);
  assert.ok(result.transformation.scaledFields.includes("bypass_water_g"));
});

test("preserves non-mass fields and deeply separates/freeze nested values", () => {
  const source = {
    ...baseRecipe,
    pour_steps: [{ note:"Bloom", water:{ amount_g:45 } }]
  };
  const result = scaleRecipeMasses({ recipe: source, targetDoseG:30 });
  assert.deepEqual(result.recipe.pour_steps, source.pour_steps);
  assert.notEqual(result.recipe.pour_steps, source.pour_steps);
  assert.notEqual(result.recipe.pour_steps[0], source.pour_steps[0]);
  assert.equal(Object.isFrozen(result.recipe.pour_steps), true);
  assert.equal(Object.isFrozen(result.recipe.pour_steps[0].water), true);
  assert.equal(result.requiresManualPourStepReview, true);
  assert.equal(result.candidateStatus, "REVIEW_REQUIRED");
  result.recipe.pour_steps[0].water.amount_g;
  assert.throws(() => { result.recipe.pour_steps[0].water.amount_g = 99; }, TypeError);
  assert.equal(source.pour_steps[0].water.amount_g, 45);
});

test("empty pour_steps do not require manual step-plan review", () => {
  const result = scaleRecipeMasses({
    recipe: { brew_method:"POUR_OVER", dose_g:15, contact_water_g:250, pour_steps:[] },
    targetDoseG:30
  });
  assert.equal(result.requiresManualPourStepReview, false);
  assert.equal(result.candidateStatus, "READY_FOR_REVIEW");
});

test("does not mutate the source recipe", () => {
  const source = { ...baseRecipe, bypass_water_g:30 };
  const before = structuredClone(source);
  scaleRecipeMasses({ recipe:source, targetDoseG:30 });
  assert.deepEqual(source,before);
});

test("rejects missing, array, or non-plain recipe objects", () => {
  assert.throws(() => scaleRecipeMasses(), TypeError);
  assert.throws(() => scaleRecipeMasses({recipe:null,targetDoseG:20}), TypeError);
  assert.throws(() => scaleRecipeMasses({recipe:[],targetDoseG:20}), TypeError);
  assert.throws(() => scaleRecipeMasses({recipe:new Date(),targetDoseG:20}), TypeError);
});

test("rejects missing brew method and invalid required masses", () => {
  assert.throws(() => scaleRecipeMasses({recipe:{...baseRecipe,brew_method:""},targetDoseG:20}), /brew_method/);
  for (const dose of [0,-1,NaN,Infinity,"15",null]) {
    assert.throws(() => scaleRecipeMasses({recipe:{...baseRecipe,dose_g:dose},targetDoseG:20}), /dose_g/);
  }
  for (const water of [0,-1,NaN,Infinity,"250",null]) {
    assert.throws(() => scaleRecipeMasses({recipe:{...baseRecipe,contact_water_g:water},targetDoseG:20}), /contact_water_g/);
  }
});

test("rejects invalid target dose and optional bypass mass", () => {
  for (const target of [0,-1,NaN,Infinity,"30",null]) {
    assert.throws(() => scaleRecipeMasses({recipe:baseRecipe,targetDoseG:target}), /targetDoseG/);
  }
  for (const bypass of [-1,NaN,Infinity,"60",undefined]) {
    assert.throws(() => scaleRecipeMasses({recipe:{...baseRecipe,bypass_water_g:bypass},targetDoseG:30}), /bypass_water_g/);
  }
});

test("rejects derived overflow and underflow instead of returning invalid masses", () => {
  assert.throws(() => scaleRecipeMasses({
    recipe:{brew_method:"POUR_OVER",dose_g:1e-308,contact_water_g:250},
    targetDoseG:1e308
  }), RangeError);
  assert.throws(() => scaleRecipeMasses({
    recipe:{brew_method:"POUR_OVER",dose_g:1e308,contact_water_g:250},
    targetDoseG:1e-308
  }), RangeError);
});

test("rejects cycles, accessors, symbols and non-finite nested values", () => {
  const circular = { brew_method:"POUR_OVER", dose_g:15, contact_water_g:250 };
  circular.extra = circular;
  assert.throws(() => scaleRecipeMasses({recipe:circular,targetDoseG:30}), /circular/);

  const accessor = { brew_method:"POUR_OVER", dose_g:15, contact_water_g:250 };
  Object.defineProperty(accessor,"secret",{enumerable:true,get(){return 1;}});
  assert.throws(() => scaleRecipeMasses({recipe:accessor,targetDoseG:30}), /accessor/);

  const symbolic = { brew_method:"POUR_OVER", dose_g:15, contact_water_g:250, [Symbol("x")]:1 };
  assert.throws(() => scaleRecipeMasses({recipe:symbolic,targetDoseG:30}), /symbol/);

  const nonFinite = { brew_method:"POUR_OVER", dose_g:15, contact_water_g:250, extra:NaN };
  assert.throws(() => scaleRecipeMasses({recipe:nonFinite,targetDoseG:30}), /non-finite/);
});
