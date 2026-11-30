import { describe, expect, it } from "vitest";
import { appendRecipeVersion, createRecipe, type Recipe } from "./recipeLifecycle";
import type { RecipeInput } from "./recipeValidation";

const firstInput: RecipeInput = { name: "  V60 daily  ", brewMethod: "Pour-over", doseG: "15", contactWaterG: "225", bypassWaterG: "", waterTempC: "92", brewTimeSeconds: "150", grinderSetting: "18", grinderScale: "Clicks", equipmentNote: "Paper filter" };
const secondInput: RecipeInput = { ...firstInput, name: "Attempted rename", doseG: "18", contactWaterG: "270" };

function initialRecipe(): Recipe {
  return createRecipe(firstInput, "recipe-1", "version-1", "2026-11-30T00:00:00.000Z");
}

// Compile-time contract: published Recipe and RecipeVersion data cannot be mutated.
const readonlyTypeContract = (recipe: Recipe): void => {
  const version = recipe.versions[0];
  if (!version) return;

  // @ts-expect-error Published version fields are readonly.
  version.doseG = "99";
  // @ts-expect-error The published version collection is readonly.
  recipe.versions.push(version);
  // @ts-expect-error Recipe identity fields are readonly.
  recipe.name = "Renamed";
};
void readonlyTypeContract;

describe("Recipe lifecycle", () => {
  it("creates a Recipe with a trimmed name and immutable first version identity", () => {
    const recipe = initialRecipe();
    expect(recipe.name).toBe("V60 daily");
    expect(recipe.versions).toHaveLength(1);
    expect(recipe.versions[0]).toMatchObject({ id: "version-1", versionNo: 1, name: "V60 daily" });
  });

  it("appends v2 without changing the original Recipe or v1", () => {
    const original = initialRecipe();
    const originalVersion = original.versions[0];
    const next = appendRecipeVersion(original, secondInput, "version-2", "2026-11-30T01:00:00.000Z");

    expect(next).not.toBe(original);
    expect(next.versions).not.toBe(original.versions);
    expect(next.versions).toHaveLength(2);
    expect(next.versions[1]).toMatchObject({ id: "version-2", versionNo: 2, name: "V60 daily", doseG: "18" });
    expect(next.versions[0]).toBe(originalVersion);
    expect(original.versions).toHaveLength(1);
    expect(original.versions[0]).toEqual({ ...firstInput, name: "V60 daily", id: "version-1", versionNo: 1, publishedAt: "2026-11-30T00:00:00.000Z" });
  });

  it("keeps parent Recipe name stable even if a version input contains another name", () => {
    const next = appendRecipeVersion(initialRecipe(), secondInput, "version-2", "2026-11-30T01:00:00.000Z");
    expect(next.name).toBe("V60 daily");
    expect(next.versions[1].name).toBe("V60 daily");
  });

  it("does not mutate the source when multiple versions are appended", () => {
    const original = initialRecipe();
    const second = appendRecipeVersion(original, secondInput, "version-2", "2026-11-30T01:00:00.000Z");
    const third = appendRecipeVersion(second, { ...secondInput, doseG: "20" }, "version-3", "2026-11-30T02:00:00.000Z");
    expect(original.versions).toHaveLength(1);
    expect(second.versions).toHaveLength(2);
    expect(third.versions.map((version) => version.versionNo)).toEqual([1, 2, 3]);
    expect(third.versions[0]).toBe(original.versions[0]);
    expect(third.versions[1]).toBe(second.versions[1]);
  });
});
