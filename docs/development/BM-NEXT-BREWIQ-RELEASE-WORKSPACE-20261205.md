# BrewIQ release workspace review
00_25, user requested both engine and interface review before proceeding.

## Engine findings (existing code)
- Pour-over uses a Blue Bottle/Hario empirical candidate EY equation with ratio, temperature, duration and grind; Kalita/missing inputs use the fixed 19.6% reference. No validated roast/bean/process-specific EY artifact. A narrow existing blend-specific BGC exception is preserved. No new coefficients or calibration artifacts added here.
- Clever uses a separate uncalibrated kinetic scenario and selected roast. Do not reuse its coefficients for pour-over. No claim of calibrated cup sensory scores or automatic taste optimization.
- B-type reference scores use the existing cumulative preview, with explicit metadata provenance and before-bypass scope. A roast scenario is a display assumption, not a verified purchase record. No new stored recipe fields or operational permissions.
## Interface changes
- Quick Brew and detailed BrewIQ share final TDS/EY/beverage amount, Golden Cup reference, visible B-type final taste summary, optional full graph and calculation basis.
- Quick Brew compares single changes to D, temperature, time and ratio through the actual existing buildQuickPlan function. No automatic change or ranking; only explicit application. Invalid conditions excluded. Fixed-reference EY limitation disclosed.
- One roast reference selection is used by summary, B graph, detailed transfer and local 3D preview. Clever uses the selected scenario rather than an independent graph override.
- Detailed BrewIQ reuses an exact transferred analysis-only plan if supplied, invalidates on changes, separates optional measured inputs, retains explicit recalculate and execution checks. Existing recommendation and measurement handling preserved.
- Regression tests cover summary/endpoint equality, comparison arithmetic, Kalita fixed-EY transparency and stale plan invalidation.
## Pending
CI, combined build, Galaxy/PC interface acceptance, actual operational data connection, and verified calibration improvements. Do not mark BrewIQ physically validated or all functions operational. 2027 precise chemical/sensory model remains independent.
