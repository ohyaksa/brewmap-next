# BM-02 Timer Authority Physical Mapping & Server Runtime Proposal

- Document ID: BM-02-TIMER-AUTHORITY-PHYSICAL-PROPOSAL-20261128-001
- Version: v0.2
- Owner: 02 DB / Firebase
- Request: BM-03_4-REQ-20261128-02-TIMER-AUTHORITY-002
- Related: BM-03 Timer Authority Service Port; DEC-07 / DEC-09 / DEC-10 / DEC-11
- Repository baseline: `feat/02-database-safety-core-20261128`
- Status: **00_10 DECISION APPROVED — implementation in progress; extension field contract submitted for joint 03_4 review**
- Safety: No Schema, DB Design, DEC, Production Firebase, Rules, Indexes, or live data changes are made by this proposal.

## 1. Executive determination

The existing 02 DB Safety Core is reusable for identity resolution, Firestore adapter conventions, canonical idempotency guards, schema validation, and Emulator test structure. It is not yet a server-authoritative Timer persistence implementation.

The 03_4 Timer Authority Service is reusable as the orchestration/domain boundary. Its current transaction port requires `assertSessionOwner() → { authorized, ownerScopeId }`, `readOperation()`, `readConsistentLifecycle()`, `readHostSessionGate()`, and `commitLifecycleTransition({ event, head, operation, gateTransition })`. PR #18 now implements this exact port shape and tests it against the actual 03_4 service.

A real production-capable Firestore adapter cannot be safely completed from the current approved source because the repository does not contain:
1. an existing shared Host/Session Start-Cancel Gate implementation or its physical locator;
2. a server-side Firebase Admin / Functions runtime;
3. an approved mapping from Auth UID -> owner_user_id -> BrewSession.owner_actor_id;
4. approved Timer Head / Lifecycle Event / Operation physical locators and field mapping.

The current work therefore advances the design to a concrete proposal, preserves all current contracts, and identifies the exact decisions required before physical adapter code can be safely connected.

## 2. Repository evidence and status

### 2.1 02 reusable components

On `feat/02-database-safety-core-20261128`:
- `tools/database/src/firebase-auth-adapter.js`: Firebase modular Auth adapter; outward identity is UID only.
- `tools/database/src/firestore-adapters.js`: injected-locator Firestore IdentityCrosswalk / USER_ACCOUNT readers and owner-scoped CRUD.
- `tools/database/src/firestore-auth-service-adapters.js`: bridges bidirectional Crosswalk and USER_ACCOUNT reader to the existing Auth account-state contract.
- `tools/database/src/owner-context.js`: resolves UID -> exactly one Crosswalk -> reverse uniqueness -> USER_ACCOUNT; protected data access is ACTIVE-only.
- `tools/database/src/firestore-idempotency.js`: atomic idempotent create for an already-approved document locator and stable ID. It does not create an Operation collection.
- `tools/database/firebase.emulator.json`: Auth and Firestore emulator configuration using `demo-brewmap-next`.
- `tools/database/firestore.rules`: emulator deny-all safety baseline.
- `tools/database/firestore.indexes.json`: empty index list pending verified query requirements.

These are implemented adapter patterns, not a confirmed Timer physical mapping. The existing Firestore adapters use the Firebase modular client SDK; they are not a trusted server-side Admin transaction adapter.

### 2.2 03_4 reusable components

On `feat/03-timer-core-20261128`:
- `tools/timer-authority/src/timer-authority-service.mjs`
- `tests/brewmotion/timer-authority-service.test.mjs`
- `docs/development/BM-03-TIMER-AUTHORITY-SERVICE-PORT-20261128-001.md`

The service already enforces:
- authenticated Owner resolution is injected and caller-supplied owner IDs are not trusted;
- Session ownership is asserted before operation resolution;
- operation lookup occurs before expected-sequence validation;
- the canonical request is versioned and SHA-256 fingerprinted;
- complete lifecycle history, sequence watermark, and Head are replay-validated;
- trusted server UTC is mandatory; client clock fallback is absent;
- START fails closed if the shared existing Host Gate port is absent or rejects;
- Event + Head + Operation outcome and the staged Gate claim must be committed atomically;
- exact replay returns the prior durable result; changed request reuse conflicts.

Its twelve current tests use an in-memory transaction adapter. They are not evidence of Firestore transaction or Emulator persistence.

### 2.3 Explicit findings

| Area | Status | Evidence |
|---|---|---|
| Host/Session Start-Cancel Gate code | NOT FOUND | No implementation or symbol located in the checked repository branches |
| Shared Start/Cancel transaction owner | NOT FOUND | No server transaction owner / Gate writer located |
| Firebase client Auth adapter | FOUND | 02 branch source above |
| Firebase Admin / Functions runtime | NOT FOUND | No Functions source/runtime dependency; root firebase.json contains Hosting only |
| Auth UID -> owner_user_id resolver core | FOUND | 02 owner-context and Crosswalk reader |
| owner_user_id -> BrewSession.owner_actor_id | UNVERIFIED | No approved Actor mapping or physical resolver found |
| BrewSession schema owner field | FOUND | Schema v1.1.0 requires owner_actor_id; it is not Auth UID or owner_user_id |
| Timer Head physical path | NOT FOUND | No approved locator |
| Timer Lifecycle Event physical path | NOT FOUND | No approved locator |
| Timer Operation physical path | NOT FOUND | No approved locator |
| Existing execution_events writer | NOT FOUND | No approved Host execution writer in the checked repository |

Repository references:
- [02 DB Safety PR #3](https://github.com/ohyaksa/brewmap-next/pull/3)
- [03 Timer Authority PR #12](https://github.com/ohyaksa/brewmap-next/pull/12)
- [02 Firebase adapter sources](https://github.com/ohyaksa/brewmap-next/tree/feat/02-database-safety-core-20261128/tools/database/src)
- [03 Timer Authority service](https://github.com/ohyaksa/brewmap-next/blob/feat/03-timer-core-20261128/tools/timer-authority/src/timer-authority-service.mjs)

## 3. Existing Schema and DEC boundaries

1. DB Design v2.4 remains unchanged, including its nine top-level logical areas.
2. BM-SDB Schema v1.1.0 remains unchanged and is not silently extended by this proposal.
3. BrewSession retains its existing meaning and required fields.
4. `BrewSession.session_status` is not a Timer lifecycle store. Its Schema type is string and it has no approved Timer enum.
5. `BrewSession.execution_events` remains actual extraction execution observation facts. Timer START / PAUSE / RESUME / STOP must never be written there.
6. TimerLifecycle and TimerLifecycleEvent remain separate from Confirmed Pour Event.
7. Renderer Pour Observation remains transient until Host/Execution Authority confirms it.
8. DEC-10 Start/Cancel ordering remains: both commands must contend on one shared server-authoritative gate; the first successful committed transaction wins.
9. DEC-10 Idempotency remains Owner + Operation scoped; lookup precedes sequence checking; same key/same request returns the exact prior outcome; same key/different request conflicts; no short TTL is assumed.
10. No Security Rules / Indexes / Production deployment or live user-data operations are included.

## 4. Approved Session-scoped logical-to-physical mapping

### 4.1 Recommended candidate: Session-scoped subcollections

00_10 approved the existing top-level `brew_sessions` domain and Session-scoped Timer paths. Place the three Timer responsibilities beneath the owning BrewSession document:

| Logical responsibility | Candidate Firestore location | Purpose |
|---|---|---|
| TimerLifecycle Head | `brew_sessions/{sessionId}/timer_lifecycle/current` | One current-state serialization record and sequence watermark |
| TimerLifecycleEvent | `brew_sessions/{sessionId}/timer_lifecycle_events/{sequenceKey}` | Append-only confirmed lifecycle history |
| TimerOperation | `brew_sessions/{sessionId}/timer_operations/{operationId}` | Durable idempotency request identity and exact result |

These locations are the 00_10-approved path family for Runtime Authority Extension v1.0.0. Their exact use still depends on verifying the existing BrewSession document locator and document ID mapping.

Why this option is preferred:
- keeps Timer data physically scoped to its BrewSession;
- avoids a new top-level logical data area;
- gives each Session its own event and operation namespace;
- allows the Head document to serialize concurrent state transitions;
- allows the existing Session document to remain semantically unchanged.

### 4.2 Candidate field responsibilities

**TimerLifecycle Head**
- Session identity reference;
- current Timer status;
- last committed sequence watermark;
- accumulated elapsed milliseconds for completed RUNNING intervals;
- running interval start UTC when RUNNING;
- most recent committed lifecycle UTC.

**TimerLifecycleEvent**
- Session identity;
- event identity;
- contiguous positive sequence;
- command/type: START / PAUSE / RESUME / STOP;
- server-confirmed UTC milliseconds;
- operation identity;
- server-authority marker/version.

**TimerOperation**
- operation ID;
- verified owner scope and Session scope;
- canonical request and SHA-256 fingerprint;
- command and expected sequence;
- exact durable confirmed result, including event identity and sequence;
- committed server UTC.

No field names above are approved Schema properties. The exact representation must be reviewed against the unchanged Schema baseline and then approved by 00_10 as an additive, versioned extension. The current v1.1.0 artifact must remain immutable.

### 4.3 Rejected mappings

Do not store Timer state in:
- `BrewSession.session_status`;
- `BrewSession.execution_events`;
- `BrewSession.plan_snapshot`;
- RecipeVersion pour_events;
- localStorage or client pending writes as authority.

These mappings either change existing meanings or elevate non-authoritative state.

## 5. Server runtime — approved Cloudflare Workers Free boundary

### 5.1 Runtime decision

Firebase Cloud Functions Gen2 and Firebase Admin SDK are **not adopted**. The first implementation target is:
- Compute: Cloudflare Workers Free;
- Persistence: existing Cloud Firestore Standard database on Firebase Spark, within its free quota;
- Protocol: Firestore REST API;
- Authentication: verify Firebase Auth ID Token in Worker; derive UID only from the verified token;
- Firestore server access: OAuth 2.0 access token minted from a dedicated service-account key held only as Cloudflare Secrets;
- Credentials: no service-account private key, OAuth access token, or verification secret in browser code, Git, build artifacts or logs.

No Cloudflare Paid, Firebase Blaze, Cloud Functions, paid Worker, paid backup, TTL delete, PITR or managed backup is permitted.

### 5.2 Worker request path

1. Reject non-HTTPS, unsupported method, malformed body, missing/invalid bearer token and oversized request.
2. Verify Firebase ID Token signature and claims: `alg=RS256`, trusted `kid`, `aud`, `iss`, `sub`, `exp`, `iat` and `auth_time`.
3. Resolve Auth UID through Crosswalk and USER_ACCOUNT; require unique forward/reverse mapping and ACTIVE account.
4. Resolve the one-to-one Actor mapping. If it is missing, duplicated, inactive or ambiguous, deny all Timer writes.
5. Start a Firestore REST read-write transaction.
6. Revalidate Actor and BrewSession ownership inside that transaction.
7. Read Operation before expectedSequence, then Head, complete Event history and the common HostSessionGate.
8. Obtain a fresh Worker UTC value inside every transaction attempt; stage Gate + Event + Head + Operation and commit atomically.
9. Return `SERVER_CONFIRMED` only after a successful Firestore commit. Any ambiguous outcome must be resolved using the same operationId.

The Worker must not rely on Firestore Security Rules as the only server authorization boundary: service-account OAuth is a privileged server credential. The Worker must enforce owner scope and approved document locators on every operation.

### 5.3 Free-tier limits and fail-closed policy

Cloudflare Workers Free currently documents 100,000 requests/day and 10 ms CPU per HTTP request; Firestore Standard free quota documents 1 GiB stored data, 50,000 document reads/day, 20,000 writes/day, 20,000 deletes/day and 10 GiB/month outbound transfer. These quotas are shared at their respective account/project/database scopes, not reserved for BrewMap. The current free quota does not guarantee BrewMap exclusive capacity.

- Worker route failure mode must be configured **fail closed**, never fail open.
- Worker CPU exhaustion, daily request limit, unavailable OAuth, Firestore quota/permission errors, timeouts, 429/RESOURCE_EXHAUSTED, 5xx or unknown response must never be converted into a confirmed Timer result.
- No auto-upgrade, billing activation, paid fallback, queue that silently retries on a paid service, or paid resource is permitted.
- Firestore quota exhaustion may make the database API reject work; the Worker must propagate a no-write / unverified outcome. The adapter cannot truthfully promise to reserve or pre-detect shared project quota that it does not own.
- Firestore reads/writes generated by complete-history replay must be measured. If history size or transaction work becomes impractical within free limits, checkpointing or compaction requires a separate 02/03 proposal; no silent history truncation is allowed.

### 5.4 Firestore REST transaction contract

Use Firestore REST `beginTransaction`, transaction-scoped document reads and `runQuery`, then one `commit` containing all Gate / Event / Head / Operation writes. All reads must complete before staged writes. For ABORTED/conflict responses, restart the whole transaction, reread all state and sample a new UTC value; never reuse an aborted attempt timestamp. Limit retries and return unverified on exhaustion.

Service-account OAuth token minting and Firebase ID-token verification use Web Crypto or Cloudflare-supported Node compatibility APIs. Their actual CPU time must be measured on Workers Free; Node unit tests or local emulator tests are not proof of the 10 ms remote CPU limit.

### 5.5 Server UTC

- Sample Worker UTC (`Date.now()` in the trusted Worker runtime) within each transaction attempt, after the transaction reads and before state reduction.
- Do not accept client `Date.now()`, Renderer time, device monotonic time or pending-write timestamps.
- Persist the exact integer UTC milliseconds used by the reducer into Event, Head and Operation result.
- If the timestamp is invalid, regresses behind the last committed Event, or cannot be trusted, abort with no writes and expose `UNVERIFIED`.
- Do not claim Worker UTC equals Firestore commitTime. Record them as distinct concepts if commitTime is retained for diagnostics.
- Verify Worker time stability separately in a remote non-Production test environment; Emulator success alone is insufficient.

## 6. Transaction contract for the Firestore adapter

The adapter implements the current 03_4 transaction port without changing the public service contract: it returns the verified canonical `ownerScopeId`, reads the shared Gate inside the same transaction, and persists the service-produced `gateTransition` atomically with Event, Head and Operation.

### 6.1 Read phase — same transaction snapshot

1. Derive Auth UID from verified server context.
2. Resolve Crosswalk and USER_ACCOUNT through the existing 02 owner resolution rules.
3. Resolve and validate the BrewSession owner. Do not assume owner_user_id equals owner_actor_id.
4. Read the TimerOperation record first.
5. If the same operation exists, compare its canonical request fingerprint and return the original result; if changed, reject with OPERATION_ID_CONFLICT.
6. Read the TimerLifecycle Head and complete TimerLifecycleEvent history.
7. Read the existing shared HostSessionGate through the 03_4 `readHostSessionGate()` port in the same transaction for every lifecycle command.
8. Validate expected sequence, event ordering, lifecycle transition, Head/history equality and server UTC monotonicity.

### 6.2 Write phase — one atomic transaction

For a new successful operation, atomically:
- stage/update the existing shared Host/Session Gate for START only;
- create exactly one TimerLifecycleEvent;
- update the TimerLifecycle Head and sequence watermark;
- create exactly one TimerOperation with canonical request, fingerprint and exact result.

The Gate claim must be staged in memory until all transaction reads are complete; the Admin Firestore transaction adapter must issue the gate write and Timer writes as one commit. A query-only precheck is not sufficient.

Firestore transaction retries must re-read the Gate, Head and Operation and re-evaluate the winner. Concurrent requests must not allocate the same sequence. An aborted transaction must leave no Event, Head, Operation or Gate partial write.

The transaction adapter must use the actual existing Gate. If that Gate is not found or cannot be joined atomically, START remains blocked. Do not create a Timer-only parallel Gate.

### 6.3 Read consistency

`readConsistentLifecycle` must read the Session, Head, complete Event history and authoritative watermark from one consistent server-side read boundary. Replay begins at sequence 1 under the current 03_4 contract. Missing history, a gap, duplicate sequence or ID, cross-Session event, Head mismatch, timestamp regression, or unverifiable server time must return UNVERIFIED.

Checkpoint/tail recovery is not part of this proposal.

## 7. Owner / Session authorization gap

The 02 owner core already checks:
- exactly one Crosswalk match by Auth UID;
- exactly one reverse match by owner_user_id;
- the two mappings agree;
- existing USER_ACCOUNT exists and has a known lifecycle status;
- protected data access is ACTIVE-only.

The remaining blocker is BrewSession ownership. Schema v1.1.0's `owner_actor_id` is not Firebase Auth UID and is not `owner_user_id`. The exact Actor mapping/lookup is not confirmed in the checked source.

Required before Timer writes:
- identify the authoritative Actor mapping;
- identify the approved physical locator and field mapper;
- require the resolved Actor identity to equal BrewSession.owner_actor_id;
- reject missing, duplicate, inactive, ambiguous or unreadable owner mappings;
- perform the owner/session check in the trusted server transaction, not only in client code or Security Rules.

## 8. Shared HostSessionGate — approved new common Gate

Repository inspection did not find an existing common Host/Session Gate. 00_10 therefore approved a new shared Gate at `brew_sessions/{sessionId}/host_session_gate/current`; it is not a Timer-only Gate.

The physical-to-logical field mapping and state machine are maintained in `docs/contracts/BM-SDB-RUNTIME-AUTHORITY-EXTENSION-v1.0.0.md` §8 and are aligned to the 03_4 evaluator:
- States: `OPEN`, `START_COMMITTED`, `CANCEL_COMMITTED`.
- The Host/BrewSession creation boundary must create the initial OPEN Gate.
- A missing Gate is UNVERIFIED; Timer START must not infer OPEN or create the Gate.
- START and pre-start Host Cancel contend on the same Gate in the same Firestore transaction.
- Once START wins, a later pre-start Cancel is rejected as `TIMER_START_WON`; any post-start interruption is a separate Host transition and does not rewrite the Gate winner.

The physical Timer adapter invokes the 03_4 `evaluateHostSessionGate` contract and stages Gate + Event + Head + Operation in one Firestore REST transaction. However, the actual Host Cancel writer and initial OPEN Gate creator have not yet been located or integrated. The Worker handler therefore defaults `BM_HOST_CANCEL_GATE_INTEGRATION_VERIFIED` to false; only synthetic tests explicitly set it true. Production Timer START remains fail-closed until 03/Host supplies transaction-level integration evidence.

## 9. Emulator acceptance plan

After 00_10 approves the physical mapping and trusted runtime, add a separate Admin-backed Emulator test suite. Existing 02 Emulator tests cover Auth adapter behavior and deny-all Rules; they do not prove Timer persistence.

Required scenarios:
1. normal START creates one Event, one Head update and one Operation;
2. exact retry returns the original result and creates no second Event;
3. same operationId with changed canonical request returns conflict and no write;
4. concurrent START requests serialize to exactly one winner;
5. Cancel-first prevents Timer START;
6. Timer START-first prevents Cancel from rewriting the pre-start outcome;
7. PAUSE / RESUME / STOP ordering and elapsed intervals;
8. stale expectedSequence and invalid transitions produce no writes;
9. cross-owner and cross-Session attempts fail closed;
10. complete Event history and Head watermark match;
11. missing event, duplicate ID/sequence, gaps and time regression fail closed;
12. retry after response loss returns the exact original durable result;
13. transaction failure leaves Gate / Event / Head / Operation unchanged;
14. pending client local writes and client timestamps cannot create or confirm lifecycle events;
15. a valid Renderer Pour Observation cannot create TimerLifecycleEvent or Confirmed Pour Event.

Test reports must distinguish unit mocks, Emulator persistence and deployed runtime verification. Do not describe a mock transaction as Firestore Emulator evidence.

## 10. 00_10 decision record — BM-00-DEC-20261128-TIMER-FREE-001

The seven decisions in the 00_10 final decision are accepted as implementation constraints:

1. Session-scoped Timer Head / Event / Operation paths in §4 are approved as the physical path family; exact Session document IDs must be read from the existing authoritative BrewSession locator, never inferred.
2. Cloudflare Workers Free + Firestore REST + Firebase Auth ID Token verification + service-account OAuth is the only approved first runtime. Cloud Functions Gen2, Firebase Admin, Cloudflare Paid and Firebase Blaze are excluded.
3. Auth UID → IdentityCrosswalk → owner_user_id → owner_actor_id → BrewSession.owner_actor_id is the required 1:1 authorization chain. Timer writes remain blocked until the real Actor physical mapping is verified.
4. A new shared HostSessionGate is approved; Timer and Host Cancel must contend on the same document and Firestore transaction. Its field/state contract is jointly submitted by 02 and 03_4.
5. Worker UTC is sampled afresh in each transaction attempt. Clock regression or uncertainty fails closed.
6. Timer Event / Operation records have no TTL; retain them while the BrewSession exists. Parent deletion must not cascade Timer data. Any delete/archive operation requires separate approval.
7. The twelve Emulator scenarios in §9 and the remote Worker free-limit checks are mandatory. Mock, Emulator and remote Worker evidence must be reported separately.

### Remaining joint/physical verification items

- 02 will submit Runtime Authority Extension v1.0.0 with exact fields, data types, key encoding, Gate state machine and logical-to-physical mapping.
- 03_4 must review and co-sign the Gate state/transition contract before the Gate writer is considered integrated.
- The current checked repository does not yet establish the physical Crosswalk, USER_ACCOUNT, Actor mapping or BrewSession locator/field mapper. Missing evidence keeps Timer writes fail-closed.
- No Production Firestore Rules, indexes, data or deployment changes are included.

## 11. Current execution status (after BM-00-DEC-20261128-TIMER-FREE-001)

**Implemented in PR #18 (Draft; not merged; latest fully tested head: `9c8e4efa14b384dfd8e2b33d4affb15d0ee0b7f9`)**
- Runtime Authority Extension v1.0.0 remains separate from Schema v1.1.0. HostSessionGate mapping follows the 03_4 logical evaluator contract: OPEN / START_COMMITTED / CANCEL_COMMITTED.
- Firestore REST transaction client: `tools/database/src/firestore-rest-transaction-client.mjs`. It provides transaction-scoped point reads via REST `documents:batchGet`, collection queries, staged writes, atomic commit, rollback, bounded retry for ABORTED/FAILED_PRECONDITION, and stable Timer key encoders.
- Worker Firebase Auth / service-account OAuth: `tools/timer-authority/src/cloudflare-worker-auth.mjs`. It verifies Firebase ID-token claims/signature and obtains a Firestore OAuth token; private keys and access tokens remain runtime secrets.
- Timer persistence adapter: `tools/timer-authority/src/firestore-rest-timer-persistence.mjs`. It implements the exact current 03_4 port: `assertSessionOwner() → { authorized, ownerScopeId }`, `readHostSessionGate()`, and `commitLifecycleTransition({ event, head, operation, gateTransition })`.
- The adapter requires `resolveBrewSessionDocumentIdInTransaction()` to explicitly verify the logical `sessionId` ↔ `brewSessionId` relationship and return a physical `documentId`. Timer Head/Event/Operation/Gate paths use the verified physical document ID; the 03_4 DTO retains the logical Session ID. No equality assumption is made.
- `createFirestoreRestHostSessionGateTransactionPort()` exposes caller-owned transaction helpers:
  - `stageOpenGate()`: initial OPEN Gate / revision 0 / create-only precondition, in the same transaction that creates BrewSession.
  - `stageHostCancel()`: reads the Gate and invokes the actual 03_4 pure evaluator; stages CANCEL_COMMITTED only when Host Cancel wins. Exact replay stages no duplicate write; Timer START winner blocks Host Cancel.
  - Neither helper starts or commits a separate transaction. The Host service must include its own Host state/event/result writes in the same transaction.
- Worker handler injects the actual 03_4 service and requires both Owner/Actor and BrewSession locator resolvers. Host Cancel integration defaults to false; Timer START remains blocked unless the actual Host writer integration is proven and explicitly enabled.
- Unit tests use the actual 03_4 Timer Authority Service and cover full START / PAUSE / RESUME / STOP, idempotent replay/conflict, Owner mapping rejection, logical/physical Session ID separation, unverified locator fail-closed behavior, Host Gate creation/Cancel helpers and missing Gate.
- Worker-to-Firestore Emulator tests use the actual 03_4 service. They create parent BrewSession + initial OPEN Gate in one REST transaction, test START/readback, concurrent START single-winner behavior, Host Cancel Gate mutation through the helper, and subsequent pre-start Timer START rejection.

**CI evidence — latest fully tested PR #18 code head**
- Timer Worker workflow run [#46147799653](https://github.com/ohyaksa/brewmap-next/actions/runs/46147799653): **SUCCESS**.
  - Mock/Unit: 26 passed, 0 failed.
  - Firestore Emulator REST integration: 3 passed, 0 failed.
  - Actual 03_4 Service → 02 REST adapter integration: PASS.
  - Host/BrewSession + initial OPEN Gate staging in one REST Transaction: PASS.
  - Host Cancel Gate helper + Timer START rejection: PASS.
  - Competing START transaction conflict/retry resulted in exactly one winner.
- Existing DB Safety regression workflow run [#46147799696](https://github.com/ohyaksa/brewmap-next/actions/runs/46147799696): **SUCCESS**.
  - Unit: 82 passed, 0 failed.
  - Auth / Firestore Emulator: 2 passed, 0 failed.
- These are GitHub Actions + local Emulator results. They do not prove live Owner/Actor mapping, actual Host/BrewSession service writer integration, Worker Free CPU compliance, real Cloudflare isolate behavior or live quota headroom.

**Blocked / fail-closed**
- Actual physical locators and field mappers for IdentityCrosswalk, USER_ACCOUNT, Actor and BrewSession remain unverified from authoritative project sources. The Owner/Actor and Session locator dependencies are injected fail-closed seams; no production resolver is enabled.
- The Host/BrewSession creation writer must call `stageOpenGate()` in the same transaction that creates BrewSession, and the actual Host Cancel writer must call `stageHostCancel()` in the same transaction as its Host event/result/state writes. The checked branches do not yet expose the concrete Host/BrewSession writer or its implementation owner. The helper tests are not proof of production writer integration.
- `BM_HOST_CANCEL_GATE_INTEGRATION_VERIFIED` defaults false; Timer START remains blocked by default.
- Cloudflare Workers Free 10 ms CPU compliance, cold-start JWT/OAuth CPU, memory/subrequest usage and remote Free quota behavior have not been measured in a remote non-Production Worker.
- A production-ready combined Worker bundle and Cloudflare Secrets setup have not been deployed or connected. No Production deployment is authorized.

**Unchanged / not performed**
- DB Design v2.4 unchanged.
- BM-SDB Schema v1.1.0 unchanged.
- DEC-07 / DEC-09 / DEC-10 / DEC-11 unchanged.
- BrewSession `session_status` and `execution_events` meanings unchanged.
- No Cloudflare Paid, Firebase Blaze, Cloud Functions Gen2, Firebase Admin SDK, paid backup, TTL or PITR introduced.
- No Production Firebase connection/data, Rules, Indexes, migration, PR merge or deployment.

---
Document prepared by 02 DB / Firebase under BM-00-DEC-20261128-TIMER-FREE-001.


---

## 9. HostSessionAuthority physical adapter integration addendum — 2026-11-28

### 9.1 Implementation

02 added the physical transaction adapter:

- tools/timer-authority/src/firestore-rest-host-session-persistence.mjs
- Factory: createFirestoreRestHostSessionPersistence()
- Create transaction: runCreateBrewSessionTransaction(work)
- Cancel transaction: runHostCancelTransaction(work)
- Shared Gate adapter: createFirestoreRestHostSessionGateTransactionPort()
  - readHostSessionGate()
  - stageOpenGate()
  - stageHostCancel()

The adapter binds every transaction-context method to the same Firestore REST transaction object supplied by client.runTransaction().

**Create path**
1. Resolve authenticated identity and verify the Actor Master document at actors/{actor_id}.
2. Resolve the logical Session ID to a physical BrewSession document ID through a mandatory injected, proof-bearing locator.
3. Map and validate the BrewSession record through mandatory injected mapping/Schema validation functions.
4. Stage brew_sessions/{documentId} with create-only precondition.
5. Stage the initial OPEN HostSessionGate through the same transaction.
6. If Gate staging or commit fails, the parent write is rolled back with the transaction.
7. Exact replay with the same Session ID, same mapped record, and a verified existing Gate returns without duplicate writes.

**Cancel path**
1. Resolve the authenticated identity and read/verify the BrewSession parent in the transaction.
2. Verify owner_actor_id against the canonical Actor.
3. Read the shared HostSessionGate and run the existing 03 evaluator.
4. Stage CANCEL_COMMITTED and its durable result in the same Gate document and same transaction.
5. persistHostCancelResult() verifies the result staged by the Gate helper; it does not add a second collection or field.
6. Exact replay returns the prior durable Gate result without a duplicate write. Timer START contends on this same Gate path.

### 9.2 Cross-branch integration evidence

Pinned 03_4 HostSessionAuthority source:
- PR #20
- Branch feat/03-host-session-authority-20261128
- Commit 44813787647946ad0312b7470f3b47f4f6d9140d
- File tools/host-session-authority/src/host-session-authority.mjs

02 branch at the CI run:
- Branch feat/02-timer-authority-physical-proposal-20261128
- Commit f717d5c44684d36b21a1d6999a407bab99447f6d

GitHub Actions:
- Timer Authority Worker Run #73: SUCCESS
  - Unit / adapter suite: 32 PASS / 0 FAIL
  - Firestore REST Emulator: existing Timer Worker 3 PASS / 0 FAIL
  - Actual 03_4 HostSessionAuthority → 02 REST adapter Emulator integration: 1 PASS / 0 FAIL
  - Total Firestore Emulator scenarios in this workflow: 4 PASS / 0 FAIL
- DB Safety Run #228: SUCCESS
  - Unit: 82 PASS / 0 FAIL
  - Auth / Firestore Emulator: 2 PASS / 0 FAIL

Relevant tests:
- tests/timer-authority/firestore-rest-host-session-persistence.test.mjs
- tests/timer-authority/host-session-authority-firestore-emulator.test.mjs
- tests/timer-authority/cloudflare-worker-firestore-emulator.test.mjs

### 9.3 Evidence limits — synthetic integration vs actual persisted identity

The cross-branch HostSessionAuthority test executes the actual 03_4 logical Writer against the 02 Firestore REST transaction adapter and a real local Firestore Emulator. It proves the Host Writer's create/cancel transaction wiring and shared Gate behavior within the test fixture.

It does not prove the real persisted Auth UID → IdentityCrosswalk → owner_user_id → Actor mapping, because the integration test deliberately injects a synthetic resolver with oneToOneVerified: true. It also injects a synthetic Session document locator and a test BrewSession mapper/validator. These are not production mappings.

The adapter therefore requires explicit production injections for:
- resolveOwnerActorInTransaction
- resolveBrewSessionDocumentIdInTransaction
- mapBrewSessionDraft
- validateBrewSessionRecord

No defaults are supplied for those mappings.

### 9.4 Remaining blockers / official decision request

1. **User Account ↔ Actor physical mapping:** 00_10 approved actors/{actor_id} and the logical 1:1 relationship, but the approved Schema / existing repository evidence still does not identify where owner_user_id → actor_id is physically stored. No new collection or field is invented. See PR #3 comment 7240552457.
2. **Actor status token:** Schema v1.1.0 defines Actor status as string without an enum. The 03 Host Writer expects ACTIVE; 00_10 must confirm the persisted token or direct a contract adjustment. The Emulator fixture's ACTIVE value is synthetic test data, not a Schema enum approval.
3. **Session locator:** Production sessionId → BrewSession documentId resolver remains mandatory and unverified. The Emulator test's documentId = sessionId is a synthetic fixture only.
4. **Stable retry identifiers:** PR #20 README requires caller-held stable sessionId / operationId, but the pinned implementation currently generates these internally. 02 requested API/README alignment in PR #20 comment 7240554169.
5. **Host Cancel result semantics:** Current adapter persists the result in the approved shared HostSessionGate result field in the same transaction; it does not update BrewSession.session_status or invent a Host event field. Any additional Host state field or separate persisted result requires an explicit existing-schema mapping or 00_10 approval.

Until items 1–3 are resolved, the production resolver and Host/Timer write entry point remain fail-closed. The successful Emulator integration is not a Production integration PASS.

### 9.5 Safety

No DB Design v2.4 or BM-SDB Schema v1.1.0 changes; no Production Firebase access; no Security Rules / Indexes / live data changes; no migration; no PR merge or deployment.
