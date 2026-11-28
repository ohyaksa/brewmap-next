# HostSessionAuthority

Owner: 03_4 BM Next Engine  
Persistence owner: 02  
Protected baseline: DB Design v2.4 / BM-SDB Schema v1.1.0 / DEC-07, DEC-09, DEC-10, DEC-11

## Purpose

This module is the single logical writer/orchestrator for BrewSession creation, Host Cancel, and Timer START authorization.

- `createBrewSession({ sessionId, operationId, sessionDraft })`: requires stable caller-held IDs for retries, resolves the verified Actor inside the transaction, creates the BrewSession parent, then stages the initial OPEN HostSessionGate using the same transaction context. Exact retries must return the existing parent and a transaction-verified Gate without staging a duplicate create-only Gate.
- `cancelSession({ sessionId, operationId, reason })`: requires the same stable operationId on retry, verifies Session ownership, stages the shared Gate's HOST_CANCEL transition, and persists the Host Cancel result using the same transaction context.
- `authorizeTimerStart()`: delegates to the existing Timer Authority service. It does not create a second Timer writer or Gate.

## Physical adapter contract

02 implements the injected `HostSessionPersistenceAdapter` methods and owns all Firestore paths, physical field mapping, transaction primitives, Actor Master reads/writes, and identity mapping.

The 02 adapter must guarantee that `runCreateBrewSessionTransaction(work)` and `runHostCancelTransaction(work)` bind every supplied `tx` method to one actual Firestore REST transaction. A callback rejection or commit failure must roll back every staged write.

Create transaction methods:
- `resolveOwnerActor()`
- `createBrewSession({ sessionId, operationId, ownerActorId, sessionDraft })` — same operationId/sessionId replay must return `{ replay: true, sessionDocumentId, existingGate }` after verifying parent ownership and the existing common Gate in this transaction.
- `stageOpenGate({ sessionId, sessionDocumentId, ownerScopeId })`

Cancel transaction methods:
- `assertSessionOwner({ sessionId })`
- `stageHostCancel({ sessionId, sessionDocumentId, ownerScopeId, operationId, requestFingerprint, committedAtMs, result })`
- `persistHostCancelResult({ sessionId, sessionDocumentId, operationId, result })` — operationId must be durable/idempotent; changed payload under the same operation identity is a conflict.

The Gate helper must use the same Gate path as Timer START and the 03 pure evaluator. It must not open or commit a separate transaction.

## Identity requirements

The adapter returns a verified identity only after proving:

`Auth UID → IdentityCrosswalk → owner_user_id → Actor Identity Mapping → actor_id → actors/{actor_id}`

The relationship is 1:1 in both directions; Actor must be ACTIVE. Caller-supplied owner aliases are rejected by this module. The official Actor path is `actors/{actor_id}`, with `BrewSession.owner_actor_id = actor_id`.

## Safety boundary

- No Schema v1.1.0 or DB Design v2.4 modification.
- No invented BrewSession fields, Actor fields, collections, or indexes.
- No write to `execution_events` for Timer Lifecycle.
- No Production Firebase, Rules, Indexes, migration, merge, or deployment.
- The module's tests use a fake transaction adapter. They are orchestration unit tests, not Firestore Emulator or real Host writer integration evidence.
