# BM Next — BrewSession / BrewInputSnapshot Mapping & Host View Contract (02 Draft)

- Document ID: BM-02-BREWSESSION-SNAPSHOT-PHYSICAL-MAPPING-DRAFT-20261128
- Owner: 02 DB / Firebase
- Related instruction: BM-00-EXEC-20261128-PARALLEL-002
- Status: DRAFT — review required; not an approved schema or physical mapping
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
- RecommendationSnapshot and PredictionSnapshot must refer to the same calculation input revision/hash (DEC-07).
- Preview remains ephemeral. A BrewSession and committed BrewInputSnapshot are created only after the user confirms and Host commits Manual Start.
- BrewSession / BrewLog exact lifecycle relationship and physical storage mapping are not yet approved.

### 2.2 BM-SDB Schema v1.1.0

- The official schema includes the existing `brew_sessions` data area and a `plan_snapshot.parameters` generic object within BrewSession.
- The official schema does not expose a separately named `brew_input_snapshots` collection or direct `selected_input_payload` / `field_change_summary` fields.
- The generic `plan_snapshot.parameters` object is only a possible review candidate. It is not automatically equivalent to BrewInputSnapshot and must not be used without explicit semantic and physical mapping approval.
- RecipeVersion uses its existing parameter envelopes and required `pour_events`; no new scalar fields or event aliases are inferred here.

## 3. Candidate mapping matrix — not approved

| Logical concept | Current schema evidence | Candidate disposition | Status |
|---|---|---|---|
| BrewSession identity | Existing BrewSession schema area | Use only the exact existing required identifier and fields after locator review | UNMAPPED |
| BrewSession owner | Existing owner/identity contract | Resolve Auth UID → IdentityCrosswalk → USER_ACCOUNT; never substitute Auth UID for owner_user_id | LOGICICAL RULE CONFIRMED; physical field UNMAPPED |
| BrewInputSnapshot | No separately named collection found | Keep as logical immutable snapshot until 00_9 approves a mapping using existing schema fields | UNMAPPED |
| selected_input_payload | No direct field found | Possible semantic comparison with plan_snapshot.parameters; not equivalent by assumption | UNMAPPED |
| provenance | No direct BrewInputSnapshot field found | Preserve per-value provenance in the approved existing envelopes; exact representation unresolved | UNMAPPED |
| revision / hash | DEC-07 requires common input revision/hash references | Persist only if an existing approved field can represent them; otherwise block physical integration | UNMAPPED |
| RecommendationSnapshot | Engine output contract | Must reference same Calculation Input revision/hash as PredictionSnapshot | LOGICAL RULE CONFIRMED; physical mapping UNMAPPED |
| PredictionSnapshot | Nested inside BrewSession in DB v2.4 | Keep nested logical relationship; physical field mapping requires schema review | LOGICAL RELATION CONFIRMED; exact locator UNMAPPED |
| field_change_summary | Candidate in logical model v0.2 DRAFT | Optional derived summary; no schema field currently approved | UNMAPPED |

No physical path or collection name beyond those explicitly present in the official schema is prescribed by this draft.

## 4. Proposed Host → Renderer immutable view contract

The following is a logical interface proposal for joint 02/20_3 review. It is not a persisted DTO or new Schema entity.

### 4.1 Eligibility gate

Host may publish a Renderer view only when all conditions are true:

1. A BrewSession has been successfully committed by Host.
2. The referenced BrewInputSnapshot is the final confirmed input for that committed Start.
3. Snapshot identity, revision and integrity reference have been resolved.
4. Preview, candidate, pending, unknown, or stale data is excluded.
5. The selected pour-event sequence is authoritative and structurally valid.
6. Any event with unknown or untransformed step mass is marked unknown/unsupported; Renderer must not calculate, scale, interpolate, or normalize it.
7. Timer Core remains authoritative for elapsed time and lifecycle.

If any condition fails, Host must not publish a runnable immutable view. Renderer must show a blocked/unknown state rather than infer progress.

### 4.2 Logical reference fields for review

| Concept | Proposed meaning | Required decision |
|---|---|---|
| brew_session_ref | Reference to Host-committed BrewSession | Exact existing identifier field |
| brew_input_snapshot_ref | Reference to the final immutable input snapshot | Physical representation / whether a separate ref can be stored |
| input_revision | Revision of the selected calculation input | Revision scope and monotonicity |
| input_hash | Integrity digest of canonical selected input payload | Canonical serialization and algorithm |
| view_revision | Monotonic revision of the published Host View | Whether independent of input_revision |
| commitment_state | Must be committed before Renderer acceptance | Existing authoritative state field/value |
| pour_events | Authoritative ordered event list from committed recipe/input | Event schema and supported event types |
| timer_state | Read-only lifecycle projection from Timer Core | Timer Core interface owned by 03_3 |

These are conceptual labels for discussion, not approved physical field names.

### 4.3 Revision and ordering proposal

- Every committed input snapshot is immutable.
- Any change to execution inputs requires a new committed snapshot revision; never mutate a previously committed snapshot.
- A Renderer view revision is monotonically increasing within its Host session stream.
- Renderer accepts a view only if its session reference matches the active Host session and its revision is strictly newer than the last accepted revision.
- Duplicate revision + identical integrity digest may be treated as an idempotent replay.
- Duplicate revision + different digest is an integrity conflict and must fail closed.
- Lower/older revision is stale and must be rejected.
- A view from a different session must be rejected even if its revision is higher.
- Whether view_revision equals input_revision or has its own sequence is unresolved; 20_3/03_3 must confirm.

### 4.4 Integrity proposal

- Hash only a canonical representation of the complete final selected input payload, including units and value provenance needed to interpret values.
- Do not hash presentation-only labels, transient renderer state, or timer animation state.
- Canonical key ordering, numeric normalization, absent/null/zero preservation, string encoding, and digest version must be agreed with 05 before implementation.
- SHA-256 is already used for backup-package integrity; reuse for snapshot integrity is a candidate, not yet approved.
- A hash mismatch, missing required revision, malformed payload, or conflicting duplicate must block Renderer acceptance.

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
| Same revision, same hash | May replay idempotently | Keep current accepted view |
| Same revision, different hash | Integrity conflict | Reject and safe-stop |
| Older revision | Mark stale | Ignore stale view |
| Different session ref | Reject | Reject and safe-stop |
| Hash mismatch | Reject | Safe-stop; no fallback estimate |
| Unknown pour mass | Preserve unknown state | Display unknown; do not infer quantity |
| Timer state unknown | Preserve unknown state | Do not advance simulated progress |
| Firestore/Host read error | Fail closed | Show recoverable error; do not fabricate data |

## 7. Joint decisions required

### 20_3
1. Confirm the exact Host View interface expected by Renderer.
2. Confirm whether view_revision is independent of input_revision.
3. Confirm stale/duplicate/out-of-order acceptance rules.
4. Confirm the immutable view lifecycle across Pause / Resume / Stop / background re-entry.
5. Confirm that Renderer performs no direct Firestore access and no BrewSession/BrewLog persistence.

### 03_3
1. Confirm authoritative pour_events source and event_type semantics.
2. Confirm which water.added_g values are guaranteed final and which may remain unknown.
3. Confirm Timer Core state contract and unknown-state behavior.
4. Confirm how a committed input revision/hash is shared by RecommendationSnapshot and PredictionSnapshot.

### 04
1. Confirm blocked, stale, integrity-conflict, unknown pour mass and Timer Core unknown-state UX.
2. Confirm user confirmation is the only transition from Preview to committed Host View.

### 00_9
1. Approve or reject the physical mapping proposal after joint review.
2. Decide whether existing plan_snapshot.parameters can represent BrewInputSnapshot without changing Schema v1.1.0.
3. Decide how immutable snapshot identity/revision/hash can be represented using only approved existing fields.
4. Approve any physical write integration only after the above decisions.

## 8. 02 implementation gates

| Gate | Exit condition | Current status |
|---|---|---|
| G1 CI | Current branch Unit + Emulator CI green | PASS at commit 61f81c3 |
| G2 Adapter | Firestore CRUD + idempotent retry tested against Emulator | PASS in synthetic test context |
| G3 Backup | SHA-256, counts, tamper rejection, dry-run validator, emulator restore tested | Unit CI PASS; full real-data restore NOT RUN |
| G4 Physical mapping | 00_9 approves existing-schema mapping and exact locators | BLOCKED |
| G5 Snapshot contract | 02/03_3/20_3 agree references, revisions, hash semantics | IN REVIEW |
| G6 Domain integration | Approved physical mapping wired to actual BrewSession/Snapshot CRUD | NOT STARTED |
| G7 Legacy compatibility | Real v1.655 and Coffee Notes 1.0 exports dry-run validated | BLOCKED — source exports required |

## 9. Change log

- 2026-11-28: Initial 02 draft created under BM-00-EXEC-20261128-PARALLEL-002.
