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

### 8.1 Proposed fields for 03_4 joint approval

| Field | Type | Required | Rule |
|---|---|---:|---|
| `extension_id` | string | yes | `BM-SDB-RAE` |
| `extension_version` | string | yes | `1.0.0` |
| `brew_session_id` | string | yes | Exact parent Session ID |
| `owner_actor_id` | string | yes | Verified Session owner Actor |
| `gate_revision` | integer | yes | Starts at 1; increments by exactly 1 per committed Gate transition |
| `start_cancel_state` | string enum | yes | `OPEN`, `START_COMMITTED`, `CANCELLED_BEFORE_START`, `CANCELLED_AFTER_START` |
| `timer_start_operation_id` | string or null | yes | Present after START wins |
| `host_cancel_operation_id` | string or null | yes | Present after Host Cancel wins or follows START |

A missing Gate document is a virtual `OPEN` state at revision 0. The first Start or Host Cancel must create the single Gate document using an `exists=false` precondition. Competing first writers therefore contend on the same document; only one first commit can succeed.

### 8.2 Proposed shared state machine — requires 03_4 co-review

| Current state | Command | Next state | Result |
|---|---|---|---|
| Missing / OPEN | Timer START | START_COMMITTED | Timer START may commit with Head/Event/Operation |
| Missing / OPEN | Host Cancel | CANCELLED_BEFORE_START | Pre-start cancellation wins; Timer START is rejected |
| START_COMMITTED | Host Cancel | CANCELLED_AFTER_START | Start remains the winner; Host action is interpreted as post-start interruption/cancellation under Host rules |
| CANCELLED_BEFORE_START | Timer START | unchanged | Reject; no Timer write |
| CANCELLED_AFTER_START | Timer START | unchanged | Reject; no second start |
| START_COMMITTED | Timer PAUSE / RESUME / STOP | unchanged | Timer lifecycle transition may proceed; Gate retains the original race winner |
| CANCELLED_BEFORE_START | Host Cancel retry | unchanged | Host idempotency must return prior Host result |
| CANCELLED_AFTER_START | Host Cancel retry | unchanged | Host idempotency must return prior Host result |

Only the first successful Firestore Commit wins the initial START/Cancel race. A transaction conflict must restart the whole attempt and reread this Gate. The Host Cancel implementation is not considered integrated until 03_4/Host owner confirms that its actual Cancel writer uses this same transaction and Gate path. If Host Cancel can bypass the Gate, Timer START remains blocked.

Gate transition order is established by the successful Firestore transaction commit, not by comparing duplicated Gate timestamps. Timer event UTC remains authoritative in the Timer Event/Head/Operation records. Host Cancel's own authoritative time remains owned by the Host transition contract. The proposed state names and fields are an implementation contract candidate submitted jointly by 02/03_4; they do not change any existing BrewSession field or Host lifecycle meaning. Any change from the existing Host state model must be represented as a mapping rather than overwriting existing fields.

## 9. Transaction and consistency requirements

Every Timer command uses one Firestore REST read-write transaction:

1. Verify Firebase ID Token and resolve trusted Auth UID.
2. Resolve unique Crosswalk forward/reverse mapping, ACTIVE USER_ACCOUNT and one-to-one Actor identity. If these mappings cannot be proven, stop before Timer write.
3. Revalidate identity mapping and exact `BrewSession.owner_actor_id` inside the same Firestore transaction used for the lifecycle write.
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

## 14. Blockers and required joint review

1. 02 must verify the actual physical locators and field mappers for Crosswalk, USER_ACCOUNT, Actor and BrewSession. Until then, Timer writes remain fail-closed.
2. 03_4 must review the Gate fields and state transitions in §8.2 and confirm how the post-start Host Cancel transition integrates with Host state.
3. The existing Timer Authority Service's in-memory tests do not prove Firestore REST persistence. A REST transaction adapter and Emulator tests are still required.
4. A Firebase service-account key in Cloudflare Secrets is a privileged credential. Its minimum IAM permission and key rotation/revocation procedure must be documented before remote verification.
5. Cloudflare Workers Free and Firestore Spark quotas are shared; no guaranteed capacity is claimed.

## 15. Change control

This extension version is additive. Do not modify BM-SDB Schema v1.1.0, DB Design v2.4, DEC decisions, BrewSession semantics, localStorage records or existing production data. Any incompatible change requires a new extension version and explicit 00_10 approval.

No Production Rules, Indexes, Firebase data, migrations, merges or deployments are authorized by this extension.
