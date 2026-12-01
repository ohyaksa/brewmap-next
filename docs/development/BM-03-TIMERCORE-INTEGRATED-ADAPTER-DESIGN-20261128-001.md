# BM-03-TIMERCORE-INTEGRATED-ADAPTER-DESIGN-001

- Document ID: BM-03-DOC-20261128-TIMERCORE-INTEGRATED-ADAPTER-001
- Status: **03_3 integration proposal / 02 physical mapping and 00 approval required**
- Parent directive: BM-00-EXEC-20261128-TIMERCORE-INTEGRATED-001
- Baseline: BM-SDB Schema v1.1.0 / DB v2.4 / DEC-07 / DEC-09 / DEC-10-03 / DEC-11
- Related implementation: PR #12, branch feat/03-timer-core-20261128
- Scope: logical responsibility and port design only; no physical Firestore schema or API is authorized.

## 1. Design decision

Keep the existing Timer Core as the pure lifecycle authority interpreter. Do not move authentication, persistence, Firestore access, or Host Start/Cancel arbitration into the browser-side Core.

The integrated design has three separable boundaries:

1. **Timer Core Authority Port (client-side interface):** the two existing methods `readLifecycle({ sessionId })` and `commitTransition({ sessionId, command, operationId, expectedSequence })`. The client implementation transports requests and validates response envelopes; it does not decide authority.
2. **Server Timer Authority Service:** derives the authenticated principal, verifies Owner/Session access, applies lifecycle rules, issues trusted server UTC, and arbitrates Start against the existing Host/Session Gate.
3. **Timer Persistence Port:** provides a consistent lifecycle read and an atomic transaction boundary. A Firestore-backed implementation is deferred until 02 completes physical mapping and 00 approves it.

The browser must never read or write Timer lifecycle records directly in order to establish confirmed authority. An unavailable or unverifiable server response remains UNVERIFIED.

## 2. Logical record responsibilities

The following are the three separate logical storage responsibilities accepted for design. They are not yet approved physical collections, paths, field names, or deployed Schema entities.

### 2.1 TimerLifecycle — per-Session current-state serialization record

Purpose:
- one authoritative current lifecycle projection per BrewSession;
- maintain the committed sequence watermark used to serialize new transitions;
- retain the minimum server-confirmed state needed for efficient transaction validation.

Logical facts to be represented:
- BrewSession identity;
- lifecycle status;
- authoritative last sequence;
- elapsed accumulator for completed RUNNING intervals;
- running-start server UTC anchor, when RUNNING;
- latest committed lifecycle server UTC.

Rules:
- updated atomically with the corresponding event and operation outcome;
- not independently trusted as an event history;
- must be reproducible and checked against the event log on recovery;
- must not reuse BrewSession.session_status, plan_snapshot, or execution_events.

### 2.2 TimerLifecycleEvent — append-only confirmed transition history

Purpose:
- authoritative ordered facts for START, PAUSE, RESUME, and STOP;
- replay, audit, and recovery from sequence 1.

Logical facts:
- BrewSession identity;
- event identity;
- positive contiguous sequence;
- transition type;
- server-confirmed UTC;
- server-confirmed authority marker.

Rules:
- append-only; no in-place rewrite of a confirmed transition;
- event sequence is exactly prior sequence + 1;
- timestamps are non-decreasing;
- planned brew steps, Renderer frames, pointer movement, and unconfirmed client inputs are not TimerLifecycleEvents.

### 2.3 TimerOperation — durable idempotency identity and result

Purpose:
- resolve a commit whose response was lost;
- prevent duplicate transitions and operationId reuse with a different request.

Logical identity:
`(authenticatedOwnerId, sessionId, operationId)`

Canonical request:
`["BrewMap.TimerAuthorityRequest", 1, sessionId, command, expectedSequence]`

The server computes lowercase SHA-256 over compact UTF-8 JSON of that ordered array. operationId is the lookup key and is not part of the canonical payload. Owner identity is derived from the authenticated principal, never from caller input.

Rules:
- same identity + same fingerprint returns the exact original durable result;
- same identity + different fingerprint returns a definitive OPERATION_ID_CONFLICT with no writes;
- lookup precedes expectedSequence validation;
- retain the result at least as long as the Session lifecycle/audit facts; no TTL before terminal retention policy approval.

## 3. Required server transaction

For a new command, the Server Timer Authority Service must perform the following within one serializable/transactionally protected boundary:

1. Authenticate the caller and derive authenticatedOwnerId.
2. Verify requested BrewSession existence and Owner access.
3. Look up TimerOperation before checking expectedSequence.
4. If an operation already exists, compare the server-computed fingerprint and either return its original result or reject the conflict without writes.
5. Read TimerLifecycle, the authoritative event sequence, and the existing Host/Session Start/Cancel Gate from the same transaction boundary.
6. For START, verify Host Session Start eligibility independently of Timer Core IDLE and contend on that same existing Gate. Reuse the Host Gate if it exists; do not create a second Timer-specific Gate.
7. Require expectedSequence to equal the authoritative current sequence.
8. Validate the requested transition against the authoritative lifecycle state.
9. Obtain trusted server UTC inside the trusted server boundary. Compare it with the previous committed lifecycle timestamp.
10. Atomically write the TimerLifecycleEvent, updated TimerLifecycle projection/watermark, TimerOperation fingerprint/result, and the Start outcome on the existing Host Gate when the command is START.
11. Return the durable operation result.

If server UTC regresses, the transaction aborts with no writes and returns SERVER_TIME_REGRESSION. Timestamps sampled by aborted transaction attempts are discarded; only the successful attempt's timestamp may be committed. No client time or Renderer RAF time is a fallback.

A later Cancel must contend on the same Host/Session Gate. Cancel-first prevents TimerCoreStarted; Timer-start-first cannot be undone as a pre-start cancellation. Timer Core itself has no CANCEL lifecycle command.

## 4. Persistence Port — logical methods, no physical paths

The server service should depend on a narrow repository port rather than Firestore paths directly. Proposed logical capabilities:

- `readConsistentLifecycle(ownerContext, sessionId)`: returns TimerLifecycle, complete TimerLifecycleEvent history, and authoritativeLastSequence from one consistent snapshot.
- `runLifecycleTransaction(ownerContext, sessionId, operationId, work)`: invokes work with a transaction-scoped view that can read the operation, lifecycle, event watermark, Session authorization, and existing Host Gate before writes; then atomically commits the event, projection, operation result, and reused Gate outcome.

The port is responsible for transaction retry semantics and consistent snapshots. The Server Timer Authority Service is responsible for authorization, transition validation, server time rules, canonical fingerprint, and typed error mapping. A Firestore implementation must not silently weaken this transaction boundary.

No Collection name, document path, physical field, index, Security Rule, function endpoint, or Firebase runtime is specified here. 02 must map these logical records to the approved database design, inspect the existing Host/Session Gate, and submit any required physical change separately to 00. Production Firebase is out of scope.

## 5. readLifecycle response and recovery

A successful read returns:
- requested Session identity;
- SERVER_CONFIRMED verification;
- serverNowUtcMs;
- complete events sequence 1..N;
- authoritativeLastSequence read atomically with the history and lifecycle state.

Timer Core replays the events from sequence 1. Rebuilt lastSequence must equal authoritativeLastSequence. Empty history is IDLE only when watermark = 0. Any missing event, duplicate ID, malformed event, non-contiguous sequence, cross-Session value, invalid watermark, or serverNowUtcMs earlier than the latest event yields UNVERIFIED.

Checkpoint + tail is not included. It requires a separate integrity contract and approval before implementation.

## 6. Renderer Runtime Projection boundary

The existing Timer Core channel is the read-only publication boundary. Its current projection semantics are:
- sessionId;
- status and verification;
- elapsedMs;
- serverConfirmedAtMs;
- lastSequence;
- runtimeToken (local channel token only).

Rules:
- Renderer may consume the projection for display/visual timing only.
- Renderer cannot call Timer Core lifecycle commands or mutate its state.
- Timer lifecycle time is not derived from RAF, frame delta, local setInterval, Audio, or WebGL.
- UNVERIFIED must remain visibly/semantically distinct from IDLE, RUNNING, PAUSED, and STOPPED.
- Host view_revision and Timer runtimeToken remain separate.
- Session switch/unmount must unsubscribe and dispose the previous channel; stale callbacks cannot cross Session boundaries.
- Renderer Safe-Stop, WebGL Context Loss, Audio failure, or tab visibility change must not issue Timer Pause/Stop.

The renderer frame-state merge point is not yet selected. 20_3 must confirm whether the projection is read by a Host-owned frame-state composer or a dedicated read-only adapter. 03_3 will not add a Renderer DTO or alter renderer-view-adapter until this boundary is agreed.

## 7. Pour Observation and Confirmed Pour Event boundary

The current `ManualPourInputController` emits pointer position and pouring on/off callbacks. `ManualPourPracticeEngine` maintains local practice water/score/trail state and explicitly does not persist BrewSession or BrewLog. These are not confirmed execution facts.

Keep three concepts separate:

1. **Planned Pour Event:** recipe/schedule target only; never evidence that pouring occurred.
2. **Pour Observation:** transient user-input observation from the manual input controller (e.g. gesture start, sampled position, gesture end). It is not authoritative, has no server-confirmed timestamp, and must not be promoted automatically to a persisted event.
3. **Confirmed Pour Event:** a Host/Session-authorized and server-confirmed execution fact, created only after the approved commit succeeds.

Proposed boundary:
- ManualPourInputController -> local Pour Observation stream -> 20_3 Renderer/interaction layer.
- The Host/Session command boundary decides whether an observation is eligible for confirmation and submits it through an approved server authority operation.
- A confirmed event may then be exposed to Renderer as read-only execution state.
- Do not persist every animation frame or infer an event from the passage of a planned timestamp.
- Renderer stop/context-loss only terminates the observation/rendering resource; it does not alter Timer lifecycle.

The event granularity, sampling/coalescing policy, operation identity, and Host action contract require direct 20_3 + 02 alignment. This document deliberately does not invent a Confirmed Pour Event Schema or transport DTO.

## 8. Implementable work and gates

Can proceed now without physical Schema changes:
- pure Timer Core tests for watermark, replay, idempotency recovery, malformed authority responses, time regression, projection immutability, and dispose races;
- client Authority Port contract tests using injected authorities;
- logical Server Authority Service/repository interface design;
- Renderer and Pour Observation boundary agreement;
- Emulator test specifications and reusable conformance assertions once repository contract is accepted.

Blocked pending 02 and 00:
- Firestore collection/document mapping and field names;
- actual Firestore transaction implementation and index requirements;
- existing Host/Session Gate physical locator or modifications;
- trusted server UTC provider selection;
- Security Rules and deployable server runtime configuration;
- Confirmed Pour Event persisted entity/relationship.

No Production Firebase changes, Schema edits, DB v2.4 edits, DEC changes, merge, or deployment are authorized by this draft.
