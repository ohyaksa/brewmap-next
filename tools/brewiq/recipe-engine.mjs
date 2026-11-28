/**
 * BrewIQ Recipe Engine — pure candidate generation + persistence-port facade.
 *
 * Physical field mapping and owner isolation are delegated to the injected
 * 02-owned repository adapter. This module never writes Firebase/Firestore.
 */
import { createHash } from "node:crypto";
import { scaleRecipeMasses } from "./recipe-scaling.js";
import { canonicalJson, cloneJsonValue, deepFreeze } from "./recipe-value.js";

const CANDIDATE_KIND = "BREWIQ_RECIPE_SCALING_CANDIDATE";
const CANDIDATE_VERSION = 1;

function fail(code, message = code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function requiredString(value, label) {
  if (typeof value !== "string" || value.trim() === "" || value !== value.trim()) {
    throw fail("BREWIQ_INPUT_INVALID", label + " must be a non-empty, unpadded string");
  }
  return value;
}

function sha256(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function candidatePayload(candidate) {
  return {
    kind: candidate.kind,
    candidateVersion: candidate.candidateVersion,
    sourceRecipeDigest: candidate.sourceRecipeDigest,
    recipe: candidate.recipe,
    transformation: candidate.transformation,
    requiresManualPourStepReview: candidate.requiresManualPourStepReview,
    candidateStatus: candidate.candidateStatus,
    unchangedFields: candidate.unchangedFields,
    limitations: candidate.limitations
  };
}

function validateCandidate(candidate) {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate) ||
      candidate.kind !== CANDIDATE_KIND || candidate.candidateVersion !== CANDIDATE_VERSION) {
    throw fail("BREWIQ_CANDIDATE_INVALID", "Unsupported or malformed Recipe candidate");
  }
  if (typeof candidate.candidateDigest !== "string" ||
      !/^[a-f0-9]{64}$/.test(candidate.candidateDigest) ||
      sha256(canonicalJson(candidatePayload(candidate))) !== candidate.candidateDigest) {
    throw fail("BREWIQ_CANDIDATE_DIGEST_MISMATCH", "Candidate content does not match its digest");
  }
  if (typeof candidate.sourceRecipeDigest !== "string" ||
      !/^[a-f0-9]{64}$/.test(candidate.sourceRecipeDigest)) {
    throw fail("BREWIQ_CANDIDATE_INVALID", "Source Recipe digest is invalid");
  }
  if (candidate.transformation?.kind !== "PROPORTIONAL_MASS_SCALING" ||
      candidate.recipe?.dose_g !== candidate.transformation.targetDoseG) {
    throw fail("BREWIQ_CANDIDATE_INVALID", "Scaling transformation does not match the candidate Recipe");
  }
  if (typeof candidate.requiresManualPourStepReview !== "boolean" ||
      !["READY_FOR_REVIEW", "REVIEW_REQUIRED"].includes(candidate.candidateStatus)) {
    throw fail("BREWIQ_CANDIDATE_INVALID", "Candidate review state is invalid");
  }
  return deepFreeze(cloneJsonValue(candidate, "recipe candidate"));
}

function assertRepository(repository) {
  if (!repository ||
      typeof repository.getRecipe !== "function" ||
      typeof repository.appendRecipeVersionAtomically !== "function") {
    throw new TypeError("Recipe repository must expose getRecipe() and appendRecipeVersionAtomically()");
  }
}

function assertRecipeRepositoryResult(record, recipeId) {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    throw fail("BREWIQ_REPOSITORY_CONTRACT_INVALID", "Repository returned no RecipeVersion record");
  }
  if (record.recipeId !== undefined && record.recipeId !== recipeId) {
    throw fail("BREWIQ_REPOSITORY_CONTRACT_INVALID", "Repository returned a version for another Recipe");
  }
  return deepFreeze(cloneJsonValue(record, "repository RecipeVersion result"));
}

/**
 * repository contract:
 * - getRecipe({ authUid, recipeId }): owner-scoped lookup; foreign/missing => null.
 * - appendRecipeVersionAtomically(...): atomically re-check parent ownership,
 *   allocate a monotonic next version, create an immutable RecipeVersion, and
 *   return the original result for an identical operationId replay.
 * - optional createRecipeWithInitialVersionAtomically(...): atomic new Recipe
 *   + first RecipeVersion creation.
 *
 * The repository adapter is responsible for mapping these canonical inputs to
 * approved DB v2.4 / BM-SDB fields and must enforce owner scope transactionally.
 */
export function createRecipeEngine({ repository, scaler = scaleRecipeMasses } = {}) {
  assertRepository(repository);
  if (typeof scaler !== "function") throw new TypeError("A Recipe scaling function is required");

  function createScalingCandidate({ recipe, targetDoseG } = {}) {
    const source = cloneJsonValue(recipe, "source Recipe");
    const sourceRecipeDigest = sha256(canonicalJson(source));
    const scaled = scaler({ recipe: source, targetDoseG });
    const payload = {
      kind: CANDIDATE_KIND,
      candidateVersion: CANDIDATE_VERSION,
      sourceRecipeDigest,
      recipe: scaled.recipe,
      transformation: scaled.transformation,
      requiresManualPourStepReview: scaled.requiresManualPourStepReview === true,
      candidateStatus: scaled.candidateStatus,
      unchangedFields: scaled.unchangedFields,
      limitations: scaled.limitations
    };
    return deepFreeze({
      ...payload,
      candidateDigest: sha256(canonicalJson(payload))
    });
  }

  async function appendReviewedCandidate({
    authUid,
    recipeId,
    operationId,
    candidate,
    confirmation,
    provenance = null
  } = {}) {
    requiredString(authUid, "authUid");
    requiredString(recipeId, "recipeId");
    requiredString(operationId, "operationId");
    const safeCandidate = validateCandidate(candidate);

    if (!confirmation || confirmation.userConfirmed !== true ||
        confirmation.candidateDigest !== safeCandidate.candidateDigest) {
      throw fail("BREWIQ_USER_CONFIRMATION_REQUIRED", "The exact candidate must be explicitly confirmed");
    }
    if (safeCandidate.requiresManualPourStepReview && confirmation.pourStepsReviewed !== true) {
      throw fail("BREWIQ_POUR_STEPS_REVIEW_REQUIRED", "Unchanged pour_steps must be explicitly reviewed before saving");
    }

    const safeProvenance = provenance === null
      ? null
      : deepFreeze(cloneJsonValue(provenance, "Recipe provenance"));

    const parent = await repository.getRecipe({ authUid, recipeId });
    if (!parent) throw fail("BREWIQ_RECIPE_NOT_FOUND", "Recipe is missing or not accessible to this owner");
    if (parent.id !== undefined && parent.id !== recipeId) {
      throw fail("BREWIQ_REPOSITORY_CONTRACT_INVALID", "Repository returned a different parent Recipe");
    }

    const saved = await repository.appendRecipeVersionAtomically({
      authUid,
      recipeId,
      operationId,
      recipeSnapshot: safeCandidate.recipe,
      transformation: safeCandidate.transformation,
      sourceRecipeDigest: safeCandidate.sourceRecipeDigest,
      candidateDigest: safeCandidate.candidateDigest,
      provenance: safeProvenance
    });

    return deepFreeze({
      status: "APPENDED",
      record: assertRecipeRepositoryResult(saved, recipeId),
      candidateDigest: safeCandidate.candidateDigest
    });
  }

  async function createManualRecipeWithInitialVersion({
    authUid,
    operationId,
    recipeSnapshot,
    provenance = null
  } = {}) {
    requiredString(authUid, "authUid");
    requiredString(operationId, "operationId");
    if (typeof repository.createRecipeWithInitialVersionAtomically !== "function") {
      throw fail("BREWIQ_REPOSITORY_CAPABILITY_MISSING", "Atomic Recipe + initial RecipeVersion creation is not configured");
    }
    const safeSnapshot = deepFreeze(cloneJsonValue(recipeSnapshot, "manual Recipe snapshot"));
    const safeProvenance = provenance === null
      ? null
      : deepFreeze(cloneJsonValue(provenance, "Recipe provenance"));
    const saved = await repository.createRecipeWithInitialVersionAtomically({
      authUid,
      operationId,
      recipeSnapshot: safeSnapshot,
      provenance: safeProvenance
    });
    return deepFreeze({
      status: "CREATED",
      record: deepFreeze(cloneJsonValue(saved, "repository Recipe creation result"))
    });
  }

  return Object.freeze({
    createScalingCandidate,
    appendReviewedCandidate,
    createManualRecipeWithInitialVersion
  });
}
