# BM-03-RECIPE-SCALING-CONTRACT-20261128-001
## BrewIQ Slice 1 — Recipe Scaling I/O, validation, and integration boundary

- Version: v0.1 DRAFT — cross-room review copy
- Owner: 03_3 (BrewIQ)
- Code PR: [PR #4](https://github.com/ohyaksa/brewmap-next/pull/4)
- Code branch: `feat/brewiq-recipe-scaling-slice1`
- Scope: documentation of the current isolated `scaleRecipeMasses()` candidate
- This document does not approve physical schema, API/DTO, UI implementation, application integration, quantitative prediction, or merge.

## 1. Contract summary

`scaleRecipeMasses({ recipe, targetDoseG })` is a deterministic, synchronous, side-effect-free mass transformation candidate. It proportionally changes the coffee dose and the explicitly supplied water-mass fields. It is not a brew recommendation, extraction model, sensory model, Start operation, or persistence operation.

```text
factor = targetDoseG / recipe.dose_g
dose_g = targetDoseG
contact_water_g = recipe.contact_water_g * factor
bypass_water_g = recipe.bypass_water_g * factor  // only if a numeric value was supplied
```

The current function is deliberately isolated under `tools/brewiq/`. It must not create or update Recipe, RecipeVersion, BrewSession, BrewInputSnapshot, CalculationRun, RecommendationSnapshot, or PredictionSnapshot records.

## 2. Input contract — current implementation

The function accepts one argument object:

| Input | Required | Current validation | Meaning |
| --- | --- | --- | --- |
| `recipe` | Yes | Non-null object; arrays rejected | Recipe-like source object supplied by the caller |
| `recipe.brew_method` | Yes | Non-empty string after trim check | Method label; no enum or supported-method list is enforced |
| `recipe.dose_g` | Yes | JavaScript number, finite, > 0 | Source coffee dose in grams |
| `recipe.contact_water_g` | Yes | JavaScript number, finite, > 0 | Source contact-water mass in grams |
| `recipe.bypass_water_g` | No | If present: null or finite number >= 0 | Optional bypass-water mass in grams |
| `targetDoseG` | Yes | JavaScript number, finite, > 0 | User-requested target coffee dose in grams |

Input rules:

- Numeric strings are rejected; values are not parsed or coerced.
- All mass fields in this utility are interpreted as grams. Unit conversion is outside this function.
- The caller should pass a plain object with own data properties. The current implementation does not fully enforce that shape; it only rejects null and arrays.
- The current function does not enforce brew-method applicability, dose/water operating ranges, decimal precision, or rounding rules. These remain open contracts for 02/03 review.
- Unknown recipe fields are copied through by object spread and are not validated or transformed.

### 2.1 Optional bypass-water semantics

| Input state | Current result |
| --- | --- |
| Property absent | Property remains absent; not scaled |
| Explicit `null` | `null` is preserved; not scaled |
| Numeric `0` | `0` is scaled as a numeric mass; field is listed in `scaledFields` |
| Positive finite number | Scaled proportionally |
| Negative, non-finite, string, or own property with `undefined` | Throws `TypeError` |

The distinction between absent, null, and zero must not be collapsed by an adapter or persistence layer without 02 approval.

## 3. Output contract — current implementation

The returned value has this structure:

```js
{
  recipe: {
    ...sourceRecipe,
    dose_g: targetDoseG,
    contact_water_g: scaledContactWaterG,
    // bypass_water_g is changed only when its source value is numeric
  },
  transformation: {
    kind: "PROPORTIONAL_MASS_SCALING",
    factor,
    sourceDoseG,
    targetDoseG,
    scaledFields
  },
  unchangedFields: [
    "brew_method",
    "water_temp_c",
    "brew_time_s",
    "grinder_setting",
    "equipment_note",
    "pour_steps"
  ],
  limitations: [ /* explicit scope and user-confirmation warnings */ ]
}
```

- `recipe` is a new top-level object; the source object is not mutated by the function.
- `scaledFields` contains `dose_g`, `contact_water_g`, and, only when numeric, `bypass_water_g`.
- The known unchanged fields above are copied through. Other enumerable recipe properties are also passed through unchanged but are not exhaustively listed in `unchangedFields`.
- The result, returned recipe object, transformation object, and returned arrays are frozen at the top level. This is shallow freezing: nested objects/arrays such as `pour_steps` are still shared references and are not recursively frozen by the current implementation.
- There is no result rounding. JavaScript Number arithmetic is returned as computed; display rounding and any storage Decimal policy require 02/04 agreement.

## 4. Validation and exception criteria

### 4.1 Current rejection rules

The current implementation throws `TypeError` when:

1. `recipe` is missing, null, an array, or otherwise not an object.
2. `brew_method` is not a non-empty string.
3. `dose_g`, `contact_water_g`, or `targetDoseG` is not a finite positive number.
4. An explicitly supplied `bypass_water_g` is neither null nor a finite non-negative number.

The error identifies the invalid field in its message for the field-level checks. The function does not return a partial result or silently substitute a default.

### 4.2 Verified gaps requiring a follow-up code decision

The following are observed behaviors of the current source, not approved operating behavior:

| Finding | Verification | Risk / required decision |
| --- | --- | --- |
| Arithmetic overflow/underflow is not checked after input validation | A finite input pair can produce `factor = Infinity` or `factor = 0`; scaled contact water can become `Infinity` or `0` | Before operational use, reject non-finite/non-positive factor and invalid derived required masses |
| Nested data is only shallow-frozen | `result.recipe.pour_steps` can be the same array as the source; mutating a nested result value changes the source | Decide whether to deep-clone/deep-freeze, or narrow the accepted payload to immutable scalar fields |
| `pour_steps` are not scaled | Step-level water amounts, when present, remain unchanged while total mass fields may change | UI must warn and require manual reconciliation, or scaling must be blocked for structured step plans until semantics are approved |
| Method applicability is not checked | Any non-empty method string passes | 02/03 must define the allowed applicability boundary; do not infer support from the presence of a method name |
| Precision/range/rounding are unspecified | No min/max, Decimal scale, or rounding stage is implemented | 02 must confirm logical numeric precision and 04 must show values without implying unsupported precision |
| Recipe object shape is permissive | The current predicate allows non-array objects beyond plain JSON records | Define whether callers must normalize to a plain, own-property object before calling |

Recommended minimum follow-up validation proposal (not yet implemented):

- Require a finite, strictly positive `factor`.
- Require the derived `contact_water_g` to remain finite and strictly positive.
- If numeric `bypass_water_g` was supplied, require its derived value to remain finite and non-negative.
- Reject unsupported method/recipe shapes at a caller-owned applicability gate; do not invent a method enum in this utility.
- Add tests for overflow, underflow, zero bypass, optional-field state distinctions, and nested aliasing.
- Keep decimal rounding outside the pure function until a versioned precision rule is approved.

## 5. BrewIQ / Manual Recipe connection conditions

The permitted future call sequence is:

1. The user selects a stored RecipeVersion or enters a one-time Manual Recipe.
2. The user explicitly requests a dose change / proportional mass scaling.
3. The caller validates applicability and calls this pure function to produce a candidate.
4. The UI presents the candidate, unchanged fields, limitations, and any pour-step warning. The candidate is not automatically accepted.
5. The user reviews and confirms the final complete execution conditions.
6. Only the separate approved Manual Start flow performs Preflight and the Start Operation.
7. After Start is Committed, the domain layer creates the new BrewSession and immutable BrewInputSnapshot with the final selected values and provenance.
8. Timer Core starts only after the approved TimerCoreStarted transition is confirmed.

Connection rules:

- Do not call this function as a substitute for Start Preflight, Start Operation, Calculation Request, or Prediction.
- Do not generate a BrewSession or BrewInputSnapshot from a scaling preview.
- Do not rerun scaling invisibly after the user has confirmed the final values. Any changed target dose must produce a new reviewable candidate and renewed confirmation.
- If a stored RecipeVersion was used, never overwrite it. Saving the transformed recipe must follow the confirmed new-Recipe / new-RecipeVersion path.
- A one-time Manual Recipe may be used without RecipeVersion; the final applied conditions belong in the new BrewInputSnapshot on successful Start.
- A post-brew save creates a new Recipe or new RecipeVersion; it must not retroactively alter the old Session or Snapshot.
- Prediction fields, TDS, EY, flavor, aroma, and sensory scores are outside this module. Do not invent zeros or display proportional scaling as a validated recommendation.
- Provenance/transformation metadata may be useful for traceability, but no new BrewInputSnapshot field is authorized by this document. 02 must decide whether the current selected payload, provenance, or field-change summary can represent it.

## 6. BrewMotion boundary (20 review)

BrewMotion is a read-only renderer of Host-provided, confirmed state:

- It may consume the approved immutable view of a committed BrewSession/BrewInputSnapshot after the Host selects that Session.
- It must not call `scaleRecipeMasses()`, create or mutate Recipe/RecipeVersion, BrewSession, BrewInputSnapshot, Timer lifecycle, or ActualBrewResult.
- It must not use a scaling preview as a committed brew state.
- If the rendered view needs final dose/contact-water/bypass values, the Host must provide those confirmed values through the agreed view contract. The Renderer must not infer missing values or recompute them.
- The scaling factor and transformation record are not renderer requirements unless 02/03/20 later agree that a display use case exists.

No Timer Core interface, physical Snapshot schema, API/DTO, Firestore path, or renderer input field is defined here.

## 7. Cross-room review requests

### 02 — logical data contract
1. Confirm mapping of `dose_g`, `contact_water_g`, optional `bypass_water_g` to the RecipeVersion and BrewInputSnapshot logical contracts.
2. Decide numeric precision, Decimal scale, rounding boundary, and acceptable value ranges; do not infer these from JavaScript Number.
3. Confirm absent/null/zero bypass semantics.
4. Confirm whether all Slice 1 brew methods are eligible or require method-specific applicability validation.
5. Decide whether transformation provenance belongs in existing `selected_input_payload`, `provenance`, or `field_change_summary`; do not add a new field/entity without approval.
6. Confirm how `pour_steps` containing water amounts are handled when only top-level masses are scaled.

### 04 — UI/UX contract
1. Confirm the explicit user action that requests scaling and the review/confirmation state before Start.
2. Define how the UI shows source dose, target dose, scaled contact/bypass mass, units, and unchanged fields.
3. Define warning/block behavior when `pour_steps` contain unscaled mass values.
4. Define field-level error messages and prevent a preview from being represented as saved or committed.
5. Confirm that no TDS/EY/flavor prediction or automatic optimality claim appears.

### 20 — BrewMotion integration boundary
1. Confirm that Renderer input is derived only from the Host's confirmed, immutable BrewInputSnapshot view after Committed.
2. Confirm that the renderer consumes final mass values but does not perform scaling, mutate domain data, or start/stop Timer Core.
3. Confirm whether any BrewMotion scene actually needs the transformation factor or only the final selected mass values.
4. Identify any mismatch between the current display-view design and the Recipe Scaling output without defining physical schema or API/DTO.

## 8. Source lineage and status

- 03: [BM-03-SLICE1-RECIPE-ALIGNMENT-20261126-001 v0.2](https://app.notion.com/p/424e5a4ced898187b1e2c52f181f72d0?pvs=204) — C-01 to C-06 are treated as confirmed policy in that document; its extra proposals remain unconfirmed.
- 02: [BM-02-SLICE1-20261125-001 v0.2](https://app.notion.com/p/423e5a4ced8981918badf9f3e8d709e8?pvs=204) — DRAFT logical model, not physical DB/API approval.
- 04: [BM-04-SLICE1-UX-ALIGNMENT-20261126-001 v0.1](https://app.notion.com/p/424e5a4ced89815cb1ecd27143d6b80a?pvs=204) — UX alignment proposal.
- 20: [BM-20-BREWMOTION-MODULE-CONTRACT-20261127-001](https://app.notion.com/p/425e5a4ced898104b851de0ea48cd079?pvs=204) — independent renderer boundary; no app integration or runtime validation is authorized by that design package.
- Code: PR #4 currently contains exactly five approved files and remains a Draft review PR.

**Status:** contract drafted; input/output and validation review performed; cross-room review pending. No code, UI, database, API, DTO, Firebase, test matrix, or deployment changes are included in this document.
