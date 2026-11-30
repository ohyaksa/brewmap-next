# 02 ↔ 20_3 DB / Host View Test Fixtures (Synthetic, Non-Persistent)

- Document ID: BM-02-20_3-DB-TEST-FIXTURES-20261128
- Owner: 02 DB / Firebase
- Consumer: 20_3 BrewMotion Host View Adapter
- Status: TEST FIXTURE DRAFT — usable for adapter-level tests only
- Baselines: DB Design v2.4, BM-SDB Schema v1.1.0, DEC-07, Host View contract DRAFT v2

## 1. Safety and interpretation

All identifiers and payloads below are synthetic in-memory test values. They are not approved Firestore collection names, document paths, persisted field names, DTOs, or production data. The fixtures must not be written to Firebase or used to infer a physical BrewSession / BrewInputSnapshot mapping.

The fixtures test only behavioral invariants: owner separation, session separation, immutable publication, revision ordering, idempotent retries, integrity conflicts, and preservation of Unknown mass.

## 2. Synthetic identity fixtures

| Fixture | Auth UID | Resolved owner identity | Expected |
|---|---|---|---|
| Owner A | auth-test-A | owner-test-A | Own records only |
| Owner B | auth-test-B | owner-test-B | Own records only |
| Unresolved | auth-test-missing | none | Fail closed; no repository access |
| Duplicate crosswalk | auth-test-ambiguous | ambiguous | Fail closed; no repository access |
| Inactive account | auth-test-inactive | owner-test-inactive | Deny protected access |
| Unknown lifecycle | auth-test-unknown | owner-test-unknown | Fail closed |

Auth UID and owner identity are deliberately different strings. Tests must not treat them as interchangeable.

## 3. Synthetic committed session fixture

Use this only as a logical Host View fixture, not as a physical DB record:

- session identity: `session-test-A-001`
- owner identity: `owner-test-A`
- commitment: confirmed committed state
- snapshot identity: `snapshot-test-A-001`
- committed input revision: `input-rev-1`
- committed input integrity reference: `input-hash-test-001`
- Host View revision: `1`
- source Calculation Input revision/hash: `calc-rev-7` / `calc-hash-test-007`
- provenance: explicit reference from committed input to the source calculation input
- pour event sequence: ordered synthetic events below
- Timer Core: read-only fixture, not a persisted timer authority

DEC-07 invariant: RecommendationSnapshot and PredictionSnapshot in the same calculation result must reference `calc-rev-7` and `calc-hash-test-007`. The committed input revision and Host View revision are separate and must not be substituted for the Calculation Input revision.

## 4. Pour-event fixtures

| Event | Order | Structure | Mass | Expected Host/Renderer handling |
|---|---:|---|---:|---|
| Event A | 1 | Valid | 60 g | Preserve exact committed value |
| Event B | 2 | Valid | Unknown | Preserve Unknown; never coerce to 0 or estimate |
| Event C | 3 | Valid | 180 g | Preserve exact committed value |
| Event D | 4 | Missing required structural identity | 20 g | Reject the complete candidate View |
| Event E | 5 | Valid but sequence order duplicated | 10 g | Reject candidate View if ordering contract requires unique order |

The exact persisted event field names and supported event_type enum remain governed by the approved RecipeVersion schema and 03_3 contract. These labels are fixture descriptions, not new event types.

## 5. Host View revision fixtures

| Input | Session | View revision | Digest | Expected result |
|---|---|---:|---|---|
| V1 | session-test-A-001 | 1 | digest-A1 | Accept as first valid View |
| V1 retry | session-test-A-001 | 1 | digest-A1 | Idempotent duplicate; retain current View |
| V1 conflict | session-test-A-001 | 1 | digest-A2 | Integrity conflict; retain current View |
| V0 stale | session-test-A-001 | 0 | digest-A0 | Reject as stale |
| V2 | session-test-A-001 | 2 | digest-A3 | Accept only after full validation |
| Cross-session | session-test-B-001 | 2 | digest-B2 | Reject against session A state; revisions are not comparable across sessions |

Digest labels are opaque test tokens. Canonicalization and a persisted digest field are not approved by this fixture.

## 6. Idempotent write fixtures

For an already-approved existing domain document locator supplied by the caller:

1. First request with stable ID `record-test-001` and payload P → CREATED.
2. Retry with the same ID and semantically identical payload P (different object key order) → EXISTING.
3. Retry with the same ID and payload Q (different content) → fail with IDEMPOTENCY_CONFLICT.
4. Transaction retry after a simulated contention → exactly one logical record; no duplicate side effect.
5. Missing stable ID or invalid serializer result → fail closed before write.

No operation collection, idempotency field, or new entity is introduced.

## 7. Owner-isolation test matrix

| Test | Context | Requested record | Expected |
|---|---|---|---|
| OI-01 | Owner A | Owner A record | Allow |
| OI-02 | Owner A | Owner B record | Deny or conceal as not found |
| OI-03 | Owner A | Client attempts owner override to B | Reject before repository operation |
| OI-04 | Unresolved identity | Any record | Fail closed before repository operation |
| OI-05 | Ambiguous crosswalk | Any record | Fail closed before repository operation |
| OI-06 | Inactive / unknown lifecycle | Protected record | Deny |
| OI-07 | Owner B | Owner B record | Allow |
| OI-08 | Owner B | Owner A record | Deny or conceal as not found |

A rules-disabled synthetic adapter test is not evidence that deployed Firestore Security Rules enforce owner isolation. Production Rules remain unimplemented and unverified.

## 8. Required joint test sequence

1. Validate the Host View eligibility gate; Preview/uncommitted input must not publish.
2. Accept V1 and retain an immutable copy.
3. Mutate the caller's original nested object; accepted View must remain unchanged.
4. Replay V1 with the same digest; no duplicate application.
5. Replay V1 with a different digest; integrity conflict and no partial application.
6. Submit stale V0; current View remains unchanged.
7. Submit valid V2; apply only after all checks pass.
8. Submit a cross-session revision; reject.
9. Submit structurally invalid pour event; reject the whole candidate.
10. Submit structurally valid Unknown mass; preserve Unknown unchanged.
11. Confirm Timer Core ticks do not increment Host View revision and Renderer cannot mutate Timer Core state.
12. Run Owner Isolation and idempotency fixtures independently of Renderer tests.

## 9. Required evidence returned to 02

20_3 should return the exact test command, branch and commit SHA, test names and pass/fail counts, logs for failed cases, and any interface mismatch. 02 will independently review the DB boundary and run integration/acceptance tests after both sides' interfaces are available.
