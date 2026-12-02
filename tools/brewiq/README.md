# BrewIQ — isolated recipe utility (Slice 1)

**Status:** isolated implementation candidate; not connected to the BrewMap application or persistence layer.

## Included

`recipe-scaling.js` exposes `scaleRecipeMasses({ recipe, targetDoseG })`.

It performs only deterministic proportional mass arithmetic:

```text
scaleFactor = targetDoseG / sourceDoseG
scaledContactWaterG = sourceContactWaterG * scaleFactor
scaledBypassWaterG = sourceBypassWaterG * scaleFactor  // only when supplied
```

The source recipe must contain a non-empty `brew_method`, positive finite `dose_g`, and positive finite `contact_water_g`. `targetDoseG` must also be positive and finite. A supplied `bypass_water_g` must be null or finite and non-negative. No default mass, temperature, time, grinder setting, or method enum is invented.

The function returns a new frozen result and does not mutate the source recipe. It identifies the scaled fields, fields intentionally left unchanged, and limitations.

## Deliberate non-scope

- This is a proportional mass transformation, **not** an extraction recommendation or proof that the resulting brew will taste equivalent.
- `brew_time_s`, `water_temp_c`, `grinder_setting`, equipment notes, and `pour_steps` are passed through unchanged.
- The `pour_steps` data structure and step-level scaling semantics are not approved; step amounts are not modified.
- No allowed-value list for `brew_method` is asserted. The function checks only that it is a non-empty string.
- No TDS, Extraction Yield, beverage-mass, aroma, flavor, sensory, or other quantitative prediction is calculated.
- This package does not create or modify Recipe, RecipeVersion, BrewSession, BrewInputSnapshot, PredictionSnapshot, or RecommendationSnapshot records.
- This package does not start a timer, persist data, call Firebase, or change application/UI/API/DTO contracts.

Treat the returned recipe as a user-reviewable manual input. The application must obtain explicit user confirmation and use the separately approved Manual Start / immutable BrewInputSnapshot flow before execution.

## Run tests

Requires Node.js with the built-in test runner:

```sh
node --test tools/brewiq/test/recipe-scaling.test.js
```

The repository connector can save these files and commits, but it does not execute Node.js tests. A test result must not be marked PASS until the command has actually been run in a Node.js environment.

## Contract lineage

- Slice 1 manual Recipe design: `BM-NEXT-03-SLICE1-20261126-001 v0.1`
- Recipe contract alignment: `BM-03-SLICE1-RECIPE-ALIGNMENT-20261126-001 v0.2`
- Slice 1 logical model reference: `BM-02-SLICE1-20261125-001 v0.2`

Those documents distinguish manual Recipe handling from Calculation/Recommendation and identify proportional Recipe Scaling as a deterministic formula candidate, not an approved quantitative extraction prediction. This isolated module does not upgrade any draft contract or formula to an approved production standard.
