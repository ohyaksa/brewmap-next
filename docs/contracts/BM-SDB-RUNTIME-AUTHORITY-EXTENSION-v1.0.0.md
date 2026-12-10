# BM-SDB Runtime Authority Extension v1.0.0
- Document ID: BM-SDB-RAE-1.0.0
- Extension: BM-SDB Runtime Authority Extension
- Version: 1.0.0
- Status: **DRAFT — 00_10 physical path family approved; field contract submitted for 03_4 joint review**
- Decision authority: BM-00-DEC-20261128-TIMER-FREE-001
- Related baseline: DB Design v2.4 / BM-SDB Schema v1.1.0 / DEC-07 / DEC-09 / DEC-10 / DEC-11
- Owners: 02 Database & Function Design + 03_4 BM Next Engine
- Runtime: Cloudflare Workers Free + Cloud Firestore REST API (Firebase Spark free quota)

## 1. Compatibility and scope

This extension is additive and versioned independently. It does not edit, reinterpret, rename or replace DB Design v2.4 or BM-SDB Schema v1.1.0.

It defines runtime-owned Timer Lifecycle storage and one shared HostSessionGate under an existing BrewSession. It does not add Timer lifecycle values to `BrewSession.session_status`, `BrewSession.execution_events`, `BrewSession.plan_snapshot`, RecipeVersion pour events, or any Coffee Note entity.

The extension is not a new top-level logical entity area. Its physical records are scoped to the authoritative BrewSession document. The actual Session document ID and the source locator for BrewSession MUST be obtained from the approved existing BrewSession mapper; the ID MUST NOT be reconstructed from user input, bean IDs, recipe IDs, or renderer data.

## 2. Approved path family

The following paths are approved by 00_10 as the path family. `{sessionId}` means the exact ID of the existing BrewSession Firestore document.

| Logical record | Physical document/collection | Cardinality |
|---|---|---|
| TimerLifecycle Head | `brew_sessions/{sessionId}/timer_lifecycle/current` | 0..1 |
| TimerLifecycleEvent | `brew_sessions/{sessionId}/timer_lifecycle_events/{sequenceKey}` | 0..N, append-only |
| TimerOperation | `brew_sessions/{sessionId}/timer_operations/{operationKey}` | 0..N, durable |
| HostSessionGate | `brew_sessions/{sessionId}/host_session_gate/current` | 0..1 shared gate |

The Timer path strings above do not authorize any change to the existing BrewSession parent collection or its fields. The parent locator must be verified against the existing deployed/logical schema source before adapter wiring.

## 3. Encoding and key rules

### 3.1 Session path segment

- `sessionId` is the exact authoritative BrewSession document ID.
- Reject empty values, values containing a literal slash, path traversal aliases, or IDs that do not round-trip through the approved Firestore document-name mapper.
- URL construction MUST percent-encode each document path segment independently. It MUST NOT percent-encode the entire slash-delimited document name as one segment.

### 3.2 Event sequence key

- The event document key is `s` followed by the positive sequence number rendered as exactly 16 ASCII decimal digits, left-padded with zeroes.
- Format: `s{sequence.padStart(16, "0")}`.
- Example: sequence 1 → `s0000000000000001`.
- Valid sequence range: 1 through `Number.MAX_SAFE_INTEGER` (9,007,199,254,740,991).
- Reject zero, negative, non-integer, unsafe integer, non-decimal or wrong-length keys.
- The stored `sequence` field remains a Firestore integer. The key is a deterministic locator, not a substitute for validating the field value.
- Do not reuse a sequence key. Events are append-only.

### 3.3 Operation key

- The operation document key is `op1_` plus unpadded base64url encoding of the UTF-8 bytes of the exact operationId.
- Encoding alphabet: `A-Z a-z 0-9 - _`; no `=` padding.
- Decoding MUST round-trip to the exact original UTF-8 string. No trimming, case-folding or Unicode normalization is permitted.
- Enforce a maximum operationId UTF-8 length of 1,100 bytes so the encoded Firestore document key remains below the 1,500-byte document-ID limit.
- Reject an empty operationId, malformed Unicode/encoding, slash-containing raw IDs only if the raw value is being used directly as a path (the encoded key itself contains no slash), and any non-round-tripping encoding.
- The raw operationId is also stored in the document and must exactly match the decoded path key.

### 3.4 Fixed document IDs

The Head and Gate document IDs are both the literal ASCII string `current`.

## 4. Common field conventions

- Field names in this extension use `snake_case`.
- Strings are UTF-8.
- Integer time values are UTC milliseconds since Unix epoch, stored as Firestore `integerValue` and checked as non-negative safe integers.
- Sequence, gate revision and elapsed values are non-negative/positive Firestore integer values as specified below; unsafe JS integers are rejected.
- Nullable values are explicitly present as Firestore `nullValue`, not omitted.
- No client-provided time, renderer frame time, local timer tick or local pending-write timestamp is an authority field.
- All records carry `extension_id = "BM-SDB-RAE"` and `extension_version = "1.0.0"`.
- `owner_actor_id` identifies the Actor already referenced by `BrewSession.owner_actor_id`. It is not Auth UID and not `owner_user_id`.
- `brew_session_id` is the exact parent document ID. It must equal the parent segment `{sessionId}`.

## 5. TimerLifecycle Head

Path: `brew_sessions/{sessionId}/timer_lifecycle/current`

| Field | Type | Required | Rule |
|---|---|---:|---|
| `extension_id` | string | yes | Exact constant `BM-SDB-RAE` |
| `extension_version` | string | yes | Exact constant `1.0.0` |
| `brew_session_id` | string | yes | Exact parent Session ID |
| `owner_actor_id` | string | yes | Must equal verified Session owner Actor |
| `authority` | string | yes | Exact value `SERVER_CONFIRMED` |
| `status` | string enum | yes | `IDLE`, `RUNNING`, `PAUSED`, `STOPPED` |
| `last_sequence` | integer | yes | 0 for empty lifecycle; otherwise matches final Event sequence |
| `elapsed_before_current_run_ms` | integer | yes | Non-negative safe integer |
| `running_since_server_utc_ms` | integer or null | yes | Set only when RUNNING |
| `last_confirmed_server_utc_ms` | integer or null | yes | Null only before first Event |
| `updated_at_server_utc_ms` | integer | yes | Worker UTC used for the latest committed Head change |

There is no Head document before the first lifecycle transition. Empty history is represented by missing Head and authoritative sequence watermark 0. The first successful START creates Head sequence 1.

## 6. TimerLifecycleEvent

Path: `brew_sessions/{sessionId}/timer_lifecycle_events/{sequenceKey}`

| Field | Type | Required | Rule |
|---|---|---:|---|
| `extension_id` | string | yes | Exact constant `BM-SDB-RAE` |
| `extension_version` | string | yes | Exact constant `1.0.0` |
| `brew_session_id` | string | yes | Exact parent Session ID |
| `owner_actor_id` | string | yes | Must equal verified Session owner Actor |
| `event_id` | string | yes | Server-generated unique identity |
| `sequence` | integer | yes | Positive, contiguous, equals decoded sequenceKey |
| `event_type` | string enum | yes | `START`, `PAUSE`, `RESUME`, `STOP` |
| `server_confirmed_at_utc_ms` | integer | yes | Fresh Worker UTC sampled in current transaction attempt |
| `authority` | string | yes | Exact value `SERVER_CONFIRMED` |
| `operation_id` | string | yes | Exact TimerOperation raw operationId |

The event is immutable after commit. Event history must be read completely from sequence 1 through the Head watermark and replayed using the existing Timer Core reducer. Sorting or reordering may use the validated integer sequence; missing events, gaps, duplicates, malformed records or timestamp regression return UNVERIFIED and no write.

## 7. TimerOperation

Path: `brew_sessions/{sessionId}/timer_operations/{operationKey}`

| Field | Type | Required | Rule |
|---|---|---:|---|
| `extension_id` | string | yes | Exact constant `BM-SDB-RAE` |
| `extension_version` | string | yes | Exact constant `1.0.0` |
| `brew_session_id` | string | yes | Exact parent Session ID |
| `owner_actor_id` | string | yes | Verified Session owner Actor |
| `operation_id` | string | yes | Exact original operationId; equals decoded operationKey |
| `canonical_request` | string | yes | Exact versioned canonical request from 03_4 |
| `request_fingerprint` | string | yes | Lowercase 64-character SHA-256 hex |
| `command` | string enum | yes | `START`, `PAUSE`, `RESUME`, `STOP` |
| `expected_sequence` | integer | yes | Non-negative safe integer |
| `result` | map | yes | Exact durable 03_4 operation result, including Event |
| `committed_at_server_utc_ms` | integer | yes | Same transaction-attempt Worker UTC used in the committed result |

Lookup scope is authenticated Actor + Session + operationId. Operation lookup precedes expectedSequence comparison. Same key plus same canonical request returns the exact stored result; same key plus a different canonical request returns `OPERATION_ID_CONFLICT`. The committed Operation is immutable and has no TTL or expiry field.

## 8. Shared HostSessionGate

Path: `brew_sessions/{sessionId}/host_session_gate/current`

The Gate is shared by Host Session actions and Timer START. It is not a Timer-only lock or an independent Timer lock. A Host Cancel writer and Timer START writer MUST read and write this exact document in the same Firestore transaction boundary.

### 8.1 Fields aligned with the 03_4 logical Gate contract

| Field | Type | Required | Rule |
|---|---|---:|---|
| `extension_id` | string | yes | `BM-SDB-RAE` |
| `extension_version` | string | yes | `1.0.0` |
| `brew_session_id` | string | yes | Exact parent Session ID |
| `owner_actor_id` | string | yes | Verified Session owner Actor; maps to 03 `ownerScopeId` |
| `gate_revision` | integer | yes | Initial Host-created OPEN Gate is revision 0; increments exactly 1 per committed winner transition |
| `status` | string enum | yes | `OPEN`, `START_COMMITTED`, `CANCEL_COMMITTED` |
| `winner_kind` | string or null | yes | `TIMER_START`, `HOST_CANCEL`, or null while OPEN |
| `winning_operation_id` | string or null | yes | Winning command's exact operation ID; null while OPEN |
| `request_fingerprint` | string or null | yes | Lowercase SHA-256 fingerprint; null while OPEN |
| `committed_at_server_utc_ms` | integer or null | yes | Trusted Worker UTC for the winning action; null while OPEN |
| `result` | map or null | yes | Exact durable winner result; null while OPEN |

The physical fields map directly to the 03 logical Gate DTO: owner_actor_id → ownerScopeId, brew_session_id → sessionId, status → status, winner_kind → winnerKind, winning_operation_id → winningOperationId, request_fingerprint → requestFingerprint, committed_at_server_utc_ms → committedAtMs, result → result.

An OPEN Gate MUST be created by the trusted Host/BrewSession creation boundary as part of the Session initialization flow. A missing Gate is NOT an implicit OPEN state and MUST return UNVERIFIED / no-write. Timer START must never create or initialize the Gate. This follows the 03_4 logical contract: missing, unreadable, malformed, wrong-Owner or wrong-Session Gate is unavailable and fails closed.

### 8.2 Shared state machine aligned with 03_4

| Current state | Command | Next state | Result |
|---|---|---|---|
| OPEN | Timer START | START_COMMITTED | Timer START may commit Gate + Head/Event/Operation atomically |
| OPEN | Host Cancel | CANCEL_COMMITTED | Pre-start Host Cancel wins; Timer START is rejected |
| START_COMMITTED | Host pre-start Cancel | unchanged | Reject as TIMER_START_WON; a distinct post-start Host interruption is governed by separate Host rules and does not rewrite the Gate winner |
| CANCEL_COMMITTED | Timer START | unchanged | Reject as HOST_CANCEL_WON; no Timer write |
| START_COMMITTED | Timer PAUSE / RESUME / STOP | unchanged | Timer lifecycle transition may proceed; Gate retains the original winner |
| CANCEL_COMMITTED | Host Cancel exact replay | unchanged | Return the original Host Cancel result |
| CANCEL_COMMITTED | Host Cancel different operation | unchanged | Reject; a different Cancel cannot replace the winner |
| START_COMMITTED | Timer START exact replay | unchanged | Return the original Timer START result |
| START_COMMITTED | Timer START different operation | unchanged | Reject; a different START cannot replace the winner |

Only the first successful Firestore Commit wins the initial START/Cancel race. A transaction conflict must restart the whole attempt, reread the same Gate, and reevaluate the winner. The Host Cancel implementation is not considered integrated until its actual writer uses this exact Gate document in the same Firestore transaction boundary. If Host Cancel can bypass the Gate, Timer START remains blocked.

Gate transition order is established by successful Firestore transaction commit, not by comparing duplicated Gate timestamps. Timer event UTC remains authoritative in Timer Event/Head/Operation records. Host Cancel's own authoritative time remains owned by the Host transition contract. A post-start Host interruption is not a second Gate transition and must not rewrite START_COMMITTED as CANCEL_COMMITTED.

### 8.3 02 HostSessionGate transaction helper

02 provides `createFirestoreRestHostSessionGateTransactionPort()` in `tools/timer-authority/src/firestore-rest-timer-persistence.mjs` for the BrewSession service to consume.

- `stageOpenGate({ transaction, sessionId, sessionDocumentId, ownerScopeId })`: stages the initial OPEN Gate with revision 0 and create-only precondition. The caller MUST pass the exact transaction that also creates the BrewSession document and the verified physical document ID.
- `stageHostCancel({ transaction, sessionId, sessionDocumentId, ownerScopeId, operationId, requestFingerprint, committedAtMs, result })`: reads the Gate under the verified physical BrewSession document ID in the caller's transaction, invokes the 03_4 pure Gate evaluator using the logical Session ID, and stages CANCEL_COMMITTED only when Host Cancel wins.
- Exact Host Cancel replay returns the stored Gate result without another Gate write. If Timer START won, Host Cancel is rejected as TIMER_START_WON.
- Both helpers require a caller-owned transaction and never start or commit a separate transaction. Host Cancel's own domain event/result and any related Host state must be committed by the caller in this same transaction.
- The Timer adapter separately requires `resolveBrewSessionDocumentIdInTransaction()` to return `{ mappingVerified: true, sessionId, brewSessionId, documentId, ownerActorId }`. The physical document ID is used for Firestore paths; the logical Session ID is retained in the 03_4 service and Gate DTO. The adapter does not assume these IDs are identical.
- Missing Gate, wrong scope, malformed Gate, invalid operation or time fails closed. Timer START remains disabled until the actual Host/BrewSession writer integration is verified.

These helpers are a reusable persistence capability, **not evidence that the production Host/BrewSession writer is already connected**. The responsible Host service owner and actual writer integration remain outstanding.

## 9. Transaction and consistency requirements

Every Timer command uses one Firestore REST read-write transaction:

1. Verify Firebase ID Token and resolve trusted Auth UID.
2. Resolve unique Crosswalk forward/reverse mapping, ACTIVE USER_ACCOUNT and one-to-one Actor identity. If these mappings cannot be proven, stop before Timer write.
3. Resolve the logical Session ID to the actual BrewSession document ID using an injected, transaction-scoped locator; require explicit proof of the `sessionId` ↔ `brewSessionId` relation and revalidate exact `BrewSession.owner_actor_id` in the same Firestore transaction. Never assume the logical Session ID is the Firestore document ID.
4. Read TimerOperation before validating expectedSequence.
5. Read Head, complete Event history and HostSessionGate from the transaction snapshot.
6. Check full history, watermark, owner/session scope, Gate state and lifecycle transition.
7. Sample a fresh Worker UTC value in this transaction attempt; reject regression.
8. Stage the shared Gate transition (START only), Event create, Head upsert and Operation create.
9. Commit all writes once. No partial write is permitted.

All Firestore reads must precede the first write in the REST transaction. On ABORTED/conflict, begin a new transaction, rerun all reads and logic, and sample new UTC. Do not reuse the old transaction ID, reads or timestamp. Limit retries and fail closed when exhausted.

The service account OAuth identity must have only the minimum Firestore permissions needed for the approved documents. No private key or OAuth token is returned to the browser. No reliance on client Security Rules alone is acceptable for server OAuth writes.

## 10. Retention and deletion

- No TTL field or managed TTL policy is permitted.
- Timer Event and Operation records remain while their BrewSession exists.
- Deleting the parent BrewSession document does not authorize deleting its subcollections. Firestore does not automatically cascade-delete subcollections when a parent document is deleted; application cleanup must not add such a cascade.
- Parent deletion/archive and any explicit Timer subtree deletion require a separate 00_10 decision.
- Use existing DB Safety Core JSON export/restore verification. Paid Firestore Backup, Restore, PITR and managed TTL are excluded.

## 11. Runtime and free-quota constraints

Cloudflare Workers Free currently documents 100,000 HTTP requests/day, 10 ms CPU/request, 128 MB memory and 50 subrequests/request. Cloud Firestore Standard free tier currently documents 1 GiB data, 50,000 document reads/day, 20,000 writes/day, 20,000 deletes/day and 10 GiB/month outbound transfer. These are shared quotas and not BrewMap-reserved capacity.

- Route failure mode MUST be fail closed.
- Exceeding quota, CPU limit, OAuth failure, unknown Firestore outcome, 429, resource exhaustion or 5xx MUST NOT return `SERVER_CONFIRMED`.
- No auto-billing or paid fallback.
- The actual request flow must record and minimize the count of Firestore document reads/writes and REST subrequests.
- Full-history replay has unbounded read growth over the lifetime of a Session. Do not silently add checkpoint/truncation; raise a separate design proposal if measured free quota or Worker transaction limits make it unsuitable.

## 12. Logical-to-physical 03_4 mapping

| 03_4 logical property | Extension field |
|---|---|
| `event.sessionId` | `brew_session_id` |
| `event.eventId` | `event_id` |
| `event.sequence` | `sequence` |
| `event.type` | `event_type` |
| `event.serverConfirmedAtMs` | `server_confirmed_at_utc_ms` |
| `event.authority` | `authority` |
| `operation.operationId` | `operation_id` |
| `operation.canonicalRequest` | `canonical_request` |
| `operation.requestFingerprint` | `request_fingerprint` |
| `head.status` | `status` |
| `head.lastSequence` | `last_sequence` |
| `head.elapsedBeforeCurrentRunMs` | `elapsed_before_current_run_ms` |
| `head.runningSinceServerUtcMs` | `running_since_server_utc_ms` |
| `head.lastConfirmedServerUtcMs` | `last_confirmed_server_utc_ms` |

The adapter translates these extension fields into the existing 03_4 logical DTO. It does not change 03_4 public service method names or Timer Core reducer semantics.

## 13. Verification and evidence requirements

The 06_3 test suite must separate:

- **Mock/Unit:** field serializers, key encoding, JWT claim/signature logic with test key, REST request composition, transaction staging/rollback and reducer behavior.
- **Firestore Emulator:** actual REST transaction begin/read/query/commit, event/head/operation/gate atomicity, transaction contention, owner isolation, replay, response-loss recovery, no TTL, parent deletion non-cascade.
- **Workers runtime:** actual Worker isolate with mocked and Emulator-backed endpoints, verified JWT, OAuth exchange, request CPU usage, subrequest count, memory and 10 ms CPU behavior.
- **Remote non-Production verification:** Cloudflare test Worker deployment only if a non-Production test environment can be used without any billing plan upgrade and without connecting to Production Firestore. Record platform-reported CPU and quota behavior. No Production deployment is authorized by this document.

A local unit test or a green Emulator test alone is not evidence of Cloudflare Free 10 ms CPU compliance.

### Current CI evidence (PR #18 Draft)

- GitHub Actions run [#46147799653](https://github.com/ohyaksa/brewmap-next/actions/runs/46147799653) passed on PR #18 code head `9cfbc5124f09528121e07978922a04049c61f57c`: 26 Mock/Unit tests and 3 Firestore REST Emulator integration tests, 0 failures.
- The Unit suite stages the current 03_4 Timer Authority Service and HostSessionGate source at exact commit `995a174f58c02ded92dfa0b0a34c5798db0e71a2`; it tests START / PAUSE / RESUME / STOP through the actual 03 service and 02 REST adapter.
- The Worker Emulator suite uses the actual 03_4 service. It verifies parent BrewSession + initial OPEN Gate creation in one REST transaction, START/readback, competing START single-winner behavior, and Host Cancel helper mutation followed by pre-start Timer START rejection.
- GitHub Actions run [#46147799696](https://github.com/ohyaksa/brewmap-next/actions/runs/46147799696) passed the existing DB Safety Core regression: 82 Unit tests and 2 Auth/Firestore Emulator tests, 0 failures.
- Test Auth/OAuth, Owner/Actor resolver and Session locator remain synthetic fixtures. These results do not prove production identity mapping, actual Host service writer integration, or live Cloudflare Worker CPU.

## 14. Blockers and required joint review

1. 02 must verify the actual physical locators and field mappers for Crosswalk, USER_ACCOUNT, Actor and BrewSession, including the logical Session ID ↔ physical BrewSession document ID relation. The injected Owner/Actor and Session locator ports are only fail-closed seams until source-backed mapping evidence exists.
2. 03_4/Host must confirm that Host/BrewSession creation initializes one OPEN Gate and the Host Cancel writer updates the same Gate in the same Firestore transaction. The Timer adapter uses the 03_4 pure Gate evaluator; the production Host writer is not yet proven integrated.
3. The actual 03_4 Timer Authority Service is now used in the 02 Unit and Worker Emulator suites. End-to-end verification with the verified real Owner/Actor resolver remains outstanding.
4. A Firebase service-account key in Cloudflare Secrets is a privileged credential. Its minimum IAM permission and key rotation/revocation procedure must be documented before remote verification.
5. Cloudflare Workers Free and Firestore Spark quotas are shared; no guaranteed capacity is claimed. Actual Cloudflare Free 10 ms CPU, memory and subrequest measurements remain UNVERIFIED.

## 15. Change control

This extension version is additive. Do not modify BM-SDB Schema v1.1.0, DB Design v2.4, DEC decisions, BrewSession semantics, localStorage records or existing production data. Any incompatible change requires a new extension version and explicit 00_10 approval.

No Production Rules, Indexes, Firebase data, migrations, merges or deployments are authorized by this extension.


## 2026-12-10 — BM-DEC-OWNER-001 account ownership amendment (development candidate v1.1.0)

The preceding v1.0.0 field definitions remain the exact historical contract. Under the approved existing-account ownership simplification, new BrewSessions use `owner_user_id`; their four runtime child types carry **exactly** `owner_user_id` equal to the parent, never `owner_actor_id`, and `extension_version = "1.1.0"`. Existing Actor-owned sessions and their children retain v1.0.0 and the original `owner_actor_id` values, paths, event keys, operation keys, fingerprints and ordering. An active account may access such historical sessions only through its unique verified stored legacy reference; no Actor master document is required and no replacement identity is issued. Readers reject mixed owner fields, version/field mismatch, mismatched parent/child owner, malformed or incomplete histories. The same atomic Gate/Head/Event/Operation and Cancel-versus-Start contracts apply. No migration or rewriting of existing runtime records is authorized. Production activation remains separately gated; this amendment records the isolated implementation contract and requires same-commit CI and recovery evidence before release.
