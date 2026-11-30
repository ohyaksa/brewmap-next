# Platform-Support Provisioning Repository API Addendum v1.0.1 DRAFT

- Document ID: BM-00-PROVISIONING-REPOSITORY-API-ADDENDUM-20261130-001
- Version: 1.0.1 DRAFT
- Owner: 00 BrewMap integrated operations
- Date: 2026-11-30 (Asia/Seoul)
- Base contracts: Platform-Support Identity Sidecar Schema / Field Dictionary v1.0.1 DRAFT; BM-SDB Schema v1.1.0; DB Design v2.4
- Status: Draft implementation contract; exact-source review and Demo Emulator conformance are required before acceptance.
- Non-effect: This addendum does not amend or supersede the Sidecar schema, BM-SDB Schema v1.1.0, DB Design v2.4, D-05 contracts, or existing DEC decisions. It adds no Entity, Collection, field, top-level data area, persisted status, or physical path.

## 1. Problem statement

The Sidecar v1.0.1 draft defines the transaction sequence in §8, but its §7.2 method list does not expose every transaction boundary required by that sequence.

1. T0 requires account + REQUESTED child creation before Claim, but the legacy D-05 service calls Claim before creating the Request.
2. T0 requires the deterministic owner ID before the account/request transaction; the legacy service allocates it after Auth creation.
3. §8 requires a lease-fenced transaction to persist AUTH_CREATED + Auth UID before the Crosswalk transaction, but §7.2 has no method for this stage.
4. T2 must atomically create Crosswalk, set USER_ACCOUNT.auth_uid, and move the Request to CROSSWALK_CREATED. It cannot be implemented as findPair() followed by a separate createImmutablePair().
5. T3 must atomically set USER_ACCOUNT ACTIVE, Request COMPLETED, completed_at, and clear the active request lock and lease after Auth enable has been confirmed. §7.2 has no explicit completion method.
6. The legacy service's finally release({requestId, leaseOwner}) omits owner_user_id and claim generation and is not compatible with the fencing contract.

This document makes the §8 transaction boundaries explicit as a versioned adapter API. It does not authorize real account provisioning or external side effects.

## 2. Repository contract — eight explicit operations

The Repository exposes exactly these operations for this implementation slice:

1. createOrReadRequest(...)
2. claim(...)
3. recordAuthCreated(...)
4. persistAuthUidAndCrosswalk(...)
5. transitionLifecycle(...)
6. completeProvisioning(...)
7. release(...)
8. markFailed(...)

markFailed() is the separately required operation already established by the 2026-11-30 00_11 decision. It remains distinct from release() and must not be hidden inside transitionLifecycle().

Every method is trusted-server-only. No method accepts owner identity as authority from an HTTP body or browser. ownerUserId, leaseOwnerId, and claimGeneration are supplied only by a trusted server orchestration boundary. All mutations validate canonical identifiers before opening a Firestore transaction or constructing physical document paths.

### 2.1 createOrReadRequest — T0

Signature:

    createOrReadRequest({
      ownerUserId,
      canonicalUserId,
      internalAlias,
      requestId
    }) -> { created, replay, account, request }

Preconditions:
- canonicalUserId is normalized by the existing D-05 normalizeUserId() contract and matches ^[a-z0-9]{4,24}$.
- ownerUserId is produced by the approved v1 HMAC allocator in trusted server code and passes the canonical 48-character format check.
- internalAlias is produced only from an explicitly approved and validated runtime Alias Domain. Missing/placeholder domain blocks before any write.
- requestId passes canonical lowercase prv_ + UUIDv4 validation.
- Master authority/MFA is verified once by the trusted orchestration boundary before this call, never inside a retryable Firestore transaction.
- This method does not calculate owner IDs, generate aliases, issue secrets, call Firebase Auth, send email, or perform external side effects.

Single caller-owned Firestore transaction:
1. Read USER_ACCOUNT and the target child Provisioning Request before staging any write.
2. If both are absent, atomically create the complete USER_ACCOUNT and REQUESTED child records using fields and native Firestore Timestamp types defined by Sidecar §3 and §5. Set parent active_provisioning_request_id=requestId, lease owner/expiry=null, generation=0.
3. If both exist and every immutable identity and path/document-ID invariant matches exactly, return idempotent replay without writes.
4. If the parent exists for the same canonical identity but the target child is absent, a new request may be created only when the parent has no unresolved active request and no active lease; create the child and set parent active_provisioning_request_id=requestId in the same transaction.
5. If only one of parent/child exists, or any owner/canonical/request/alias field conflicts, reject fail-closed without writes.
6. A requestId reused for another owner or canonical identity is a hard conflict. No overwrite, merge, reassign, or delete.

Return values are detached read-only snapshots. Replay must not increment attempts, generations, or timestamps.

### 2.2 claim — T1

Existing signature retained:

    claim({ ownerUserId, requestId, leaseOwnerId, leaseMs })
      -> { acquired, generation?, attemptCount?, reasonCode? }

- The account and Request must already exist from T0.
- Parent active_provisioning_request_id must equal requestId before a lease can be acquired.
- Parent provisioning_lease_generation and Request claim_generation must be equal before claim.
- A claim or expired takeover increments the generation and attempt_count atomically.
- Lease expiry uses an explicitly injected trusted server clock. No Date.now() fallback and no client-supplied time.
- Return the exact generation; every subsequent mutation must carry it.
- No Auth side effect is allowed before a successful claim.

### 2.3 recordAuthCreated — AUTH_CREATED + UID persistence

Signature:

    recordAuthCreated({
      ownerUserId, requestId, leaseOwnerId, claimGeneration, authUid
    }) -> { recorded, replay }

Purpose:
- This is the explicit transaction missing from the original §7.2 list.
- It corresponds only to the §8 step “Persist AUTH_CREATED and UID using a separate transaction with current lease fencing.”
- It is NOT the T2 Crosswalk operation.

Preconditions:
- Auth creation or readback has occurred outside Firestore transaction.
- The trusted Auth adapter reconciled the exact deterministic alias and verified immutable custom metadata provisioningRequestId=requestId; authUid is the verified Auth record UID.
- authUid passes the full Auth UID / Firestore document ID preflight before transaction entry.
- No Crosswalk is created in this method. USER_ACCOUNT.auth_uid remains null until T2.

One transaction reads Parent and Request; validates owner/request/path/canonical identity, active request lock, lease owner, generation equality, unexpired lease, permitted status transition, and UID consistency before any write. On success it writes only Request.status=AUTH_CREATED, Request.auth_uid=authUid, updated_at. An exact same AUTH_CREATED + UID replay is a no-op. Different UID or conflicting state fails closed. Parent.auth_uid is not changed here.

### 2.4 persistAuthUidAndCrosswalk — T2

Existing §7.2 method name retained; exact signature:

    persistAuthUidAndCrosswalk({
      ownerUserId, requestId, leaseOwnerId, claimGeneration, authUid
    }) -> { linked, replay }

One caller-owned Firestore transaction reads USER_ACCOUNT, Request, and identity_crosswalks/{authUid} before staging writes. It validates:
- Parent/child path and immutable identity equality;
- Current active request lock, lease owner, generation and unexpired trusted-server lease;
- Request is AUTH_CREATED and Request.auth_uid equals authUid;
- Parent.auth_uid is null or exactly authUid;
- Crosswalk is absent, or an exact immutable replay with all four fields and original request provenance matching this request;
- No existing mapping points this UID to another owner, and no different UID is already bound to this owner.

On a new link, stage all three mutations in the same transaction:
1. Create-only IdentityCrosswalk with auth_uid, owner_user_id, provisioning_request_id, created_at (native Firestore Timestamp).
2. USER_ACCOUNT.auth_uid null → authUid.
3. Request.auth_uid=authUid and status=CROSSWALK_CREATED, updated_at.

No Actor Master creation or actor_id assignment is allowed. Do not split the three writes across calls. Conflicting or unreadable data aborts with zero writes.

### 2.5 transitionLifecycle — T3 preparation only

Signature:

    transitionLifecycle({
      ownerUserId, requestId, leaseOwnerId, claimGeneration,
      expectedStatus: "PENDING_ACTIVATION", nextStatus: "ACTIVATING"
    }) -> { transitioned, replay }

- The only transition in this Repository operation is PENDING_ACTIVATION → ACTIVATING.
- It requires a verified Crosswalk + USER_ACCOUNT.auth_uid pair and a Request in CROSSWALK_CREATED, all read in the same transaction.
- It is fenced by the exact current lease tuple.
- Auth enable is an external side effect and MUST occur outside Firestore transaction after ACTIVATING commits.
- This method cannot set ACTIVE or COMPLETED and cannot clear the Parent lock/lease.

### 2.6 completeProvisioning — T3 completion

Signature:

    completeProvisioning({
      ownerUserId, requestId, leaseOwnerId, claimGeneration, authUid
    }) -> { completed, replay }

Pre-transaction trusted proof:
- The orchestration boundary confirms through Firebase Auth Admin readback/reconciliation that the exact Auth UID associated with this request is enabled (disabled=false) and retains the same immutable provisioningRequestId marker.
- Auth readback is external I/O and runs outside the retryable Firestore transaction. Unknown, timed-out, missing, or conflicting results are not proof and must stop before transaction entry.

Single Firestore transaction:
1. Read Parent, Request, and Crosswalk before writes.
2. Verify current lease tuple, identity/provenance, Crosswalk, Parent.auth_uid, Request.auth_uid, Parent.lifecycle=ACTIVATING, and Request.status=CROSSWALK_CREATED.
3. Atomically set USER_ACCOUNT.account_lifecycle_status=ACTIVE; set Request.status=COMPLETED and completed_at/updated_at; clear Parent.active_provisioning_request_id, provisioning_lease_owner_id and provisioning_lease_expires_at; preserve provisioning_lease_generation.
4. Exact COMPLETED replay for the same owner/request/UID is a no-op; inconsistent replay is a hard conflict.

This method does not enable Auth. It only records completion after trusted Auth enablement has been positively confirmed.

### 2.7 release — nonterminal lease release only

Existing signature retained:

    release({ ownerUserId, requestId, leaseOwnerId, claimGeneration })

- Release is only a fenced, nonterminal lease release.
- Verify Parent + Request, active request lock, lease owner and generation, and current lease state.
- Clear only provisioning_lease_owner_id and provisioning_lease_expires_at. Preserve active_provisioning_request_id and monotonic generation so the same request can be safely resumed.
- Do not change Request status.
- Do not use release to finalize FAILED or COMPLETED. Those terminal methods atomically clear the active request lock and lease as part of their own state transition.
- No legacy/unfenced overload is permitted.

### 2.8 markFailed — terminal failure

Signature retained from the 00_11 decision:

    markFailed({
      ownerUserId, requestId, leaseOwnerId, expectedGeneration, safeErrorCode
    })

- Remains distinct from release.
- The Repository obtains a trusted, ephemeral Auth reconciliation proof through an injected server-only verifier before transaction entry. Client booleans or user payloads cannot assert “no side effect.”
- Any Auth creation/enable uncertainty, existing Auth UID not reconciled, or Crosswalk presence keeps the request recoverable (PARTIAL / RESPONSE_UNKNOWN), never FAILED.
- In one transaction, validate Parent/Request identity and lease fence, verify no unresolved external Auth/Crosswalk side effect, then set Request FAILED + safe error and clear Parent active request lock + lease. Preserve generation.
- Any unverified, stale, conflicting, or unreadable condition yields zero writes.

## 3. Orchestration sequence

The new orchestration module must follow this order:

1. Validate trusted Master authority/MFA once, canonical user ID, request ID, Alias Domain configuration, and trusted HMAC allocator configuration. Derive owner_user_id before T0. Missing Alias Domain or HMAC secret means fail before writes; no placeholder/random fallback.
2. Call createOrReadRequest (T0).
3. Call claim (T1); do not call Auth before a successful claim.
4. Read Auth by deterministic internal_alias. Accept an existing Auth user only when the immutable provisioningRequestId marker matches. Otherwise create the user disabled with that marker. Reconcile ambiguous create response by reading the same alias; never blindly create again. All Auth calls occur outside Firestore transactions.
5. Call recordAuthCreated after confirmed Auth UID.
6. Call persistAuthUidAndCrosswalk (T2) to atomically commit Crosswalk + Parent backpointer + Request CROSSWALK_CREATED.
7. Call transitionLifecycle to move PENDING_ACTIVATION → ACTIVATING.
8. Enable Auth outside Firestore transaction. Reconcile ambiguous results through Auth Admin readback; do not infer success from timeout.
9. Call completeProvisioning only after positively verified Auth enabled state; it atomically commits ACTIVE + COMPLETED + lock/lease release.
10. On recoverable/ambiguous outcomes, retain PARTIAL or RESPONSE_UNKNOWN, release only the current fenced nonterminal lease, and resume the same requestId. Never generate a new request merely to escape uncertainty.
11. Call markFailed only when trusted reconciliation proves a definitive terminal failure and no external side effect remains.

The existing D-05 provisionUser() is a legacy adapter contract and must remain behaviorally unchanged until a separate migration/integration slice is reviewed. The new orchestrator must be a separate entry point/module or a separately versioned adapter; do not silently replace the legacy API or break existing tests.

## 4. Required test evidence

Tests must distinguish Unit, Demo Firestore Emulator, and future physical/Production tests. Production tests are prohibited under the current decision.

### T0 / T1
- New account + REQUESTED child created atomically.
- Existing exact request replay is zero-write.
- Parent-only, child-only, identity mismatch, and duplicate active request reject with zero writes.
- Claim cannot create a missing Parent lock.
- Parent/Request generation mismatch rejects with zero writes.
- Expired lease takeover increments generation and stale release/FAILED writes zero documents.

### AUTH_CREATED / T2
- Auth create and readback never execute inside a Firestore transaction callback.
- Verified UID is validated before transaction entry.
- AUTH_CREATED + UID is persisted before Crosswalk.
- Repeated exact AUTH_CREATED record is no-op; conflicting UID rejects.
- Crosswalk + Parent.auth_uid + Request CROSSWALK_CREATED commit atomically.
- Injected transaction abort leaves all three documents unchanged.
- Duplicate UID and duplicate owner mapping reject with zero writes.

### T3
- Lifecycle transition is only PENDING_ACTIVATION → ACTIVATING.
- Auth enable is outside Firestore transaction and never blindly repeated after unknown response.
- Unknown/disabled Auth readback blocks completeProvisioning before transaction entry.
- ACTIVE + COMPLETED + completed_at + lock/lease release commit atomically.
- Transaction abort leaves all Parent and Request fields unchanged.
- Exact completion replay is no-op; stale generation writes zero documents.

### Safety
- No Production Auth account creation, Production Firestore access, Rules/Indexes/IAM/Migration, real HMAC key or Alias Domain registration, deployment, or merge.
- Emulator tests use exactly demo-brewmap-next, synthetic identifiers, explicit test-only allocator fixture, and explicit test Alias Domain fixture. No real credentials or secrets.
- Preserve BM-SDB Schema v1.1.0 and DB Design v2.4 without modification.
- Preserve the three authorized Sidecar paths and fields only. No new Entity/Collection/field/top-level data area.
- Audit remains partially mapped; do not invent Audit fields, claim Audit completion, or create a new queue/outbox.
- Actor Master Writer/status token and BrewSession physical locator remain separate proof gates.

## 5. Implementation boundaries and blockers

This addendum resolves the method/API ambiguity only. It does not resolve prerequisites that lack source evidence or authorization:

- Alias Domain: unapproved; provisioning stays blocked until explicitly approved and configured.
- HMAC secret custody/issuance/rotation/backup/Production configuration: unapproved; no live allocator.
- Actor Master physical mapping, Actor ID issuance and stored Actor.status token: still unverified; HostSession remains fail-closed.
- BrewSession logical-to-physical locator and mapper/validator source: still requires evidence before runtime wiring.
- Production Rules/Indexes/IAM, server identity, secrets, Sidecar backup/restore and production E2E: not approved or implemented.
- Audit compatibility: partial only; no invented fields.
- Worker runtime/Host Create/Cancel deployment: not covered by this document.

## 6. Acceptance rule

This is a Draft interface supplement, not a schema amendment or Production approval. Implementation must be in a separate Draft PR and demonstrate exact-HEAD Unit + Demo Emulator evidence. Review must verify every signature, transaction boundary, retry/idempotency rule, fence, no-side-effect rule, and rollback. Keep all affected PRs Draft/Open/Unmerged until independent acceptance and all upstream proof gates are closed.
