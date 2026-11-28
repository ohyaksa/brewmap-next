# BM Next Timer Authority Adapter Contract — Draft

- Document ID: BM-03-DOC-20261128-TIMER-AUTHORITY-ADAPTER-001
- Status: **03_3 proposal / pending 02 joint review**
- Related request: BM-03-REQ-20261128-02-TIMER-AUTHORITY-001
- Related directive: BM-00-EXEC-20261128-TIMERCORE-COLLAB-001
- Review target: PR #12
- Protection baseline: BM-SDB Schema v1.1.0 / DB v2.4 / DEC-10-03

## 1. Scope and non-authorization

This document proposes a logical contract between Timer Core and an injected server-authority adapter.

It is not a production API, wire DTO, Firestore schema, collection/path definition, Security Rules definition, or deployment instruction. It does not authorize adding entities, fields, enums, collections, indexes, physical paths, or persisted records.

The 03_3 implementation remains a domain/runtime implementation only. Actual server authority, persistence, owner enforcement, Start/Cancel transaction handling, and Emulator proof remain unimplemented until the 02 review and required 00 approvals are complete.

## 2. Authority invariants

1. Only a trusted server transaction may confirm a lifecycle transition and issue its UTC timestamp.
2. Client Date.now(), client monotonic clocks, interval tick counts, and Renderer RAF timestamps are never lifecycle authority.
3. The authenticated principal and Session owner are derived and checked by the server. A caller-supplied owner identifier is not trusted.
4. Every event belongs to exactly one BrewSession and one ordered lifecycle sequence.
5. A successful commit atomically establishes the lifecycle event and the durable idempotency outcome.
6. An unavailable, stale, incomplete, cross-session, or unverifiable authority result is UNVERIFIED; it must not be rendered as zero, running, completed, or stopped.
7. A command with an ambiguous outcome must be resolved using its original operationId and canonical request. It must not be silently retried with a new operationId.

## 3. Proposed readLifecycle logical contract

### Request

    readLifecycle({ sessionId })

The server must:
- authenticate the caller;
- resolve the authenticated principal's authorized owner context;
- verify that the requested BrewSession belongs to that owner;
- read one internally consistent lifecycle view;
- return only server-confirmed lifecycle facts and server-issued UTC.

### Successful result (logical shape only)

    {
      sessionId,
      verification: "SERVER_CONFIRMED",
      serverNowUtcMs,
      events: [
        // Complete authoritative history, sequence 1 through N.
      ]
    }

Each lifecycle event contains the server-confirmed Session ID, event ID, positive sequence, command/type, server-confirmed UTC timestamp, and authority evidence.

### Validation and ordering rules

- The returned Session ID must equal the requested Session ID.
- This version requires the **complete event history from sequence 1**. Sequence must be exactly 1, 2, 3, ... N. A gap, repeated event ID, duplicate sequence, stale ordering, or partial history is rejected.
- Event timestamps are non-decreasing: each new event timestamp must be greater than or equal to the prior event timestamp. Equal millisecond timestamps are allowed.
- serverNowUtcMs must be greater than or equal to the most recent lifecycle event timestamp. Equality is allowed.
- A failure, timeout, owner mismatch, missing event history, or unverifiable timestamp returns no trusted lifecycle state. Timer Core transitions to UNVERIFIED.

### Checkpoint policy

Checkpoint + tail recovery is **not supported by this draft or the current code**. It must not be inferred from a partial event array.

If full-history reread later becomes too expensive, 02 and 03_3 must separately define and test a trusted checkpoint contract before implementation. At minimum that contract must bind the checkpoint's Session, last sequence, lifecycle state, elapsed accumulator, running anchor (if any), server UTC, and integrity digest to a contiguous tail beginning at checkpoint sequence + 1. The checkpoint must be produced or authenticated by the server, not assembled from client state.

## 4. Proposed commitTransition logical contract

### Request

    commitTransition({ sessionId, command, operationId, expectedSequence })

- command is one of START, PAUSE, RESUME, STOP.
- operationId is a stable client-generated identifier for this one attempted command. It is not a lifecycle event ID.
- expectedSequence is the last server-confirmed sequence observed by the caller.
- Session ownership and authenticated owner context are resolved and checked on the server.
- The canonical idempotency identity is owner-scoped by the authenticated server principal and Session; the caller cannot choose or override the owner scope.

### Successful result (logical shape only)

    {
      sessionId,
      command,
      operationId,
      expectedSequence,
      sequence,                 // expectedSequence + 1 for this operation
      verification: "SERVER_CONFIRMED",
      serverNowUtcMs,
      event: {
        sessionId,
        eventId,
        sequence,
        type: command,
        serverConfirmedAtMs,
        authority: "SERVER_CONFIRMED"
      }
    }

If the event representation includes operationId, it must equal the request operationId. The response envelope's operationId is mandatory and must equal the request value.

### Required server transaction order

1. Authenticate the caller and resolve the server-side owner identity.
2. Verify Session existence and owner/session isolation.
3. Look up the operationId in the idempotency authority **before** expectedSequence validation.
4. If operationId already exists:
   - same canonical request fingerprint: return the original durable result without writing a second lifecycle event;
   - different canonical request: reject with an operation identity conflict.
5. For a new operationId, read the authoritative lifecycle sequence and Start/Cancel gate in the same transaction boundary.
6. Require authoritative current sequence = expectedSequence. Otherwise reject as stale; do not issue a guessed next sequence.
7. Validate the command against the current lifecycle state.
8. Obtain server-authoritative UTC inside the trusted server boundary.
9. Atomically record the lifecycle fact, its next sequence, the current authoritative lifecycle state needed for serialization, and the idempotency outcome/result.
10. Return the exact committed result. If the response is lost, a retry with the same operationId and same request returns that original result.

The transaction boundary above is a **logical requirement**, not an implementation against any unapproved physical path. 02 must determine the supported server runtime and physical mapping after the schema gap is reviewed.

## 5. Time semantics

- Event timestamps are non-decreasing across START, PAUSE, RESUME, and STOP.
- A timestamp equal to the previous event timestamp is accepted; a timestamp lower than the previous one is rejected.
- serverNowUtcMs >= event.serverConfirmedAtMs is required for a commit response. Equality is permitted.
- When state is RUNNING, elapsed time is the sum of completed running intervals plus (serverNow - current running start).
- When state is PAUSED or STOPPED, elapsed time is the sum of completed running intervals only.
- Pause duration is excluded. Background/sleep duration remains included while lifecycle is RUNNING.
- Any server time regression, malformed timestamp, or mismatch yields UNVERIFIED rather than a corrected/estimated value.

## 6. DEC-10-03 Start / Cancel transaction boundary

Start/Cancel arbitration is a server transaction concern. Client request arrival order, network arrival order, UI button order, and local clocks are not evidence of which operation won.

Both Start and Cancel must contend on the same authoritative Start/Cancel gate or equivalent transactionally protected source:

- **Cancel wins first:** the server durably establishes the pre-start cancellation outcome. A later Timer START must be rejected and must not create TimerCoreStarted.
- **TimerCoreStarted wins first:** the server durably establishes the started outcome. A later Cancel must not be interpreted as cancellation-before-start and must not erase or reverse the confirmed Timer start. Any post-start cancellation behavior is a separate lifecycle/business rule.
- Both operations must use a server transaction/serialization boundary that detects concurrent writes and retries/re-evaluates against the committed gate state.
- The winner is the first successfully committed authoritative transaction, not the request that arrived first at the client or server edge.
- Timer Core itself does not implement Cancel and must not guess the winner. It submits START with its stable operationId and accepts only the server's confirmed outcome.

No physical gate field, collection, or locator is named here because the approved schema mapping is not available.

## 7. Ambiguous outcomes and client recovery

| Condition | Timer Core behavior | Permitted recovery |
|---|---|---|
| readLifecycle throws, rejects, times out, or returns unverifiable data | UNVERIFIED; commands blocked | successful authoritative reconcile |
| commitTransition throws, rejects, times out, or response is malformed | UNVERIFIED; commands blocked; retain the unresolved request | reconcile, then retry the exact same command and operationId |
| same operationId + same canonical request | return the original durable outcome; no second event | treat as duplicate confirmation |
| same operationId + different request | conflict; no second event | caller must not reuse that operationId |
| expectedSequence is stale for a new operationId | definitive no-commit conflict; clear the unresolved request and mark UNVERIFIED | reconcile, then make a deliberate new command with a new operationId |
| Session/owner or response identity mismatch | UNVERIFIED / reject | re-authenticate or reload authorized Session state |


Only a typed server-adapter rejection that guarantees the transaction did not commit may clear an unresolved operation. The current logical error categories are EXPECTED_SEQUENCE_CONFLICT, OPERATION_ID_CONFLICT, TIMER_TRANSITION_REJECTED, SESSION_ACCESS_DENIED, and SERVER_TIME_REGRESSION. SERVER_TIME_REGRESSION means trusted server UTC regressed and the transaction aborted with no writes; Timer Core enters UNVERIFIED and requires a successful reconcile before another command. Untyped exceptions/timeouts remain ambiguous and retain the exact operation request for same-operationId resolution.

A reconcile and all lifecycle commands are serialized by the current Timer Core queue. Dispose closes the Runtime Projection channel immediately; any late authority response is discarded and cannot update state.

## 8. Lifecycle facts requiring durable persistence

The following are logical facts that must survive process termination for server authority, replay, and idempotent recovery. This section does **not** assign them to current BrewSession fields.

| Required fact | Why it is needed | Physical status |
|---|---|---|
| Confirmed lifecycle event identity and payload (Session, event ID, sequence, command, server UTC) | ordered reconstruction and audit of Start/Pause/Resume/Stop | no approved Timer-specific path confirmed |
| Idempotency outcome keyed by operationId and canonical request identity | recover commit success after response loss; prevent duplicate transition | no approved Timer-specific path confirmed |
| Authoritative current sequence/state or transactionally equivalent serialization fact | compare expectedSequence and serialize concurrent commands | no approved Timer-specific path confirmed |
| Start/Cancel winning outcome and committed TimerCoreStarted fact | preserve DEC-10-03 across concurrent requests and re-entry | source/path mapping requires 02 review |
| Optional server-authenticated checkpoint | avoid indefinite full-history reread if later required | not implemented; separate contract required |

The event log is authoritative; any materialized state is a transactionally maintained projection or cache and must be reproducible/validated from authoritative facts. No client-only localStorage record may elevate an unconfirmed command to a confirmed event.

## 9. Physical schema gap and approval boundary

02's review states that BM-SDB Schema v1.1.0 / DB v2.4 do not currently identify an approved Timer Lifecycle persistence path. The following existing BrewSession fields are not to be repurposed as a Timer store:

- BrewSession.session_status
- BrewSession.plan_snapshot
- BrewSession.execution_events

Therefore:
- 03_3 will not add Firestore collections, fields, enums, DTOs, API endpoints, indexes, or physical paths.
- 02 must produce a separate physical mapping/change proposal that distinguishes required lifecycle facts from optional derived/materialized data.
- 00 approval is required before any schema/physical storage change is implemented.
- No Production Firebase, Security Rules, migration, PR merge, or deployment is authorized.

## 10. Emulator acceptance scenarios

The logical contract maps to 02's 13 planned scenarios:

1. Normal Start.
2. Same operationId/request retransmission returns the original result.
3. Same operationId with a different request conflicts.
4. Concurrent Start attempts result in only one committed transition.
5. Pause followed by Resume.
6. Pause/Stop ordering and invalid transition rejection (including Stop followed by Pause).
7. Stale expectedSequence rejection.
8. Cross-Session access rejection.
9. Cross-owner access rejection.
10. Server time authority/validation failure fails closed.
11. Concurrent Start/Cancel follows DEC-10-03 committed transaction order.
12. Commit succeeds but the response is lost; same operationId resolves without a duplicate transition.
13. Owner/Session cross-access combinations remain isolated.

These tests require the approved adapter and Emulator environment. They are not claimed as passed by the current Timer Core unit suite.

## 11. Current implementation boundary

Implemented in PR #12:
- pure lifecycle reducer and elapsed-time derivation;
- non-decreasing event timestamps and contiguous full-history sequence validation;
- bounded in-memory lifecycle state (last event only; no accumulating state.events array);
- serialized reconcile/command operations;
- fail-closed handling of read/commit exceptions and response mismatch;
- same-operationId resolution after reconcile;
- read-only Runtime Projection, dispose guard, and runtimeToken separate from Host view_revision.

Not implemented:
- Firestore/server authority adapter;
- server-issued UTC implementation;
- owner/session enforcement on server;
- durable event/idempotency storage;
- Start/Cancel server transaction;
- checkpoint + tail recovery;
- Firestore Emulator integration or production deployment.

**Requested next review:** 02 should review this logical contract, especially the full-history choice, operationId result semantics, atomic transaction ordering, and Start/Cancel gate boundary. Any required physical changes must be submitted separately for 00 approval.


## 12. P0-01 — authoritative lifecycle watermark (required)

The `readLifecycle` result must include the server-maintained `authoritativeLastSequence` watermark, read atomically with the returned event history and lifecycle view.

- The watermark is a non-negative safe integer representing the highest lifecycle sequence durably committed for this Session.
- Timer Core replays the returned events from sequence 1 and computes `rebuilt.lastSequence`.
- The replayed lastSequence must equal authoritativeLastSequence exactly.
- Missing, malformed, negative, or non-matching watermark makes the read UNVERIFIED. Commands remain blocked until a later successful reconcile.
- Empty history is a valid IDLE state only when authoritativeLastSequence is exactly 0.
- A watermark lower than the replayed sequence, or higher than the replayed sequence, is a fail-closed mismatch.
- The event list, watermark, and authoritative state must represent one consistent server read/transaction snapshot. Reading them independently without snapshot consistency is not sufficient.

The watermark is a logical response fact, not approval to add a physical field or collection. 02 must identify its physical source only in a separate approved mapping proposal.

## 13. P0-02 — Start/Cancel atomic gate and Host eligibility boundary (required)

Timer Core's `IDLE` state means only that the Timer lifecycle has no confirmed START event. It does **not** mean that the Host BrewSession is eligible to start. Host Session Start eligibility and Timer lifecycle IDLE are separate authorities and must not be conflated.

For a `START` command, the server Authority Adapter must evaluate and update/compare-and-swap the same transactionally protected Start/Cancel gate used by Host/Session cancellation. This is a logical transaction requirement; it does not name a collection, field, enum, API, or physical path.

One successful authoritative transaction must atomically decide and persist all of the following facts:

1. Start/Cancel gate winner outcome.
2. Timer START lifecycle event.
3. Next authoritative lifecycle sequence and resulting lifecycle state.
4. OperationId canonical request identity and durable result.

Rules:

- Cancel committed first: the gate is durably cancelled; later Timer START is rejected with a definitive no-commit result and must not create TimerCoreStarted.
- Timer START committed first: the gate records TimerCoreStarted as the winner; a later Cancel cannot be interpreted as a pre-start cancellation and cannot erase or reverse the confirmed Timer start.
- The winner is determined by the first successful transaction commit on the shared gate, never by client click order, request arrival order, network timing, or client timestamp.
- Concurrent attempts must contend on the same transactionally protected gate and be re-evaluated after transaction retry/conflict.
- Timer Core does not add CANCEL as a lifecycle command. CANCEL remains in the existing Host/Session authority boundary.
- The server must not accept START merely because the Timer Core's local state is IDLE; it must independently verify Host Session eligibility and the shared gate.

If the server cannot atomically commit the gate outcome together with lifecycle event, sequence/state, and operation result, it must reject START without partial writes. No split-brain or compensating client-side inference is permitted.

## 14. P0-03 — canonical request fingerprint and operation-result retention (required)

### Idempotency identity

The idempotency lookup key is the server-resolved tuple:

    (authenticatedOwnerId, sessionId, operationId)

- authenticatedOwnerId is derived from the authenticated server principal. It is never accepted from caller input.
- sessionId is the requested Session, after owner/session authorization succeeds.
- operationId is the stable opaque identifier supplied for one attempted command.
- The same operationId may be reused in a different owner or Session scope without colliding, but within the same owner + Session scope it identifies exactly one canonical request.

### Canonical request

The canonical request payload excludes the operationId because operationId is the lookup key. It consists of the exact ordered tuple:

    ["BrewMap.TimerAuthorityRequest", 1, sessionId, command, expectedSequence]

Canonical serialization is compact UTF-8 JSON with array order exactly as shown, no insignificant whitespace, no object-key ordering ambiguity, and no locale-dependent formatting. `expectedSequence` is a base-10 JSON integer. `sessionId` and `command` are exact validated strings; no case folding or silent trimming is permitted after validation.

The canonical request fingerprint is:

    lowercase_hex(SHA-256(UTF8(canonicalSerializedRequest)))

The server must compute the fingerprint independently. A client-supplied fingerprint, if ever present in a transport envelope, is not trusted as authority.

### Required behavior

- Same owner + Session + operationId + same fingerprint: return the exact original durable operation result; do not create another lifecycle event or sequence.
- Same owner + Session + operationId + different fingerprint: reject with a definitive operation identity conflict and perform no writes.
- Operation lookup must occur before expectedSequence validation so a retry of an already committed operation returns its original result even when the Session sequence has advanced.
- Lifecycle event, authoritative sequence/state, Start/Cancel winner outcome, canonical fingerprint, and durable operation result must be committed atomically for START.
- For PAUSE/RESUME/STOP, lifecycle event, sequence/state, fingerprint, and operation result must likewise be committed atomically.

### Retention

An operation result must not expire while its BrewSession remains active or while any retry/reconciliation of that Session can legitimately occur. After terminal Session closure, the operation result must be retained for at least the same period as the Session's authoritative lifecycle/audit record; it must never be deleted earlier than the event/sequence facts needed to validate or replay it. A shorter TTL is prohibited.

The exact post-terminal retention duration must follow the project's approved Session/audit retention policy. If that policy has not yet been approved, operation results must be retained without TTL until 00_10 approves a retention period. This is a logical retention rule, not a request to create a physical TTL field or index.

## 15. P0-04 — server UTC issuance and clock-regression behavior (required)

- `serverNowUtcMs` and each lifecycle event's `serverConfirmedAtMs` are issued by a trusted server environment. Browser `Date.now()`, `performance.now()`, RAF, device clocks, and client-supplied timestamps are never authoritative.
- The server must obtain the UTC timestamp inside the trusted transaction/commit boundary and compare it with the last durably committed lifecycle timestamp for the Session.
- If the trusted server UTC is earlier than the last committed lifecycle timestamp, the transaction must abort with **no writes**. It must not clamp, increment, substitute, or otherwise synthetically repair the timestamp.
- The adapter returns a typed definitive no-commit error `SERVER_TIME_REGRESSION`. Timer Core marks the projection UNVERIFIED and blocks further commands until successful reconcile. This error may clear the pending operation only because the adapter contract guarantees no commit occurred.
- On transaction retry, timestamps sampled by aborted attempts are discarded. Only the timestamp sampled by the final successful transaction attempt may be persisted and returned.
- The committed event timestamp must be non-decreasing across START, PAUSE, RESUME, and STOP. The response `serverNowUtcMs` must be greater than or equal to the committed event timestamp and the latest confirmed lifecycle timestamp.
- If server time is missing, malformed, or cannot be proven authoritative, the operation must fail closed; no client timestamp fallback is permitted.

## 16. P0 completion evidence and remaining boundary

The current P0-01 implementation requires `authoritativeLastSequence` from every successful `readLifecycle` result and rejects any mismatch against replayed history. This includes the empty-history/watermark-zero rule.

The current Timer Core remains a domain/runtime implementation. It does not implement the server transaction gate, server clock issuance, durable idempotency store, or physical persistence. Those remain Authority Adapter obligations and require the approved logical contract plus a separate physical mapping approved by 00_10.

CI evidence must identify the exact checkout SHA. A run on any ancestor commit, including prior Run #316 or #321, does not satisfy latest-HEAD validation.
