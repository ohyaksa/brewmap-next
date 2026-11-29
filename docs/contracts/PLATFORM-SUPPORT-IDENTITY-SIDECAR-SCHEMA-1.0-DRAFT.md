# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
- The HMAC key is supplied to trusted server code as key bytes by a future approved runtime secret provider. This task does not issue, configure, store, rotate or back up the secret.
- Exact message serialization: `messageBytes = UTF8(ASCII("BrewMap.OwnerUserId.v1") || one byte 0x00 || ASCII(canonical_user_id))`. The separator is exactly one NUL byte (`0x00`), not the two printable characters `\\0`; no JSON serialization, trimming, Unicode normalization, second delimiter or trailing newline is added after `canonical_user_id`.
- Compute `digestBytes = HMAC-SHA-256(keyBytes, messageBytes)`. The digest is exactly 32 bytes. Encode using RFC 4648 Base64URL alphabet (`A-Z a-z 0-9 _ -`) without `=` padding; 32 bytes produce exactly 43 ASCII characters.
- `owner_user_id = "usr1_" + encodedDigest`. The result is exactly 48 ASCII characters and 48 UTF-8 bytes. The 43rd Base64URL character must be one of `AEIMQUYcgkosw048`, as required by the unused trailing pad bits of a canonical 32-byte Base64URL encoding.
- JSON Schema and runtime validation must require `^usr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
, length 48. Do not accept arbitrary 43-character base64url-looking strings.
- The same normalized canonical_user_id always maps to the same owner_user_id, including retries and later Auth linking.
- Never derive owner_user_id from auth_uid, actor_id, a client-supplied owner value or a fresh random ID on every retry.
- Keep the v1 key available to resolve existing IDs. Key rotation/algorithm change requires a new versioned allocator and explicit migration/reconciliation decision.
- Missing key/configuration blocks provisioning. No random fallback.
- Key provisioning, rotation and disaster recovery are operational prerequisites and are not implemented here.

00_11 approved this HMAC-SHA-256 deterministic allocator as the owner_user_id design contract on 2026-11-29. Approval is limited to the algorithm and identifier format. It does not authorize provisioning, real account creation, secret issuance or storage, Production secret registration, or any Firestore write. Secret custody, backup/recovery, rotation and version migration remain separate operational approvals. Missing or unverified key configuration must fail closed; no random fallback is permitted.

### 2.2 request_id and auth_uid

**request_id — exact UUIDv4 contract**
- `request_id` is exactly 40 characters: literal lowercase prefix `prv_` plus a canonical lowercase UUID string (`8-4-4-4-12` hexadecimal groups).
- The UUID version nibble (first hex digit of group 3) MUST be `4`.
- The UUID variant nibble (first hex digit of group 4) MUST be one of `8`, `9`, `a`, or `b`.
- Full pattern: `^prv_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
- The HMAC key is supplied to trusted server code as key bytes by a future approved runtime secret provider. This task does not issue, configure, store, rotate or back up the secret.
- Exact message serialization: `messageBytes = UTF8(ASCII("BrewMap.OwnerUserId.v1") || one byte 0x00 || ASCII(canonical_user_id))`. The separator is exactly one NUL byte (`0x00`), not the two printable characters `\\0`; no JSON serialization, trimming, Unicode normalization, second delimiter or trailing newline is added after `canonical_user_id`.
- Compute `digestBytes = HMAC-SHA-256(keyBytes, messageBytes)`. The digest is exactly 32 bytes. Encode using RFC 4648 Base64URL alphabet (`A-Z a-z 0-9 _ -`) without `=` padding; 32 bytes produce exactly 43 ASCII characters.
- `owner_user_id = "usr1_" + encodedDigest`. The result is exactly 48 ASCII characters and 48 UTF-8 bytes. The 43rd Base64URL character must be one of `AEIMQUYcgkosw048`, as required by the unused trailing pad bits of a canonical 32-byte Base64URL encoding.
- JSON Schema and runtime validation must require `^usr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
, length 48. Do not accept arbitrary 43-character base64url-looking strings.
- The same normalized canonical_user_id always maps to the same owner_user_id, including retries and later Auth linking.
- Never derive owner_user_id from auth_uid, actor_id, a client-supplied owner value or a fresh random ID on every retry.
- Keep the v1 key available to resolve existing IDs. Key rotation/algorithm change requires a new versioned allocator and explicit migration/reconciliation decision.
- Missing key/configuration blocks provisioning. No random fallback.
- Key provisioning, rotation and disaster recovery are operational prerequisites and are not implemented here.

00_11 approved this HMAC-SHA-256 deterministic allocator as the owner_user_id design contract on 2026-11-29. Approval is limited to the algorithm and identifier format. It does not authorize provisioning, real account creation, secret issuance or storage, Production secret registration, or any Firestore write. Secret custody, backup/recovery, rotation and version migration remain separate operational approvals. Missing or unverified key configuration must fail closed; no random fallback is permitted.

.
- `crypto.randomUUID()` in the current D-05 source generates UUIDv4, but caller-supplied/replayed IDs MUST be validated by the same predicate before any Firestore transaction. Do not rely only on the generator.
- Same request_id can only replay the same owner_user_id and canonical_user_id. Different identity under the same request_id is a hard conflict. PARTIAL / RESPONSE_UNKNOWN retries resume the same request_id.

**auth_uid — Firebase Auth UID and Firestore document ID contract**
- Use the exact UID from a server-verified Firebase ID Token / trusted Firebase Auth record. Do not read it from a request body, query parameter, client-selected owner, or unverified claim.
- Firebase Authentication Admin API defines UID as a non-empty string of at most 128 characters. This Sidecar additionally requires the value to be a valid Firestore document ID path segment.
- Firestore document ID segment rules: valid Unicode/UTF-8 text; at most 1,500 UTF-8 bytes; no forward slash (`/`); not exactly `.` or `..`; and MUST NOT match `^__.*__# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
- The HMAC key is supplied to trusted server code as key bytes by a future approved runtime secret provider. This task does not issue, configure, store, rotate or back up the secret.
- Exact message serialization: `messageBytes = UTF8(ASCII("BrewMap.OwnerUserId.v1") || one byte 0x00 || ASCII(canonical_user_id))`. The separator is exactly one NUL byte (`0x00`), not the two printable characters `\\0`; no JSON serialization, trimming, Unicode normalization, second delimiter or trailing newline is added after `canonical_user_id`.
- Compute `digestBytes = HMAC-SHA-256(keyBytes, messageBytes)`. The digest is exactly 32 bytes. Encode using RFC 4648 Base64URL alphabet (`A-Z a-z 0-9 _ -`) without `=` padding; 32 bytes produce exactly 43 ASCII characters.
- `owner_user_id = "usr1_" + encodedDigest`. The result is exactly 48 ASCII characters and 48 UTF-8 bytes. The 43rd Base64URL character must be one of `AEIMQUYcgkosw048`, as required by the unused trailing pad bits of a canonical 32-byte Base64URL encoding.
- JSON Schema and runtime validation must require `^usr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
, length 48. Do not accept arbitrary 43-character base64url-looking strings.
- The same normalized canonical_user_id always maps to the same owner_user_id, including retries and later Auth linking.
- Never derive owner_user_id from auth_uid, actor_id, a client-supplied owner value or a fresh random ID on every retry.
- Keep the v1 key available to resolve existing IDs. Key rotation/algorithm change requires a new versioned allocator and explicit migration/reconciliation decision.
- Missing key/configuration blocks provisioning. No random fallback.
- Key provisioning, rotation and disaster recovery are operational prerequisites and are not implemented here.

00_11 approved this HMAC-SHA-256 deterministic allocator as the owner_user_id design contract on 2026-11-29. Approval is limited to the algorithm and identifier format. It does not authorize provisioning, real account creation, secret issuance or storage, Production secret registration, or any Firestore write. Secret custody, backup/recovery, rotation and version migration remain separate operational approvals. Missing or unverified key configuration must fail closed; no random fallback is permitted.

 (equivalent to Firestore's reserved `__.*__` form).
- Runtime must reject non-string, empty, malformed UTF-16/unpaired surrogate, >128 UTF-16 code units, >1,500 UTF-8 bytes, any `/`, exact `.`/`..`, and any value matching `/^__[\\s\\S]*__$/`. The 128-character Auth limit normally makes the 1,500-byte Firestore limit redundant for valid Unicode, but the byte check remains mandatory defense-in-depth.
- Do not impose an additional alphanumeric-only or trim/normalize rule on Auth UID. Valid non-reserved Unicode/punctuation is preserved exactly. In particular, do not lowercase, trim, normalize, hash or truncate the UID.
- Apply `assertFirebaseAuthUidDocumentId(verifiedAuthUid)` BEFORE constructing the Crosswalk document path and BEFORE invoking `runTransaction()`. Invalid input must not enter the transaction callback: `transactionEntryCount=0` and `writeCount=0` for each invalid case.
- Stored `IdentityCrosswalk.auth_uid`, stored `USER_ACCOUNT.auth_uid`, Crosswalk document ID and verified token UID must all be byte-for-byte identical.

## 3. USER_ACCOUNT field dictionary

Path: user_accounts/{owner_user_id}

All fields below are required to exist in the document. A nullable field must exist with an explicit null when not yet populated; omission is not equivalent to null.

| Field | Firestore type | Required | Nullable | Constraint / authority |
|---|---|---:|---:|---|
| owner_user_id | string | Yes | No | Immutable; equals document ID and allocator output |
| canonical_user_id | string | Yes | No | Immutable; normalized lowercase ASCII `[a-z0-9]{4,24}`; D-05 `normalizeUserId()` trims input, accepts 4–24 ASCII letters/digits, then lowercases; not an ownership proof |
| internal_alias | string | Yes | No | Server-only; deterministic alias for canonical_user_id + separately approved alias domain; never expose/log |
| account_lifecycle_status | string | Yes | No | Existing D-05/02_4 field; the Sidecar provisioning writer may emit only `PENDING_ACTIVATION`, `ACTIVATING`, `ACTIVE`; any unrecognized/inactive stored token is read as UNKNOWN/fail-closed and is not rewritten |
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
| request_id | string | Yes | No | Immutable; equals document ID; exactly 40 chars; lowercase `prv_` + UUIDv4 with version nibble `4` and variant `8/9/a/b` |
| owner_user_id | string | Yes | No | Immutable; equals parent USER_ACCOUNT ID |
| canonical_user_id | string | Yes | No | Immutable; equals parent account |
| status | string | Yes | No | One of seven states in §6 |
| auth_uid | string | Yes | Yes | Null until verified; thereafter matches USER_ACCOUNT and Crosswalk |
| attempt_count | integer | Yes | No | Starts 0; increments per successful claim |
| claim_generation | integer | Yes | No | Fencing generation copied from parent lease |
| last_error_code | string | Yes | Yes | Null or exactly `/^[A-Z0-9_]{1,64}$/`; 1–64 uppercase ASCII letters/digits/underscore only; must match JSON Schema `SafeErrorCode` and D-05 `SAFE_REASON`; never store raw provider text |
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
- A transition edge to `FAILED` in the existing status allow-list is necessary but NOT sufficient. FAILED may be written only after trusted reconciliation establishes a definitive failure and confirms that no external Auth/Crosswalk side effect remains unresolved. An Auth creation/enable result that is unknown, an Auth UID that exists but is not fully reconciled, or any Crosswalk that has been committed/partially observed remains `PARTIAL` / `RESPONSE_UNKNOWN`; do not mark FAILED.
- `markFailed({ ownerUserId, requestId, leaseOwnerId, expectedGeneration, safeErrorCode, definitiveNoExternalSideEffect })` MUST be a trusted server-only operation. `definitiveNoExternalSideEffect` is an ephemeral result from the trusted Auth reconciliation path, never client input or a persisted field. If false/unknown, reject before writing.
- In one caller-owned Firestore transaction, read USER_ACCOUNT, target Provisioning Request, and the Crosswalk state needed by the request before staging any write. Validate the request path ID and `request.request_id` are identical; request/parent owner and canonical IDs match; `USER_ACCOUNT.active_provisioning_request_id === requestId`; `USER_ACCOUNT.provisioning_lease_owner_id === leaseOwnerId`; `USER_ACCOUNT.provisioning_lease_generation === expectedGeneration`; and `request.claim_generation === expectedGeneration`.
- Also require the current request status to have a permitted FAILED edge, the error code to match `/^[A-Z0-9_]{1,64}$/`, and no Crosswalk exists for this request/UID. If any invariant is missing, conflicting, stale or unreadable, abort with zero writes.
- On success, the same transaction MUST atomically: (1) set request.status=`FAILED`, last_error_code=safeErrorCode and updated_at; (2) set USER_ACCOUNT.active_provisioning_request_id=null, provisioning_lease_owner_id=null, provisioning_lease_expires_at=null and updated_at. Preserve provisioning_lease_generation as the monotonic fencing counter. Both documents commit or neither commits.
- A stale worker, mismatched request ID, lease owner or generation MUST perform zero writes and MUST NOT clear a newer worker's lock. `release()` for nonterminal recovery follows the same request/lease-owner/generation tuple; never offer an unfenced release API.
- Never delete/reassign a Crosswalk or automatically delete an Auth user as a cleanup shortcut. If any external side effect cannot be proven resolved, retain a recoverable state and escalate/manual reconcile.

**Source-evidence distinction:** `tools/provisioning/src/provisioning-state.js` confirms the status-edge allow-list only. It does not implement the transaction, lease-owner/generation checks or atomic parent/request cleanup. The current `tools/provisioning/src/provisioning-service.js` catch path writes recoverable `PARTIAL` / `RESPONSE_UNKNOWN`, and its `finally` release call omits the generation tuple. Therefore the FAILED cleanup above is a NEW REQUIRED implementation contract, not an existing implementation claim. The legacy release adapter is not conformant and must not be reused unchanged.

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
- Validate verified Auth UID, request_id, canonical_user_id and owner_user_id format before starting the transaction. Auth UID/document ID validation is a pre-transaction requirement, not a check first performed inside the callback.
- Master authority and MFA proof are verified once at the trusted server boundary before any transaction is invoked. Never call or re-run `assertMasterMfa()` inside a Firestore transaction callback that may be retried; the callback only rechecks persisted identity/lease invariants.
- Perform all reads before staging writes.
- Do not call Firebase Auth, email, analytics or external network side effects inside a Firestore transaction callback, which may be retried.
- New account/Crosswalk creation uses create-only preconditions. Updates use updateTime/expected-state conditions.
- ABORTED/conflict retries are bounded and each attempt opens a fresh transaction and re-reads all invariants.
- Store native Firestore Timestamps. JSON export/import uses explicit ISO-8601 mapper.
- Missing/conflicting/unreadable data is fail-closed. Never trust client owner IDs or browser cache.

### T0 — Create account and request

Trusted pre-transaction checks (performed once, not inside a retryable transaction callback):
1. Verify trusted Master authority/MFA once. Existing D-05 code calls `adminAuth.assertMasterMfa()` before the request claim/adapter operation; do not move it into a retryable transaction callback.
2. Normalize canonical_user_id with the D-05 `normalizeUserId()` rule and validate its normalized 4–24 lowercase ASCII alphanumeric form.
3. Derive owner_user_id using the approved exact v1 HMAC byte serialization and validate the strict 48-character output format.
4. Resolve internal_alias only from an explicitly approved runtime Alias Domain. If absent, invalid, or placeholder, stop with zero writes.
5. Generate or validate the stable request_id using the full UUIDv4 version/variant predicate.
6. For any operation that accepts a verified Auth UID, validate `assertFirebaseAuthUidDocumentId(verifiedAuthUid)` before path construction and before `runTransaction()`.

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


### 9.1 Mandatory pre-transaction Auth UID validation boundary

Required public entry-point order:

```ts
async function resolveByAuthenticatedUid({ verifiedAuthUid }) {
  assertFirebaseAuthUidDocumentId(verifiedAuthUid); // throws before transaction entry
  return transactionClient.runTransaction(tx =>
    resolveIdentityMappingInTransaction({ tx, verifiedAuthUid })
  );
}
```

`assertFirebaseAuthUidDocumentId` is a pure, synchronous validator. It MUST enforce the full rule in §2.2: string/type, non-empty, well-formed UTF-16 (no unpaired surrogate), UTF-16 length ≤128, UTF-8 encoded byte length ≤1,500, no `/`, not `.`/`..`, and not `^__[\\s\\S]*__# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
- The HMAC key is supplied to trusted server code as key bytes by a future approved runtime secret provider. This task does not issue, configure, store, rotate or back up the secret.
- Exact message serialization: `messageBytes = UTF8(ASCII("BrewMap.OwnerUserId.v1") || one byte 0x00 || ASCII(canonical_user_id))`. The separator is exactly one NUL byte (`0x00`), not the two printable characters `\\0`; no JSON serialization, trimming, Unicode normalization, second delimiter or trailing newline is added after `canonical_user_id`.
- Compute `digestBytes = HMAC-SHA-256(keyBytes, messageBytes)`. The digest is exactly 32 bytes. Encode using RFC 4648 Base64URL alphabet (`A-Z a-z 0-9 _ -`) without `=` padding; 32 bytes produce exactly 43 ASCII characters.
- `owner_user_id = "usr1_" + encodedDigest`. The result is exactly 48 ASCII characters and 48 UTF-8 bytes. The 43rd Base64URL character must be one of `AEIMQUYcgkosw048`, as required by the unused trailing pad bits of a canonical 32-byte Base64URL encoding.
- JSON Schema and runtime validation must require `^usr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
, length 48. Do not accept arbitrary 43-character base64url-looking strings.
- The same normalized canonical_user_id always maps to the same owner_user_id, including retries and later Auth linking.
- Never derive owner_user_id from auth_uid, actor_id, a client-supplied owner value or a fresh random ID on every retry.
- Keep the v1 key available to resolve existing IDs. Key rotation/algorithm change requires a new versioned allocator and explicit migration/reconciliation decision.
- Missing key/configuration blocks provisioning. No random fallback.
- Key provisioning, rotation and disaster recovery are operational prerequisites and are not implemented here.

00_11 approved this HMAC-SHA-256 deterministic allocator as the owner_user_id design contract on 2026-11-29. Approval is limited to the algorithm and identifier format. It does not authorize provisioning, real account creation, secret issuance or storage, Production secret registration, or any Firestore write. Secret custody, backup/recovery, rotation and version migration remain separate operational approvals. Missing or unverified key configuration must fail closed; no random fallback is permitted.

### 2.2 request_id and auth_uid

**request_id — exact UUIDv4 contract**
- `request_id` is exactly 40 characters: literal lowercase prefix `prv_` plus a canonical lowercase UUID string (`8-4-4-4-12` hexadecimal groups).
- The UUID version nibble (first hex digit of group 3) MUST be `4`.
- The UUID variant nibble (first hex digit of group 4) MUST be one of `8`, `9`, `a`, or `b`.
- Full pattern: `^prv_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
- The HMAC key is supplied to trusted server code as key bytes by a future approved runtime secret provider. This task does not issue, configure, store, rotate or back up the secret.
- Exact message serialization: `messageBytes = UTF8(ASCII("BrewMap.OwnerUserId.v1") || one byte 0x00 || ASCII(canonical_user_id))`. The separator is exactly one NUL byte (`0x00`), not the two printable characters `\\0`; no JSON serialization, trimming, Unicode normalization, second delimiter or trailing newline is added after `canonical_user_id`.
- Compute `digestBytes = HMAC-SHA-256(keyBytes, messageBytes)`. The digest is exactly 32 bytes. Encode using RFC 4648 Base64URL alphabet (`A-Z a-z 0-9 _ -`) without `=` padding; 32 bytes produce exactly 43 ASCII characters.
- `owner_user_id = "usr1_" + encodedDigest`. The result is exactly 48 ASCII characters and 48 UTF-8 bytes. The 43rd Base64URL character must be one of `AEIMQUYcgkosw048`, as required by the unused trailing pad bits of a canonical 32-byte Base64URL encoding.
- JSON Schema and runtime validation must require `^usr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
, length 48. Do not accept arbitrary 43-character base64url-looking strings.
- The same normalized canonical_user_id always maps to the same owner_user_id, including retries and later Auth linking.
- Never derive owner_user_id from auth_uid, actor_id, a client-supplied owner value or a fresh random ID on every retry.
- Keep the v1 key available to resolve existing IDs. Key rotation/algorithm change requires a new versioned allocator and explicit migration/reconciliation decision.
- Missing key/configuration blocks provisioning. No random fallback.
- Key provisioning, rotation and disaster recovery are operational prerequisites and are not implemented here.

00_11 approved this HMAC-SHA-256 deterministic allocator as the owner_user_id design contract on 2026-11-29. Approval is limited to the algorithm and identifier format. It does not authorize provisioning, real account creation, secret issuance or storage, Production secret registration, or any Firestore write. Secret custody, backup/recovery, rotation and version migration remain separate operational approvals. Missing or unverified key configuration must fail closed; no random fallback is permitted.

.
- `crypto.randomUUID()` in the current D-05 source generates UUIDv4, but caller-supplied/replayed IDs MUST be validated by the same predicate before any Firestore transaction. Do not rely only on the generator.
- Same request_id can only replay the same owner_user_id and canonical_user_id. Different identity under the same request_id is a hard conflict. PARTIAL / RESPONSE_UNKNOWN retries resume the same request_id.

**auth_uid — Firebase Auth UID and Firestore document ID contract**
- Use the exact UID from a server-verified Firebase ID Token / trusted Firebase Auth record. Do not read it from a request body, query parameter, client-selected owner, or unverified claim.
- Firebase Authentication Admin API defines UID as a non-empty string of at most 128 characters. This Sidecar additionally requires the value to be a valid Firestore document ID path segment.
- Firestore document ID segment rules: valid Unicode/UTF-8 text; at most 1,500 UTF-8 bytes; no forward slash (`/`); not exactly `.` or `..`; and MUST NOT match `^__.*__# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
- The HMAC key is supplied to trusted server code as key bytes by a future approved runtime secret provider. This task does not issue, configure, store, rotate or back up the secret.
- Exact message serialization: `messageBytes = UTF8(ASCII("BrewMap.OwnerUserId.v1") || one byte 0x00 || ASCII(canonical_user_id))`. The separator is exactly one NUL byte (`0x00`), not the two printable characters `\\0`; no JSON serialization, trimming, Unicode normalization, second delimiter or trailing newline is added after `canonical_user_id`.
- Compute `digestBytes = HMAC-SHA-256(keyBytes, messageBytes)`. The digest is exactly 32 bytes. Encode using RFC 4648 Base64URL alphabet (`A-Z a-z 0-9 _ -`) without `=` padding; 32 bytes produce exactly 43 ASCII characters.
- `owner_user_id = "usr1_" + encodedDigest`. The result is exactly 48 ASCII characters and 48 UTF-8 bytes. The 43rd Base64URL character must be one of `AEIMQUYcgkosw048`, as required by the unused trailing pad bits of a canonical 32-byte Base64URL encoding.
- JSON Schema and runtime validation must require `^usr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
, length 48. Do not accept arbitrary 43-character base64url-looking strings.
- The same normalized canonical_user_id always maps to the same owner_user_id, including retries and later Auth linking.
- Never derive owner_user_id from auth_uid, actor_id, a client-supplied owner value or a fresh random ID on every retry.
- Keep the v1 key available to resolve existing IDs. Key rotation/algorithm change requires a new versioned allocator and explicit migration/reconciliation decision.
- Missing key/configuration blocks provisioning. No random fallback.
- Key provisioning, rotation and disaster recovery are operational prerequisites and are not implemented here.

00_11 approved this HMAC-SHA-256 deterministic allocator as the owner_user_id design contract on 2026-11-29. Approval is limited to the algorithm and identifier format. It does not authorize provisioning, real account creation, secret issuance or storage, Production secret registration, or any Firestore write. Secret custody, backup/recovery, rotation and version migration remain separate operational approvals. Missing or unverified key configuration must fail closed; no random fallback is permitted.

 (equivalent to Firestore's reserved `__.*__` form).
- Runtime must reject non-string, empty, malformed UTF-16/unpaired surrogate, >128 UTF-16 code units, >1,500 UTF-8 bytes, any `/`, exact `.`/`..`, and any value matching `/^__[\\s\\S]*__$/`. The 128-character Auth limit normally makes the 1,500-byte Firestore limit redundant for valid Unicode, but the byte check remains mandatory defense-in-depth.
- Do not impose an additional alphanumeric-only or trim/normalize rule on Auth UID. Valid non-reserved Unicode/punctuation is preserved exactly. In particular, do not lowercase, trim, normalize, hash or truncate the UID.
- Apply `assertFirebaseAuthUidDocumentId(verifiedAuthUid)` BEFORE constructing the Crosswalk document path and BEFORE invoking `runTransaction()`. Invalid input must not enter the transaction callback: `transactionEntryCount=0` and `writeCount=0` for each invalid case.
- Stored `IdentityCrosswalk.auth_uid`, stored `USER_ACCOUNT.auth_uid`, Crosswalk document ID and verified token UID must all be byte-for-byte identical.

## 3. USER_ACCOUNT field dictionary

Path: user_accounts/{owner_user_id}

All fields below are required to exist in the document. A nullable field must exist with an explicit null when not yet populated; omission is not equivalent to null.

| Field | Firestore type | Required | Nullable | Constraint / authority |
|---|---|---:|---:|---|
| owner_user_id | string | Yes | No | Immutable; equals document ID and allocator output |
| canonical_user_id | string | Yes | No | Immutable; normalized lowercase ASCII `[a-z0-9]{4,24}`; D-05 `normalizeUserId()` trims input, accepts 4–24 ASCII letters/digits, then lowercases; not an ownership proof |
| internal_alias | string | Yes | No | Server-only; deterministic alias for canonical_user_id + separately approved alias domain; never expose/log |
| account_lifecycle_status | string | Yes | No | Existing D-05/02_4 field; the Sidecar provisioning writer may emit only `PENDING_ACTIVATION`, `ACTIVATING`, `ACTIVE`; any unrecognized/inactive stored token is read as UNKNOWN/fail-closed and is not rewritten |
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
| request_id | string | Yes | No | Immutable; equals document ID; exactly 40 chars; lowercase `prv_` + UUIDv4 with version nibble `4` and variant `8/9/a/b` |
| owner_user_id | string | Yes | No | Immutable; equals parent USER_ACCOUNT ID |
| canonical_user_id | string | Yes | No | Immutable; equals parent account |
| status | string | Yes | No | One of seven states in §6 |
| auth_uid | string | Yes | Yes | Null until verified; thereafter matches USER_ACCOUNT and Crosswalk |
| attempt_count | integer | Yes | No | Starts 0; increments per successful claim |
| claim_generation | integer | Yes | No | Fencing generation copied from parent lease |
| last_error_code | string | Yes | Yes | Null or exactly `/^[A-Z0-9_]{1,64}$/`; 1–64 uppercase ASCII letters/digits/underscore only; must match JSON Schema `SafeErrorCode` and D-05 `SAFE_REASON`; never store raw provider text |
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
- A transition edge to `FAILED` in the existing status allow-list is necessary but NOT sufficient. FAILED may be written only after trusted reconciliation establishes a definitive failure and confirms that no external Auth/Crosswalk side effect remains unresolved. An Auth creation/enable result that is unknown, an Auth UID that exists but is not fully reconciled, or any Crosswalk that has been committed/partially observed remains `PARTIAL` / `RESPONSE_UNKNOWN`; do not mark FAILED.
- `markFailed({ ownerUserId, requestId, leaseOwnerId, expectedGeneration, safeErrorCode, definitiveNoExternalSideEffect })` MUST be a trusted server-only operation. `definitiveNoExternalSideEffect` is an ephemeral result from the trusted Auth reconciliation path, never client input or a persisted field. If false/unknown, reject before writing.
- In one caller-owned Firestore transaction, read USER_ACCOUNT, target Provisioning Request, and the Crosswalk state needed by the request before staging any write. Validate the request path ID and `request.request_id` are identical; request/parent owner and canonical IDs match; `USER_ACCOUNT.active_provisioning_request_id === requestId`; `USER_ACCOUNT.provisioning_lease_owner_id === leaseOwnerId`; `USER_ACCOUNT.provisioning_lease_generation === expectedGeneration`; and `request.claim_generation === expectedGeneration`.
- Also require the current request status to have a permitted FAILED edge, the error code to match `/^[A-Z0-9_]{1,64}$/`, and no Crosswalk exists for this request/UID. If any invariant is missing, conflicting, stale or unreadable, abort with zero writes.
- On success, the same transaction MUST atomically: (1) set request.status=`FAILED`, last_error_code=safeErrorCode and updated_at; (2) set USER_ACCOUNT.active_provisioning_request_id=null, provisioning_lease_owner_id=null, provisioning_lease_expires_at=null and updated_at. Preserve provisioning_lease_generation as the monotonic fencing counter. Both documents commit or neither commits.
- A stale worker, mismatched request ID, lease owner or generation MUST perform zero writes and MUST NOT clear a newer worker's lock. `release()` for nonterminal recovery follows the same request/lease-owner/generation tuple; never offer an unfenced release API.
- Never delete/reassign a Crosswalk or automatically delete an Auth user as a cleanup shortcut. If any external side effect cannot be proven resolved, retain a recoverable state and escalate/manual reconcile.

**Source-evidence distinction:** `tools/provisioning/src/provisioning-state.js` confirms the status-edge allow-list only. It does not implement the transaction, lease-owner/generation checks or atomic parent/request cleanup. The current `tools/provisioning/src/provisioning-service.js` catch path writes recoverable `PARTIAL` / `RESPONSE_UNKNOWN`, and its `finally` release call omits the generation tuple. Therefore the FAILED cleanup above is a NEW REQUIRED implementation contract, not an existing implementation claim. The legacy release adapter is not conformant and must not be reused unchanged.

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
- Validate verified Auth UID, request_id, canonical_user_id and owner_user_id format before starting the transaction. Auth UID/document ID validation is a pre-transaction requirement, not a check first performed inside the callback.
- Master authority and MFA proof are verified once at the trusted server boundary before any transaction is invoked. Never call or re-run `assertMasterMfa()` inside a Firestore transaction callback that may be retried; the callback only rechecks persisted identity/lease invariants.
- Perform all reads before staging writes.
- Do not call Firebase Auth, email, analytics or external network side effects inside a Firestore transaction callback, which may be retried.
- New account/Crosswalk creation uses create-only preconditions. Updates use updateTime/expected-state conditions.
- ABORTED/conflict retries are bounded and each attempt opens a fresh transaction and re-reads all invariants.
- Store native Firestore Timestamps. JSON export/import uses explicit ISO-8601 mapper.
- Missing/conflicting/unreadable data is fail-closed. Never trust client owner IDs or browser cache.

### T0 — Create account and request

Trusted pre-transaction checks (performed once, not inside a retryable transaction callback):
1. Verify trusted Master authority/MFA once. Existing D-05 code calls `adminAuth.assertMasterMfa()` before the request claim/adapter operation; do not move it into a retryable transaction callback.
2. Normalize canonical_user_id with the D-05 `normalizeUserId()` rule and validate its normalized 4–24 lowercase ASCII alphanumeric form.
3. Derive owner_user_id using the approved exact v1 HMAC byte serialization and validate the strict 48-character output format.
4. Resolve internal_alias only from an explicitly approved runtime Alias Domain. If absent, invalid, or placeholder, stop with zero writes.
5. Generate or validate the stable request_id using the full UUIDv4 version/variant predicate.
6. For any operation that accepts a verified Auth UID, validate `assertFirebaseAuthUidDocumentId(verifiedAuthUid)` before path construction and before `runTransaction()`.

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

. Use `TextEncoder`/an equivalent standards-compliant UTF-8 encoder and explicitly reject ill-formed UTF-16 before encoding (TextEncoder replacement behavior alone is not sufficient). Do not trim or normalize a verified UID.

The validation must occur before `transactionClient.runTransaction()` is called, not merely at the beginning of its callback. Keep an inner stored-field/path consistency check inside the transaction as a second integrity layer. The inner check cannot replace the public preflight check.

**Current PR #38 source review (2026-11-30):** `tools/database/src/user-account-actor-binding.mjs` (blob `43f8204f98effc70cbbddee3320efe848878598b`) has `requiredDocumentId()` checks for non-empty/trimmed, `/`, `.` and `..`, but not the reserved `__.*__` pattern, byte length, Unicode well-formedness or Firebase Auth 128-character maximum. `resolveByAuthenticatedUid()` performs only `requiredText()` before `runTransaction()` and the stronger document-ID check occurs inside the callback. `ensureAndBindLocalActor()` obtains `getAuthenticatedUid()` inside its transaction callback. These are concrete gaps against this contract. PR #38 is not modified by PR #37; 03_4 must move UID acquisition and full validation before transaction entry, then retain transaction-local consistency checks.

For every invalid input test in §11, instrument the public transaction client: expect `transactionEntryCount=0` and `writeCount=0`. A rejection after transaction entry is a test failure even if no write was staged.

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

- D-05 `tools/provisioning/src/identity.js` at blob `2c864c366f89be9d2a8798a3fa6845748f60da3e` defines `normalizeUserId()`: trim, validate 4–24 ASCII letters/digits (`^[A-Za-z0-9]{4,24}# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
- The HMAC key is supplied to trusted server code as key bytes by a future approved runtime secret provider. This task does not issue, configure, store, rotate or back up the secret.
- Exact message serialization: `messageBytes = UTF8(ASCII("BrewMap.OwnerUserId.v1") || one byte 0x00 || ASCII(canonical_user_id))`. The separator is exactly one NUL byte (`0x00`), not the two printable characters `\\0`; no JSON serialization, trimming, Unicode normalization, second delimiter or trailing newline is added after `canonical_user_id`.
- Compute `digestBytes = HMAC-SHA-256(keyBytes, messageBytes)`. The digest is exactly 32 bytes. Encode using RFC 4648 Base64URL alphabet (`A-Z a-z 0-9 _ -`) without `=` padding; 32 bytes produce exactly 43 ASCII characters.
- `owner_user_id = "usr1_" + encodedDigest`. The result is exactly 48 ASCII characters and 48 UTF-8 bytes. The 43rd Base64URL character must be one of `AEIMQUYcgkosw048`, as required by the unused trailing pad bits of a canonical 32-byte Base64URL encoding.
- JSON Schema and runtime validation must require `^usr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
, length 48. Do not accept arbitrary 43-character base64url-looking strings.
- The same normalized canonical_user_id always maps to the same owner_user_id, including retries and later Auth linking.
- Never derive owner_user_id from auth_uid, actor_id, a client-supplied owner value or a fresh random ID on every retry.
- Keep the v1 key available to resolve existing IDs. Key rotation/algorithm change requires a new versioned allocator and explicit migration/reconciliation decision.
- Missing key/configuration blocks provisioning. No random fallback.
- Key provisioning, rotation and disaster recovery are operational prerequisites and are not implemented here.

00_11 approved this HMAC-SHA-256 deterministic allocator as the owner_user_id design contract on 2026-11-29. Approval is limited to the algorithm and identifier format. It does not authorize provisioning, real account creation, secret issuance or storage, Production secret registration, or any Firestore write. Secret custody, backup/recovery, rotation and version migration remain separate operational approvals. Missing or unverified key configuration must fail closed; no random fallback is permitted.

### 2.2 request_id and auth_uid

**request_id — exact UUIDv4 contract**
- `request_id` is exactly 40 characters: literal lowercase prefix `prv_` plus a canonical lowercase UUID string (`8-4-4-4-12` hexadecimal groups).
- The UUID version nibble (first hex digit of group 3) MUST be `4`.
- The UUID variant nibble (first hex digit of group 4) MUST be one of `8`, `9`, `a`, or `b`.
- Full pattern: `^prv_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
- The HMAC key is supplied to trusted server code as key bytes by a future approved runtime secret provider. This task does not issue, configure, store, rotate or back up the secret.
- Exact message serialization: `messageBytes = UTF8(ASCII("BrewMap.OwnerUserId.v1") || one byte 0x00 || ASCII(canonical_user_id))`. The separator is exactly one NUL byte (`0x00`), not the two printable characters `\\0`; no JSON serialization, trimming, Unicode normalization, second delimiter or trailing newline is added after `canonical_user_id`.
- Compute `digestBytes = HMAC-SHA-256(keyBytes, messageBytes)`. The digest is exactly 32 bytes. Encode using RFC 4648 Base64URL alphabet (`A-Z a-z 0-9 _ -`) without `=` padding; 32 bytes produce exactly 43 ASCII characters.
- `owner_user_id = "usr1_" + encodedDigest`. The result is exactly 48 ASCII characters and 48 UTF-8 bytes. The 43rd Base64URL character must be one of `AEIMQUYcgkosw048`, as required by the unused trailing pad bits of a canonical 32-byte Base64URL encoding.
- JSON Schema and runtime validation must require `^usr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
, length 48. Do not accept arbitrary 43-character base64url-looking strings.
- The same normalized canonical_user_id always maps to the same owner_user_id, including retries and later Auth linking.
- Never derive owner_user_id from auth_uid, actor_id, a client-supplied owner value or a fresh random ID on every retry.
- Keep the v1 key available to resolve existing IDs. Key rotation/algorithm change requires a new versioned allocator and explicit migration/reconciliation decision.
- Missing key/configuration blocks provisioning. No random fallback.
- Key provisioning, rotation and disaster recovery are operational prerequisites and are not implemented here.

00_11 approved this HMAC-SHA-256 deterministic allocator as the owner_user_id design contract on 2026-11-29. Approval is limited to the algorithm and identifier format. It does not authorize provisioning, real account creation, secret issuance or storage, Production secret registration, or any Firestore write. Secret custody, backup/recovery, rotation and version migration remain separate operational approvals. Missing or unverified key configuration must fail closed; no random fallback is permitted.

.
- `crypto.randomUUID()` in the current D-05 source generates UUIDv4, but caller-supplied/replayed IDs MUST be validated by the same predicate before any Firestore transaction. Do not rely only on the generator.
- Same request_id can only replay the same owner_user_id and canonical_user_id. Different identity under the same request_id is a hard conflict. PARTIAL / RESPONSE_UNKNOWN retries resume the same request_id.

**auth_uid — Firebase Auth UID and Firestore document ID contract**
- Use the exact UID from a server-verified Firebase ID Token / trusted Firebase Auth record. Do not read it from a request body, query parameter, client-selected owner, or unverified claim.
- Firebase Authentication Admin API defines UID as a non-empty string of at most 128 characters. This Sidecar additionally requires the value to be a valid Firestore document ID path segment.
- Firestore document ID segment rules: valid Unicode/UTF-8 text; at most 1,500 UTF-8 bytes; no forward slash (`/`); not exactly `.` or `..`; and MUST NOT match `^__.*__# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
- The HMAC key is supplied to trusted server code as key bytes by a future approved runtime secret provider. This task does not issue, configure, store, rotate or back up the secret.
- Exact message serialization: `messageBytes = UTF8(ASCII("BrewMap.OwnerUserId.v1") || one byte 0x00 || ASCII(canonical_user_id))`. The separator is exactly one NUL byte (`0x00`), not the two printable characters `\\0`; no JSON serialization, trimming, Unicode normalization, second delimiter or trailing newline is added after `canonical_user_id`.
- Compute `digestBytes = HMAC-SHA-256(keyBytes, messageBytes)`. The digest is exactly 32 bytes. Encode using RFC 4648 Base64URL alphabet (`A-Z a-z 0-9 _ -`) without `=` padding; 32 bytes produce exactly 43 ASCII characters.
- `owner_user_id = "usr1_" + encodedDigest`. The result is exactly 48 ASCII characters and 48 UTF-8 bytes. The 43rd Base64URL character must be one of `AEIMQUYcgkosw048`, as required by the unused trailing pad bits of a canonical 32-byte Base64URL encoding.
- JSON Schema and runtime validation must require `^usr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
, length 48. Do not accept arbitrary 43-character base64url-looking strings.
- The same normalized canonical_user_id always maps to the same owner_user_id, including retries and later Auth linking.
- Never derive owner_user_id from auth_uid, actor_id, a client-supplied owner value or a fresh random ID on every retry.
- Keep the v1 key available to resolve existing IDs. Key rotation/algorithm change requires a new versioned allocator and explicit migration/reconciliation decision.
- Missing key/configuration blocks provisioning. No random fallback.
- Key provisioning, rotation and disaster recovery are operational prerequisites and are not implemented here.

00_11 approved this HMAC-SHA-256 deterministic allocator as the owner_user_id design contract on 2026-11-29. Approval is limited to the algorithm and identifier format. It does not authorize provisioning, real account creation, secret issuance or storage, Production secret registration, or any Firestore write. Secret custody, backup/recovery, rotation and version migration remain separate operational approvals. Missing or unverified key configuration must fail closed; no random fallback is permitted.

 (equivalent to Firestore's reserved `__.*__` form).
- Runtime must reject non-string, empty, malformed UTF-16/unpaired surrogate, >128 UTF-16 code units, >1,500 UTF-8 bytes, any `/`, exact `.`/`..`, and any value matching `/^__[\\s\\S]*__$/`. The 128-character Auth limit normally makes the 1,500-byte Firestore limit redundant for valid Unicode, but the byte check remains mandatory defense-in-depth.
- Do not impose an additional alphanumeric-only or trim/normalize rule on Auth UID. Valid non-reserved Unicode/punctuation is preserved exactly. In particular, do not lowercase, trim, normalize, hash or truncate the UID.
- Apply `assertFirebaseAuthUidDocumentId(verifiedAuthUid)` BEFORE constructing the Crosswalk document path and BEFORE invoking `runTransaction()`. Invalid input must not enter the transaction callback: `transactionEntryCount=0` and `writeCount=0` for each invalid case.
- Stored `IdentityCrosswalk.auth_uid`, stored `USER_ACCOUNT.auth_uid`, Crosswalk document ID and verified token UID must all be byte-for-byte identical.

## 3. USER_ACCOUNT field dictionary

Path: user_accounts/{owner_user_id}

All fields below are required to exist in the document. A nullable field must exist with an explicit null when not yet populated; omission is not equivalent to null.

| Field | Firestore type | Required | Nullable | Constraint / authority |
|---|---|---:|---:|---|
| owner_user_id | string | Yes | No | Immutable; equals document ID and allocator output |
| canonical_user_id | string | Yes | No | Immutable; normalized lowercase ASCII `[a-z0-9]{4,24}`; D-05 `normalizeUserId()` trims input, accepts 4–24 ASCII letters/digits, then lowercases; not an ownership proof |
| internal_alias | string | Yes | No | Server-only; deterministic alias for canonical_user_id + separately approved alias domain; never expose/log |
| account_lifecycle_status | string | Yes | No | Existing D-05/02_4 field; the Sidecar provisioning writer may emit only `PENDING_ACTIVATION`, `ACTIVATING`, `ACTIVE`; any unrecognized/inactive stored token is read as UNKNOWN/fail-closed and is not rewritten |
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
| request_id | string | Yes | No | Immutable; equals document ID; exactly 40 chars; lowercase `prv_` + UUIDv4 with version nibble `4` and variant `8/9/a/b` |
| owner_user_id | string | Yes | No | Immutable; equals parent USER_ACCOUNT ID |
| canonical_user_id | string | Yes | No | Immutable; equals parent account |
| status | string | Yes | No | One of seven states in §6 |
| auth_uid | string | Yes | Yes | Null until verified; thereafter matches USER_ACCOUNT and Crosswalk |
| attempt_count | integer | Yes | No | Starts 0; increments per successful claim |
| claim_generation | integer | Yes | No | Fencing generation copied from parent lease |
| last_error_code | string | Yes | Yes | Null or exactly `/^[A-Z0-9_]{1,64}$/`; 1–64 uppercase ASCII letters/digits/underscore only; must match JSON Schema `SafeErrorCode` and D-05 `SAFE_REASON`; never store raw provider text |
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
- A transition edge to `FAILED` in the existing status allow-list is necessary but NOT sufficient. FAILED may be written only after trusted reconciliation establishes a definitive failure and confirms that no external Auth/Crosswalk side effect remains unresolved. An Auth creation/enable result that is unknown, an Auth UID that exists but is not fully reconciled, or any Crosswalk that has been committed/partially observed remains `PARTIAL` / `RESPONSE_UNKNOWN`; do not mark FAILED.
- `markFailed({ ownerUserId, requestId, leaseOwnerId, expectedGeneration, safeErrorCode, definitiveNoExternalSideEffect })` MUST be a trusted server-only operation. `definitiveNoExternalSideEffect` is an ephemeral result from the trusted Auth reconciliation path, never client input or a persisted field. If false/unknown, reject before writing.
- In one caller-owned Firestore transaction, read USER_ACCOUNT, target Provisioning Request, and the Crosswalk state needed by the request before staging any write. Validate the request path ID and `request.request_id` are identical; request/parent owner and canonical IDs match; `USER_ACCOUNT.active_provisioning_request_id === requestId`; `USER_ACCOUNT.provisioning_lease_owner_id === leaseOwnerId`; `USER_ACCOUNT.provisioning_lease_generation === expectedGeneration`; and `request.claim_generation === expectedGeneration`.
- Also require the current request status to have a permitted FAILED edge, the error code to match `/^[A-Z0-9_]{1,64}$/`, and no Crosswalk exists for this request/UID. If any invariant is missing, conflicting, stale or unreadable, abort with zero writes.
- On success, the same transaction MUST atomically: (1) set request.status=`FAILED`, last_error_code=safeErrorCode and updated_at; (2) set USER_ACCOUNT.active_provisioning_request_id=null, provisioning_lease_owner_id=null, provisioning_lease_expires_at=null and updated_at. Preserve provisioning_lease_generation as the monotonic fencing counter. Both documents commit or neither commits.
- A stale worker, mismatched request ID, lease owner or generation MUST perform zero writes and MUST NOT clear a newer worker's lock. `release()` for nonterminal recovery follows the same request/lease-owner/generation tuple; never offer an unfenced release API.
- Never delete/reassign a Crosswalk or automatically delete an Auth user as a cleanup shortcut. If any external side effect cannot be proven resolved, retain a recoverable state and escalate/manual reconcile.

**Source-evidence distinction:** `tools/provisioning/src/provisioning-state.js` confirms the status-edge allow-list only. It does not implement the transaction, lease-owner/generation checks or atomic parent/request cleanup. The current `tools/provisioning/src/provisioning-service.js` catch path writes recoverable `PARTIAL` / `RESPONSE_UNKNOWN`, and its `finally` release call omits the generation tuple. Therefore the FAILED cleanup above is a NEW REQUIRED implementation contract, not an existing implementation claim. The legacy release adapter is not conformant and must not be reused unchanged.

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
- Validate verified Auth UID, request_id, canonical_user_id and owner_user_id format before starting the transaction. Auth UID/document ID validation is a pre-transaction requirement, not a check first performed inside the callback.
- Master authority and MFA proof are verified once at the trusted server boundary before any transaction is invoked. Never call or re-run `assertMasterMfa()` inside a Firestore transaction callback that may be retried; the callback only rechecks persisted identity/lease invariants.
- Perform all reads before staging writes.
- Do not call Firebase Auth, email, analytics or external network side effects inside a Firestore transaction callback, which may be retried.
- New account/Crosswalk creation uses create-only preconditions. Updates use updateTime/expected-state conditions.
- ABORTED/conflict retries are bounded and each attempt opens a fresh transaction and re-reads all invariants.
- Store native Firestore Timestamps. JSON export/import uses explicit ISO-8601 mapper.
- Missing/conflicting/unreadable data is fail-closed. Never trust client owner IDs or browser cache.

### T0 — Create account and request

Trusted pre-transaction checks (performed once, not inside a retryable transaction callback):
1. Verify trusted Master authority/MFA once. Existing D-05 code calls `adminAuth.assertMasterMfa()` before the request claim/adapter operation; do not move it into a retryable transaction callback.
2. Normalize canonical_user_id with the D-05 `normalizeUserId()` rule and validate its normalized 4–24 lowercase ASCII alphanumeric form.
3. Derive owner_user_id using the approved exact v1 HMAC byte serialization and validate the strict 48-character output format.
4. Resolve internal_alias only from an explicitly approved runtime Alias Domain. If absent, invalid, or placeholder, stop with zero writes.
5. Generate or validate the stable request_id using the full UUIDv4 version/variant predicate.
6. For any operation that accepts a verified Auth UID, validate `assertFirebaseAuthUidDocumentId(verifiedAuthUid)` before path construction and before `runTransaction()`.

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


### 9.1 Mandatory pre-transaction Auth UID validation boundary

Required public entry-point order:

```ts
async function resolveByAuthenticatedUid({ verifiedAuthUid }) {
  assertFirebaseAuthUidDocumentId(verifiedAuthUid); // throws before transaction entry
  return transactionClient.runTransaction(tx =>
    resolveIdentityMappingInTransaction({ tx, verifiedAuthUid })
  );
}
```

`assertFirebaseAuthUidDocumentId` is a pure, synchronous validator. It MUST enforce the full rule in §2.2: string/type, non-empty, well-formed UTF-16 (no unpaired surrogate), UTF-16 length ≤128, UTF-8 encoded byte length ≤1,500, no `/`, not `.`/`..`, and not `^__[\\s\\S]*__# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
- The HMAC key is supplied to trusted server code as key bytes by a future approved runtime secret provider. This task does not issue, configure, store, rotate or back up the secret.
- Exact message serialization: `messageBytes = UTF8(ASCII("BrewMap.OwnerUserId.v1") || one byte 0x00 || ASCII(canonical_user_id))`. The separator is exactly one NUL byte (`0x00`), not the two printable characters `\\0`; no JSON serialization, trimming, Unicode normalization, second delimiter or trailing newline is added after `canonical_user_id`.
- Compute `digestBytes = HMAC-SHA-256(keyBytes, messageBytes)`. The digest is exactly 32 bytes. Encode using RFC 4648 Base64URL alphabet (`A-Z a-z 0-9 _ -`) without `=` padding; 32 bytes produce exactly 43 ASCII characters.
- `owner_user_id = "usr1_" + encodedDigest`. The result is exactly 48 ASCII characters and 48 UTF-8 bytes. The 43rd Base64URL character must be one of `AEIMQUYcgkosw048`, as required by the unused trailing pad bits of a canonical 32-byte Base64URL encoding.
- JSON Schema and runtime validation must require `^usr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
, length 48. Do not accept arbitrary 43-character base64url-looking strings.
- The same normalized canonical_user_id always maps to the same owner_user_id, including retries and later Auth linking.
- Never derive owner_user_id from auth_uid, actor_id, a client-supplied owner value or a fresh random ID on every retry.
- Keep the v1 key available to resolve existing IDs. Key rotation/algorithm change requires a new versioned allocator and explicit migration/reconciliation decision.
- Missing key/configuration blocks provisioning. No random fallback.
- Key provisioning, rotation and disaster recovery are operational prerequisites and are not implemented here.

00_11 approved this HMAC-SHA-256 deterministic allocator as the owner_user_id design contract on 2026-11-29. Approval is limited to the algorithm and identifier format. It does not authorize provisioning, real account creation, secret issuance or storage, Production secret registration, or any Firestore write. Secret custody, backup/recovery, rotation and version migration remain separate operational approvals. Missing or unverified key configuration must fail closed; no random fallback is permitted.

### 2.2 request_id and auth_uid

**request_id — exact UUIDv4 contract**
- `request_id` is exactly 40 characters: literal lowercase prefix `prv_` plus a canonical lowercase UUID string (`8-4-4-4-12` hexadecimal groups).
- The UUID version nibble (first hex digit of group 3) MUST be `4`.
- The UUID variant nibble (first hex digit of group 4) MUST be one of `8`, `9`, `a`, or `b`.
- Full pattern: `^prv_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
- The HMAC key is supplied to trusted server code as key bytes by a future approved runtime secret provider. This task does not issue, configure, store, rotate or back up the secret.
- Exact message serialization: `messageBytes = UTF8(ASCII("BrewMap.OwnerUserId.v1") || one byte 0x00 || ASCII(canonical_user_id))`. The separator is exactly one NUL byte (`0x00`), not the two printable characters `\\0`; no JSON serialization, trimming, Unicode normalization, second delimiter or trailing newline is added after `canonical_user_id`.
- Compute `digestBytes = HMAC-SHA-256(keyBytes, messageBytes)`. The digest is exactly 32 bytes. Encode using RFC 4648 Base64URL alphabet (`A-Z a-z 0-9 _ -`) without `=` padding; 32 bytes produce exactly 43 ASCII characters.
- `owner_user_id = "usr1_" + encodedDigest`. The result is exactly 48 ASCII characters and 48 UTF-8 bytes. The 43rd Base64URL character must be one of `AEIMQUYcgkosw048`, as required by the unused trailing pad bits of a canonical 32-byte Base64URL encoding.
- JSON Schema and runtime validation must require `^usr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
, length 48. Do not accept arbitrary 43-character base64url-looking strings.
- The same normalized canonical_user_id always maps to the same owner_user_id, including retries and later Auth linking.
- Never derive owner_user_id from auth_uid, actor_id, a client-supplied owner value or a fresh random ID on every retry.
- Keep the v1 key available to resolve existing IDs. Key rotation/algorithm change requires a new versioned allocator and explicit migration/reconciliation decision.
- Missing key/configuration blocks provisioning. No random fallback.
- Key provisioning, rotation and disaster recovery are operational prerequisites and are not implemented here.

00_11 approved this HMAC-SHA-256 deterministic allocator as the owner_user_id design contract on 2026-11-29. Approval is limited to the algorithm and identifier format. It does not authorize provisioning, real account creation, secret issuance or storage, Production secret registration, or any Firestore write. Secret custody, backup/recovery, rotation and version migration remain separate operational approvals. Missing or unverified key configuration must fail closed; no random fallback is permitted.

.
- `crypto.randomUUID()` in the current D-05 source generates UUIDv4, but caller-supplied/replayed IDs MUST be validated by the same predicate before any Firestore transaction. Do not rely only on the generator.
- Same request_id can only replay the same owner_user_id and canonical_user_id. Different identity under the same request_id is a hard conflict. PARTIAL / RESPONSE_UNKNOWN retries resume the same request_id.

**auth_uid — Firebase Auth UID and Firestore document ID contract**
- Use the exact UID from a server-verified Firebase ID Token / trusted Firebase Auth record. Do not read it from a request body, query parameter, client-selected owner, or unverified claim.
- Firebase Authentication Admin API defines UID as a non-empty string of at most 128 characters. This Sidecar additionally requires the value to be a valid Firestore document ID path segment.
- Firestore document ID segment rules: valid Unicode/UTF-8 text; at most 1,500 UTF-8 bytes; no forward slash (`/`); not exactly `.` or `..`; and MUST NOT match `^__.*__# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
- The HMAC key is supplied to trusted server code as key bytes by a future approved runtime secret provider. This task does not issue, configure, store, rotate or back up the secret.
- Exact message serialization: `messageBytes = UTF8(ASCII("BrewMap.OwnerUserId.v1") || one byte 0x00 || ASCII(canonical_user_id))`. The separator is exactly one NUL byte (`0x00`), not the two printable characters `\\0`; no JSON serialization, trimming, Unicode normalization, second delimiter or trailing newline is added after `canonical_user_id`.
- Compute `digestBytes = HMAC-SHA-256(keyBytes, messageBytes)`. The digest is exactly 32 bytes. Encode using RFC 4648 Base64URL alphabet (`A-Z a-z 0-9 _ -`) without `=` padding; 32 bytes produce exactly 43 ASCII characters.
- `owner_user_id = "usr1_" + encodedDigest`. The result is exactly 48 ASCII characters and 48 UTF-8 bytes. The 43rd Base64URL character must be one of `AEIMQUYcgkosw048`, as required by the unused trailing pad bits of a canonical 32-byte Base64URL encoding.
- JSON Schema and runtime validation must require `^usr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]# Platform-Support Identity Sidecar Schema / Field Dictionary v1.0 DRAFT

- Document ID: BM-02-IDENTITY-SIDECAR-SCHEMA-20261129-001
- Version: 1.0.1 DRAFT (contract supplement)
- Owner: 02_7 DB 설계·물리 매핑
- Governing decision: BM-00-DEC-20261129-IDENTITY-SIDECAR-001 v1.0
- Date: 2026-11-30 KST
- Status: Field contract supplemented; static conformance review completed; 03_4 runtime integration and Demo Emulator execution pending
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
, length 48. Do not accept arbitrary 43-character base64url-looking strings.
- The same normalized canonical_user_id always maps to the same owner_user_id, including retries and later Auth linking.
- Never derive owner_user_id from auth_uid, actor_id, a client-supplied owner value or a fresh random ID on every retry.
- Keep the v1 key available to resolve existing IDs. Key rotation/algorithm change requires a new versioned allocator and explicit migration/reconciliation decision.
- Missing key/configuration blocks provisioning. No random fallback.
- Key provisioning, rotation and disaster recovery are operational prerequisites and are not implemented here.

00_11 approved this HMAC-SHA-256 deterministic allocator as the owner_user_id design contract on 2026-11-29. Approval is limited to the algorithm and identifier format. It does not authorize provisioning, real account creation, secret issuance or storage, Production secret registration, or any Firestore write. Secret custody, backup/recovery, rotation and version migration remain separate operational approvals. Missing or unverified key configuration must fail closed; no random fallback is permitted.

 (equivalent to Firestore's reserved `__.*__` form).
- Runtime must reject non-string, empty, malformed UTF-16/unpaired surrogate, >128 UTF-16 code units, >1,500 UTF-8 bytes, any `/`, exact `.`/`..`, and any value matching `/^__[\\s\\S]*__$/`. The 128-character Auth limit normally makes the 1,500-byte Firestore limit redundant for valid Unicode, but the byte check remains mandatory defense-in-depth.
- Do not impose an additional alphanumeric-only or trim/normalize rule on Auth UID. Valid non-reserved Unicode/punctuation is preserved exactly. In particular, do not lowercase, trim, normalize, hash or truncate the UID.
- Apply `assertFirebaseAuthUidDocumentId(verifiedAuthUid)` BEFORE constructing the Crosswalk document path and BEFORE invoking `runTransaction()`. Invalid input must not enter the transaction callback: `transactionEntryCount=0` and `writeCount=0` for each invalid case.
- Stored `IdentityCrosswalk.auth_uid`, stored `USER_ACCOUNT.auth_uid`, Crosswalk document ID and verified token UID must all be byte-for-byte identical.

## 3. USER_ACCOUNT field dictionary

Path: user_accounts/{owner_user_id}

All fields below are required to exist in the document. A nullable field must exist with an explicit null when not yet populated; omission is not equivalent to null.

| Field | Firestore type | Required | Nullable | Constraint / authority |
|---|---|---:|---:|---|
| owner_user_id | string | Yes | No | Immutable; equals document ID and allocator output |
| canonical_user_id | string | Yes | No | Immutable; normalized lowercase ASCII `[a-z0-9]{4,24}`; D-05 `normalizeUserId()` trims input, accepts 4–24 ASCII letters/digits, then lowercases; not an ownership proof |
| internal_alias | string | Yes | No | Server-only; deterministic alias for canonical_user_id + separately approved alias domain; never expose/log |
| account_lifecycle_status | string | Yes | No | Existing D-05/02_4 field; the Sidecar provisioning writer may emit only `PENDING_ACTIVATION`, `ACTIVATING`, `ACTIVE`; any unrecognized/inactive stored token is read as UNKNOWN/fail-closed and is not rewritten |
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
| request_id | string | Yes | No | Immutable; equals document ID; exactly 40 chars; lowercase `prv_` + UUIDv4 with version nibble `4` and variant `8/9/a/b` |
| owner_user_id | string | Yes | No | Immutable; equals parent USER_ACCOUNT ID |
| canonical_user_id | string | Yes | No | Immutable; equals parent account |
| status | string | Yes | No | One of seven states in §6 |
| auth_uid | string | Yes | Yes | Null until verified; thereafter matches USER_ACCOUNT and Crosswalk |
| attempt_count | integer | Yes | No | Starts 0; increments per successful claim |
| claim_generation | integer | Yes | No | Fencing generation copied from parent lease |
| last_error_code | string | Yes | Yes | Null or exactly `/^[A-Z0-9_]{1,64}$/`; 1–64 uppercase ASCII letters/digits/underscore only; must match JSON Schema `SafeErrorCode` and D-05 `SAFE_REASON`; never store raw provider text |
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
- A transition edge to `FAILED` in the existing status allow-list is necessary but NOT sufficient. FAILED may be written only after trusted reconciliation establishes a definitive failure and confirms that no external Auth/Crosswalk side effect remains unresolved. An Auth creation/enable result that is unknown, an Auth UID that exists but is not fully reconciled, or any Crosswalk that has been committed/partially observed remains `PARTIAL` / `RESPONSE_UNKNOWN`; do not mark FAILED.
- `markFailed({ ownerUserId, requestId, leaseOwnerId, expectedGeneration, safeErrorCode, definitiveNoExternalSideEffect })` MUST be a trusted server-only operation. `definitiveNoExternalSideEffect` is an ephemeral result from the trusted Auth reconciliation path, never client input or a persisted field. If false/unknown, reject before writing.
- In one caller-owned Firestore transaction, read USER_ACCOUNT, target Provisioning Request, and the Crosswalk state needed by the request before staging any write. Validate the request path ID and `request.request_id` are identical; request/parent owner and canonical IDs match; `USER_ACCOUNT.active_provisioning_request_id === requestId`; `USER_ACCOUNT.provisioning_lease_owner_id === leaseOwnerId`; `USER_ACCOUNT.provisioning_lease_generation === expectedGeneration`; and `request.claim_generation === expectedGeneration`.
- Also require the current request status to have a permitted FAILED edge, the error code to match `/^[A-Z0-9_]{1,64}$/`, and no Crosswalk exists for this request/UID. If any invariant is missing, conflicting, stale or unreadable, abort with zero writes.
- On success, the same transaction MUST atomically: (1) set request.status=`FAILED`, last_error_code=safeErrorCode and updated_at; (2) set USER_ACCOUNT.active_provisioning_request_id=null, provisioning_lease_owner_id=null, provisioning_lease_expires_at=null and updated_at. Preserve provisioning_lease_generation as the monotonic fencing counter. Both documents commit or neither commits.
- A stale worker, mismatched request ID, lease owner or generation MUST perform zero writes and MUST NOT clear a newer worker's lock. `release()` for nonterminal recovery follows the same request/lease-owner/generation tuple; never offer an unfenced release API.
- Never delete/reassign a Crosswalk or automatically delete an Auth user as a cleanup shortcut. If any external side effect cannot be proven resolved, retain a recoverable state and escalate/manual reconcile.

**Source-evidence distinction:** `tools/provisioning/src/provisioning-state.js` confirms the status-edge allow-list only. It does not implement the transaction, lease-owner/generation checks or atomic parent/request cleanup. The current `tools/provisioning/src/provisioning-service.js` catch path writes recoverable `PARTIAL` / `RESPONSE_UNKNOWN`, and its `finally` release call omits the generation tuple. Therefore the FAILED cleanup above is a NEW REQUIRED implementation contract, not an existing implementation claim. The legacy release adapter is not conformant and must not be reused unchanged.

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
- Validate verified Auth UID, request_id, canonical_user_id and owner_user_id format before starting the transaction. Auth UID/document ID validation is a pre-transaction requirement, not a check first performed inside the callback.
- Master authority and MFA proof are verified once at the trusted server boundary before any transaction is invoked. Never call or re-run `assertMasterMfa()` inside a Firestore transaction callback that may be retried; the callback only rechecks persisted identity/lease invariants.
- Perform all reads before staging writes.
- Do not call Firebase Auth, email, analytics or external network side effects inside a Firestore transaction callback, which may be retried.
- New account/Crosswalk creation uses create-only preconditions. Updates use updateTime/expected-state conditions.
- ABORTED/conflict retries are bounded and each attempt opens a fresh transaction and re-reads all invariants.
- Store native Firestore Timestamps. JSON export/import uses explicit ISO-8601 mapper.
- Missing/conflicting/unreadable data is fail-closed. Never trust client owner IDs or browser cache.

### T0 — Create account and request

Trusted pre-transaction checks (performed once, not inside a retryable transaction callback):
1. Verify trusted Master authority/MFA once. Existing D-05 code calls `adminAuth.assertMasterMfa()` before the request claim/adapter operation; do not move it into a retryable transaction callback.
2. Normalize canonical_user_id with the D-05 `normalizeUserId()` rule and validate its normalized 4–24 lowercase ASCII alphanumeric form.
3. Derive owner_user_id using the approved exact v1 HMAC byte serialization and validate the strict 48-character output format.
4. Resolve internal_alias only from an explicitly approved runtime Alias Domain. If absent, invalid, or placeholder, stop with zero writes.
5. Generate or validate the stable request_id using the full UUIDv4 version/variant predicate.
6. For any operation that accepts a verified Auth UID, validate `assertFirebaseAuthUidDocumentId(verifiedAuthUid)` before path construction and before `runTransaction()`.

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

. Use `TextEncoder`/an equivalent standards-compliant UTF-8 encoder and explicitly reject ill-formed UTF-16 before encoding (TextEncoder replacement behavior alone is not sufficient). Do not trim or normalize a verified UID.

The validation must occur before `transactionClient.runTransaction()` is called, not merely at the beginning of its callback. Keep an inner stored-field/path consistency check inside the transaction as a second integrity layer. The inner check cannot replace the public preflight check.

**Current PR #38 source review (2026-11-30):** `tools/database/src/user-account-actor-binding.mjs` (blob `43f8204f98effc70cbbddee3320efe848878598b`) has `requiredDocumentId()` checks for non-empty/trimmed, `/`, `.` and `..`, but not the reserved `__.*__` pattern, byte length, Unicode well-formedness or Firebase Auth 128-character maximum. `resolveByAuthenticatedUid()` performs only `requiredText()` before `runTransaction()` and the stronger document-ID check occurs inside the callback. `ensureAndBindLocalActor()` obtains `getAuthenticatedUid()` inside its transaction callback. These are concrete gaps against this contract. PR #38 is not modified by PR #37; 03_4 must move UID acquisition and full validation before transaction entry, then retain transaction-local consistency checks.

For every invalid input test in §11, instrument the public transaction client: expect `transactionEntryCount=0` and `writeCount=0`. A rejection after transaction entry is a test failure even if no write was staged.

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

), then lowercase. This is the direct source for `canonical_user_id` and the lowercase ASCII storage predicate.
- D-05 `tools/provisioning/AUTH_IMPLEMENTATION_BOUNDARY_ALL005.md` at blob `e327abd87051e299cb1f50782206620f2f637963` identifies `USER_ACCOUNT.account_lifecycle_status` as the authoritative field and cites `BM-02-D05-LOGICAL-CONTRACT-20261126-001 v0.3`. Its confirmed progression is `PENDING_ACTIVATION → ACTIVATING → ACTIVE`; inactive is a logical category but the physical inactive token remains unverified. The Sidecar writer may emit only the three confirmed progression tokens. It must not invent `SUSPENDED`, `DISABLED`, `DELETION_PENDING` or `DELETED`; unknown/inactive reads fail closed.
- The same D-05 boundary document states that Master MFA remains mandatory and is verified at the trusted provisioning boundary. In `tools/provisioning/src/provisioning-service.js` blob `6fc090b4b846ae24e97d298d23243fb6ed05c87f`, `adminAuth.assertMasterMfa()` is awaited before `requests.claim()`; it is not inside a transaction callback. Preserve that placement. This evidence confirms ordering in the provider-independent service core, not a deployed Firestore transaction implementation.
- D-05 `tools/provisioning/src/provisioning-state.js` at blob `8e84b9be7927f6656a8e2e42cc2f72383e94479b` contains the seven-status transition allow-list. It does not enforce request ID / lease owner / generation fencing or atomic lock cleanup.
- D-05 `tools/provisioning/src/provisioning-service.js` at blob `6fc090b4b846ae24e97d298d23243fb6ed05c87f` defines `SAFE_REASON = /^[A-Z0-9_]{1,64}$/`; the Sidecar `last_error_code` JSON Schema and field dictionary now use exactly this expression and length.
- D-05 `createProvisioningRequestId()` uses `crypto.randomUUID()` and prefixes `prv_`. This generates UUIDv4, but the current service accepts caller-supplied `input.requestId` without validating version/variant. The Sidecar schema and pre-transaction runtime contract therefore validate both generated and supplied values.
- HMAC owner ID approval is recorded in the 00_11 decision/governance record dated 2026-11-29. This approval covers algorithm and format only. It does not authorize secret issuance, Secret Manager configuration, real account provisioning or writes. The exact byte serialization and output encoding are specified in §2.1.

## 15. Non-negotiable protections

- BM-SDB Schema v1.1.0 unchanged.
- DB Design v2.4 unchanged.
- No paths outside the three approved paths.
- No Actor.status, Actor Writer, Actor ID issuance or BrewSession locator guesses.
- No new Audit collection/field/outbox/queue.
- No Production Firebase/Firestore/Rules/Indexes/IAM access or changes.
- No Provisioning Writer or real account provisioning until Alias Domain configuration and secret-operational approvals are separately completed.
- No migration, PR merge or deploy.
