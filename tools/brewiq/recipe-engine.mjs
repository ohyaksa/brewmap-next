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

function cloneOptionalRecord(value, label) {
  if (value === null || value === undefined) return null;
  const safe = cloneJsonValue(value, label);
  if (!safe || typeof safe !== "object" || Array.isArray(safe)) {
    throw fail("BREWIQ_INPUT_INVALID", label + " must be a plain JSON object or null");
  }
  return safe;
}

function sha256(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function candidatePayload(candidate) {
  return {
    kind: candidate.kind,
    candidateVersion: candidate.candidateVersion,
    sourceRecipeDigest: candidate.sourceRecipeDigest,
    sourceRecipeSnapshot: candidate.sourceRecipeSnapshot,
    recipe: candidate.recipe,
    transformation: candidate.transformation,
    requiresManualPourStepReview: candidate.requiresManualPourStepReview,
    candidateStatus: candidate.candidateStatus,
    unchangedFields: candidate.unchangedFields,
    limitations: candidate.limitations
  };
}

function validateCandidate(candidate, scaler = scaleRecipeMasses) {
  const safe = cloneJsonValue(candidate, "recipe candidate");
  const expectedKeys = [
    "candidateDigest", "candidateStatus", "candidateVersion", "kind",
    "limitations", "recipe", "requiresManualPourStepReview",
    "sourceRecipeDigest", "sourceRecipeSnapshot", "transformation", "unchangedFields"
  ];
  if (!safe || typeof safe !== "object" || Array.isArray(safe) ||
      Object.keys(safe).sort().join("|") !== expectedKeys.sort().join("|") ||
      safe.kind !== CANDIDATE_KIND || safe.candidateVersion !== CANDIDATE_VERSION) {
    throw fail("BREWIQ_CANDIDATE_INVALID", "Unsupported or malformed Recipe candidate");
  }
  if (typeof safe.candidateDigest !== "string" ||
      !/^[a-f0-9]{64}$/.test(safe.candidateDigest) ||
      sha256(canonicalJson(candidatePayload(safe))) !== safe.candidateDigest) {
    throw fail("BREWIQ_CANDIDATE_DIGEST_MISMATCH", "Candidate content does not match its digest");
  }
  if (typeof safe.sourceRecipeDigest !== "string" ||
      !/^[a-f0-9]{64}$/.test(safe.sourceRecipeDigest) ||
      sha256(canonicalJson(safe.sourceRecipeSnapshot)) !== safe.sourceRecipeDigest) {
    throw fail("BREWIQ_CANDIDATE_INVALID", "Source Recipe snapshot does not match its digest");
  }
  if (safe.transformation?.kind !== "PROPORTIONAL_MASS_SCALING" ||
      safe.recipe?.dose_g !== safe.transformation.targetDoseG) {
    throw fail("BREWIQ_CANDIDATE_INVALID", "Scaling transformation does not match the candidate Recipe");
  }
  const recomputed = scaler({
    recipe: safe.sourceRecipeSnapshot,
    targetDoseG: safe.transformation.targetDoseG
  });
  if (canonicalJson(recomputed.recipe) !== canonicalJson(safe.recipe) ||
      canonicalJson(recomputed.transformation) !== canonicalJson(safe.transformation) ||
      canonicalJson(recomputed.unchangedFields) !== canonicalJson(safe.unchangedFields) ||
      canonicalJson(recomputed.limitations) !== canonicalJson(safe.limitations) ||
      recomputed.requiresManualPourStepReview !== safe.requiresManualPourStepReview ||
      recomputed.candidateStatus !== safe.candidateStatus) {
    throw fail("BREWIQ_CANDIDATE_INVALID", "Candidate is not the deterministic output of the Recipe scaler");
  }
  if (typeof safe.requiresManualPourStepReview !== "boolean" ||
      !["READY_FOR_REVIEW", "REVIEW_REQUIRED"].includes(safe.candidateStatus)) {
    throw fail("BREWIQ_CANDIDATE_INVALID", "Candidate review state is invalid");
  }
  return deepFreeze(safe);
}

function manualCandidatePayload(candidate) {
  return {
    kind: candidate.kind,
    candidateVersion: candidate.candidateVersion,
    recipeRecord: candidate.recipeRecord,
    recipeSnapshot: candidate.recipeSnapshot,
    provenance: candidate.provenance
  };
}

function validateManualCandidate(candidate) {
  const safe = cloneJsonValue(candidate, "manual Recipe candidate");
  const expectedKeys = ["candidateVersion", "kind", "provenance", "recipeDigest", "recipeRecord", "recipeSnapshot"];
  if (!safe || typeof safe !== "object" || Array.isArray(safe) ||
      Object.keys(safe).sort().join("|") !== expectedKeys.sort().join("|") ||
      safe.kind !== "BREWIQ_MANUAL_RECIPE_CANDIDATE" || safe.candidateVersion !== 1) {
    throw fail("BREWIQ_CANDIDATE_INVALID", "Unsupported manual Recipe candidate");
  }
  const digest = sha256(canonicalJson(manualCandidatePayload(safe)));
  if (safe.recipeDigest !== digest) {
    throw fail("BREWIQ_CANDIDATE_DIGEST_MISMATCH", "Manual Recipe candidate content does not match its digest");
  }
  return deepFreeze(safe);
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
  if (typeof record.id !== "string" || record.id.trim() === "" ||
      record.recipeId !== recipeId ||
      !Number.isSafeInteger(record.versionNumber) || record.versionNumber < 1) {
    throw fail(
      "BREWIQ_VERSION_HISTORY_INVALID",
      "Repository RecipeVersion result must include its ID, exact Recipe ID, and positive integer versionNumber"
    );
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
      sourceRecipeSnapshot: source,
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

  async function getRecipeVersion({ authUid, recipeId, versionId } = {}) {
    requiredString(authUid, "authUid");
    requiredString(recipeId, "recipeId");
    requiredString(versionId, "versionId");
    const parent = await repository.getRecipe({ authUid, recipeId });
    if (!parent) return null;
    if (typeof repository.getRecipeVersion !== "function") {
      throw fail("BREWIQ_VERSION_READ_UNAVAILABLE", "RecipeVersion read capability is not configured");
    }
    const version = await repository.getRecipeVersion({ authUid, recipeId, versionId });
    if (version === null) return null;
    if (!version || typeof version !== "object" || Array.isArray(version) ||
        version.recipeId !== recipeId ||
        version.id !== versionId ||
        !Number.isSafeInteger(version.versionNumber) || version.versionNumber < 1) {
      throw fail("BREWIQ_VERSION_HISTORY_INVALID", "RecipeVersion read result is malformed or belongs to another Recipe");
    }
    return deepFreeze(cloneJsonValue(version, "RecipeVersion read result"));
  }

  async function listRecipeVersions({ authUid, recipeId, criteria = {} } = {}) {
    requiredString(authUid, "authUid");
    requiredString(recipeId, "recipeId");
    const parent = await repository.getRecipe({ authUid, recipeId });
    if (!parent) return Object.freeze([]);
    if (typeof repository.listRecipeVersions !== "function") {
      throw fail("BREWIQ_VERSION_READ_UNAVAILABLE", "RecipeVersion list capability is not configured");
    }
    const safeCriteria = deepFreeze(cloneJsonValue(criteria, "RecipeVersion criteria"));
    if (!safeCriteria || typeof safeCriteria !== "object" || Array.isArray(safeCriteria)) {
      throw fail("BREWIQ_INPUT_INVALID", "RecipeVersion criteria must be a JSON object");
    }
    const rows = await repository.listRecipeVersions({ authUid, recipeId, criteria:safeCriteria });
    if (!Array.isArray(rows)) throw fail("BREWIQ_REPOSITORY_CONTRACT_INVALID", "RecipeVersion list must return an array");
    let previousVersion = 0;
    const result = rows.map((row) => {
      if (!row || typeof row !== "object" || Array.isArray(row) ||
          typeof row.id !== "string" || row.id.trim() === "" ||
          row.recipeId !== recipeId ||
          !Number.isSafeInteger(row.versionNumber) || row.versionNumber <= previousVersion) {
        throw fail("BREWIQ_VERSION_HISTORY_INVALID", "RecipeVersion history must be parent-bound and strictly increasing");
      }
      previousVersion = row.versionNumber;
      return deepFreeze(cloneJsonValue(row, "RecipeVersion history row"));
    });
    return Object.freeze(result);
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
    const safeCandidate = validateCandidate(candidate, scaler);

    if (!confirmation || confirmation.userConfirmed !== true ||
        confirmation.candidateDigest !== safeCandidate.candidateDigest) {
      throw fail("BREWIQ_USER_CONFIRMATION_REQUIRED", "The exact candidate must be explicitly confirmed");
    }
    if (safeCandidate.requiresManualPourStepReview && confirmation.pourStepsReviewed !== true) {
      throw fail("BREWIQ_POUR_STEPS_REVIEW_REQUIRED", "Unchanged pour_steps must be explicitly reviewed before saving");
    }

    const safeProvenance = cloneOptionalRecord(provenance, "Recipe provenance");
    if (safeProvenance) deepFreeze(safeProvenance);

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

  function createManualRecipeCandidate({ recipeRecord = {}, recipeSnapshot, provenance = null } = {}) {
    const safeRecipeRecord = cloneJsonValue(recipeRecord, "manual Recipe parent record");
    const safeSnapshot = cloneJsonValue(recipeSnapshot, "manual Recipe snapshot");
    if (!safeRecipeRecord || typeof safeRecipeRecord !== "object" || Array.isArray(safeRecipeRecord) ||
        !safeSnapshot || typeof safeSnapshot !== "object" || Array.isArray(safeSnapshot)) {
      throw fail("BREWIQ_INPUT_INVALID", "Manual Recipe parent record and snapshot must be JSON objects");
    }
    const safeProvenance = cloneOptionalRecord(provenance, "Recipe provenance");
    const payload = {
      kind: "BREWIQ_MANUAL_RECIPE_CANDIDATE",
      candidateVersion: 1,
      recipeRecord: safeRecipeRecord,
      recipeSnapshot: safeSnapshot,
      provenance: safeProvenance
    };
    return deepFreeze({
      ...payload,
      recipeDigest: sha256(canonicalJson(payload))
    });
  }

  async function createManualRecipeWithInitialVersion({
    authUid,
    operationId,
    candidate,
    confirmation
  } = {}) {
    requiredString(authUid, "authUid");
    requiredString(operationId, "operationId");
    if (typeof repository.createRecipeWithInitialVersionAtomically !== "function") {
      throw fail("BREWIQ_REPOSITORY_CAPABILITY_MISSING", "Atomic Recipe + initial RecipeVersion creation is not configured");
    }
    const safeCandidate = validateManualCandidate(candidate);
    if (!confirmation || confirmation.userConfirmed !== true ||
        confirmation.recipeDigest !== safeCandidate.recipeDigest) {
      throw fail("BREWIQ_USER_CONFIRMATION_REQUIRED", "The exact manual Recipe candidate must be explicitly confirmed");
    }
    const saved = await repository.createRecipeWithInitialVersionAtomically({
      authUid,
      operationId,
      parentRecord: safeCandidate.recipeRecord,
      recipeSnapshot: safeCandidate.recipeSnapshot,
      provenance: safeCandidate.provenance,
      recipeDigest: safeCandidate.recipeDigest
    });
    if (!saved || typeof saved !== "object" || Array.isArray(saved) ||
        !saved.recipe || typeof saved.recipe !== "object" ||
        !saved.version || typeof saved.version !== "object") {
      throw fail("BREWIQ_REPOSITORY_CONTRACT_INVALID", "Atomic Recipe create must return both parent and initial version");
    }
    const safeSaved = cloneJsonValue(saved, "repository Recipe creation result");
    requiredString(safeSaved.recipe.id, "created Recipe id");
    requiredString(safeSaved.version.id, "created initial RecipeVersion id");
    if (safeSaved.version.recipeId !== safeSaved.recipe.id ||
        safeSaved.version.versionNumber !== 1) {
      throw fail(
        "BREWIQ_VERSION_HISTORY_INVALID",
        "Initial RecipeVersion must reference the returned Recipe and have versionNumber 1"
      );
    }
    return deepFreeze({
      status: "CREATED",
      record: safeSaved
    });
  }

  return Object.freeze({
    createScalingCandidate,
    getRecipeVersion,
    listRecipeVersions,
    appendReviewedCandidate,
    createManualRecipeCandidate,
    createManualRecipeWithInitialVersion
  });
}
