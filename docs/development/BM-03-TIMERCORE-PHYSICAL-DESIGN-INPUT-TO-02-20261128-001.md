# Timer Core Physical Design Input to DB Design (02)

- Document ID: BM-03-DOC-20261128-TIMERCORE-PHYSICAL-INPUT-001
- Owner: 03_3 BM Next Engine
- Recipient: 02 DB Design
- Review / decision owner: 00_10 Project Governance
- Status: **INPUT REQUIREMENTS / NOT A PHYSICAL SCHEMA / NOT APPROVED**
- Basis: BM-SDB Schema v1.1.0, DB v2.4, DEC-07 through DEC-11, 02 reply BM-02-REPLY-20261128-02-TIMERCORE-001
- Related PR: #12
- Current code head: 6d0bdb6f846720d71633d7f24cf0157929786d16

## 1. Purpose and strict boundary

This document gives 02 the Timer Core logical requirements to use when preparing a physical design-change proposal for 00_10.

It does **not** select or authorize:
- Firestore collection names or document paths
- physical field names, enum values, wire DTOs, or API endpoints
- indexes, Security Rules, IAM changes, or server runtime
- migrations, Production Firebase writes, or deployment
- a new Host/Session Gate

All names below refer to logical responsibilities, not approved physical entity names.

## 2. Logical responsibilities that must remain separate

### 2.1 Session-scoped Timer Head

Logical cardinality: one current authoritative head per BrewSession, if the physical design chooses to materialize one.

Required responsibility:
- represent current Timer lifecycle state
- carry the authoritative last lifecycle sequence / watermark
- carry elapsed accumulator and running anchor needed to derive elapsed time
- carry the timestamp of the last server-confirmed lifecycle event

Integrity:
- this is a materialized/serialization projection, not an independent source that can contradict the immutable lifecycle event history
- any head update must be atomically consistent with the event append
- the head must be reconstructable and checkable against the authoritative event history
- it must not reuse or reinterpret BrewSession.session_status, started_at, finished_at, plan_snapshot, or execution_events

### 2.2 Append-only Timer Lifecycle Event history

Logical cardinality: zero or more lifecycle events per BrewSession.

Required responsibility:
- retain confirmed START / PAUSE / RESUME / STOP facts
- preserve stable event identity, Session identity, strict contiguous sequence, command/type and server-confirmed UTC
- retain enough evidence to replay the lifecycle and verify the Head watermark

Integrity:
- events are append-only; existing events are not rewritten to correct a later inconsistency
- sequence is exactly 1..N with no gaps or duplicate sequence
- event timestamps are non-decreasing; equal millisecond timestamps are allowed
- Timer lifecycle events are not BrewSession.execution_events

### 2.3 Durable Timer Operation / idempotency outcome

Logical identity:
- (authenticated owner scope, BrewSession identity, operationId)

Required responsibility:
- remember one attempted command's canonical request identity and exact committed result
- return the original committed result for the same operationId + same canonical request
- reject the same operationId with a different canonical request as an identity conflict
- resolve an ambiguous client response without appending a second lifecycle event
- survive process restart and response loss

Integrity:
- the authenticated owner scope is derived on the server, never trusted from a caller-provided owner identifier
- canonical request fingerprint must be generated server-side with a versioned canonicalization rule
- operation lookup must precede expectedSequence validation for retries
- no TTL / automatic deletion until an explicit retention decision is approved
- deterministic key uniqueness or an equivalently strong atomic uniqueness strategy must be proven; a query-only pre-check is not sufficient evidence of uniqueness

## 3. Physical layout alternatives for 02 to evaluate

These are option families for comparison, not selected paths.

### Option A — Session-owned nested storage

Place the Timer Head, Lifecycle Event history and Operation records beneath the owning BrewSession boundary.

Evaluate:
- natural Session isolation and ownership checks
- ease of loading one Session's complete lifecycle history
- whether owner-scoped operation identity is guaranteed across retries and Session paths
- transaction participation with the existing Host/Session Gate
- rules and query/index requirements

### Option B — Separate top-level logical stores

Represent Head, Lifecycle Events and Operations as separate top-level stores, each carrying the approved references needed to authorize and query the owning Session.

Evaluate:
- direct lookup and cross-Session operational queries
- need for explicit owner/Session validation on each access
- required composite indexes and their operational cost
- transaction read/write set and consistency with Host Gate

### Option C — Hybrid ownership

Evaluate a Session-owned Head and Event history with a separately indexed owner-scoped Operation store.

Evaluate:
- whether this simplifies Session replay while preserving durable operation uniqueness
- whether the same transaction can safely include the Host Gate, Head, Event and Operation
- the added security and query complexity compared with A and B

For each option, 02 should document:
- logical-to-physical mapping and cardinality
- candidate key strategy and collision prevention
- query/read patterns and minimal required indexes
- server authorization and security boundaries
- transaction constraints, contention, cost and scaling implications
- backup, migration and rollback implications
- failure modes and recovery behavior

Do not select an option in this input document.

## 4. Required atomic command contract

Any physical proposal must preserve the following logical transaction boundary for a new Timer command.

1. Authenticate the caller and resolve the approved server-side identity mapping.
2. Verify Session existence and owner/session authorization.
3. Resolve operationId before checking expectedSequence:
   - same canonical request: return the exact original committed result, without a second event
   - different canonical request: reject with no writes
4. Read the common Host/Session Start-Cancel Gate in the same transaction boundary as Timer START. The Gate implementation and owner are currently NOT FOUND / UNVERIFIED; 02 must not invent a replacement Gate.
5. Read the authoritative Head and sequence/watermark needed to serialize the command.
6. Verify expectedSequence, lifecycle transition eligibility and Session isolation.
7. Obtain trusted server UTC within the approved server authority boundary.
8. Reject server UTC regression relative to the latest committed lifecycle event with typed SERVER_TIME_REGRESSION and no writes.
9. Atomically commit the authorized Gate outcome (where applicable), the new Lifecycle Event, the Head update, and the durable Operation result.
10. Return the exact committed result.

A partial write is forbidden. If any required write or validation fails, the entire logical operation must be no-commit.

If an existing Gate cannot be located, the design proposal must keep Timer START blocked and identify a separate common Host/Session Gate design decision for 00_10. Do not propose a parallel Timer-only Gate as the default.

## 5. Full history and watermark contract

The current Domain recovery implementation requires full history, not checkpoint + tail.

A valid authority read must provide:
- all lifecycle events from sequence 1 through N
- the authoritative last sequence N from the same consistent authority snapshot
- serverNowUtc not earlier than the latest event's server-confirmed UTC

Validation:
- replay event sequence must be exactly 1..N
- no repeated event identity or sequence
- replayed lastSequence must equal authoritativeLastSequence
- empty history is valid only when authoritativeLastSequence = 0
- non-empty history with watermark 0, empty history with watermark > 0, missing watermark, malformed watermark, gap, duplicate sequence, or internal event-time regression is UNVERIFIED

If full-history reads later become too expensive, checkpoint + tail requires a separate approved integrity contract and tests. It must not be silently inferred from a partial event array.

## 6. Identity, authorization and trusted UTC requirements

Identity:
- authenticated server principal → approved IdentityCrosswalk → owner_actor_id / authorized Session context
- do not directly equate Firebase UID with owner_actor_id unless a separately approved mapping explicitly establishes that relationship
- caller-supplied owner identifiers are untrusted input
- verify Session ownership on every server-authority entry point

Trusted UTC:
- 02 must identify a server runtime and time source that can support the required transaction semantics
- specify UTC unit, precision and serialization form
- define timestamp acquisition within transaction retries; timestamps from failed/retried attempts must not leak into the committed record
- define the no-write rule when a candidate timestamp is earlier than the previous confirmed lifecycle event
- do not claim that a Firestore serverTimestamp transform can be read and compared inside a transaction unless the chosen implementation proves that behavior

## 7. BrewSession and execution-event boundary

Preserve:
- RecipeVersion.pour_events = source plan
- BrewSession.plan_snapshot.pour_events = Session plan copy
- BrewSession.execution_events = actual execution observation facts only
- TimerLifecycleEvent = Timer state lifecycle facts; never store here

A Renderer Pour Observation remains a Candidate until the approved Host/Execution Authority validates and confirms it. Timer START, Renderer pointer movement, Planned Pour Event, or visual interpolation cannot create a Confirmed Pour Event.

## 8. Emulator acceptance matrix required in the 02 proposal

At minimum:
1. normal Start
2. exact duplicate operation returns original result and produces one event only
3. same operationId / changed canonical request conflicts with no write
4. concurrent Start requests serialize to one confirmed winner
5. Host Cancel wins before Timer START; later Timer START is rejected
6. Timer START wins first; later Cancel cannot rewrite pre-start outcome
7. Pause then Resume
8. invalid transition / stale expectedSequence is rejected with no write
9. cross-Session and cross-owner access are rejected
10. complete event history and watermark match
11. empty history with watermark 0 is IDLE; non-zero watermark is Unverified
12. duplicate sequence, event ID, gaps and internal timestamp regression fail closed
13. server UTC regression causes whole-transaction no-write
14. response loss followed by same operation retry returns original result
15. failed write or transaction retry does not leave partial Head/Event/Operation/Gate state
16. Host Safe-Stop / Renderer teardown never writes Timer lifecycle commands

Mock Authority tests are not Firestore Emulator evidence. 06_3 should independently verify the Emulator test results after an approved physical mapping exists.

## 9. Required 00_10 decisions after 02 submits the proposal

02 should provide explicit choices, risks and recommendation for 00_10 to decide:

1. physical placement option and final logical-to-physical mapping
2. whether a common Host/Session Gate already exists; otherwise whether to authorize separate Gate design work
3. server runtime and trusted UTC source
4. identity mapping and server authorization boundary
5. durable Operation key / retention strategy
6. required Schema / DB / DEC changes and versioning approach
7. required Rules / Index / Emulator / 06_3 acceptance work
8. backup, migration, rollback and deployment gate

## 10. Non-authorization and current status

This input does not authorize any implementation.

- BM-SDB Schema v1.1.0: unchanged
- DB v2.4: unchanged
- DEC-07 through DEC-11: unchanged
- BrewSession existing fields and meanings: unchanged
- Firebase Production / Firestore Rules / Indexes: unchanged
- new collections, physical fields, paths, APIs, DTOs: not created
- PR #12: Draft / Open / Unmerged; no merge or deployment

Physical design status remains **DESIGN CHANGE REQUIRED / PENDING 02 PROPOSAL AND 00_10 APPROVAL**.
