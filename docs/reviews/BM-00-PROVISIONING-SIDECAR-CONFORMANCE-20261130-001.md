# BM-00 Provisioning Repository ↔ Sidecar Schema Conformance Review

- Report ID: BM-00-PROVISIONING-SIDECAR-CONFORMANCE-20261130-001
- Date: 2026-11-30 (Asia/Seoul)
- Reviewer: BrewMap 00 총괄
- Review type: Static field mapping + Unit / Demo Firestore Emulator validation
- Sidecar source: PR #37 exact HEAD 0aaded2a99361e1f4c7172e9451375a967b04d6f
- Sidecar JSON Schema blob: e223b5fa741fe5d2c8837d0f38f5176ed3365047
- Repository baseline: PR #45 exact HEAD 48acba637c45b1cee04955575b720584eac3b1f9
- Protected baseline: BM-SDB Schema v1.1.0 / DB Design v2.4 (unchanged)
- Status: T0/T2 write-shape conformance tested; runtime read validation hardened for alias/status fields; full existing-record JSON Schema validation remains partial

## 1. Executive result

The T0 and T2 write payloads use the approved three Sidecar paths and the field sets in PR #37's JSON Schema. The existing Repository code already writes all required properties with explicit nulls where required and uses native Firestore Timestamp values for timestamp fields.

The source comparison did identify gaps:
1. internal_alias was only checked as non-empty trimmed text even though the Sidecar contract requires minLength 3 and format email.
2. Existing Account lifecycle and Provisioning Request status strings were not consistently checked against their Sidecar enumerations before T0 replay / T1 claim. Unknown stored statuses could be treated as nonterminal by the terminal-only check.

This Draft change adds server-side input/stored-field checks and conformance tests. It does not change the Sidecar Schema or add any field/path/status.

## 2. Field-by-field mapping

### 2.1 USER_ACCOUNT — user_accounts/{owner_user_id}

| Sidecar field | JSON Schema requirement | Repository T0 / later write | Review |
|---|---|---|---|
| owner_user_id | Required string, canonical 48-char HMAC form | Set from validated ownerUserId; document path uses same value | MATCH |
| canonical_user_id | Required ^[a-z0-9]{4,24}$ | Set from validated canonicalUserId | MATCH |
| internal_alias | Required string, minLength 3, format email | Set from trusted aliasResolver input | GAP FIXED: ASCII mailbox syntax validated before transaction and on T0 replay |
| account_lifecycle_status | Required enum PENDING_ACTIVATION / ACTIVATING / ACTIVE | T0 writes PENDING_ACTIVATION; transition writes ACTIVATING; T3 writes ACTIVE | MATCH + STORED ENUM CHECK ADDED |
| auth_uid | Required nullable Auth UID | T0 writes null; T2 writes verified UID | MATCH |
| actor_id | Required nullable string | T0 writes null; provisioning Repository does not assign Actor | MATCH |
| active_provisioning_request_id | Required nullable Request ID | T0 writes requestId; T3/FAILED clears null | MATCH |
| provisioning_lease_owner_id | Required nullable string | T0 writes null; Claim/Release update | MATCH |
| provisioning_lease_expires_at | Required nullable Firestore Timestamp | T0 writes null; Claim uses timestampFromMillis; Release/T3/FAILED clear | MATCH |
| provisioning_lease_generation | Required integer >= 0 | T0 writes 0; Claim increments; terminal cleanup preserves | MATCH |
| created_at | Required Timestamp | T0 uses serverTimestamp | MATCH |
| updated_at | Required Timestamp | T0 uses serverTimestamp; mutations update | MATCH |

All 12 required fields are present in the T0 create payload. The three timestamp properties are native Firestore Timestamps in stored documents; JSON Schema's ISO date-time strings are the JSON interchange representation only.

### 2.2 IDENTITY_CROSSWALK — identity_crosswalks/{auth_uid}

| Sidecar field | JSON Schema requirement | Repository T2 payload | Review |
|---|---|---|---|
| auth_uid | Required verified UID and matching document ID | Exact validated UID used for path and field | MATCH |
| owner_user_id | Required canonical owner ID | Exact ownerUserId | MATCH |
| provisioning_request_id | Required canonical Request ID | Exact requestId | MATCH |
| created_at | Required Firestore Timestamp | serverTimestamp() | MATCH |

The Repository uses create-only semantics for the Crosswalk and commits Crosswalk + USER_ACCOUNT.auth_uid + Request CROSSWALK_CREATED in one transaction.

### 2.3 PROVISIONING_REQUEST — user_accounts/{owner_user_id}/provisioning_requests/{request_id}

| Sidecar field | JSON Schema requirement | Repository T0 / lifecycle | Review |
|---|---|---|---|
| request_id | Required canonical UUIDv4-prefixed ID | T0 uses validated requestId | MATCH |
| owner_user_id | Required canonical owner ID | T0 uses ownerUserId | MATCH |
| canonical_user_id | Required normalized ID | T0 uses canonicalUserId | MATCH |
| status | Required 7-value enum | T0 REQUESTED; later AUTH_CREATED / CROSSWALK_CREATED / FAILED / COMPLETED | MATCH + STORED ENUM CHECK ADDED |
| auth_uid | Required nullable UID | T0 null; AUTH_CREATED then T2 UID | MATCH |
| attempt_count | Required integer >= 0 | T0 0; Claim increments | MATCH |
| claim_generation | Required integer >= 0 | T0 0/current Parent generation; Claim increments | MATCH |
| last_error_code | Required nullable ^[A-Z0-9_]{1,64}$ | T0 null; safe code on FAILED | MATCH |
| created_at | Required Timestamp | T0 serverTimestamp | MATCH |
| updated_at | Required Timestamp | T0 serverTimestamp; mutations update | MATCH |
| completed_at | Required nullable Timestamp | T0 null; T3 serverTimestamp | MATCH |

All 11 required fields are present in the T0 create payload. T0 stores explicit nulls for nullable fields rather than omitting them.

## 3. Runtime validation corrections

### 3.1 internal_alias

assertInternalAlias() is now applied before T0 transaction entry and when replaying an existing USER_ACCOUNT. It rejects:
- empty/short/non-trimmed values;
- missing or multiple @ separators;
- empty local/domain components;
- whitespace and unsupported local-part characters;
- malformed domain labels, consecutive dots, and invalid label boundaries.

This is limited to syntax validation for the system-generated ASCII alias. It does not approve an Alias Domain or enable account provisioning. The alias domain and actual Firebase Auth adapter remain separate blocked runtime prerequisites.

### 3.2 Sidecar status enums

The Repository now checks:
- USER_ACCOUNT.account_lifecycle_status against exactly PENDING_ACTIVATION / ACTIVATING / ACTIVE;
- Provisioning Request.status against exactly REQUESTED / AUTH_CREATED / CROSSWALK_CREATED / PARTIAL / RESPONSE_UNKNOWN / FAILED / COMPLETED.

These checks run on existing T0 replay and before Claim can treat a stored status as terminal/nonterminal. A nonterminal Request attached to an ACTIVE Account is rejected as an inconsistent state.

## 4. Tests added

The PR adds:
- malformed internal_alias cases rejected before transaction entry / with zero writes;
- malformed stored alias rejected on T0 replay;
- unknown Request status rejected on T0 replay;
- unknown Account lifecycle status rejected on T0 replay;
- unknown status/lifecycle rejected by Claim with zero writes;
- actual T0 USER_ACCOUNT and PROVISIONING_REQUEST Emulator records validated against the pinned Sidecar JSON Schema;
- actual T2 IDENTITY_CROSSWALK Emulator record validated against the same Schema.

The schema file in this branch is byte-for-byte copied from PR #37's exact HEAD, with the exact source blob hash stated above. It is not a modified schema. The test uses Ajv 8 + ajv-formats in devDependencies and converts native Firestore Timestamp instances to ISO strings only for JSON interchange validation.

## 5. Residual limits — not silently treated as PASS

1. Full JSON Schema validation of every existing stored record on every repository read is not yet implemented. This PR enforces the fields and statuses relevant to T0 / Claim and validates actual newly written T0/T2 records. Unexpected extra properties already present in historical documents are not comprehensively rejected by every repository method.
2. PARTIAL / RESPONSE_UNKNOWN are in the Sidecar enum, but the current Orchestrator catch path primarily releases the nonterminal lease; it does not yet persist an explicit PARTIAL / RESPONSE_UNKNOWN transition. This is a separate state-machine gap and is not changed here.
3. Native Firestore Timestamp validation uses the SDK type and Emulator data; JSON Schema validation is performed after explicit ISO serialization. Production data is not accessed.
4. This does not prove HMAC secret custody, Alias Domain approval, Firebase Auth marker storage/readback, Actor mapping, or Production Firestore Rules/IAM.
5. No Production Auth account, Production Firestore document, Rule, index, IAM binding, migration, merge, or deployment is created or changed.

## 6. Safety and PR disposition

- Only Repository source validation, Repository tests, the exact Sidecar JSON Schema source copy, provisioning devDependencies, and this audit report are changed.
- BM-SDB Schema v1.1.0 and DB Design v2.4 remain unchanged.
- No new Entity, field, status, collection, top-level area, or physical path is introduced.
- Only the three DEC-approved Sidecar paths are used.
- PR remains Draft / Open / Unmerged pending exact-HEAD CI and further review.
