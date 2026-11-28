# BrewIQ Extraction Prediction Engine Contract v0.1

- Owner: 03_4 BrewIQ / Extraction Prediction Engine
- Status: calibrated model runtime implemented; calibration datasets/models not yet supplied
- Depends on: BrewIQ Recipe Engine and the DB-neutral domain layer
- Protected baseline: DB Design v2.4 / BM-SDB Schema v1.1.0 / DEC-07~DEC-11
- Physical persistence owner: 02
- Independent verification owner: 06_3

## 1. Purpose and non-goals

This module separates three kinds of information:

1. Measured values: measured beverage mass and, when available, measured refractometer TDS.
2. Deterministic mass-balance values: dose/water ratio and water-input minus beverage-output mass difference.
3. Model predictions: EY and TDS estimates emitted only by a validated, method-compatible calibration model.

It is not a refractometer replacement. It does not claim that scale-only mass measurements directly determine TDS or extraction yield. It does not infer flavor descriptors or sensory scores.

The first supported method labels are `POUR_OVER`, `AEROPRESS`, and `MOKA_POT`. They are separate calibration families. There is no cross-method coefficient reuse or implicit retention constant.

Water mineral composition/quality is explicitly outside this project's BrewIQ 2027 scope.

## 2. Observable calculation

Inputs:
- dry dose (m_c), grams;
- water input (m_w), grams;
- beverage output (m_b), grams, optional;
- refractometer TDS (C), percent, optional.

The water ratio is:

`waterRatioGPerG = m_w / m_c`

If a valid measured TDS and measured beverage mass are both present, measured extraction yield is:

`EY_measured(%) = TDS_measured(%) * beverage_mass_g / dry_dose_g`

The numeric percentage convention is intentional: for example, 1.30% TDS × 280 g beverage ÷ 20 g dry dose = 18.2% EY.

When TDS is missing, the engine must not calculate or label measured EY.

`waterInputG - beverageMassG` is only a composite mass difference. It can include liquid retained in grounds/filter/equipment, brewer residual, evaporation and other process losses, while beverage mass also contains dissolved coffee solids. It must not be relabeled as exact grounds water retention.

## 3. Prediction runtime

A quantitative model must meet all of the following:
- `status: "VALIDATED"`;
- exact matching brew method;
- scope match for optional bean profile and grinder profile;
- all required features present and within each term's validated min/max domain;
- positive training and held-out validation sample counts;
- dataset identity, validation method/date, MAE, RMSE and held-out 90th-percentile absolute EY error recorded;
- a model ID/version, finite intercept and feature terms with documented units, centers, scales and coefficients.

The model equation is a transparent normalized linear model:

`EY_pred = intercept + Σ(coefficient_i * ((feature_i - center_i) / scale_i))`

Each coefficient is expressed in EY percentage points per normalized feature unit. The model's 90% EY interval is generated from the empirical held-out 90th-percentile absolute error, not from an assumed Gaussian distribution.

When a measured beverage mass exists:

`TDS_pred(%) = EY_pred(%) * dry_dose_g / measured_beverage_mass_g`

The same scaling applies to the EY interval to obtain the TDS interval. Without a measured beverage mass, an EY estimate may be returned but predicted TDS remains unavailable.

## 4. Model fallback and fail-closed rules

Model scope matching is method-specific. Among usable validated models, the runtime prefers:
1. exact bean + grinder profile;
2. bean-specific or grinder-specific profile;
3. method-level default.

Equally specific candidates are ambiguous and produce no prediction. If the best-specific model lacks a required feature or the input is outside its validated domain, a less-specific model may be used only when that model is itself validated for the input and domain. No fallback is allowed to another brew method.

No matching validated model, missing required feature, out-of-domain input, or ambiguous model returns `prediction.status: "UNAVAILABLE"` with a reason and no numeric EY/TDS estimate.

The engine never clamps an invalid model prediction into a plausible-looking number.

## 5. Calibration data contract

A future calibration row should include, at minimum:

- stable sample/run ID and source provenance;
- brew method;
- bean profile reference and roast/lot context when known;
- grinder profile and grinder setting representation;
- dry coffee dose;
- water input mass;
- measured beverage output mass;
- refractometer TDS (%), measurement device/protocol and measurement timestamp;
- measured water temperature and contact/total brew time where relevant;
- explicitly defined method-specific process features (e.g. agitation/pour-flow or AeroPress press protocol);
- operator and repeat/replicate linkage.

EY labels are derived only from measured TDS + measured beverage mass + dry dose. A scale-only trial without TDS is valuable for mass-balance and beverage-yield calibration, but it is not a labelled EY/TDS training sample.

Training and validation rows must be separated by run/sample identity. Report training count, validation count, MAE, RMSE and the empirical 90th percentile of absolute EY error. Models must be validated separately by brew method; any bean/grinder-specific model must disclose its calibration scope. No minimum sample-size rule is imposed by this v0.1 runtime; the data-quality policy needs a separately reviewed calibration protocol before production use.

## 6. Current calibration state

No validated BrewMap calibration artifact is included in this PR. Fixture coefficients in unit tests exist only to verify runtime arithmetic and gating; they are not coffee recommendations or trained BrewMap coefficients.

Therefore, with no supplied validated model, production assessment returns `UNAVAILABLE / MODEL_NOT_CALIBRATED`. This is expected behavior, not an error. The current user environment can continue to collect scale-only mass-balance data while TDS/EY remains unmeasured.

## 7. Sensory prediction boundary

A numeric extraction model is not a flavor model. Sensory attributes and preference prediction require their own labelled tasting data, panel/user protocol, feature definitions and held-out validation. The current engine emits no aroma, flavor, acidity, sweetness, bitterness or body predictions.

Research also shows that sensory relationships with strength and extraction are more complex than a single universal "ideal" control-chart box, and the 2023 sensory/consumer work is specifically about drip-brewed coffee. Do not transfer those labels to AeroPress or Moka Pot without independent validation.

## 8. Research references

- Liang, J., Chan, K. C., & Ristenpart, W. D. (2021). *An equilibrium desorption model for the strength and extraction yield of full immersion brewed coffee*. Scientific Reports 11, 6904. https://doi.org/10.1038/s41598-021-85787-1
  - This study models full-immersion brewing at pseudo-equilibrium. Its assumptions and method scope do not establish AeroPress or Moka Pot BrewMap coefficients.
- Guinard, J.-X. et al. (2023). *A new Coffee Brewing Control Chart relating sensory properties and consumer liking to brew strength, extraction yield, and brew ratio*. Journal of Food Science 88(5), 2168–2177. https://doi.org/10.1111/1750-3841.16531
  - Sensory/consumer relationships are not reducible to one universal TDS/EY target and the experiments concern drip-brewed coffee.


The runtime input name `measuredBeverageMassG` is intentionally explicit. A predicted or assumed beverage mass must not be passed as though it were a measured mass.