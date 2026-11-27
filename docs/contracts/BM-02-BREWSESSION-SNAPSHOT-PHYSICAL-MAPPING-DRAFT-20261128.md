# BM Next — BrewSession / BrewInputSnapshot Mapping & Host View Contract (02 Draft)

- Document ID: BM-02-BREWSESSION-SNAPSHOT-PHYSICAL-MAPPING-DRAFT-20261128
- Owner: 02 DB / Firebase
- Related instruction: BM-00-EXEC-20261128-PARALLEL-002
- Status: DRAFT v2 — revised after 20_3 review; joint confirmation and 00 approval pending
- Baselines preserved: DB Design v2.4, BM-SDB Schema v1.1.0, DEC-07
- Scope: logical-to-physical mapping analysis and 02 ↔ 20_3 Host/Renderer handoff

## 1. Non-negotiable boundaries

1. DB v2.4 and BM-SDB Schema v1.1.0 are unchanged.
2. This document does not add an Entity, collection, field, enum, index, API, or DTO to the approved schema.
3. A candidate mapping below is not permission to persist it.
4. Preview and uncommitted candidate data must never be persisted as a committed BrewSession or consumed as an immutable Renderer Host View.
5. No production Firebase access, data migration, PR merge, or deployment is authorized.
6. Renderer is a read-only consumer of the committed Host View. It does not write BrewSession/BrewLog or mutate snapshots.

## 2. Current baseline findings

### 2.1 Logical design / DEC-07

- BrewInputSnapshot is a logical entity candidate in DB model v0.2 DRAFT.
- It represents the complete final user-selected execution input after confirmation.
- RecommendationSnapshot and PredictionSnapshot must refer to the same Calculation Input revision/hash (DEC-07).
- Preview remains ephemeral. A BrewSession and committed BrewInputSnapshot are created only after the user confirms and Host commits Manual Start.
- BrewSession / BrewLog exact lifecycle relationship and physical storage mapping are not yet approved.

### 2.2 BM-SDB Schema v1.1.0 — exact BrewSession structure

- The official schema includes the existing `brew_sessions` collection.
- BrewSession requires `brew_session_id`, `owner_actor_id`, `brew_type`, `device_id`, `plan_snapshot`, `execution_events`, `session_status`, and `created_at`.
- `owner_actor_id` is the exact existing physical-schema property. It is not the same identifier as logical `owner_user_id` or Firebase Auth UID. Any mapping from USER_ACCOUNT / IdentityCrosswalk to an Actor ID remains UNMAPPED and must not be inferred.
- `session_status` is declared as a non-empty string; Schema v1.1.0 does not define its enum values. No lifecycle value is invented here.
- `plan_snapshot` requires both `parameters` (object) and `pour_events` (array). Each pour event has required structure including `event_id`, `sequence`, `event_type`, `label`, `timing`, `water`, `motion`, `agitation`, `trigger_condition`, and `evidence_refs`.
- `water.added_g` and `water.cumulative_g` are required objects. Their `value` accepts number/integer/string/object/null and their `status` uses the existing schema enum, which includes `unknown`, `not_yet_recorded`, and `not_stated`. A structurally valid unknown value must therefore be preserved with its status/provenance; it must not be coerced to zero or estimated.
- The official schema does not expose a separately named `brew_input_snapshots` collection or direct `selected_input_payload` / `field_change_summary` fields.
- The generic `plan_snapshot.parameters` object is only a mapping candidate. It is not automatically equivalent to BrewInputSnapshot and must not be used without explicit semantic and physical mapping approval.
- Schema v1.1.0 declares top-level `recommendation_snapshots` and `prediction_snapshots` collections. DB Design v2.4's logical nested relationship and this physical collection layout require an explicit approved mapping; neither representation is silently substituted for the other.
- RecipeVersion uses its existing parameter envelopes and required `pour_events`; no new scalar fields or event aliases are inferred here.

## 3. Candidate mapping matrix — not approved

| Logical concept | Current schema evidence | Candidate disposition | Status |
|---|---|---|---|
| BrewSession identity | Existing BrewSession schema area | Use only the exact existing required identifier and fields after locator review | UNMAPPED |
| BrewSession owner | Existing owner/identity contract | Resolve Auth UID → IdentityCrosswalk → USER_ACCOUNT; never substitute Auth UID for owner_user_id | LOGICAL RULE CONFIRMED; physical field UNMAPPED |
| BrewInputSnapshot | No separately named collection found | Keep as logical immutable snapshot until 00 approves a mapping using existing schema fields | UNMAPPED |
| selected_input_payload | No direct field found | Possible semantic comparison with plan_snapshot.parameters; not equivalent by assumption | UNMAPPED |
| provenance | No direct BrewInputSnapshot field found | Preserve per-value provenance in the approved existing envelopes; exact representation unresolved | UNMAPPED |
| revision / hash | DEC-07 requires common input revision/hash references | Persist only if an existing approved field can represent them; otherwise block physical integration | UNMAPPED |
| RecommendationSnapshot | Engine output contract | Must reference same Calculation Input revision/hash as PredictionSnapshot | LOGICAL RULE CONFIRMED; physical mapping UNMAPPED |
| PredictionSnapshot | Nested inside BrewSession in DB v2.4 | Keep nested logical relationship; physical field mapping requires schema review | LOGICAL RELATION CONFIRMED; exact locator UNMAPPED |
| field_change_summary | Candidate in logical model v0.2 DRAFT | Optional derived summary; no schema field currently approved | UNMAPPED |

No physical path or collection name beyond those explicitly present in the official schema is prescribed by this draft.

## 4. Host → Renderer immutable view contract

The following is a logical interface proposal for joint 02/20_3 review. It is not a persisted DTO or new Schema entity.

### 4.1 Eligibility gate

Host may publish a Renderer view only when all conditions are true:

1. A BrewSession has been successfully committed by Host.
2. The referenced BrewInputSnapshot is the final confirmed input for that committed Start.
3. Snapshot identity, revision and integrity reference have been resolved.
4. Preview, candidate, pending, unknown, or stale data is excluded as a runnable input. A valid unknown pour mass is retained as Unknown as specified in §10.6.
5. The selected pour-event sequence is authoritative and structurally valid.
6. Any event with unknown or untransformed step mass is marked unknown/unsupported; Renderer must not calculate, scale, interpolate, or normalize it.
7. Timer Core remains authoritative for elapsed time and lifecycle.

If any required condition fails, Host must not publish a runnable immutable view. Renderer must show a blocked/unknown state rather than infer progress.

### 4.2 Logical reference fields for review

| Concept | Proposed meaning | Required decision |
|---|---|---|
| brew_session_ref | Reference to Host-committed BrewSession | Exact existing identifier field |
| brew_input_snapshot_ref | Reference to the final immutable input snapshot | Physical representation / whether a separate ref can be stored |
| input_revision | Revision of the committed BrewInputSnapshot | Revision scope and monotonicity |
| input_hash | Integrity digest of canonical committed Snapshot input payload | Canonical serialization and algorithm |
| view_revision | Monotonic revision of the published Host View | Session scope and ordering contract |
| commitment_state | Must be committed before Renderer acceptance | Existing authoritative state field/value |
| pour_events | Authoritative ordered event list from committed recipe/input | Event schema and supported event types |
| timer_state | Read-only lifecycle projection from Timer Core | Timer Core interface owned by 03_3 |

These are conceptual labels for discussion, not approved physical field names.

### 4.3 Immutable publication

- Host creates a new View object for each publication and never mutates/reuses a previously published object.
- Host makes an independent deep copy / immutable snapshot, including nested objects and arrays.
- Copying/freezing and revision validation are separate operations.
- Adapter validates eligibility, session identity, references, revisions, payload structure and available integrity digests before publication.
- A failed validation leaves the currently accepted View unchanged; no partial application is allowed.
- Runtime immutability is defense-in-depth and does not substitute for validation.

20_3 reports a first implementation in `public/brewmotion/renderer-view.mjs` and `public/brewmotion/renderer-host.mjs`. 02 has not independently audited those files in this document; conformance remains subject to joint code review.

## 5. Renderer access and ownership boundary

- Renderer receives only the committed immutable Host View through the Host adapter.
- Renderer must not query Firestore directly.
- Renderer must not access raw Auth UID, IdentityCrosswalk, USER_ACCOUNT, or unrelated owner data.
- Renderer must not mutate BrewSession, BrewInputSnapshot, RecipeVersion, PredictionSnapshot, or RecommendationSnapshot.
- Renderer may emit visual/practice telemetry only through a separately approved interface; it must not commit BrewLog.
- Host owns session commit, snapshot persistence, and BrewLog persistence.
- Timer Core (03_3) owns time/lifecycle truth; Renderer displays the supplied state.
- 04 owns user-facing blocked, stale, paused, resumed, stopped, and unknown-state interaction policy.

## 6. Error and mismatch handling proposal

| Condition | Host action | Renderer action |
|---|---|---|
| Preview / uncommitted candidate | Do not publish | Block start / no runnable scene |
| Missing snapshot ref or revision | Do not publish | Show unavailable/unknown |
| Same revision, same verified View digest | May replay idempotently | Keep current accepted view |
| Same revision, different View digest | Integrity conflict | Reject and safe-stop / blocked state |
| Older revision | Mark stale | Ignore stale view |
| Different session ref | Reject | Reject and safe-stop |
| Snapshot input hash mismatch | Reject | Safe-stop; no fallback estimate |
| Host View digest mismatch (if defined) | Reject | Reject; no partial apply |
| Structurally invalid pour event | Reject View | Reject View |
| Valid pour event with unknown mass | Preserve Unknown | Display unknown; do not infer quantity |
| Timer state unknown | Preserve unknown state | Do not advance simulated progress |
| Firestore/Host read error | Fail closed | Show recoverable error; do not fabricate data |

## 7. Joint decisions required

### 20_3
1. Confirm the exact Host View interface expected by Renderer.
2. Confirm the separation and scopes of Calculation Input revision, committed input revision, and view_revision.
3. Confirm session-scoped stale/duplicate/out-of-order acceptance rules.
4. Confirm immutable View lifecycle across Pause / Resume / Stop / background re-entry, with Timer Core lifecycle owned by 03_3.
5. Confirm Renderer performs no direct Firestore access and no BrewSession/BrewLog persistence.
6. Confirm the complete View digest coverage and validation/publication sequence.

### 03_3
1. Confirm authoritative pour_events source and event_type semantics.
2. Confirm which water.added_g values are guaranteed final and which may remain unknown.
3. Confirm Timer Core read-only runtime projection and lifecycle contract.
4. Confirm how committed input provenance relates to Calculation Input revision/hash.
5. Confirm RecommendationSnapshot and PredictionSnapshot continue to share the same Calculation Input revision/hash.

### 04
1. Confirm blocked, stale, integrity-conflict, unknown pour mass and Timer Core unknown-state UX.
2. Confirm user confirmation is the only transition from Preview to committed Host View.

### 00
1. Approve or reject the physical mapping proposal after joint review.
2. Decide whether existing plan_snapshot.parameters can represent BrewInputSnapshot without changing Schema v1.1.0.
3. Decide how immutable snapshot identity/revision/hash can be represented using only approved existing fields.
4. Approve any physical write integration only after the above decisions.

## 8. 02 implementation gates

| Gate | Exit condition | Current status |
|---|---|---|
| G1 CI | Current branch Unit + Emulator CI green | PASS at code commit 61f81c3; latest documentation commit CI must be checked |
| G2 Adapter | Firestore CRUD + idempotent retry tested against Emulator | PASS in synthetic test context |
| G3 Backup | SHA-256, counts, tamper rejection, dry-run validator, emulator restore tested | Unit CI PASS; full real-data restore NOT RUN |
| G4 Physical mapping | 00 approves existing-schema mapping and exact locators | BLOCKED |
| G5 Snapshot contract | 02/03_3/20_3 agree references, revisions, hash semantics | IN REVIEW |
| G6 Domain integration | Approved physical mapping wired to actual BrewSession/Snapshot CRUD | NOT STARTED |
| G7 Legacy compatibility | Real v1.655 and Coffee Notes 1.0 exports dry-run validated | BLOCKED — source exports required |

## 9. Original draft change log

- 2026-11-28: Initial 02 draft created under BM-00-EXEC-20261128-PARALLEL-002.

## 10. Amendment v2 — 20_3 review response (2026-11-28)

Status: DRAFT v2 — revised for 20_3 review; joint confirmation and 00 approval remain pending.
This amendment supplements and clarifies Sections 2–8. It does not approve a new collection, field, DTO, API, or physical mapping.

### 10.1 Separate Calculation Input, committed BrewInputSnapshot, and Host View

These are three distinct concepts with separate scopes and lifecycles.

| Concept | Scope / lifecycle | Revision and digest meaning | Rules |
|---|---|---|---|
| Calculation Input | BrewIQ calculation request/input before or during recommendation and prediction generation | Calculation Input revision/hash identifies the exact calculation input used for engine outputs | DEC-07 remains unchanged: RecommendationSnapshot and PredictionSnapshot reference the same Calculation Input revision/hash |
| Committed BrewInputSnapshot | Final user-confirmed execution inputs committed at Manual Start | Its own committed snapshot revision/hash identifies the immutable execution-input payload | It is not assumed equal to Calculation Input revision/hash; mapping/provenance between them must be explicit |
| Host View | Read-only projection published by Host to Renderer for one committed BrewSession | view_revision orders Host-published Views within that session; View digest, if approved, verifies complete View content | It is not a persisted domain entity by implication and is not a replacement for either input revision |

No implicit equality or substitution is permitted between Calculation Input revision, Committed BrewInputSnapshot revision, and view_revision. If a committed execution input is derived from a Calculation Input, Host may retain an explicit provenance/reference relationship only through an approved existing representation. DEC-07's shared Calculation Input reference for RecommendationSnapshot and PredictionSnapshot must not be weakened or rewritten.

### 10.2 Revision scopes and acceptance rules

- `input_revision` is reserved for the committed BrewInputSnapshot lifecycle. It does not name the DEC-07 Calculation Input revision.
- `view_revision` is a Host-issued ordering token scoped to one BrewSession / Host session stream. It is compared only against revisions from that same session.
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

This is consistent with the reported 20_3 first implementation in `public/brewmotion/renderer-view.mjs` and `public/brewmotion/renderer-host.mjs`. 02 has not independently audited those files in this document; implementation conformance remains subject to joint code review.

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
