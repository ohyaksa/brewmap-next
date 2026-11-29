# Platform-Support Identity Sidecar — Demo Emulator Test Plan v1.0.1 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-EMULATOR-PLAN-20261129-001
- Owner: 02_7
- Related contract: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001 v1.0.1 DRAFT
- Target: Firebase Emulator project demo-brewmap-next only
- Status: Test specification supplemented; execution results are recorded separately below and are not inferred from test definitions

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
| Mock/unit | State transitions, deterministic allocator serialization, identifier preflight, claim fencing, secret redaction | Firestore atomicity |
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
| DS-P13 | Typical valid Firebase UID: `AbC123def456GhI789jKl012mNoP` | Accepted unchanged; transaction may start only after verification |
| DS-P14 | Valid 128-character ASCII UID | Accepted unchanged; UTF-8 byte length also <=1,500 |
| DS-P15 | Synthetic-key HMAC vector | Exact NUL-byte serialization, 32-byte digest, 43-char unpadded Base64URL and canonical 48-char owner ID |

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
| DS-N27 | Auth UID is empty string `""` | Reject before transaction; transactionEntryCount=0; writeCount=0 |
| DS-N28 | Auth UID is `/` | Reject before transaction; transactionEntryCount=0; writeCount=0 |
| DS-N29 | Auth UID contains slash: `abc/def`, `/leading`, `trailing/`, `a//b` | Reject before transaction; transactionEntryCount=0; writeCount=0 |
| DS-N30 | Auth UID is exactly `.` | Reject before transaction; transactionEntryCount=0; writeCount=0 |
| DS-N31 | Auth UID is exactly `..` | Reject before transaction; transactionEntryCount=0; writeCount=0 |
| DS-N32 | Auth UID is `__reserved__` | Reject Firestore reserved form before transaction; transactionEntryCount=0; writeCount=0 |
| DS-N33 | Auth UID is `__id0__` or `____` | Reject Firestore reserved form before transaction; transactionEntryCount=0; writeCount=0 |
| DS-N34 | Auth UID exceeds 128 characters | Reject before transaction; transactionEntryCount=0; writeCount=0 |
| DS-N35 | Auth UID has an unpaired UTF-16 surrogate | Runtime rejects before UTF-8 encoding/transaction; transactionEntryCount=0; writeCount=0 |
| DS-N36 | Generic Firestore document ID segment has 1,501 UTF-8 bytes | Segment validator rejects; no path/transaction/write |
| DS-N37 | Verified Auth UID contains leading/trailing or Unicode whitespace | Preserve exact UID without trim/normalization; accept only when documented Auth/Firestore constraints pass |
| DS-N38 | request_id with UUID version nibble !=4, variant outside 8/9/a/b, uppercase or malformed format | Reject before transaction; transactionEntryCount=0; writeCount=0 |
| DS-N39 | last_error_code lowercase, punctuation, empty string or >64 chars | JSON Schema and runtime both reject; null or exact safe regex only |

## 5. Concurrency / crash recovery

1. Race two Auth UIDs for one owner; exactly one commits; loser re-reads and returns OWNER_ALREADY_MAPPED.
2. Race one Auth UID for two owners; deterministic Crosswalk doc key permits one winner only.
3. Race two workers claiming one request; one current lease generation.
4. Worker A lease expires; B claims N+1; A cannot mutate or release N, including an attempted finally/release path.
5. Inject ABORTED; adapter retries on a fresh transaction and re-reads all invariants.
6. Trigger a retryable transaction abort and prove Master MFA is called before transaction entry and exactly once, not from the callback. A callback retry must not repeat the MFA network check.
7. Crash after account/request create; same request resumes.
8. Crash after Auth create before UID persist; marker reconciliation avoids duplicate Auth user.
9. Crash after Crosswalk commit; exact retry is no-op.
10. Crash after ACTIVATING; inspect Auth disabled state before proceeding.
11. Auth enable succeeds but response times out; stay ACTIVATING until Auth state readback.
12. Restore with a lease: quiesce workers, invalidate generation, reconcile same request before resume.
13. Corrupt/orphan Crosswalk discovered: escalate; never auto-reassign.
14. FAILED transition uses one transaction for request terminal status and parent lock cleanup; inject an abort and prove both documents roll back.
15. A stale worker with an earlier generation attempts FAILED and release after a takeover; writeCount=0 and newer lock remains.
16. A matching current worker may transition to FAILED only after a trusted pre-transaction Auth reconciliation positively establishes no unresolved external side effect.
17. Auth UID invalid cases are rejected before transactionClient.runTransaction() is invoked, not merely before tx.stageWrite().

## 6. Rules / IAM separation

- Rules tests use an authenticated client SDK context and verify read/write denial for USER_ACCOUNT, IdentityCrosswalk and nested Provisioning Request paths.
- Trusted REST tests separately attest the Demo service context and its allowed paths.
- Do not claim Rules success proves least-privilege IAM; document test credential separately.
- No Production Rules/IAM change.

## 7. Audit checks

Do not write an assumed audit_events mapper. Assert the partial-compatibility gap is retained: current BM-SDB Schema has no direct result, request_id or correlation_ref fields. No guessed Audit append or new outbox/queue. No workflow reports Audit complete until a complete approved mapping exists.

## 8. Run evidence required

Record exact branch/HEAD SHA, Demo project ID, emulator/tool versions, configuration hash, commands, test counts by layer, positive/negative/concurrency/recovery results, transactionEntryCount and writeCount assertions for each invalid input, artifact/run IDs and proof no Production endpoint was contacted.

**Zero-write proof contract:** instrument the public transaction client and writer port separately. Every invalid UID test must assert `transactionEntryCount === 0` and `writeCount === 0`. A callback-level rejection is not acceptable preflight evidence. For FAILED tests, assert parent and request documents are either both updated or neither updated; stale-worker tests assert both document contents unchanged and writeCount=0.

## 9. Execution status at 2026-11-30

| Test group | Result | Evidence / limitation |
|---|---|---|
| JSON Schema Draft 2020-12 syntax/meta validation | PASS | Exact GitHub Blob `e223b5fa741fe5d2c8837d0f38f5176ed3365047`; Python `jsonschema` 4.26.0 `Draft202012Validator.check_schema(schema)` PASS. Repro command: `python -c 'import json,jsonschema; s=json.load(open("docs/contracts/platform-support-identity-sidecar-schema-1.0-draft.json", encoding="utf-8")); jsonschema.Draft202012Validator.check_schema(s); print("PASS")'`. JSON load and Draft meta-validation are separate checks. |
| Targeted UID JSON Schema fixtures | PASS — valid 5/5, invalid 8/8 rejected | Python `Draft202012Validator` against `AuthUid`; covers empty, slash, embedded slash, `.`, `..`, `__reserved__`, `__id0__`, 129-character UID and 128-code-point boundary. Does not prove UTF-8 byte or malformed-surrogate Runtime checks. |
| Runtime preflight and transactionEntryCount=0 proof | NOT RUN / current PR #38 audit FAIL | Public resolver starts transaction before complete document ID validation; see contract §9.1 |
| JSON Schema boundary: malformed surrogate / UTF-8 byte count | EXPECTED SCHEMA LIMITATION; Runtime NOT RUN | JSON Schema accepts a lone-surrogate Python string and a 376-emoji (1,504-byte) generic segment because schema string length is code points, not UTF-8 bytes. Runtime MUST reject malformed UTF-16 and >1,500 UTF-8 bytes before Transaction. For Auth UID, maxLength=128 code points implies at most 512 UTF-8 bytes, but Runtime must still enforce the explicit byte rule. |
| owner_user_id canonical-format JSON Schema fixtures | PASS — 16/16 canonical final characters accepted; 48/48 noncanonical final characters rejected | Exact 48-char `usr1_` + 43-char unpadded Base64URL pattern; final character restricted to `AEIMQUYcgkosw048`, enforcing canonical trailing pad bits. Runtime HMAC output validation NOT RUN. |
| UUIDv4 JSON Schema fixtures | PASS — valid 1/1, invalid 3/3 rejected; caller-supplied runtime NOT RUN | Exact schema pattern enforces canonical lowercase UUIDv4, version nibble 4 and variant 8/9/a/b. D-05 generator is UUIDv4, but caller-supplied requestId runtime validation remains unverified. |
| last_error_code schema/source regex alignment | PASS | JSON Schema `^[A-Z0-9_]{1,64}$`, minLength 1/maxLength 64; D-05 `SAFE_REASON` exact same predicate. Runtime implementation NOT RUN. |
| Master MFA outside retryable transaction | SOURCE REVIEW PASS | D-05 service invokes assertMasterMfa before requests.claim; not proof of deployed Writer |
| FAILED lease fencing / atomic two-document rollback | NOT RUN / existing D-05 service gap | Current D-05 finally release omits generation; atomic Writer is not implemented |
| Demo Firestore Emulator provisioning transaction tests | NOT RUN | No Provisioning Writer is authorized or present in this task |
| Production Firebase / Firestore data | NOT RUN by design | No Production endpoints accessed or writes made |

The PR #38 prior CI evidence is not evidence for the new UID preflight cases or FAILED cleanup transaction contract. 06_3 must independently execute the above on the exact implementation SHA when 03_4 and 05 complete their code changes. Do not reuse prior 182 PASS or other branch counts as results for this plan.

No tests are automatically claimed passed by the plan. 06_3 independently verifies exact tested SHA and updates the official Test Matrix under its existing governance.
