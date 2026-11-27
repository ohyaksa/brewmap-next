# BM-03-GITHUB-EXEC-20261127-001 v0.1
## BrewIQ Slice 1 — independent implementation report

- Directive: `BM-00-EXEC-20261127-GITHUB-MAX`
- Responsible room: 03_3 (successor to 03_2)
- Repository: `ohyaksa/brewmap-next`
- Working branch: `feat/d05-admin-provisioning-slice1`
- Protected baseline for this task: `21c5d40ffafccf9727cb132d4a71c02562beed5a`
- Scope: isolated BrewIQ/Manual Recipe work only; no other room's files were edited.

## 1. Initial repository inspection

At the start of this work, the working branch HEAD exactly matched the designated baseline commit. The repository tree contained 19 files and no application-level BrewIQ, Recipe, RecipeVersion, BrewInputSnapshot, or PredictionSnapshot implementation. The Hosting entry point was still the Firebase setup placeholder.

The existing authentication/provisioning package was therefore left untouched. No attempt was made to infer an application architecture or to retrofit the provisioning code.

## 2. Implemented

Added an isolated Node.js package under `tools/brewiq/`:

- `recipe-scaling.js`: deterministic proportional scaling for explicitly supplied mass fields.
- `test/recipe-scaling.test.js`: nine Node built-in tests for arithmetic, optional bypass handling, immutability, pass-through fields, and invalid inputs.
- `package.json`: standalone ESM package metadata and `npm test` command.
- `README.md`: contract boundary, formula, limitations, and test instructions.

### Transformation

```text
scaleFactor = targetDoseG / sourceDoseG
scaledContactWaterG = sourceContactWaterG * scaleFactor
scaledBypassWaterG = sourceBypassWaterG * scaleFactor  // only if explicitly supplied
```

No missing value is defaulted. An explicit null bypass value remains null. The input object is not mutated.

The module leaves brew method, water temperature, brew time, grinder setting, equipment context, and pour_steps unchanged. It does not assume an approved brew_method enum or pour_steps schema.

## 3. Explicitly not implemented

The module is not an extraction recommendation and does not assert sensory equivalence. The following remain outside this isolated implementation:

- TDS, EY, beverage-mass, flavor, aroma, or sensory prediction.
- Bean-specific extraction recommendations or automatic setting changes.
- Recipe/RecipeVersion persistence or version numbering.
- BrewSession, BrewInputSnapshot, CalculationRun, PredictionSnapshot, or RecommendationSnapshot creation.
- Manual Start, Timer Core, Firebase adapters, API/DTO, or application/UI integration.

These boundaries preserve the Slice 1 manual-first scope and avoid turning draft Formula/Parameter/Evidence proposals into approved operating predictions.

## 4. Test and repository verification

- Runtime used for isolated test execution: Node.js v22.16.0.
- Command: `npm test` within an isolated copy of the `tools/brewiq` package.
- Result: **9 tests passed, 0 failed**.
- This was not a GitHub Actions run and not a test run on the user's PC.
- The GitHub commit-status endpoint reported no status checks for the inspected head at verification time.
- A GitHub compare from the protected baseline showed exactly four added files under `tools/brewiq/`, four commits ahead, zero behind at that verification point.
- The existing authentication test and auth service blob SHAs remained unchanged from the pre-work inspection.
- PR #1 remained Draft, Open, and Unmerged at verification time.

## 5. Status

**Partial completion.**

The isolated deterministic mass-scaling utility and its test source are committed. The repository currently has no application integration surface for this module, so it is not yet an end-to-end BrewMap feature.

## 6. Items for the post-independent-work cross-review

These are review topics only; no other room was contacted during this independent work:

1. 02: confirm logical compatibility of the RecipeVersion field names and the source/target value boundary; do not infer physical schema from this utility.
2. 04: present scaled output as a user-reviewable manual input, never as an automatically selected or optimal recipe.
3. 05: choose the application integration point only after its current app structure is available; preserve the isolated package boundary until then.
4. 06: decide how to add regression coverage without modifying existing BMN-TC IDs or Test Matrix without approval.

## 7. Remaining work toward 2026-11-30

- Integrate the pure function into the actual Recipe/manual-input flow after the application integration surface and contract are available.
- Add immutable RecipeVersion save behavior only against the confirmed persistence contract.
- Connect Manual Start to BrewInputSnapshot only through the approved Start/Committed lifecycle.
- Keep quantitative prediction disabled until Formula, Parameter, Evidence, and validation gates are satisfied.
- Record actual GitHub runner/browser/manual-device execution separately from isolated unit-test execution.

No Firebase operational data, Auth accounts, Security Rules, production deployment, deployed Hosting, legacy BrewMap v1.655 data, or PR merge was changed.
