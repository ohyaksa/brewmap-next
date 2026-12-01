# HostSessionAuthority

Owner: 03_4 BM Next Engine  
Persistence owner: 02  
Protected baseline: DB Design v2.4 / BM-SDB Schema v1.1.0 / DEC-07, DEC-09, DEC-10, DEC-11

## Purpose

This module is the single logical writer/orchestrator for BrewSession creation, Host Cancel, and Timer START authorization.

- `createBrewSession({ sessionId, operationId, sessionDraft })`: requires stable caller-held IDs for retries, resolves the verified Actor inside the transaction, creates the BrewSession parent, then stages the initial OPEN HostSessionGate using the same transaction context. The adapter must return an explicit boolean `replay` marker. Exact retries return the existing parent and a transaction-verified Gate without staging a duplicate create-only Gate; a changed payload under the same operation identity must fail with an operation conflict.
- `cancelSession({ sessionId, operationId, reason })`: requires the same stable operationId on retry, verifies Session ownership, stages the shared Gate's HOST_CANCEL transition, and persists the Host Cancel result using the same transaction context. A replay result is accepted only when Session, operationId, reason, status, and committed timestamp are all valid; a new Gate decision must exactly match the expected owner, Session, HOST_CANCEL winner, operationId, request fingerprint, and server timestamp.
- `authorizeTimerStart()`: delegates to the existing Timer Authority service. It does not create a second Timer writer or Gate, and validates that the returned durable result belongs to the requested Session, START command, and operationId.

## Physical adapter contract

02 implements the injected `HostSessionPersistenceAdapter` methods and owns all Firestore paths, physical field mapping, transaction primitives, Actor Master reads/writes, and identity mapping.

The 02 adapter must guarantee that `runCreateBrewSessionTransaction(work)` and `runHostCancelTransaction(work)` bind every supplied `tx` method to one actual Firestore REST transaction. A callback rejection or commit failure must roll back every staged write.

Create transaction methods:
- `resolveOwnerActor()`
- `createBrewSession({ sessionId, operationId, ownerActorId, sessionDraft })` — must return an explicit `replay: false` for a newly staged parent, or `{ replay: true, sessionId, sessionDocumentId, existingGate }` for an exact replay after verifying parent ownership and the existing common Gate in this transaction. If the same operation identity is reused with changed create input, reject it as an operation conflict.
- `stageOpenGate({ sessionId, sessionDocumentId, ownerScopeId })`

Cancel transaction methods:
- `assertSessionOwner({ sessionId })`
- `stageHostCancel({ sessionId, sessionDocumentId, ownerScopeId, operationId, requestFingerprint, committedAtMs, result })` — return the complete candidate Gate for a new winner, or the existing durable result for an exact replay. Changed payload under the same operation identity is a conflict.
- `persistHostCancelResult({ sessionId, sessionDocumentId, operationId, result })` — operationId must be durable/idempotent; the persisted result must match the Gate winner's Session, operationId, reason, status, and committed timestamp.

The Gate helper must use the same Gate path as Timer START and the 03 pure evaluator. It must not open or commit a separate transaction.

## Identity requirements

The adapter returns a verified identity only after proving:

`Auth UID → IdentityCrosswalk → owner_user_id → Actor Identity Mapping → actor_id → actors/{actor_id}`

The relationship is 1:1 in both directions. This module accepts only the normalized adapter DTO state `lifecycleStatus: "ACTIVE"` and `oneToOneVerified: true`. `lifecycleStatus` is an adapter result, not a new Actor field or a newly approved Schema enum. The 06_3 Schema v1.1.0 inspection found `Actor.status` is a string without an allowed-token enum; 02 must provide approved source evidence for the actual stored status token before mapping it to canonical `ACTIVE`. Until that evidence exists, 02 must return an unverified identity and Host Session creation fails closed. Caller-supplied owner aliases are rejected at the create API boundary and inside `sessionDraft`; a client-provided Local Actor ID is never accepted as `ownerActorId`. The official Actor path is `actors/{actor_id}`, with `BrewSession.owner_actor_id = actor_id`.

### Local Actor and explicit account-linking boundary

- Local Actor is local-only identity data and is not a cloud Actor Master record.
- This module does not create Local BrewSession records, provide an offline Timer Authority, perform account linking, or write Actor Master records.
- An explicit account-linking workflow must preserve the existing Local Actor ID. Preserving that ID does not authorize using it as `ownerActorId`, `ownerScopeId`, Auth UID, or `BrewSession.owner_actor_id`.
- After account linking, the trusted persistence resolver must independently resolve the authenticated cloud UID to exactly one `owner_user_id`, then to exactly one cloud `actor_id` in both directions, and verify the remote `actors/{actor_id}` document.
- Only after those persisted ownership checks may the resolver return `oneToOneVerified: true` and the canonical DTO fields required by `verifiedActor()`. A missing mapping, duplicate, mismatch, absent remote Actor, or unapproved/unverifiable stored Actor status must fail closed.
- The actual stored `Actor.status` token has not been approved. This contract does not nominate `ACTIVE` as a raw stored token or authorize a status write. The adapter must not synthesize canonical `lifecycleStatus: "ACTIVE"` until the real stored token is backed by approved evidence.
- Local Actor ID retention and cloud Actor ownership mapping are separate responsibilities. This HostSessionAuthority consumes only the trusted cloud identity result; it does not reconcile, overwrite, or promote the Local Actor ID.

## Safety boundary

- No Schema v1.1.0 or DB Design v2.4 modification.
- No invented BrewSession fields, Actor fields, collections, or indexes.
- No write to `execution_events` for Timer Lifecycle.
- No Production Firebase, Rules, Indexes, migration, merge, or deployment.
- The module's tests use a fake transaction adapter. They are orchestration unit tests, not Firestore Emulator or real Host writer integration evidence.


## 03 logical validation added

- Strict JSON Session draft cloning with recursive freezing; undefined/function/symbol values, accessors, sparse arrays, cycles, non-finite numbers, and provider-specific objects fail before the persistence transaction opens.
- Caller-supplied owner aliases are rejected before any write.
- Create results require an explicit `replay` boolean; retries validate the existing Gate identity and recognized status.
- Host Cancel validates the full new Gate winner tuple and validates durable replay results against the exact request.
- Timer START validates the returned Session, command, and operation identity.
- These checks remain adapter-neutral unit-level safeguards. They do not establish Firestore transaction atomicity or actual Actor/Session physical mapping.
