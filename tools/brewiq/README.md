# BrewIQ — Recipe Engine Slice 1

**Status:** deterministic Recipe domain code + DB-neutral repository port. No application or Firebase persistence wiring.

## Modules

- \`recipe-value.js\`: strict plain-JSON snapshot, deep-freeze and canonical JSON utilities.
- \`recipe-scaling.js\`: deterministic proportional scaling of explicitly supported total mass fields.
- \`recipe-engine.mjs\`: candidate generation, explicit confirmation and immutable RecipeVersion append through an injected DB repository port.

## Scaling formula

\`\`\`text
factor = targetDoseG / sourceDoseG
scaledContactWaterG = sourceContactWaterG * factor
scaledBypassWaterG = sourceBypassWaterG * factor  // only if numeric value supplied
\`\`\`

No missing value is defaulted. Absent, null and zero bypass-water states remain distinct. Invalid arithmetic underflow/overflow is rejected.

The function does not transform \`pour_steps\`. Candidates with a structured pour-step plan require a separate explicit review acknowledgement before a RecipeVersion can be saved.

## Recipe persistence boundary

The Recipe Engine requires injected repository methods:
- \`getRecipe({ authUid, recipeId })\`
- \`appendRecipeVersionAtomically(...)\`
- optionally \`createRecipeWithInitialVersionAtomically(...)\`

02 owns the physical DB adapter and authenticated owner mapping. The repository must enforce owner access, atomic sequence allocation, idempotency, immutable RecipeVersion creation, and atomic Recipe + initial RecipeVersion creation. The adapter bridge in this package maps BrewIQ operations to the 03-owned domain repository port; it does not supply Firebase persistence. No physical Firestore path or field is selected by this package.

## Run tests

Requires Node.js 20 or later:

\`\`\`sh
npm test
\`\`\`

Run from this directory (\`tools/brewiq\`). The CI workflow runs both scaling and Recipe Engine tests.

## Non-scope

No Firebase / Firestore adapter, DB schema changes, API/DTO, UI integration, BrewSession or BrewInputSnapshot write, Timer command, TDS/EY prediction, extraction recommendation or sensory prediction is introduced.


## Candidate integrity note

At save time, the engine recomputes the candidate with the same configured scaler used to create it. It verifies the resulting Recipe, transformation, unchanged-field list, limitations, and review state before any repository mutation. A configured scaler is therefore not replaced by the default scaler during save validation.


## Extraction prediction engine v0.1

- `extraction-prediction.mjs`: separates measured TDS/EY from mass-balance observations and calibrated predictions.
- Quantitative EY/TDS prediction requires a `VALIDATED` method-specific model, compatible scope, required features and in-domain values.
- Supported model families: `POUR_OVER`, `AEROPRESS`, `MOKA_POT`. No cross-method coefficients or hard-coded grounds-retention constants are applied.
- When no calibrated model is supplied, the engine returns `UNAVAILABLE / MODEL_NOT_CALIBRATED` rather than inventing an estimate.
- With a measured refractometer TDS and beverage mass, measured EY is calculated as TDS (%) × beverage mass (g) ÷ dry dose (g).
- Without TDS, scale-only input produces brew ratio and a clearly labelled composite mass difference; it does not claim measured TDS/EY.

See [EXTRACTION_PREDICTION_ENGINE_CONTRACT.md](./EXTRACTION_PREDICTION_ENGINE_CONTRACT.md) for model, calibration and measurement requirements.
