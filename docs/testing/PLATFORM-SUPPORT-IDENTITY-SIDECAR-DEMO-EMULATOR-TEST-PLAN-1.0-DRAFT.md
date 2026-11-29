# Platform-Support Identity Sidecar — Demo Emulator Test Plan v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-EMULATOR-PLAN-20261129-001
- Owner: 02_7
- Related contract: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001 v1.0 DRAFT
- Target: Firebase Emulator project demo-brewmap-next only
- Status: Test specification drafted; no execution result claimed

## 1. Safety

1. Every run must use exactly demo-brewmap-next. Fail before emulator startup if project ID is brewmap-next or not demo-*.
2. Use disposable synthetic Auth users, IDs and test-only allocator key. No real user data or secrets.
3. No Production Auth/Firestore/Worker, Rules, Indexes, IAM, migration, deploy or merge.
4. Preserve BM-SDB Schema v1.1.0, DB Design v2.4, BMN-TC-001~084 and Test Matrix.
5. Separate client Security Rules tests from trusted server adapter tests; privileged server credentials bypass Firestore Rules.

## 2. Test layers

| Layer | Verifies | Does not prove |
|---|---|---|
| JSON Schema / pure validation | Type, required/nullability, identifier shape, status, extra fields | Firestore transactions or Rules |
| Mock/unit | State transitions, deterministic allocator, claim fencing, secret redaction | Firestore atomicity |
| Firestore Emulator | Atomic account/request/Crosswalk writes, conflicts/retry | Production Rules/IAM |
| Rules Emulator | Direct client deny behavior | Privileged Worker IAM |
| Cross-branch integration | PR #18 REST transaction port + 03_4 resolver port | Production Actor or BrewSession mapping |

## 3. Positive cases

| Local label (not official BMN Test ID) | Scenario | Expected |
|---|---|---|
| DS-P01 | Create USER_ACCOUNT + REQUESTED child request | Both commit atomically |
| DS-P02 | Exact same request replay | Same IDs, no duplicate writes |
| DS-P03 | Approved v1 HMAC allocator same canonical ID | Stable same owner_user_id; exact `usr1_` + 43-character unpadded base64url output |
| DS-P04 | Approved v1 HMAC allocator distinct canonical IDs | Distinct test-vector outputs; no client or random allocator path |
| DS-P05 | Claim request | Lease generation / attempt_count increment |
| DS-P06 | Expired lease takeover | Generation increments; stale worker fenced |
| DS-P07 | Bind Auth UID | Crosswalk + account back-pointer + Request update commit together |
| DS-P08 | Exact Crosswalk replay | Idempotent no-op |
| DS-P09 | Lifecycle expected-state progression | PENDING_ACTIVATION → ACTIVATING → ACTIVE |
| DS-P10 | Auth enable confirmed | ACTIVE + COMPLETED committed |
| DS-P11 | Sidecar resolver | Exact verified UID→Crosswalk→USER_ACCOUNT pair |
| DS-P12 | Exact backup restore replay | Existing IDs preserved; no-op |

## 4. Negative / no-write cases

| Label | Scenario | Expected |
|---|---|---|
| DS-N01 | Client supplies owner_user_id | Reject/ignore; trusted allocator wins |
| DS-N02 | Invalid canonical ID or missing/unapproved Alias Domain config | No writes |
| DS-N23 | Placeholder/unapproved Alias Domain supplied | Provisioning blocked; zero account/request/Auth writes |
| DS-N03 | Reuse request ID for different canonical ID | Conflict |
| DS-N04 | Existing account has different immutable identity | Conflict |
| DS-N05 | Same UID mapped to another owner | UID_ALREADY_MAPPED; zero writes |
| DS-N06 | Same owner mapped to another UID | OWNER_ALREADY_MAPPED; zero writes |
| DS-N07 | Crosswalk document ID != auth_uid field | Integrity error |
| DS-N08 | Crosswalk owner != USER_ACCOUNT owner/doc ID | Integrity error |
| DS-N09 | Account.auth_uid != Crosswalk.auth_uid | Integrity error |
| DS-N10 | Missing account/request parent | Fail closed |
| DS-N11 | Another unexpired lease | Claim rejected before Auth side effect |
| DS-N12 | Old worker writes after generation advanced | Fenced; zero writes |
| DS-N13 | Auth create timeout with marker missing/mismatch | RESPONSE_UNKNOWN; no duplicate Auth create |
| DS-N14 | Auth enable ambiguous | Account stays ACTIVATING |
| DS-N15 | Unknown lifecycle value / invalid transition | Fail closed |
| DS-N16 | Secret/token/password field present | Validator rejects |
| DS-N17 | Unapproved path/collection used | Test fails |
| DS-N18 | Client read/write to all three paths | Rules deny |
| DS-N19 | Concurrent two UIDs → one owner | Exactly one winner |
| DS-N20 | Concurrent one UID → two owners | Exactly one winner |
| DS-N21 | Forced transaction precondition failure | All staged writes roll back |
| DS-N22 | Tampered backup/checksum/count/reference | Dry-run rejects, writeCount=0 |
| DS-N24 | Stale worker attempts FAILED cleanup after a newer claim | Zero writes; active request and current lease remain untouched |
| DS-N25 | FAILED transition with matching current request/lease and no unresolved external side effect | Request becomes terminal FAILED and parent active request/lease clear atomically |
| DS-N26 | FAILED attempted while Auth/Crosswalk side effect remains unresolved | Reject; retain PARTIAL / RESPONSE_UNKNOWN and lock for reconciliation |

## 5. Concurrency / crash recovery

1. Race two Auth UIDs for one owner; exactly one commits; loser re-reads and returns OWNER_ALREADY_MAPPED.
2. Race one Auth UID for two owners; deterministic Crosswalk doc key permits one winner only.
3. Race two workers claiming one request; one current lease generation.
4. Worker A lease expires; B claims N+1; A cannot mutate or release N.
5. Inject ABORTED; adapter retries on a fresh transaction and re-reads all invariants.
6. Trigger a retryable transaction abort and confirm Master MFA verification is not repeated inside the retried callback; all transaction reads are repeated in the fresh transaction.
7. Crash after account/request create; same request resumes.
8. Crash after Auth create before UID persist; marker reconciliation avoids duplicate Auth user.
9. Crash after Crosswalk commit; exact retry is no-op.
10. Crash after ACTIVATING; inspect Auth disabled state before proceeding.
11. Auth enable succeeds but response times out; stay ACTIVATING until Auth state readback.
12. Restore with a lease: quiesce workers, invalidate generation, reconcile same request before resume.
13. Corrupt/orphan Crosswalk discovered: escalate; never auto-reassign.

## 6. Rules / IAM separation

- Rules tests use an authenticated client SDK context and verify read/write denial for USER_ACCOUNT, IdentityCrosswalk and nested Provisioning Request paths.
- Trusted REST tests separately attest the Demo service context and its allowed paths.
- Do not claim Rules success proves least-privilege IAM; document test credential separately.
- No Production Rules/IAM change.

## 7. Audit checks

Do not write an assumed audit_events mapper. Assert the partial-compatibility gap is retained: current BM-SDB Schema has no direct result, request_id or correlation_ref fields. No guessed Audit append or new outbox/queue. No workflow reports Audit complete until a complete approved mapping exists.

## 8. Run evidence required

Record exact branch/HEAD SHA, Demo project ID, emulator/tool versions, configuration hash, commands, test counts by layer, positive/negative/concurrency/recovery results, zero-write assertions, artifact/run IDs and proof no Production endpoint was contacted.

No tests are claimed passed by this plan. 06_3 independently verifies exact tested SHA and retains PR #36's prior 182 PASS evidence and official Test Matrix.
