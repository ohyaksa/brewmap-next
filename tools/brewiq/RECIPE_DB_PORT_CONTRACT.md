# BrewIQ Recipe Engine / DB Repository Port

- Owner: 03 BrewIQ / Recipe Engine
- Implementation branch: \`feat/brewiq-recipe-scaling-slice1\`
- Status: schema-neutral domain implementation / persistence port
- DB owner: 02 DB / Firebase
- Protected baseline: DB Design v2.4 / BM-SDB Schema v1.1.0 / DEC-07

## 1. Purpose and responsibility split

03 owns deterministic Recipe transformations, candidate validation, user-confirmation gates and immutable-version domain behavior.

02 owns physical database design, authenticated owner resolution, Firebase/Firestore adapters, physical field mapping, transaction implementation, Rules/Indexes and DB migration.

The 03 implementation calls an injected repository port. It does not import Firebase, choose Firestore paths, create collections, define physical field names, or alter the approved Schema.

## 2. Recipe scaling hardening

\`scaleRecipeMasses()\` continues to scale only:
- dose_g
- contact_water_g
- bypass_water_g, only when its source value is numeric

It now rejects:
- arithmetic factor underflow/overflow;
- required derived contact-water underflow/overflow;
- invalid derived bypass-water overflow;
- non-plain JSON values, accessors, symbols, sparse arrays, cycles, non-finite nested numbers and provider-specific objects that have not been normalized.

Nested recipe values are detached from the caller and deeply frozen. No numeric rounding, brew-method enum, operating range, or pour-step schema is invented.

When a non-empty/structured \`pour_steps\` value is present, the scaling candidate is marked \`REVIEW_REQUIRED\`. Those step values are not scaled. A new RecipeVersion cannot be appended until the caller explicitly confirms review of the unchanged step plan.

Absent, null and numeric zero bypass-water states remain distinct.

## 3. Recipe Engine candidate flow

\`recipe-engine.mjs\` exposes:
- \`createScalingCandidate({ recipe, targetDoseG })\`
- \`appendReviewedCandidate({ authUid, recipeId, operationId, candidate, confirmation, provenance })\`
- \`createManualRecipeCandidate({ recipeSnapshot, provenance })\`
- \`createManualRecipeWithInitialVersion({ authUid, operationId, candidate, confirmation })\`

Candidates use deterministic SHA-256 content digests for accidental/tamper detection and exact-confirmation matching. These digests are not an authorization token or digital signature. The persistence adapter still verifies the authenticated owner and the operation request.

Saving requires explicit confirmation of the exact candidate digest. If the candidate contains a structured pour-step plan, confirmation must also acknowledge that the unchanged steps were manually reviewed.

## 4. DB repository port

### Required adapter methods
- `getRecipeVersion({ authUid, recipeId, versionId })`: return one RecipeVersion only when the parent Recipe and version both belong to the resolved owner. The result must include the exact requested `id`, exact `recipeId`, and a positive safe-integer `versionNumber`.
- `listRecipeVersions({ authUid, recipeId, criteria })`: return the parent-bound RecipeVersion history in strictly increasing logical `versionNumber` order. Every row must include a non-empty `id` and exact `recipeId`. Duplicate, descending, missing-identity or cross-parent rows are rejected by the Recipe Engine.

\`getRecipe({ authUid, recipeId })\`
- Owner-scoped lookup.
- Return null for missing or inaccessible parent Recipe.
- The adapter must derive owner identity through the approved 02 Auth / IdentityCrosswalk / USER_ACCOUNT path. Caller-supplied owner IDs are not accepted.

\`appendRecipeVersionAtomically({ authUid, recipeId, operationId, recipeSnapshot, transformation, sourceRecipeDigest, candidateDigest, provenance })\`
- Re-check parent existence and owner scope inside the write transaction.
- Allocate the next RecipeVersion sequence atomically; concurrent appends must not receive the same version number.
- Treat RecipeVersion as immutable; this port has no update/delete method.
- Same owner + Recipe + operationId + same canonical request returns the exact original result.
- The append result must include a non-empty version `id`, exact requested `recipeId`, and positive safe-integer `versionNumber`.
- Same idempotency identity with different request content fails with a conflict and no write.
- Do not persist fields unless mapped to approved DB v2.4 / Schema v1.1.0 representation by 02.

Optional method:

\`createRecipeWithInitialVersionAtomically({ authUid, operationId, recipeSnapshot, provenance, recipeDigest })\`
- Atomically creates a new Recipe and its initial RecipeVersion.
- Must be owner-scoped and idempotent.
- Must return both a parent with non-empty `id` and a first version with non-empty `id`, `recipeId` equal to the returned parent ID, and `versionNumber === 1`.
- Must never leave an orphan Recipe or version if the transaction fails.

### Explicitly not specified by 03

- Recipe / RecipeVersion physical collection paths;
- physical IDs, sequence fields or owner property names;
- exact storage representation for transformation provenance;
- indexes, Security Rules, Cloud Functions or Firebase Admin runtime;
- a physical version-number field if DB v2.4 / Schema v1.1.0 does not already authorize it.

02 must map these port operations to the existing approved database design or submit a separate change proposal to 00_10. The service does not infer the mapping.

## 5. Preservation rules

- Existing RecipeVersion records are never edited in place.
- Dose scaling creates a candidate; it is not an automatic recommendation.
- A saved transformed recipe is a new RecipeVersion, never an overwrite of the source version.
- Manual Recipe creation uses one atomic parent + initial-version repository operation.
- Recipe preview/candidate does not create BrewSession or BrewInputSnapshot.
- BrewSession and committed BrewInputSnapshot remain under the approved Manual Start flow.
- Recipe scaling does not calculate TDS, EY, beverage mass, extraction quality, aroma, flavor or sensory scores.
- Renderer 20 consumes only confirmed Host state; it does not call the Recipe Engine or persist Recipe data.

## 6. Verification

Unit tests:
- \`tools/brewiq/test/recipe-scaling.test.js\`
- \`tools/brewiq/test/recipe-engine.test.mjs\`

The Recipe Engine tests use an in-memory repository adapter and verify append-only version behavior, owner-scoped lookup semantics, exact confirmation, pour-step review, idempotent retry, operation conflict, and concurrent version allocation.

These tests do not constitute Firestore Emulator or production DB verification. The 02-owned physical adapter must run its own integration/Emulator tests after mapping and transaction contracts are approved.


## 7. Candidate save-time verification

Candidate validation must use the same configured scaler that generated the candidate. It re-computes and compares the resulting Recipe, transformation, unchanged-field list, limitations, and review state. A caller cannot make a forged metadata claim acceptable merely by recomputing the candidate digest. The digest is an integrity check, not an authorization token.
