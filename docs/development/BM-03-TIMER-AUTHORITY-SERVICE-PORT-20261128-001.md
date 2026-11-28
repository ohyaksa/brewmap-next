# BM-03 Timer Authority Service — Schema-neutral Transaction Port

- Document ID: BM-03-DOC-20261128-TIMER-AUTHORITY-SERVICE-PORT-001
- Owner: 03 BM Next Engine / Timer Core
- Status: IMPLEMENTED REFERENCE SERVICE / PORT ONLY — NOT A FIRESTORE OR PRODUCTION ADAPTER
- Baseline: BM-SDB Schema v1.1.0 / DB v2.4 / DEC-07 / DEC-09 / DEC-10-03 / DEC-11
- Related work: PR #12 Timer Core; PR #17 Timer Runtime Projection / Pour Observation bridge
- Physical dependency: 02 mapping review and 00_10 approval remain required

## 1. Purpose

The existing public/brewmotion/timer-core.mjs remains the pure lifecycle interpreter. This module adds a schema-neutral Server Timer Authority Service around the existing lifecycle reducer through injected authenticated-owner, trusted server-time, event-identity, transaction, and persistence ports.

It is not imported by the browser application. It does not define or connect Firebase, Firestore, Cloud Functions, API endpoints, wire DTOs, physical collections, document paths, fields, indexes, Security Rules, or deployed infrastructure.

## 2. Implemented files

- tools/timer-authority/src/timer-authority-service.mjs
- tests/brewmotion/timer-authority-service.test.mjs

The service reuses the Timer Core reducer. It does not fork or duplicate lifecycle transition logic.

## 3. Required injected ports

### Service dependencies

- getAuthenticatedOwnerId(): obtains owner identity from trusted server authentication context. A command caller cannot supply the owner ID.
- readServerUtcMs(tx): obtains trusted server UTC inside the transaction boundary. There is no client-clock or Date.now() fallback.
- createEventId(context): supplies a server-generated lifecycle event identity.
- persistence.readConsistentLifecycle({ ownerId, sessionId }): returns complete lifecycle history, current logical Head, authoritative sequence watermark and trusted server read instant from one consistent snapshot.
- persistence.runLifecycleTransaction({ ownerId, sessionId }, work): runs work inside the persistence provider's real transaction boundary.

### Transaction-scoped methods

- assertSessionOwner({ ownerId, sessionId }) → `{ authorized, ownerScopeId }`. The 02 adapter must resolve the approved Auth UID → owner_user_id → Actor → BrewSession.owner_actor_id chain. `ownerScopeId` is the canonical BrewSession owner scope; it is not assumed to equal Auth UID or owner_user_id.
- readOperation({ ownerId, sessionId, operationId })
- readConsistentLifecycle()
- readHostSessionGate() → the shared transaction-read HostSessionGate logical state
- commitLifecycleTransition({ event, head, operation, gateTransition })

The adapter must read the common HostSessionGate in the same transaction as Operation, Head and complete Event history. 03 passes that logical Gate snapshot to the pure `evaluateHostSessionGate()` state machine. For START, the result contains a staged `nextGate` candidate. For PAUSE / RESUME / STOP, the result must authorize the transition only if the existing Gate is START_COMMITTED and does not change the Gate.

`commitLifecycleTransition` must atomically persist the append-only event, current Head projection, durable operation record, and `gateTransition.nextGate` when non-null. No partial write is permitted. The transaction adapter must commit the Gate and Timer facts in one Firestore REST transaction. If the Gate is missing, malformed, belongs to another owner scope/session, or rejects the transition, the command fails closed with no Timer writes.

The Gate owner scope supplied to the evaluator must come from the 02-verified BrewSession Actor mapping. The 03 service never infers it from Auth UID or owner_user_id.

## 4. Commit ordering and invariants

For every command:

1. Derive authenticated owner identity from the trusted server context.
2. Verify that the requested BrewSession belongs to that owner.
3. Read the operation record before checking expectedSequence.
4. If the operation exists, compare the server-computed canonical request fingerprint. Return the exact original durable result for an identical request; reject changed request reuse with OPERATION_ID_CONFLICT.
5. Read the complete event history, Head and watermark from the transaction snapshot.
6. Replay history from sequence 1 and require the replayed last sequence to equal the authoritative watermark. If a Head exists, require it to match replayed lifecycle state.
7. Require expectedSequence to equal the current authoritative sequence.
8. Obtain trusted server UTC within the transaction; reject clock regression.
9. Validate the transition through the existing Timer Core reducer.
10. For START only, stage the existing shared Host/Session Start-Cancel Gate claim. If the existing Gate is unavailable, START is rejected; no Timer-only Gate is created.
11. Atomically commit the event, Head and operation outcome.

The transaction adapter must enforce concurrency and uniqueness; a query-only pre-check is not sufficient. Timer START and Host Cancel must read/write the exact same shared Gate document in their respective transactions. No Timer Operation TTL or automatic expiry field is introduced. Retention remains an adapter / approved Session-retention obligation.

## 5. Canonical idempotency identity

The operation lookup scope is (authenticatedOwnerId, sessionId, operationId).

The versioned canonical request is the compact UTF-8 JSON representation of:

["BrewMap.TimerAuthorityRequest",1,"<sessionId>","<command>",<expectedSequence>]

The service computes lowercase SHA-256 over that canonical string. operationId is the lookup key and is intentionally excluded from the canonical request payload. Existing operation lookup precedes expected-sequence validation, so a committed operation can be resolved after later lifecycle events without creating a duplicate event.

## 6. Fail-closed behavior

- Missing owner/Session authorization, invalid history, duplicate event IDs, malformed watermark, missing Head for non-empty history, Head/history mismatch, and server time regression do not write.
- Unknown/unavailable server UTC does not fall back to browser or local wall-clock time.
- Missing or rejecting existing Host Gate blocks START.
- Failed transaction commit must roll back staged Gate and Timer changes together.
- Structurally invalid or out-of-order data is not sorted, repaired, normalized, or filled with inferred values.

## 7. Automated verification

The new unit test file contains 12 tests using an isolated in-memory transaction adapter. It covers:

- canonical request and SHA-256 fingerprint;
- trusted owner and dependency requirements;
- consistent full-history / watermark / Head validation;
- server-time regression and unavailable-clock rejection;
- START using an injected existing Gate and fail-closed behavior when Gate is absent or rejects;
- atomic staging / rollback of Gate + event + Head + operation;
- START / PAUSE / RESUME / STOP ordering and elapsed-state transitions;
- exact operation replay after later lifecycle events;
- changed request reuse conflict before sequence validation;
- stale sequence and owner-access rejection;
- duplicate/malformed history and no-TTL operation behavior.

These are unit tests against an in-memory transaction port. They do not prove a Firestore transaction, production Owner mapping, Security Rules, a real Host Gate, trusted deployed server UTC, or Emulator persistence.

## 8. 02 / 00_10 handoff requirements

02 must provide evidence for:

1. Existing Host/Session Start-Cancel Gate location, owner and transaction API.
2. Owner authorization and BrewSession ownership verification.
3. Approved physical source for Timer Head / sequence watermark.
4. Append-only Timer Lifecycle Event storage.
5. Owner-scoped operation identity, canonical fingerprint, exact durable result and retention.
6. Trusted server UTC acquisition and read-back in the chosen server runtime.
7. One atomic transaction covering existing Gate + Timer Event + Head + Operation.
8. Emulator evidence for concurrency, idempotency, owner isolation, server time and rollback.

The current repository fact-finding has not located the existing Gate or an approved Timer storage path. Until 02 supplies verifiable evidence and 00_10 approves the necessary physical mapping, no Firestore adapter, new collection/field/path/API/DTO, Timer-only Gate, production integration, merge, or deployment is authorized.
