

## 10. Amendment v2 — 20_3 review response (2026-11-28)

Status: DRAFT v2 — revised for 20_3 review; joint confirmation and 00 approval remain pending.
This amendment supplements Sections 4 and 6. It does not approve a new collection, field, DTO, API, or physical mapping.

### 10.1 Separate calculation input, committed input snapshot, and Host View

These are three distinct concepts with separate scopes and lifecycles.

| Concept | Scope / lifecycle | Revision and digest meaning | Rules |
|---|---|---|---|
| Calculation Input | BrewIQ calculation request/input before or during recommendation and prediction generation | Calculation Input revision/hash identifies the exact calculation input used for engine outputs | DEC-07 remains unchanged: RecommendationSnapshot and PredictionSnapshot reference the same Calculation Input revision/hash |
| Committed BrewInputSnapshot | Final user-confirmed execution inputs committed at Manual Start | Its own committed snapshot revision/hash identifies the immutable execution-input payload | It is not assumed equal to Calculation Input revision/hash; mapping/provenance between them must be explicit |
| Host View | Read-only projection published by Host to Renderer for one committed BrewSession | view_revision orders Host-published Views within that session; view digest, if approved, verifies the complete View content | It is not a persisted domain entity by implication and is not a replacement for either input revision |

No implicit equality or substitution is permitted between Calculation Input revision, Committed BrewInputSnapshot revision, and view_revision. If a committed execution input is derived from a Calculation Input, Host may retain an explicit provenance/reference relationship only through an approved existing representation. DEC-07's shared Calculation Input reference for RecommendationSnapshot and PredictionSnapshot must not be weakened or rewritten.

### 10.2 Revision scopes and acceptance rules

- input_revision is reserved for the committed BrewInputSnapshot lifecycle, unless the final approved schema uses a different existing representation. It does not name the DEC-07 Calculation Input revision.
- view_revision is a Host-issued ordering token scoped to one BrewSession / Host session stream. It is compared only against revisions from that same session.
- A newly committed BrewSession starts an independent view_revision sequence. The prior session's last revision is not carried into the new session.
- Host issues a strictly increasing view_revision for each semantically new Host View publication. Timer elapsed-time ticks, animation frames, and other transient presentation updates do not increment it.
- Renderer accepts a higher view_revision only after validating session identity, commitment state, required references, input integrity, View integrity (when a digest is available), and payload structure.
- A lower view_revision for the active session is stale and rejected.
- Same session + same view_revision + same verified View digest is an idempotent duplicate; it does not reapply or mutate the accepted View.
- Same session + same view_revision + different View digest is an integrity conflict; reject and enter the agreed safe blocked state.
- A View for another session is rejected regardless of its numerical revision. Session transition is performed by Host through an explicit new-session lifecycle, not inferred from a larger revision.
- Revision representation (integer/string/opaque token), initial value, increment unit, overflow behavior, and persistence location remain unapproved pending existing-schema review. Renderer must treat the token as opaque except for the agreed same-session ordering comparison.

### 10.3 Snapshot input hash versus complete Host View digest

input_hash verifies only the canonical committed input payload covered by the Snapshot contract. It is not sufficient by itself to prove that every field in a Host View is unchanged.

A separate complete Host View canonical digest is recommended for transport/integrity verification. This is a contract-level candidate only:
- It covers the complete immutable View content that affects Renderer behavior, including session identity, committed Snapshot reference and revision/hash, view_revision, authoritative pour-event structure/status, and other agreed stable fields.
- It excludes transient Timer Core elapsed-time ticks, animation frame state, renderer-local state, and presentation-only data that is not part of the immutable View.
- It must use a versioned canonicalization definition. Key ordering, numeric normalization, units, absent/null/zero distinction, string encoding, array ordering, and digest algorithm must be explicitly agreed before implementation.
- SHA-256 may be evaluated because it is already used by the backup integrity utility, but algorithm reuse is not yet approved.
- No new persisted field is implied. The digest may initially be a transport/adapter verification value; any persisted representation requires separate approval.
- If no complete View digest is available, the adapter must not claim full-content integrity based only on input_hash. The exact fallback acceptance policy must be jointly agreed before integration.

### 10.4 Immutable Host View publication and validation order

The following order is proposed:
1. Host creates a new View object for each publication; it never mutates and reuses a previously published object.
2. Host constructs an independent deep copy / immutable snapshot, including nested objects and arrays. Runtime immutability is defense-in-depth, not a substitute for validation.
3. Adapter validates session identity, committed eligibility, required references, revision relationships, payload structure, and available digests.
4. Revision ordering is checked separately from immutable copying. Copying/freezing does not imply that a View is fresh or valid.
5. Only after all required checks pass may Host publish/apply the View to Renderer.
6. Any failed validation leaves the currently accepted View unchanged and does not partially apply incoming data.

This is consistent with the reported 20_3 first implementation in public/brewmotion/renderer-view.mjs and public/brewmotion/renderer-host.mjs. 02 has not independently audited those files in this document; implementation conformance remains subject to joint code review.

### 10.5 Timer Core separation

- Timer Core remains authoritative for elapsed time and lifecycle state.
- The immutable Host View carries stable session/input/recipe/event context and a read-only Timer Core projection or subscription boundary as agreed with 03_3.
- Live elapsed-time updates are delivered through a separate read-only runtime channel and do not cause a new view_revision for every frame/tick.
- Timer state transitions that materially affect session lifecycle (Pause / Resume / Stop / background re-entry) must follow the 03_3-owned lifecycle contract. This document does not define those transition semantics.
- Renderer may display supplied timer state but cannot start, pause, resume, stop, reset, or otherwise mutate Timer Core.

### 10.6 Pour-event structure versus unknown mass

Two conditions must be distinguished:
- Structural invalidity: malformed event, invalid ordering/identity, missing required structural fields, invalid type/unit/status, or inconsistent cumulative structure. The Host View is rejected and not applied.
- Valid event with unknown/unconfirmed mass: preserve an explicit Unknown / unresolved status in the event representation. Do not substitute zero, estimate, scale, interpolate, normalize, or derive a numeric mass. Renderer may display an unknown/unsupported state according to 04 UX policy.

The exact status vocabulary and event_type semantics remain subject to 03_3 and approved RecipeVersion schema. No new enum or field is authorized by this distinction.

### 10.7 Renderer access boundary

Renderer receives only the validated immutable Host View and the separately agreed read-only Timer Core runtime projection. It has no direct Firestore, Auth, IdentityCrosswalk, USER_ACCOUNT, or domain persistence access. It cannot create/update/delete BrewSession, BrewInputSnapshot, RecipeVersion, BrewLog, RecommendationSnapshot, or PredictionSnapshot.

### 10.8 Joint review and approval gates

20_3 is requested to confirm:
1. The three-way separation and names/scopes of Calculation Input revision, committed input_revision, and view_revision.
2. Session-scoped revision reset and ordering semantics.
3. Whether the proposed complete Host View digest covers the exact renderer-relevant immutable content.
4. The copy → validate → order-check → publish sequence and no-partial-apply rule.
5. Separate Timer Core read-only runtime channel, without per-tick view_revision changes.
6. Structural-invalid versus valid-Unknown pour-event handling.

03_3 is requested to confirm:
1. DEC-07 Calculation Input revision/hash ownership and propagation.
2. Committed Snapshot provenance relationship to Calculation Input, if any.
3. Timer Core read-only runtime projection and Pause / Resume / Stop / background re-entry lifecycle.
4. Authoritative pour_events structure, event_type semantics, and representation of unknown mass.

00 is requested to approve the final joint contract before any physical schema mapping or production integration. Until then, no new collection/field/enum/API/DTO, no Schema v1.1.0 modification, no production data operation, no PR merge, and no deployment.

### 10.9 Change log

- 2026-11-28: Amendment v2 added in response to 20_3 joint-contract review. Calculation Input, committed BrewInputSnapshot, and Host View revision lifecycles separated; session-scoped view ordering, complete View digest candidate, immutable publication sequence, Timer Core separation, and Unknown pour-mass handling clarified.
