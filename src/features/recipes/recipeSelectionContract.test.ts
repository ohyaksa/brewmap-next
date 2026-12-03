import { describe, expect, it } from "vitest";
import {
  assertBrewIqResultsShareInput,
  assertBrewSessionRecipeReferenceConsistency,
  buildBrewSessionRecipeReference
} from "./recipeSelectionContract";

const recipeVersion = {
  recipe_id: "recipe_hario_ethiopia",
  recipe_version_id: "recipe_version_hario_ethiopia_v1",
  version: "1.0.0",
  is_immutable: true,
  parameters: { dose: { source: { value: 15 }, effective: { value: 15 } } },
  pour_events: [{ event_id: "pour-1", sequence: 1 }]
};

describe("Recipe selection reference contract", () => {
  it("copies the immutable RecipeVersion reference into both BrewSession reference paths", () => {
    const result = buildBrewSessionRecipeReference({
      recipeVersion,
      deviceId: "hario_v60"
    });
    expect(result.recipe_version_id).toBe(recipeVersion.recipe_version_id);
    expect(result.plan_snapshot.recipe_version_ref).toBe(recipeVersion.recipe_version_id);
    expect(result.device_id).toBe("hario_v60");
    expect(result.plan_snapshot.parameters).toEqual(recipeVersion.parameters);
    expect(result.plan_snapshot.pour_events).toEqual(recipeVersion.pour_events);
    expect(result.plan_snapshot.parameters).not.toBe(recipeVersion.parameters);
    expect(result.plan_snapshot.pour_events).not.toBe(recipeVersion.pour_events);
    expect(Object.isFrozen(result.plan_snapshot)).toBe(true);
    expect(Object.isFrozen(result.plan_snapshot.parameters)).toBe(true);
    expect(() => assertBrewSessionRecipeReferenceConsistency(result)).not.toThrow();
  });

  it("blocks a mutable RecipeVersion from being used as an execution plan", () => {
    expect(() => buildBrewSessionRecipeReference({
      recipeVersion: { ...recipeVersion, is_immutable: false },
      deviceId: "hario_v60"
    })).toThrow("RECIPE_VERSION_NOT_IMMUTABLE");
  });

  it("blocks mismatched top-level and plan_snapshot recipe version references", () => {
    expect(() => assertBrewSessionRecipeReferenceConsistency({
      recipe_version_id: "recipe_version_A",
      plan_snapshot: {
        recipe_version_ref: "recipe_version_B",
        parameters: {},
        pour_events: []
      }
    })).toThrow("BREW_SESSION_RECIPE_VERSION_REFERENCE_MISMATCH");
  });

  it("requires BrewIQ recommendation and prediction to share the same input revision and hash", () => {
    expect(() => assertBrewIqResultsShareInput(
      { calculation_input_snapshot_id: "calc-input-1", input_hash: "sha256:abc" },
      { calculation_input_snapshot_id: "calc-input-1", input_hash: "sha256:abc" }
    )).not.toThrow();

    expect(() => assertBrewIqResultsShareInput(
      { calculation_input_snapshot_id: "calc-input-1", input_hash: "sha256:abc" },
      { calculation_input_snapshot_id: "calc-input-2", input_hash: "sha256:abc" }
    )).toThrow("BREWIQ_RESULT_INPUT_REFERENCE_MISMATCH");
  });
});

describe("RC1 migration execution guard", () => {
  it.each(["reference_only", "needs_input"] as const)("blocks %s legacy candidates", (readiness_status) => {
    expect(() => buildBrewSessionRecipeReference({
      recipeVersion: {...recipeVersion, readiness_status},
      deviceId: "hario_v60"
    })).toThrow("RECIPE_VERSION_NOT_EXECUTION_READY");
  });
  it.each(["ready", "ready_with_defaults"] as const)("retains approved %s snapshot path", (readiness_status) => {
    const r = buildBrewSessionRecipeReference({
      recipeVersion: {...recipeVersion, readiness_status},
      deviceId: "hario_v60"
    });
    expect(r.plan_snapshot.recipe_version_ref).toBe(recipeVersion.recipe_version_id);
  });
});
