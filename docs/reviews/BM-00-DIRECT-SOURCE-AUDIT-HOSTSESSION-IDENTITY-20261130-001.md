# BM-00 Direct Source Audit — Identity / Actor / BrewSession Physical Evidence

- Report ID: BM-00-DIRECT-SOURCE-AUDIT-HOSTSESSION-IDENTITY-20261130-001
- Date: 2026-11-30 (Asia/Seoul)
- Auditor: BrewMap 00 총괄
- Status: **STATIC SOURCE REVIEW COMPLETE / PRODUCTION PHYSICAL MAPPING NOT PROVEN**
- Scope: PR #37 / #38, prior physical adapter and Local Actor backup sources, HostSessionAuthority contract
- Safety: read-only inspection of repository sources; no schema, DB Design, Rules, indexes, IAM, Firebase data, or Production configuration changes.

## 1. Executive result

The repository proves several **logical and adapter-level contracts**, but it does not prove the complete Production identity-to-session physical chain.

| Boundary | Result | What is actually evidenced |
|---|---|---|
| Auth UID → IdentityCrosswalk → owner_user_id | PARTIAL | PR #37 defines the approved sidecar path/field contract; PR #38 resolver is injected and test fixtures use the path. Production Writer/Rules and deployed data are not evidenced. |
| owner_user_id → actor_id | BLOCKED | PR #31 exposes injected locators/mappers and a fail-closed verifier. The Local Actor ID is client-local storage. No approved Production binding Writer/Reader or persisted mapping locator is proven. |
| Actor Master lookup/status | PARTIAL | Schema has Actor records; PR #38 reads `actors/{actorId}` and requires an injected status verifier. The Production physical locator and actual stored status token/verifier policy are not approved by the current decision. |
| logical BrewSession ID → physical documentId | BLOCKED | PR #38 requires an injected locator and validates its response. Tests use synthetic mappings. No source-backed Production locator is found. |
| BrewSession.owner_actor_id | PARTIAL | PR #38 checks the stored field against the resolved Actor ID in the transaction. It does not prove the upstream mapping or physical locator. |
| HostSessionAuthority contract | CONFIRMED | PR #20 requires a composite trusted Actor DTO and uses one transaction for BrewSession parent + OPEN Gate; Cancel uses the shared Gate. |
| Host HTTP runtime | NOT IMPLEMENTED | PR #38 Worker Handler routes Timer only; no Host Create/Cancel route or complete default Worker entrypoint is present in the reviewed source. |

**Conclusion:** do not wire Host Create/Cancel routes or enable Production Host/Timer writes based on the current source evidence. Continue safe code-level work, Emulator tests and contract documentation only.

## 2. Governing decisions and protected boundaries

00 approved only these Platform-Support path patterns under DEC-20261129-IDENTITY-SIDECAR-001:

1. `user_accounts/{owner_user_id}`
2. `identity_crosswalks/{auth_uid}`
3. `user_accounts/{owner_user_id}/provisioning_requests/{request_id}`

This does not approve the Actor physical locator, Actor Writer/ID issuance, Actor.status token, BrewSession logical-to-physical locator, Rules, indexes, IAM or Production use.

BM-SDB Schema v1.1.0 and DB Design v2.4 remain unchanged. The nine coffee-domain areas are not to be conflated with the Platform-Support account sidecar.

## 3. Exact source evidence

### 3.1 Sidecar contract — PR #37

Source commit: `0aaded2a99361e1f4c7172e9451375a967b04d6f`

Files:
- `docs/contracts/PLATFORM-SUPPORT-IDENTITY-SIDECAR-SCHEMA-1.0-DRAFT.md`
- `docs/contracts/platform-support-identity-sidecar-schema-1.0-draft.json`

Evidence:
- The Markdown field dictionary identifies the three approved paths and separates `auth_uid`, `owner_user_id`, `canonical_user_id`, `internal_alias`, `actor_id`, and `request_id`.
- USER_ACCOUNT requires nullable `actor_id`; the dictionary says it remains null until separate Actor proof.
- The document explicitly leaves Actor Master physical locator, Actor status token and BrewSession physical mapping outside the approved sidecar path decision.
- The header remains DRAFT and records Draft 2020-12 meta-validation, Runtime conformance and Demo Emulator execution as pending.

Assessment: usable as a versioned proposed field contract for static comparison; not evidence of Production data or complete physical mapping.

### 3.2 Local Actor storage — PR #31 source

Source commit: `ec61b61c5a331c92e681902bd8fc591114095fad`

File: `tools/database/src/local-actor-backup-adapter.mjs`

Evidence:
- `LOCAL_ACTOR_BACKUP_STORAGE_KEY = "brewmap_local_actors_v1"`.
- The backup section is explicitly `client_local_state`, and source comments say it is not a Firestore collection or BM-SDB entity.
- The local snapshot contains `local_actor_id`, `display_name`, and `created_at`.

Assessment: proves a local Actor identity handle and its backup representation only. It does not prove a Cloud Actor document, an owner binding, or a Production Writer.

### 3.3 Actor binding adapter — PR #31 source

Source commit: `ec61b61c5a331c92e681902bd8fc591114095fad`

File: `tools/database/src/user-account-actor-binding.mjs`

Evidence:
- Actor, USER_ACCOUNT and Crosswalk locators and mappers are injected.
- `verifyActorStatus` is mandatory; no raw status token is defined by the adapter.
- Write mode defaults to `disabled`; the only enabled mode is `emulator-only` with an Emulator target attestation.
- The adapter uses the exact pre-existing Local Actor ID; it does not mint a replacement.
- `resolveOwnerActorInTransaction({ tx, authUid })` uses the caller-owned transaction and checks forward/reverse identity mapping, account lifecycle, Actor binding uniqueness and the injected Actor status verifier.
- `bindActorToUserAccount` is disabled unless explicitly configured for the Demo Emulator.

Assessment: the resolver/guard pattern is implemented, but the actual physical locators, production mapper, Writer and status policy are not proven.

### 3.4 HostSession physical persistence — PR #38 source

Exact PR #38 source commit: `6a8c70e129d4a3d7b6208edd47ebc95672ea95cf`

File: `tools/timer-authority/src/firestore-rest-host-session-persistence.mjs`

Evidence:
- Auth UID is obtained and validated once before opening the retryable transaction.
- The adapter injects `resolveOwnerActorInTransaction`, `verifyActorStatus`, `resolveBrewSessionDocumentIdInTransaction`, `mapBrewSessionDraft`, and `validateBrewSessionRecord`.
- It reads `actors/{actorId}` and requires an injected verifier to approve the stored status. It does not itself define the approved persisted status token.
- The Session locator must return `mappingVerified: true`, matching logical `sessionId`, `brewSessionId`, and `ownerActorId`.
- The adapter reads `brew_sessions/{documentId}` and verifies `brew_session_id` and `owner_actor_id` against the logical Session ID and verified Actor ID.
- Host Create stages BrewSession and OPEN Gate in the same transaction. Host Cancel reads/writes the shared Gate in its caller-owned transaction.

Assessment:
- The transactional enforcement points exist.
- The injected Actor resolver and Session locator are not the same as a source-backed physical implementation.
- The `mappingVerified` boolean is an adapter contract result; it is not independent evidence that the physical mapping is authoritative.
- The Actor path in this adapter must not be treated as approved Production locator merely because it appears in source.

### 3.5 HostSessionAuthority — PR #20 source

Exact source commit: `6a2bb31608e053ae0c4b45686ae290aa02ee289e`

File: `tools/host-session-authority/src/host-session-authority.mjs`

Evidence:
- `verifiedActor()` requires `ownerScopeId`, `ownerActorId`, `lifecycleStatus === ACTIVE`, and `oneToOneVerified === true`.
- Create requires one persistence transaction to resolve the Actor, create the BrewSession parent and stage the initial OPEN Gate.
- Cancel verifies Session ownership and stages the shared Gate winner/result in the same transaction.
- The module is a domain authority, not an HTTP router.

Assessment: preserve this contract. The `oneToOneVerified` value passed into this DTO must represent the complete composite proof required by HostSessionAuthority, not merely Auth UID ↔ owner_user_id Sidecar proof.

### 3.6 Worker Handler — PR #18 source

Source commit: `83f735f0a13f9bd044effc1ceed383962ec86256`

File: `tools/timer-authority/src/cloudflare-worker-handler.mjs`

Evidence:
- The route parser accepts only `/v1/brew-sessions/{sessionId}/timer`.
- The handler verifies the Firebase ID token and passes the verified UID to Timer persistence.
- It constructs Timer persistence, not HostSession persistence or HostSessionAuthority.
- No Host Create or Host Cancel route is implemented in this handler.
- The reviewed source is a handler factory; a complete default Worker entrypoint/deployment composition was not found in the reviewed PR #18 file set.

Assessment: do not claim Host HTTP API runtime is implemented or deployable.

## 4. Proof layers that must remain separate

1. **Sidecar proof:** verified Auth UID ↔ owner_user_id exact forward/reverse mapping and USER_ACCOUNT backpointer.
2. **Actor proof:** USER_ACCOUNT.actor_id ↔ Actor Master actor_id, exact Actor document and approved status verifier.
3. **Session proof:** logical BrewSession ID ↔ authoritative physical documentId, and stored BrewSession.owner_actor_id equals the verified Actor ID.
4. **Composite Host proof:** only after all three layers pass may the adapter produce the trusted DTO consumed by the unchanged HostSessionAuthority contract.

Do not set `oneToOneVerified=true` based only on Sidecar proof when HostSessionAuthority will consume it as a composite Actor authorization result.

## 5. Remaining blockers — exact and actionable

| Blocker | Evidence needed | Safe status until proven |
|---|---|---|
| Actor Master physical locator | Approved source-backed path and document-ID rule; not only injected locator or fixture | UNVERIFIED |
| Actor Writer / ID issuance | Existing authoritative Writer, or separately approved implementation using the exact Local Actor ID | BLOCKED |
| USER_ACCOUNT.actor_id production binding | Source-backed Writer/Reader and reverse uniqueness in the approved database boundary | UNVERIFIED |
| Actor.status stored value | Real source-backed stored value plus approved verifier policy; no assumption that it is `ACTIVE` | BLOCKED |
| BrewSession logical ID → physical documentId | Authoritative resolver implementation and proof it is used in the same transaction | UNVERIFIED |
| BrewSession.owner_actor_id FK | Source-backed mapper/validator and real Emulator record verification against the Actor | PARTIAL |
| Host Create/Cancel HTTP runtime | Approved route contract, runtime composition/default entrypoint, token verification and regression evidence | NOT IMPLEMENTED |
| Host Create idempotency | Decide whether identity is exact canonical payload or operationId must be durably bound; current adapter accepts operationId but does not persist/compare it | OPEN |

## 6. 00 direct disposition

- Keep PR #37 Sidecar contract DRAFT until meta-validation, Runtime conformance and Demo Emulator tests are complete. Do not change BM-SDB Schema v1.1.0 or DB Design v2.4.
- Keep PR #38 resolver/locator injection fail-closed. Do not replace injected locators with guessed production paths.
- Keep the HostSessionAuthority DTO guard unchanged.
- Do not treat Local Actor backup storage as Cloud Actor persistence.
- Do not implement Host Create/Cancel routes until the route/idempotency contract and physical proof layers are resolved.
- Continue implementation and testing in Demo Emulator only; no Production Auth/Firestore, Rules, indexes, IAM, migration, merge or deployment.

## 7. Next direct 00 work

1. Compare PR #37 JSON Schema field requirements with PR #45 Repository write payloads and add a deterministic conformance test/report.
2. Independently inspect PR #38 UID preflight, resolver transaction binding, Host Create/Cancel atomicity and shared Gate race tests.
3. Resolve the Host Create `operationId` semantics as a documented decision proposal; do not silently change persistence semantics.
4. Keep exact HEADs and implementation CI separate from independent static review results.
