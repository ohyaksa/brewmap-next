# BM-05 Provisioning Orchestration ↔ Repository Alignment

- Document ID: BM-05-PROVISIONING-ORCHESTRATION-ALIGNMENT-20261130-001
- Version: 0.1 — 00_11 implementation adapter addendum (approved for Demo implementation)
- Date: 2026-11-30 (Asia/Seoul)
- Related implementation: PR #41 Repository / Lease / FAILED
- Related contract: Platform-Support Identity Sidecar Schema v1.0.1 DRAFT
- Protected baselines: BM-SDB Schema v1.1.0 / DB Design v2.4
- Status: **Static mismatch confirmed / adapter addendum approved by 00_11 / implementation and Emulator validation pending**

## 1. Purpose and decision boundary

This document resolves the integration gap between:

1. the current provider-independent D-05 Provisioning Orchestrator in `tools/provisioning/src/provisioning-service.js`; and
2. the new Firestore Repository / Lease / FAILED slice in PR #41.

It proposes a narrow, versioned **implementation adapter addendum**. It does not change the Sidecar physical schema, add collections or fields, approve production credentials, or authorize live provisioning.

### Protected decisions

- Preserve exactly the three approved Sidecar path patterns:
  - `user_accounts/{owner_user_id}`
  - `identity_crosswalks/{auth_uid}`
  - `user_accounts/{owner_user_id}/provisioning_requests/{request_id}`
- Do not change BM-SDB Schema v1.1.0 or DB Design v2.4.
- Do not add Audit fields, collections, queues or outboxes.
- Do not create a real Auth account or write Production Firebase.
- Alias Domain, HMAC secret custody/rotation and production owner allocator remain blocked.
- The Local Actor ID, Auth UID, owner_user_id and Cloud Actor ID remain separate namespaces.

## 2. Exact baseline reviewed

| Item | Exact baseline |
|---|---|
| PR #41 Repository / Lease / FAILED | `3dd24aebfa33c74040a5c246da973e3bf97b7413` |
| PR #41 base | `cf2d52c6e3e7d206d6e49b4498cf5ed763475e22` |
| Existing Orchestrator `provisioning-service.js` blob | `6fc090b4b846ae24e97d298d23243fb6ed05c87f` |
| Existing provisioning README blob | `43c6d33a611b6ce27cf0ca6be581f0a35185424d` |
| Sidecar Schema v1.0.1 DRAFT | PR #37 head `0aaded2a99361e1f4c7172e9451375a967b04d6f` |

PR #41 is intentionally scoped to `claim()`, `release()` and explicit `markFailed()`. It is not a complete ProvisioningRepository and does not claim to be wired to `provisionUser()`.

## 3. Confirmed incompatibilities

### 3.1 Request-first ordering

Current Orchestrator order:

1. `requests.claim({ requestId, normalizedUserId, leaseOwner, leaseMs })`
2. `requests.get(requestId)`
3. If absent, `requests.save(REQUESTED)`
4. Create or reconcile Firebase Auth
5. Allocate owner_user_id
6. Read/create Crosswalk
7. Change Lifecycle and Auth enabled state
8. Save COMPLETED
9. In `finally`, call `requests.release({ requestId, leaseOwner })`

Sidecar T0 requires the opposite order for the initial record:

1. Trusted pre-transaction checks normalize canonical_user_id, derive and validate owner_user_id, resolve an approved internal_alias and validate request_id.
2. In one transaction, create `USER_ACCOUNT` and nested `REQUESTED` record atomically.
3. Set Parent `active_provisioning_request_id=requestId`, lease owner/expiry null, generation 0.
4. Only then enter T1 Claim.

The current Orchestrator cannot perform T0 because owner allocation occurs after Auth creation and the Parent/Request creation API is absent.

### 3.2 Claim signature and return contract

| Current Orchestrator | PR #41 Repository |
|---|---|
| `requestId` | `requestId` |
| `normalizedUserId` | `ownerUserId` required |
| `leaseOwner` | `leaseOwnerId` |
| `leaseMs` | `leaseMs` |
| generation not retained | returns monotonic `generation` |

The Orchestrator must retain the returned generation for every subsequent mutation. The Repository must not infer owner_user_id from an untrusted caller field.

### 3.3 Release fencing

Current `finally` releases with `{ requestId, leaseOwner }`. The approved fence requires all four values:

`{ ownerUserId, requestId, leaseOwnerId, claimGeneration }`

An unfenced release adapter must not be provided as a compatibility shim. A stale worker must not clear a newer lease.

### 3.4 Missing transactional operations

The Sidecar contract requires:

- `createOrReadRequest({ canonicalUserId, internalAlias, requestId })`
- `claim({ ownerUserId, requestId, leaseOwnerId, leaseMs })`
- `persistAuthUidAndCrosswalk({ ownerUserId, requestId, leaseOwnerId, claimGeneration, authUid })`
- `transitionLifecycle({ ownerUserId, requestId, leaseOwnerId, claimGeneration, expectedStatus, nextStatus })`
- `release({ ownerUserId, requestId, leaseOwnerId, claimGeneration })`

The earlier 00_11 interpretation adds a separate sixth MUST operation, `markFailed()`, from §6.1. PR #41 has only `claim()`, `release()` and `markFailed()`. The missing T0, T2 and T3 repository operations are not implemented.

### 3.5 Auth-created state persistence ambiguity

Sidecar §8 says that after Firebase Auth creation is confirmed, the system must persist `AUTH_CREATED` and the UID in a separate lease-fenced transaction. The same contract later defines T2 as an atomic transaction that creates the Crosswalk, sets `USER_ACCOUNT.auth_uid`, sets Request UID and transitions the Request to `CROSSWALK_CREATED`.

The current §7.2 method list does not explicitly name a dedicated Auth-created persistence operation. It is unsafe to silently use `persistAuthUidAndCrosswalk()` for two different commits or to fall back to arbitrary Request `save()`.

**Proposal:** add a narrowly scoped `recordAuthCreated()` operation to the implementation adapter contract. It stores only Request `auth_uid`, status `AUTH_CREATED` and `updated_at` in one transaction, after validating the current lease tuple. It does not update Parent `auth_uid`, create Crosswalk, change Lifecycle or create Actor data.

### 3.6 Recoverable Request-status persistence

The existing Orchestrator writes `PARTIAL` or `RESPONSE_UNKNOWN` through arbitrary `requests.save()`. The new Repository has no safe fenced status-transition operation for these recoverable states.

**Proposal:** add `recordRecoverableFailure()` (or an equivalently named explicit Request transition operation) that:
- accepts only the current owner/request/leaseOwner/generation tuple;
- enforces the existing state transition allow-list;
- accepts only a safe uppercase error code;
- changes Request status and `last_error_code` transactionally;
- does not clear Parent active request lock;
- never converts an unknown external outcome into FAILED.

### 3.7 Crosswalk atomicity

Current Orchestrator uses a separate `findPair()` read and `createImmutablePair()` call. A pre-read is not an atomic uniqueness guarantee.

T2 requires one caller-owned transaction to read Parent, Request and Crosswalk before any writes, then atomically:
- create Crosswalk using the exact Auth UID document ID;
- set `USER_ACCOUNT.auth_uid` from null to the verified UID;
- set Request `auth_uid` and status `CROSSWALK_CREATED`;
- set native Firestore timestamps.

Existing Crosswalk is immutable; exact same tuple replay is a no-op; any conflict fails closed. The Orchestrator must call this one trusted operation rather than separate Crosswalk read and write ports.

### 3.8 Lifecycle completion atomicity

Current Orchestrator separately calls Lifecycle transitions, Auth enable, Request COMPLETED save and lease release.

Required order:

1. Transaction: `PENDING_ACTIVATION -> ACTIVATING`, after Crosswalk/account UID pair verification.
2. External side effect outside the transaction: enable Auth.
3. If the Auth enable response is ambiguous, reconcile Auth state; keep Lifecycle `ACTIVATING` until confirmed.
4. Final transaction: `ACTIVATING -> ACTIVE`, Request `COMPLETED`, `completed_at`, and clear Parent `active_provisioning_request_id`, lease owner and lease expiry together. Preserve the monotonic generation.

**Proposal:** keep the existing `transitionLifecycle()` entry point. When called for `ACTIVATING -> ACTIVE`, its defined behavior must include the final Request completion and Parent lock/lease release in the same transaction. A separate unfenced finalizer is not allowed.

### 3.9 FAILED handling

The current Orchestrator catches all exceptions into `PARTIAL` or `RESPONSE_UNKNOWN` and then performs an unfenced release. The new `markFailed()` remains a separate terminal operation and may only run after trusted server-side Auth reconciliation definitively proves no unresolved Auth/Crosswalk side effect remains.

- Unknown Auth create/enable outcomes stay recoverable.
- Any known Auth UID not fully reconciled stays recoverable.
- Any Crosswalk committed or partially observed stays recoverable.
- `markFailed()` is not a generic catch handler and must not accept a client boolean as proof.

## 4. Proposed aligned operation contract

This table is a **00_11 proposal for a versioned implementation addendum**. It does not edit Sidecar Schema v1.0.1 or change its physical fields.

| Order | Operation | Transaction / boundary | Required result |
|---:|---|---|---|
| T0 | `createOrReadRequest()` | Preflight owner allocator outside transaction; Parent + Request creation/replay in one transaction | Stable owner_user_id, request state, initial lock and generation 0 |
| T1 | `claim()` | One transaction | Claim generation and lease tuple |
| Auth | Auth create/reconcile | External Auth adapter outside transaction | Verified UID or recoverable unknown state |
| A1 | `recordAuthCreated()` | One fenced transaction | Request auth_uid + AUTH_CREATED |
| T2 | `persistAuthUidAndCrosswalk()` | One fenced transaction | Immutable Crosswalk + Parent auth_uid + Request CROSSWALK_CREATED |
| T3a | `transitionLifecycle(PENDING_ACTIVATION, ACTIVATING)` | One fenced transaction after T2 verification | Lifecycle ACTIVATING |
| Auth enable | Auth adapter | Outside transaction | Confirmed enabled or recoverable unknown |
| T3b | `transitionLifecycle(ACTIVATING, ACTIVE)` | One fenced transaction | Lifecycle ACTIVE + Request COMPLETED + Parent lock/lease release |
| Recoverable | `recordRecoverableFailure()` | One fenced transaction | PARTIAL / RESPONSE_UNKNOWN; lock retained; lease may then be released with full fence |
| Terminal | `markFailed()` | Trusted external reconciliation first, then one transaction | Request FAILED + Parent active lock/lease release atomically |
| Retry/exit | `release()` | One transaction | Clear lease only; retain active request lock and generation |

### 4.1 T0 dependencies

`createOrReadRequest()` requires trusted injected owner ID allocator and explicit alias input. For Demo Emulator, use deterministic synthetic test allocation only. Production HMAC key custody and real Alias Domain remain blocked.

It must validate all identifiers before Transaction entry and must create Parent + child Request together. One without the other, request reuse for a different canonical ID, immutable identity mismatch or a different unresolved Parent request is a zero-write integrity conflict.

### 4.2 Request DTO mapping

The existing service uses names such as `normalizedUserId` and `uid`; Sidecar storage uses `canonical_user_id` and `auth_uid`. A single mapper must own these conversions. Arbitrary objects must not be passed to unrestricted `save()`.

The service must retain:
- `ownerUserId`
- `requestId`
- `leaseOwnerId`
- `claimGeneration`
- current processing status
- Auth UID only after trusted Auth confirmation

No value may be reconstructed from client input during retries.

## 5. Proposed Orchestrator responsibility split

The service core should retain only:
- input normalization and policy validation;
- Master MFA verification outside transactions;
- Auth create/find/enable/reconciliation orchestration outside Firestore callbacks;
- ordered calls to the typed Repository operations;
- safe Audit intent generation;
- error classification to PARTIAL / RESPONSE_UNKNOWN / definitive FAILED.

The Firestore Repository should own all Sidecar persistence and atomicity:
- T0 account/request create or exact replay;
- T1 claim and generation fencing;
- A1 Auth-created persistence;
- T2 immutable Crosswalk binding;
- T3 lifecycle and final completion;
- recoverable Request status transition;
- nonterminal release;
- terminal FAILED transition.

Remove the old arbitrary Request `get()/save()` writes and separate Crosswalk `findPair()/createImmutablePair()` writes from the production integration path once the typed Repository adapter is implemented and tested.

## 6. Required test coverage for the separate implementation PR

### T0
- Parent + Request create in exactly one transaction.
- Exact replay is a no-op and returns identical IDs.
- Parent present / Request absent and inverse mismatch fail closed.
- Request ID reuse by another canonical_user_id fails with zero writes.
- Another active unresolved Request prevents a second request.
- Invalid owner, request or canonical IDs are rejected before transaction entry.

### T1 / fencing
- Claim increments Parent generation and Request attempt_count / claim_generation atomically.
- Active unexpired lease blocks second worker.
- Expired takeover increments generation.
- All later operations reject stale owner/request/generation with zero writes.

### Auth and A1
- Auth calls never occur inside retryable transaction callback.
- Auth creation ambiguity is reconciled by alias + immutable request marker; no blind duplicate creation.
- A1 persists AUTH_CREATED + UID using exact current lease fence.
- If Auth is unknown, state remains RESPONSE_UNKNOWN; no crosswalk write.

### T2
- Crosswalk, Parent auth_uid and Request CROSSWALK_CREATED commit together or not at all.
- Exact replay is a no-op.
- Same UID/different owner and same owner/different UID conflict.
- Crosswalk provenance and timestamps are valid; all timestamps are native Firestore Timestamp.
- No Actor Master or actor_id is created/assigned.

### T3
- Crosswalk/account UID pair is reverified before Lifecycle transition.
- Auth enable happens outside transaction.
- Ambiguous Auth enable keeps Lifecycle ACTIVATING.
- Confirmed enable followed by final transaction writes ACTIVE + COMPLETED + lock/lease cleanup atomically.
- Abort rolls back both Parent and Request.

### Recoverable and terminal failures
- PARTIAL / RESPONSE_UNKNOWN retain Parent active request lock.
- Release clears only the current lease tuple; it does not release the unresolved account lock.
- Stale worker writes zero documents.
- FAILED cannot occur without server-side reconciliation proof.
- FAILED + Parent lock/lease release is atomic; forced transaction failure leaves both documents unchanged.

### Compatibility and safety
- Demo Emulator only: `demo-brewmap-next`.
- No Production Auth/Firestore, no real user data.
- No Rules, Indexes, IAM, migration, new collection, schema or Audit changes.
- Preserve existing password safety, Master MFA and existing D-05 state machine.
- Run regression tests for existing service-core mocks and new Repository integration fixtures.

## 7. 00_11 implementation adapter addendum v0.1 — decisions

00_11 has resolved the implementation-contract gaps without changing the Sidecar physical schema or its field dictionary.

### 7.1 Required Repository operations

Keep all five §7.2 operations and their existing parameter meanings. In addition:

6. `markFailed({ ownerUserId, requestId, leaseOwnerId, expectedGeneration, safeErrorCode })` remains a separate terminal operation as previously decided by 00_11 from §6.1 MUST. It requires trusted server-side Auth reconciliation; no client boolean is accepted.
7. `recordAuthCreated({ ownerUserId, requestId, leaseOwnerId, claimGeneration, authUid })` is required by §8 Auth creation. In one transaction it validates the current lease tuple and allowed Request state, then writes Request.auth_uid, status AUTH_CREATED and updated_at. It does not update USER_ACCOUNT.auth_uid, create Crosswalk, change Lifecycle or create Actor data.
8. `recordRecoverableFailure({ ownerUserId, requestId, leaseOwnerId, claimGeneration, expectedStatus, nextStatus, safeErrorCode })` persists only permitted PARTIAL / RESPONSE_UNKNOWN transitions and last_error_code in one fenced transaction. It must not clear the Parent active request lock. The subsequent `release()` clears only the current lease tuple; the unresolved request lock remains.

These operations do not add stored fields or collections. They formalize transactions already required by the existing state machine and §8.

### 7.2 T3 finalization rule

Keep the existing `transitionLifecycle()` entry point.

- `PENDING_ACTIVATION -> ACTIVATING`: update only the account lifecycle after T2 Crosswalk/account UID verification.
- `ACTIVATING -> ACTIVE`: in the same caller-owned transaction, verify the lease tuple and Crosswalk/account UID pair; set USER_ACCOUNT lifecycle ACTIVE; set Request status COMPLETED and completed_at; clear Parent active_provisioning_request_id, provisioning_lease_owner_id and provisioning_lease_expires_at. Preserve provisioning_lease_generation.
- An Auth enable call must occur outside the Firestore transaction and must be confirmed before the final transition.
- Ambiguous Auth enable remains ACTIVATING and recoverable.

No independent completion or unfenced cleanup operation is permitted.

### 7.3 T0 owner allocator and alias inputs

`createOrReadRequest()` receives canonicalUserId, internalAlias and requestId as in §7.2.

- The owner_user_id allocator is a required trusted dependency injected into the server-side Repository factory. It must derive the canonical 48-character owner ID from the exact approved allocator algorithm and must be deterministic for the same canonical user ID.
- The allocator runs before entering the retryable transaction callback. Its output is validated before path creation.
- No HMAC key bytes, secret, secret identifier or key material is stored in Firestore, source code, test fixtures or logs.
- Demo Emulator tests use a synthetic injected allocator only. Production HMAC key custody/registration remains blocked.
- internalAlias must be explicitly supplied by trusted server configuration. Alias Domain remains unapproved for Production; missing/placeholder configuration blocks live provisioning with zero writes.

### 7.4 Service-to-Repository mapping

The Orchestrator must stop using untyped `requests.get()/save()` for Sidecar persistence and must not split Crosswalk uniqueness into a separate read followed by write.

- `normalizedUserId` maps to canonicalUserId.
- `uid` maps to auth_uid.
- leaseOwner maps to leaseOwnerId.
- The generation returned by Claim is retained and passed unchanged to every later mutation.
- All Request status changes are typed, fenced Repository operations.
- Auth create/find/enable and Master MFA verification remain outside retryable transaction callbacks.
- Audit append is separate from Sidecar transaction writes and uses only the existing approved Audit adapter boundary.

### 7.5 Required integration acceptance

The separate implementation PR must demonstrate T0/T1/A1/T2/T3, recoverable transitions, release fencing and FAILED reconciliation on Demo Emulator at one exact SHA. It must include replay, concurrent claim, stale worker, transaction abort/rollback, ambiguous Auth response, Crosswalk conflict, lifecycle completion and no-write tests.

This addendum is an implementation API clarification only. No Schema v1.0.1 field, path, state, entity, collection or version changes are made. BM-SDB Schema v1.1.0 and DB Design v2.4 remain immutable.

## 8. Execution boundary and status

- Status: **Adapter addendum approved by 00_11; implementation and Emulator validation pending.**
- PR #41 claim/release/markFailed slice remains separate and retains its own independent QA gate.
- The separate orchestration integration implementation must be a new Draft PR stacked on the exact PR #41 baseline.
- Production Firebase/Auth, real accounts, Rules/Indexes/IAM, Migration, Merge and Deploy remain outside scope.

## 8. Execution boundary and status

- Status: **DRAFT — static integration gap confirmed; code not modified in this proposal.**
- PR #41 claim/release/markFailed slice remains separate and retains its own independent QA gate.
- This alignment proposal is a separate workstream; it must not be merged as a proxy for Repository integration completion.
- Production Firebase/Auth, real accounts, Rules/Indexes/IAM, Migration, Merge and Deploy are outside scope.
