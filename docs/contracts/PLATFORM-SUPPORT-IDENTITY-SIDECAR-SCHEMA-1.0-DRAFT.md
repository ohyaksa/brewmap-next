# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0.1 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Contract supplement completed; JSON syntax and targeted identifier-regex fixtures PASS; Draft 2020-12 meta-validation, 03_4 runtime conformance and Demo Emulator execution pending
- This is a separate Platform-Support contract. It does not amend BM-SDB Schema v1.1.0 or DB Design v2.4.

## 1. Approved persistence boundary

Only these physical paths are authorized:

| Record | Firestore path | Document ID |
|---|---|---|
| USER_ACCOUNT | user_accounts/{owner_user_id} | owner_user_id |
| IdentityCrosswalk | identity_crosswalks/{auth_uid} | Exact verified Firebase Auth UID |
| Provisioning Request | user_accounts/{owner_user_id}/provisioning_requests/{request_id} | request_id |

All paths are in the existing Firestore database. No other Collection, database, BM-SDB collection property, root entity or unbounded account array is permitted.

## 2. Identity namespaces

These identifiers are not interchangeable:

| Identifier | Meaning | Authority |
|---|---|---|
| auth_uid | Firebase Authentication principal UID | Verified Firebase ID Token / Firebase Auth |
| owner_user_id | BrewMap account/data owner identifier | Trusted server-side allocator |
| canonical_user_id | Admin-issued BrewMap login ID | Existing D-05 identity contract |
| internal_alias | Private Firebase Email/Password alias derived from canonical_user_id | Trusted provisioning boundary |
| actor_id | BM-SDB Actor identity | Separate Actor Master Writer/ID/status proof; blocked |
| request_id | Stable provisioning intent / idempotency key | Trusted server-side request issuer |

### 2.1 owner_user_id allocator — approved deterministic allocation contract

Approved deterministic v1 algorithm (design contract only):

    canonical_user_id = normalizeUserId(input.userId)
    digest = HMAC-SHA-256(
      OWNER_USER_ID_HMAC_KEY_V1,
      UTF8("BrewMap.OwnerUserId.v1\0" + canonical_user_id)
    )
    owner_user_id = "usr1_" + BASE64URL_NO_PADDING(digest)

Rules:
- Run only in trusted server code after provisioning authority has been verified. Never in browser code.
- The HMAC key is provided to trusted server code as key bytes from a future separately approved runtime secret provider. This work does not issue, configure, store, rotate, back up or register the secret.
- Exact message serialization: messageBytes = UTF8(ASCII("BrewMap.OwnerUserId.v1") || one byte 0x00 || ASCII(canonical_user_id)). The separator is exactly one NUL byte (0x00), not two printable characters \\0. No JSON serialization, additional delimiter, whitespace, Unicode normalization or trailing newline is added.
- Compute digestBytes = HMAC-SHA-256(keyBytes, messageBytes). The digest is exactly 32 bytes. Encode with RFC 4648 Base64URL alphabet (A-Z a-z 0-9 _ -) without = padding; 32 bytes produce exactly 43 ASCII characters.
- owner_user_id = "usr1_" + encodedDigest. The result is exactly 48 ASCII characters and 48 UTF-8 bytes. The 43rd Base64URL character MUST be one of AEIMQUYcgkosw048 (the canonical unused trailing pad bits for a 32-byte input).
- JSON Schema and runtime validation MUST require ^usr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$, exactly 48 characters. Do not accept arbitrary 43-character Base64URL-looking suffixes.
- The same normalized canonical_user_id always maps to the same owner_user_id, including retries and later Auth linking.
- Never derive owner_user_id from auth_uid, actor_id, a client-supplied owner value or a fresh random ID on every retry.
- Keep the v1 key available to resolve existing IDs. Key rotation/algorithm change requires a new versioned allocator and explicit migration/reconciliation decision.
- Missing key/configuration blocks provisioning. No random fallback.
- Key provisioning, rotation and disaster recovery are operational prerequisites and are not implemented here.

00_11 approved this HMAC-SHA-256 deterministic allocator as the owner_user_id design contract on 2026-11-29. Approval is limited to the algorithm and identifier format. It does not authorize provisioning, real account creation, secret issuance or storage, Production secret registration, or any Firestore write. Secret custody, backup/recovery, rotation and version migration remain separate operational approvals. Missing or unverified key configuration must fail closed; no random fallback is permitted.

### 2.2 request_id and auth_uid

**request_id — exact UUIDv4 validation**
- request_id is exactly 40 characters: literal lowercase prv_ plus a canonical lowercase UUID string in 8-4-4-4-12 form.
- UUID version nibble (first hex digit of group 3) MUST be 4; variant nibble (first hex digit of group 4) MUST be one of 8, 9, a, b.
- Full predicate: ^prv_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$.
- D-05 crypto.randomUUID() generates UUIDv4, but every caller-supplied or replayed request_id MUST pass the same validator before Firestore transaction entry. Generator choice alone is not validation.
- Same request_id can only replay the same owner_user_id and canonical_user_id. Different identity under the same request_id is a hard conflict. PARTIAL / RESPONSE_UNKNOWN retries resume the same request_id.

**auth_uid — Firebase Auth UID and Firestore document ID segment**
- Use only the exact UID from a server-verified Firebase ID Token or trusted Firebase Auth record. Never accept a request-body/query UID or an unverified claim.
- Firebase Auth UID MUST be a non-empty string of at most 128 characters. Firestore document ID segment rules additionally require valid UTF-8, at most 1,500 UTF-8 bytes, no forward slash (/), not exactly . or .., and no value matching ^__.*__$. Official references: https://firebase.google.com/docs/firestore/quotas and https://firebase.google.com/docs/auth/admin/errors.
- Runtime validator assertFirebaseAuthUidDocumentId(value) MUST reject non-string, empty, malformed UTF-16/unpaired surrogate, more than 128 Unicode code points, more than 1,500 UTF-8 bytes, any slash, exact . or .., and /^__[\s\S]*__$/. Use a standards-compliant UTF-8 byte count and explicitly detect unpaired surrogates before TextEncoder, because TextEncoder replacement behavior alone is not sufficient.
- JSON Schema `AuthUid.maxLength=128` enforces the 128-code-point string limit, while `FirestoreDocumentIdSegment.maxLength=1500` enforces a character-count ceiling. JSON Schema string constraints do not establish UTF-8 byte length or reject ill-formed UTF-16 surrogate sequences. Those two checks are mandatory Runtime preflight responsibilities and must be covered by Runtime tests; a JSON Schema PASS is not evidence for them.
- Do not trim, lowercase, normalize, hash, truncate or impose an alphanumeric-only rule on a verified UID. Preserve every otherwise-valid UID exactly.
- Call this pure validator before constructing identity_crosswalks/{auth_uid} and before transactionClient.runTransaction(). An invalid UID MUST yield transactionEntryCount=0 and writeCount=0; rejection inside a transaction callback fails the preflight requirement.
- IdentityCrosswalk.auth_uid, USER_ACCOUNT.auth_uid, the Crosswalk document ID and the verified token UID MUST be byte-for-byte identical.

## 3. USER_ACCOUNT field dictionary

Path: user_accounts/{owner_user_id}

All fields below are required to exist in the document. A nullable field must exist with an explicit null when not yet populated; omission is not equivalent to null.

| Field | Firestore type | Required | Nullable | Constraint / authority |
|---|---|---:|---:|---|
| owner_user_id | string | Yes | No | Immutable; equals document ID and allocator output |
| canonical_user_id | string | Yes | No | Immutable; normalized lowercase ASCII [a-z0-9]{4,24}; D-05 normalizeUserId() trims input, validates 4–24 ASCII letters/digits, then lowercases; not ownership proof |
| internal_alias | string | Yes | No | Server-only; deterministic alias for canonical_user_id + separately approved alias domain; never expose/log |
| account_lifecycle_status | string | Yes | No | Existing D-05/02_4 authoritative field; Sidecar writer may emit only PENDING_ACTIVATION, ACTIVATING, ACTIVE; unknown/inactive physical values are read as UNKNOWN/fail-closed, never invented or rewritten |
| auth_uid | string | Yes | Yes | Null until verified; thereafter immutable; exact Crosswalk reverse pointer |
| actor_id | string | Yes | Yes | Null until separate approved Actor Master/ID proof; no issuance here |
| active_provisioning_request_id | string | Yes | Yes | Non-null while one unresolved request owns the account lock |
| provisioning_lease_owner_id | string | Yes | Yes | Opaque trusted worker ID; null when no lease |
| provisioning_lease_expires_at | Firestore Timestamp | Yes | Yes | Server-side expiry; null when no lease |
| provisioning_lease_generation | integer | Yes | No | Starts at 0; increments on each successful claim/takeover; fencing token |
| created_at | Firestore Timestamp | Yes | No | Server-generated; immutable |
| updated_at | Firestore Timestamp | Yes | No | Server-generated; updated on accepted mutation |

USER_ACCOUNT invariants:
1. Document ID equals owner_user_id.
2. canonical_user_id and internal_alias are immutable after issue. Do not reuse canonical_user_id after deactivation/deletion.
3. auth_uid is a one-time null → value transition; never clear/reassign it.
4. actor_id remains null until a separate approved Actor procedure proves the exact Local Actor ID and remote Actor record. Never mint a replacement Cloud Actor ID here.
5. Account lifecycle is never copied from Provisioning Request.status.
6. Only one unresolved provisioning request may hold the account lock.
7. All client writes to USER_ACCOUNT are denied. A valid Auth session is not authority to update it.

Alias Domain remains unapproved. D-05 ALL-007 and PR #1 explicitly leave the operating domain unselected; aliasDomain is a required runtime configuration input, not an approved domain value. No domain may be inferred from repository names, test fixtures, or placeholder values. Until an explicit domain is separately approved and configured, internal_alias cannot be constructed and account provisioning is blocked with zero writes.

## 4. IdentityCrosswalk field dictionary

Path: identity_crosswalks/{auth_uid}

| Field | Firestore type | Required | Nullable | Constraint |
|---|---|---:|---:|---|
| auth_uid | string | Yes | No | Immutable; exact document ID and verified Firebase UID |
| owner_user_id | string | Yes | No | Immutable; must resolve to user_accounts/{owner_user_id} |
| provisioning_request_id | string | Yes | No | Immutable provenance to the establishing request |
| created_at | Firestore Timestamp | Yes | No | Server-generated; immutable |

No lifecycle/status, canonical_user_id, internal_alias, actor_id or client-editable metadata belongs here.

Crosswalk is immutable after creation. No update, reassignment, reuse, merge or delete through normal account operations. Exact same (auth_uid, owner_user_id, provisioning_request_id) replay is a no-op. Same UID/different owner returns UID_ALREADY_MAPPED. Same owner/different UID returns OWNER_ALREADY_MAPPED.

Crosswalk and USER_ACCOUNT must be read and compared inside the same transaction; neither record is independently sufficient proof.

## 5. Provisioning Request field dictionary

Path: user_accounts/{owner_user_id}/provisioning_requests/{request_id}

| Field | Firestore type | Required | Nullable | Constraint |
|---|---|---:|---:|---|
| request_id | string | Yes | No | Immutable; equals document ID; exactly 40 chars; prv_ + canonical lowercase UUIDv4 with version nibble 4 and variant 8/9/a/b |
| owner_user_id | string | Yes | No | Immutable; equals parent USER_ACCOUNT ID |
| canonical_user_id | string | Yes | No | Immutable; equals parent account |
| status | string | Yes | No | One of seven states in §6 |
| auth_uid | string | Yes | Yes | Null until verified; thereafter matches USER_ACCOUNT and Crosswalk |
| attempt_count | integer | Yes | No | Starts 0; increments per successful claim |
| claim_generation | integer | Yes | No | Fencing generation copied from parent lease |
| last_error_code | string | Yes | Yes | Null or exactly /^[A-Z0-9_]{1,64}$/ (1–64 uppercase ASCII letters/digits/underscore only); identical to JSON Schema SafeErrorCode and D-05 SAFE_REASON; no raw provider text |
| created_at | Firestore Timestamp | Yes | No | Server-generated; immutable |
| updated_at | Firestore Timestamp | Yes | No | Server-generated |
| completed_at | Firestore Timestamp | Yes | Yes | Null until COMPLETED |

No temporary/current/new password, virtual alias, ID/refresh token, MFA proof, credential object, service key or raw provider exception may be stored.

Lease owner and expiry live only on USER_ACCOUNT as the authoritative account lock. The child request holds claim_generation and attempt_count; do not create two independently mutable lease authorities.

## 6. Provisioning state and account lifecycle

### 6.1 Provisioning Request status

The current source state machine is preserved:

| Status | Meaning | Terminal |
|---|---|---:|
| REQUESTED | Intent persisted; Auth step not yet confirmed | No |
| AUTH_CREATED | Auth principal exists and UID is confirmed by request marker | No |
| CROSSWALK_CREATED | Crosswalk + USER_ACCOUNT.auth_uid have committed | No |
| PARTIAL | Recoverable failure after a known side effect | No |
| RESPONSE_UNKNOWN | External result ambiguous; reconcile before retry | No |
| FAILED | Definitive terminal failure with no unresolved external side effect | Yes |
| COMPLETED | Provisioning and required lifecycle transition completed | Yes |

Allowed transitions:
- REQUESTED → AUTH_CREATED, FAILED, RESPONSE_UNKNOWN
- AUTH_CREATED → CROSSWALK_CREATED, PARTIAL, FAILED, RESPONSE_UNKNOWN
- CROSSWALK_CREATED → COMPLETED, PARTIAL, RESPONSE_UNKNOWN
- PARTIAL → AUTH_CREATED, CROSSWALK_CREATED, FAILED, RESPONSE_UNKNOWN
- RESPONSE_UNKNOWN → AUTH_CREATED, CROSSWALK_CREATED, COMPLETED, FAILED
- FAILED and COMPLETED are terminal.

FAILED cleanup rule (mandatory transactional contract):
- A transition edge to FAILED in the existing state allow-list is necessary but not sufficient. FAILED may be written only after trusted reconciliation establishes a definitive failure and confirms no external Auth/Crosswalk side effect remains unresolved. An Auth creation/enable result that is unknown, an Auth UID that exists but is not fully reconciled, or any Crosswalk committed/partially observed remains PARTIAL / RESPONSE_UNKNOWN; do not mark FAILED.
- markFailed({ ownerUserId, requestId, leaseOwnerId, expectedGeneration, safeErrorCode, definitiveNoExternalSideEffect }) MUST be trusted server-only. definitiveNoExternalSideEffect is an ephemeral result from trusted Auth reconciliation, never client input or a persisted field. If false/unknown, reject before writing.
- In one caller-owned Firestore transaction, read USER_ACCOUNT, the target Provisioning Request and any Crosswalk state needed by the request before staging writes. Verify: request path ID == request.request_id == requestId; request.owner_user_id == parent document ID == USER_ACCOUNT.owner_user_id; request.canonical_user_id == USER_ACCOUNT.canonical_user_id; USER_ACCOUNT.active_provisioning_request_id == requestId; USER_ACCOUNT.provisioning_lease_owner_id == leaseOwnerId; USER_ACCOUNT.provisioning_lease_generation == expectedGeneration; request.claim_generation == expectedGeneration.
- Also require a permitted transition to FAILED, last_error_code matching /^[A-Z0-9_]{1,64}$/, and proof that no Crosswalk was committed for this request/UID. Any missing, stale, conflicting or unreadable invariant aborts before writes with writeCount=0.
- On success, the SAME transaction MUST atomically set request.status=FAILED, last_error_code=safeErrorCode, updated_at; and set USER_ACCOUNT.active_provisioning_request_id=null, provisioning_lease_owner_id=null, provisioning_lease_expires_at=null, updated_at. Preserve provisioning_lease_generation as the monotonic fencing counter. Both documents commit or neither commits.
- A stale worker or mismatched request ID, lease owner or generation MUST write zero documents and MUST NOT clear a newer worker's lock. Nonterminal release() follows the same (requestId, leaseOwnerId, generation) fence; no unfenced release API is permitted.
- Never delete/reassign a Crosswalk or automatically delete an Auth user as cleanup. If any external side effect cannot be proven resolved, retain a recoverable state and escalate/manual reconcile.

Source-evidence distinction: tools/provisioning/src/provisioning-state.js confirms only the status-edge allow-list. It does not implement request/lease/generation checks or atomic parent/request cleanup. The current tools/provisioning/src/provisioning-service.js catch path writes PARTIAL / RESPONSE_UNKNOWN, while its finally release call omits the generation tuple. Therefore this FAILED cleanup is a NEW REQUIRED implementation contract, not an existing implementation claim. The legacy release API is not conformant and must not be reused unchanged.

### 6.2 Account Lifecycle is a different state machine

Known D-05 progression: PENDING_ACTIVATION → ACTIVATING → ACTIVE.

- Begin PENDING_ACTIVATION.
- Commit verified Crosswalk before transitioning to ACTIVATING.
- Auth remains disabled until ACTIVATING has committed.
- Enable Auth outside Firestore transaction through the trusted Auth adapter.
- Only after Auth enable is confirmed may the account become ACTIVE.
- If Auth enable is ambiguous, leave ACTIVATING and reconcile; never infer ACTIVE from timeout.
- Physical inactive tokens are not confirmed. Do not invent SUSPENDED, DISABLED, DELETION_PENDING or DELETED as stored values.
- UNKNOWN is a fail-closed interpretation result, not a value to write.

## 7. Trusted adapter interfaces

Proposed 02 contracts for 03_4 / 05; these are not already deployed APIs.

### 7.1 AccountIdentityResolver

    resolveAccountInTransaction({
      tx,
      verifiedAuthUid
    }) -> {
      authUid,
      ownerUserId,
      canonicalUserId,
      accountLifecycleStatus,
      actorIdCandidate,    // nullable; not trusted until separate Actor proof
      identityMappingVerified: true
    }

Inside the exact caller-owned Firestore transaction:
1. Read identity_crosswalks/{verifiedAuthUid}.
2. Read user_accounts/{crosswalk.owner_user_id}.
3. Check Crosswalk.auth_uid == verifiedAuthUid.
4. Check Crosswalk.owner_user_id == USER_ACCOUNT.owner_user_id == document ID.
5. Check USER_ACCOUNT.auth_uid == verifiedAuthUid.
6. Check all identity fields are well-formed and no conflict exists.
7. Return identity only after both sides match.

identityMappingVerified means only that the Auth UID ↔ owner_user_id mapping is verified inside this caller-owned transaction. It does not prove Actor.status, Actor ID issuance, actor ownership, or BrewSession locator. It must not be copied directly to HostSessionAuthority.oneToOneVerified. HostSessionAuthority's existing oneToOneVerified remains satisfied only by the composite trusted Actor result after Sidecar identity mapping, Actor ownership/status verification, and the existing HostSession trust checks have all passed. 03_4 must retain separate Actor and BrewSession verification gates; do not weaken verifiedActor() or any fail-closed guard.

### 7.2 ProvisioningRepository

- createOrReadRequest({canonicalUserId, internalAlias, requestId})
- claim({ownerUserId, requestId, leaseOwnerId, leaseMs})
- persistAuthUidAndCrosswalk({ownerUserId, requestId, leaseOwnerId, claimGeneration, authUid})
- transitionLifecycle({ownerUserId, requestId, leaseOwnerId, claimGeneration, expectedStatus, nextStatus})
- release({ownerUserId, requestId, leaseOwnerId, claimGeneration})

All mutations are trusted server operations and use the existing Firestore database. Claim/release/mutations must be fenced by request ID, lease owner and generation.

## 8. Transaction and integrity specification

Global rules:
- All Sidecar reads/writes participating in an invariant use one caller-owned transaction in the same Firestore database.
- Validate Auth UID, request_id, canonical_user_id and owner_user_id format before transaction entry. Invalid identifiers must not enter the transaction callback.
- Verify trusted Master authority/MFA once at the trusted server boundary before invoking any transaction. Never call/re-run assertMasterMfa() inside a retryable Firestore transaction callback; callback retries repeat only database reads/conditional writes.
- Perform all reads before staging writes.
- Do not call Firebase Auth, email, analytics or external network side effects inside a Firestore transaction callback, which may be retried.
- New account/Crosswalk creation uses create-only preconditions. Updates use updateTime/expected-state conditions.
- ABORTED/conflict retries are bounded and each attempt opens a fresh transaction and re-reads all invariants.
- Store native Firestore Timestamps. JSON export/import uses explicit ISO-8601 mapper.
- Missing/conflicting/unreadable data is fail-closed. Never trust client owner IDs or browser cache.

### T0 — Create account and request

Trusted pre-transaction checks (performed once, not inside a retryable transaction callback):
1. Verify trusted Master authority/MFA once. Existing D-05 source calls adminAuth.assertMasterMfa() before requests.claim(); retain this placement outside every retryable transaction callback.
2. Normalize canonical_user_id using D-05 normalizeUserId() and validate the normalized 4–24 lowercase ASCII alphanumeric form.
3. Derive owner_user_id using the exact v1 HMAC byte serialization in §2.1 and validate the strict 48-character output format.
4. Resolve internal_alias only from an explicitly approved runtime Alias Domain. If absent, invalid, or placeholder, stop with zero writes.
5. Generate or validate request_id using the complete UUIDv4 version/variant predicate.
6. For each operation accepting verified Auth UID, call assertFirebaseAuthUidDocumentId(verifiedAuthUid) before path construction and before invoking runTransaction().

In one Firestore transaction:
1. Read user_accounts/{owner_user_id} and nested provisioning_requests/{request_id}.
2. If both absent, create parent USER_ACCOUNT and child REQUESTED request atomically. Account starts PENDING_ACTIVATION, auth_uid=null, actor_id=null, active_provisioning_request_id=request_id, lease=null, generation=0.
3. Exact existing account/request with the same immutable identity is idempotent replay. One without the other, field mismatch, or request-ID reuse is an integrity conflict.
4. Reject a second different unresolved request while active_provisioning_request_id is non-null.

No Firebase Auth, email, external network, MFA proof verification, or other external side effect occurs inside this transaction callback, which may be retried.

### T1 — Claim / lease / fencing

In one transaction:
1. Read USER_ACCOUNT and target request.
2. Verify parent/child identity and active_provisioning_request_id.
3. If another worker holds an unexpired lease, reject claim.
4. If no lease or lease expired under trusted server UTC, increment provisioning_lease_generation; write lease owner/expiry; increment attempt_count; copy generation into request.claim_generation.
5. Return the claim generation.
6. Every later mutation rechecks request ID, lease owner and generation. Stale worker is rejected even if an older external operation later returns.
7. Release clears lease only when all three identifiers/generation match.

Lease expiry must use trusted server time, not a client-supplied clock. Final lease length/renewal policy needs Worker runtime testing; current source uses a 60-second candidate.

### Auth creation — outside Firestore transaction

1. Read Auth by deterministic internal_alias.
2. If found, accept only when immutable custom metadata provisioningRequestId equals request_id and UID is non-empty.
3. Otherwise create Auth user disabled; temporary password is passed only to trusted Auth adapter; metadata marker is request_id.
4. If response is ambiguous, re-read by alias and accept only matching marker+UID. Else mark RESPONSE_UNKNOWN; never blind-create again.
5. Persist AUTH_CREATED and UID using a separate transaction with current lease fencing.

### T2 — Atomic Crosswalk binding

In one transaction, read USER_ACCOUNT, request and identity_crosswalks/{auth_uid} before writes.

Verify:
- current lease owner/generation/request;
- account and request canonical identity;
- USER_ACCOUNT.auth_uid is null or exact same UID;
- Crosswalk absent or exact replay; different owner ⇒ UID_ALREADY_MAPPED;
- USER_ACCOUNT.auth_uid different existing value ⇒ OWNER_ALREADY_MAPPED;
- account backpointer and Crosswalk agree; any mismatch is an integrity conflict;
- do not create Actor Master or assign actor_id here.

Atomic writes:
- create Crosswalk with auth_uid, owner_user_id, provisioning_request_id, created_at (create-only);
- set USER_ACCOUNT.auth_uid null→UID;
- set request.auth_uid and status CROSSWALK_CREATED;
- update timestamps.

Crosswalk doc ID enforces UID→owner uniqueness; USER_ACCOUNT.auth_uid backpointer plus transaction precondition enforces owner→UID uniqueness. Every Writer must use this operation. A Demo Emulator collection-group integrity scan detects pre-existing orphans/duplicates but is not a substitute for atomicity.

### T3 — Activate and complete

1. Transactionally verify Crosswalk and account.auth_uid pair.
2. Transition PENDING_ACTIVATION→ACTIVATING with expected-state precondition.
3. Enable Firebase Auth outside the transaction.
4. If enable response ambiguous, re-read Auth. Account stays ACTIVATING until verified.
5. After Auth enable is confirmed, one transaction transitions ACTIVATING→ACTIVE, sets request COMPLETED/completed_at, and clears active request and lease.
6. Exact completed replay is no-op if same owner/request/UID.
7. Auth enabled alone is not BrewMap authorization; resolver still verifies Sidecar lifecycle and Crosswalk.

### Recovery map

| Failure | State / handling |
|---|---|
| Invalid canonical user ID / missing alias config | No write; provisioning blocked |
| Request ID reused for another identity | Conflict; no overwrite |
| Another unexpired lease | Reject before Auth side effect |
| Auth create timeout | RESPONSE_UNKNOWN; reconcile alias + marker |
| UID known, Crosswalk not committed | AUTH_CREATED or PARTIAL; resume same request |
| Crosswalk mismatch | Fail closed; no rebind/delete |
| Auth enable ambiguous | Account remains ACTIVATING; reconcile |
| Firestore ABORTED | bounded fresh transaction retry |
| Worker crash/expired lease | reclaim same request with new generation; old worker fenced |
| Orphan/duplicate records | manual reconciliation; never auto-merge |

## 9. 03_4 resolver integration

03_4 can implement against these fields:
- identity_crosswalks/{verifiedAuthUid}.auth_uid
- identity_crosswalks/{verifiedAuthUid}.owner_user_id
- identity_crosswalks/{verifiedAuthUid}.provisioning_request_id
- user_accounts/{ownerUserId}.owner_user_id
- user_accounts/{ownerUserId}.canonical_user_id
- user_accounts/{ownerUserId}.account_lifecycle_status
- user_accounts/{ownerUserId}.auth_uid
- user_accounts/{ownerUserId}.actor_id (nullable; not usable before separate Actor proof)

Required order:
1. verifiedAuthUid is from Worker-verified ID Token, never request body.
2. Read Crosswalk then USER_ACCOUNT inside the exact same Firestore transaction context supplied by PR #18.
3. Compare document IDs, fields and reverse pointer.
4. Require account lifecycle ACTIVE for protected BrewMap writes.
5. Resolve actor_id only through a separate approved Actor Master verifier.
6. Require separate BrewSession physical locator proof.
7. Missing/conflicting Actor or Session proof blocks HostSession/Timer writes.

### 9.1 Mandatory Auth UID preflight before transaction entry

Public resolver order MUST be:

    async function resolveByAuthenticatedUid({ verifiedAuthUid }) {
      assertFirebaseAuthUidDocumentId(verifiedAuthUid); // throws before transaction entry
      return transactionClient.runTransaction(tx =>
        resolveIdentityMappingInTransaction({ tx, verifiedAuthUid })
      );
    }

The validator is synchronous and pure. It enforces all rules in §2.2, including well-formed UTF-16 detection, Firebase Auth 128-character limit, UTF-8 byte length <= 1,500, no slash, not . or .., and not matching /^__[\s\S]*__$/. Explicitly reject unpaired surrogates before using TextEncoder. Do not trim or normalize a verified UID.

The validator MUST run before transactionClient.runTransaction() itself, not merely at the top of the callback. Retain transaction-local document ID, field and reverse-pointer comparisons as a second integrity layer. Those checks cannot substitute for preflight.

Current PR #38 source audit (2026-11-30): tools/database/src/user-account-actor-binding.mjs blob 43f8204f98effc70cbbddee3320efe848878598b has requiredDocumentId() checks for non-empty/trimmed strings, slash, . and .., but omits __.*__, byte length, well-formed Unicode and the Auth 128-character limit. Its trimming requirement also conflicts with exact UID preservation; a verified UID must not be normalized or trimmed. resolveByAuthenticatedUid() performs only requiredText() before starting the transaction, leaving the stricter check inside the callback. ensureAndBindLocalActor() obtains the Auth UID inside its retryable transaction callback. These are concrete 03_4 implementation blockers against this contract. PR #37 does not change PR #38. 03_4 must acquire/verify Auth UID before transaction entry, run the full validator without trimming, then use the same exact UID in the transaction's Crosswalk/document checks.

For each invalid UID test, instrument the public transaction client. Expected result is transactionEntryCount=0 AND writeCount=0. A rejection after transaction entry is FAIL even when no write was staged.

## 10. Existing audit_events compatibility review

Official BM-SDB Schema v1.1.0 audit_events has required fields:
- audit_event_id, entity_type, entity_id, action, occurred_at

It has optional fields:
- actor_id, before_snapshot, after_snapshot, change_reason

D-05 logical Audit mapping:

| D-05 logical field | BM-SDB field candidate | Result |
|---|---|---|
| event_id | audit_event_id | Candidate; ID rule needs review |
| event_type | action | Candidate; action vocabulary needs approval |
| actor_ref | actor_id | Candidate; Admin Actor ID namespace unresolved |
| target_account_ref | entity_type + entity_id | Candidate; entity taxonomy/target semantics unproven |
| occurred_at | occurred_at | Direct semantic match; mapper required |
| reason_code | change_reason | Not proven equivalent |
| result | none | No direct field |
| request_id / correlation_ref | none | No direct field |

**Conclusion: only partial mapping is evidenced.** Schema additionalProperties=true is not permission to invent or persist extra fields. Do not put result/request/correlation into before_snapshot/after_snapshot as a workaround. No new Audit collection/outbox/queue. Do not claim Audit completion until 00_11 approves a complete mapper or separate versioned decision. Provisioning state correctness relies on request+transaction invariants, not on Audit append success.

## 11. Backup / restore / rollback

- PR #32 Local Actor Store and PR #33 Backup V2 cover client-local Actor state only; this is not a server Sidecar backup.
- Existing tools/database/src/backup-package.js is a generic JSON V1 package with canonical SHA-256 checksum, record counts and restore dry-run. Reuse only with explicit Sidecar mapper/validator; do not change V1 shape.
- Server Sidecar backup should be a separately versioned encrypted companion package containing only the three authorized path groups. Never include passwords, ID/refresh tokens, MFA proofs, service keys or HMAC key bytes.
- Prefer recomputing internal_alias during restore using approved runtime configuration rather than exporting it.
- Dry-run validates envelope, checksum, path/document ID equality, owner/Crosswalk/request relationships, state consistency and duplicate constraints before writes.
- Restore USER_ACCOUNT before nested request children; Crosswalk only after parent exists and both directions match.
- Preserve owner_user_id, canonical_user_id, auth_uid and request_id exactly. No regeneration.
- Exact payload replay is no-op. Conflicting payload is rejected; no overwrite/reassign/merge.
- Do not restore active leases as valid. Quiesce workers, invalidate old generation, then explicitly reconcile/resume nonterminal requests.
- Crosswalk is immutable; rollback is a compensating operation, not a Crosswalk delete/rebind.

## 12. Rules and IAM requirements

Client Rules baseline is deny-by-default for:
- user_accounts/{owner_user_id}
- identity_crosswalks/{auth_uid}
- user_accounts/{owner_user_id}/provisioning_requests/{request_id}

No direct client create/update/delete, no direct Crosswalk read/list, no request history list. Worker resolves identity and returns only minimal application data. Internal alias, HMAC implementation, lease owner and provisioning errors are not exposed.

Server code uses a dedicated least-privilege service identity, without private keys in repository/browser. Privileged server credentials bypass client Rules, so IAM and secret management remain separate requirements. Exact IAM roles and rules budgets are not approved/tested here. No Production changes.

## 13. Open issues / blockers

| Item | Status / owner |
|---|---|
| USER_ACCOUNT / Crosswalk / Request field contract | DRAFT defined here; 00_11 review, 03_4/05 feedback |
| owner_user_id HMAC key and allocator | Algorithm approved 2026-11-29; key custody/secret operations and provisioning still blocked |
| Alias domain | Unapproved; D-05/PR #1 contain no approved domain; explicit user decision required before runtime configuration |
| Account lifecycle physical behavior/readback | Field draft only; 05 implementation + 06_3 verification |
| Audit mapping | BLOCKED: partial compatibility only; 00_11 must resolve without guessing fields |
| Actor Master locator/Writer/ID/status | BLOCKED; separate evidence and approval |
| BrewSession physical locator/owner_actor_id FK | BLOCKED; exact locator and integrity evidence |
| Rules/Indexes/IAM | Requirements only; Demo tests and least-privilege review |
| Server Sidecar backup/restore | Procedure DRAFT; 05/06_3 implementation and recovery tests |
| 03_4 Worker resolver/runtime wiring | Not proven; 03_4 exact source/runtime trace required |
| Production E2E | Not ready / prohibited by current decision |

## 14. D-05 evidence and unresolved operational approvals

- D-05 tools/provisioning/src/identity.js blob 2c864c366f89be9d2a8798a3fa6845748f60da3e defines normalizeUserId(): string → trim → validate 4–24 ASCII letters/digits (^[A-Za-z0-9]{4,24}$) → lowercase. This is direct evidence for canonical_user_id.
- D-05 tools/provisioning/AUTH_IMPLEMENTATION_BOUNDARY_ALL005.md blob e327abd87051e299cb1f50782206620f2f637963 identifies existing USER_ACCOUNT.account_lifecycle_status as authoritative and cites BM-02-D05-LOGICAL-CONTRACT-20261126-001 v0.3. Confirmed progression is PENDING_ACTIVATION → ACTIVATING → ACTIVE. Inactive is a logical category, but the physical inactive enum/token remains unverified. Sidecar writer may emit only the three confirmed progression values; unknown/inactive reads fail closed.
- The same D-05 boundary preserves Master MFA. D-05 tools/provisioning/src/provisioning-service.js blob 6fc090b4b846ae24e97d298d23243fb6ed05c87f awaits adminAuth.assertMasterMfa() before requests.claim(); it is outside a Firestore transaction callback. This is source-order evidence, not evidence of a deployed Firestore Writer.
- D-05 tools/provisioning/src/provisioning-state.js blob 8e84b9be7927f6656a8e2e42cc2f72383e94479b confirms the seven status values and transition edges only. It does not enforce request ID / lease owner / generation fencing or atomic parent/request cleanup.
- D-05 tools/provisioning/src/provisioning-service.js blob 6fc090b4b846ae24e97d298d23243fb6ed05c87f defines SAFE_REASON = /^[A-Z0-9_]{1,64}$/. Field dictionary and JSON Schema SafeErrorCode must match exactly.
- D-05 createProvisioningRequestId() prefixes crypto.randomUUID() with prv_, generating UUIDv4. However the current service accepts caller-supplied input.requestId without checking version/variant. The Sidecar runtime contract therefore validates generated AND supplied IDs before transaction entry.
- 00_11's 2026-11-29 approval covers the HMAC algorithm and owner_user_id format only. It does NOT authorize HMAC secret issuance, secret custody configuration, Secret Manager registration, real account provisioning or Firestore writes. Exact byte serialization and encoding are specified in §2.1.

## 15. Non-negotiable protections

- BM-SDB Schema v1.1.0 unchanged.
- DB Design v2.4 unchanged.
- No paths outside the three approved paths.
- No Actor.status, Actor Writer, Actor ID issuance or BrewSession locator guesses.
- No new Audit collection/field/outbox/queue.
- No Production Firebase/Firestore/Rules/Indexes/IAM access or changes.
- No Provisioning Writer or real account provisioning until Alias Domain configuration and secret-operational approvals are separately completed.
- No migration, PR merge or deploy.
