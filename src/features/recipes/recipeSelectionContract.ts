export type RecipeVersionSelection = {
  recipe_id: string;
  recipe_version_id: string;
  version: string;
  is_immutable: boolean;
  readiness_status?: "ready" | "ready_with_defaults" | "needs_input" | "reference_only";
  parameters: Record<string, unknown>;
  pour_events: readonly Record<string, unknown>[];
};

export type BrewSessionRecipeReference = {
  recipe_version_id: string;
  device_id: string;
  plan_snapshot: {
    recipe_version_ref: string;
    parameters: Record<string, unknown>;
    pour_events: readonly Record<string, unknown>[];
  };
};

function cloneJsonValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => cloneJsonValue(item)) as T;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => [key, cloneJsonValue(item)] as const);
    return Object.fromEntries(entries) as T;
  }
  return value;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.values(value as Record<string, unknown>).forEach((item) => deepFreeze(item));
    Object.freeze(value);
  }
  return value;
}

function requiredId(value: string, label: string): string {
  if (typeof value !== "string" || !value.trim() || value !== value.trim()) {
    throw new Error("RECIPE_SELECTION_INVALID:" + label);
  }
  return value;
}

/**
 * Converts a selected immutable RecipeVersion into the existing BrewSession
 * plan_snapshot contract. It does not write a BrewSession or mutate RecipeVersion.
 */
export function buildBrewSessionRecipeReference(input: {
  recipeVersion: RecipeVersionSelection;
  deviceId: string;
}): BrewSessionRecipeReference {
  const recipe = input.recipeVersion;
  const recipeId = requiredId(recipe.recipe_id, "recipe_id");
  const recipeVersionId = requiredId(recipe.recipe_version_id, "recipe_version_id");
  requiredId(recipe.version, "version");
  const deviceId = requiredId(input.deviceId, "device_id");

  if (!recipe.is_immutable) throw new Error("RECIPE_VERSION_NOT_IMMUTABLE");
  // RC1 import candidates must never be passed to the executable snapshot builder.
  // Undefined retains the approved legacy selection contract; new RC1 records carry readiness_status.
  if (recipe.readiness_status !== undefined && recipe.readiness_status !== "ready" && recipe.readiness_status !== "ready_with_defaults") {
    throw new Error("RECIPE_VERSION_NOT_EXECUTION_READY");
  }
  if (!recipe.parameters || typeof recipe.parameters !== "object" || Array.isArray(recipe.parameters)) {
    throw new Error("RECIPE_VERSION_PARAMETERS_REQUIRED");
  }
  if (!Array.isArray(recipe.pour_events)) throw new Error("RECIPE_VERSION_POUR_EVENTS_REQUIRED");

  // Keep the parent recipe identity in the validated selection flow. It is not
  // added to BrewSession because the official BrewSession contract references
  // the immutable RecipeVersion directly.
  void recipeId;

  return deepFreeze({
    recipe_version_id: recipeVersionId,
    device_id: deviceId,
    plan_snapshot: {
      recipe_version_ref: recipeVersionId,
      parameters: cloneJsonValue(recipe.parameters),
      pour_events: cloneJsonValue(recipe.pour_events)
    }
  });
}

export function assertBrewSessionRecipeReferenceConsistency(
  session: Pick<BrewSessionRecipeReference, "recipe_version_id" | "plan_snapshot">
): void {
  const topLevel = requiredId(session.recipe_version_id, "brew_session.recipe_version_id");
  const snapshotRef = requiredId(
    session.plan_snapshot?.recipe_version_ref,
    "brew_session.plan_snapshot.recipe_version_ref"
  );
  if (topLevel !== snapshotRef) throw new Error("BREW_SESSION_RECIPE_VERSION_REFERENCE_MISMATCH");
  if (!session.plan_snapshot.parameters || typeof session.plan_snapshot.parameters !== "object") {
    throw new Error("BREW_SESSION_PLAN_PARAMETERS_REQUIRED");
  }
  if (!Array.isArray(session.plan_snapshot.pour_events)) {
    throw new Error("BREW_SESSION_PLAN_POUR_EVENTS_REQUIRED");
  }
}

export type BrewIqResultInputReference = {
  calculation_input_snapshot_id: string;
  input_hash: string;
};

export function assertBrewIqResultsShareInput(
  recommendation: BrewIqResultInputReference,
  prediction: BrewIqResultInputReference
): void {
  const recommendationSnapshotId = requiredId(
    recommendation.calculation_input_snapshot_id,
    "recommendation.calculation_input_snapshot_id"
  );
  const predictionSnapshotId = requiredId(
    prediction.calculation_input_snapshot_id,
    "prediction.calculation_input_snapshot_id"
  );
  const recommendationHash = requiredId(recommendation.input_hash, "recommendation.input_hash");
  const predictionHash = requiredId(prediction.input_hash, "prediction.input_hash");

  if (recommendationSnapshotId !== predictionSnapshotId || recommendationHash !== predictionHash) {
    throw new Error("BREWIQ_RESULT_INPUT_REFERENCE_MISMATCH");
  }
}
