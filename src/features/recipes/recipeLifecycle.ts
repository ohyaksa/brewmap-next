import type { RecipeInput } from "./recipeValidation";

export type RecipeVersion = Readonly<RecipeInput> & {
  readonly id: string;
  readonly versionNo: number;
  readonly publishedAt: string;
};

export type Recipe = {
  readonly id: string;
  readonly name: string;
  readonly versions: readonly RecipeVersion[];
};

export function createRecipe(
  input: RecipeInput,
  recipeId: string,
  versionId: string,
  publishedAt: string,
): Recipe {
  const firstVersion: RecipeVersion = {
    ...input,
    name: input.name.trim(),
    id: versionId,
    versionNo: 1,
    publishedAt,
  };
  return { id: recipeId, name: input.name.trim(), versions: [firstVersion] };
}

export function appendRecipeVersion(
  recipe: Recipe,
  input: RecipeInput,
  versionId: string,
  publishedAt: string,
): Recipe {
  const nextVersion: RecipeVersion = {
    ...input,
    // Recipe identity is stable; a version cannot rename its parent Recipe.
    name: recipe.name,
    id: versionId,
    versionNo: recipe.versions.length + 1,
    publishedAt,
  };
  return { ...recipe, versions: [...recipe.versions, nextVersion] };
}
