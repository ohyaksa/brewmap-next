# BM-00 User Account / IdentityCrosswalk Physical Reconciliation

- Document ID: BM-00-DESIGN-20261129-USER-ACCOUNT-PHYSICAL-001
- Owner: 00_10 BrewMap Project Governance
- Date: 2026-11-29 (Asia/Seoul)
- Status: DRAFT — source review completed; physical placement requires 00 decision
- Scope: USER_ACCOUNT, IdentityCrosswalk, Account Lifecycle, Actor reference, Provisioning Request and Audit Event physical placement
- Explicitly not changed: BM-SDB Schema v1.1.0, DB Design v2.4, Firestore data, Rules, Indexes, migration, merge, deployment

## 1. Executive result

No source-backed production Firestore location for USER_ACCOUNT or IdentityCrosswalk has been established.

The currently approved A-option code (PR #31) proves a logical owner/Actor resolver and HostSession integration against synthetic, injected demo Emulator paths. It does **not** prove that a production `user_accounts` or `identity_crosswalks` collection exists.

The design evidence contains three different classifications which must not be silently treated as one schema:

1. D-05 logical contract v0.2 describes an existing nine-area account/access taxonomy, with User Account, IdentityCrosswalk, Provisioning Request, Account Lifecycle and Audit Event as distinct logical concepts. It explicitly states that this is not a physical Collection count.
2. DB Design v2.4 lists nine coffee-domain areas: Bean Master, Purchase Records, Coffee Notes, Recipe, Tasting Records, Reference Profiles, Sources, Blend Profiles and Blend Components. It does not identify User Account or IdentityCrosswalk.
3. BM-SDB Schema v1.1.0 defines 25 required and 5 optional collection properties. Its collection allow-list does not contain USER_ACCOUNT, IdentityCrosswalk or Provisioning Request.

Therefore the “nine areas” in D-05 and the “nine areas” in DB v2.4 are **not the same evidenced taxonomy**. A crosswalk between those classifications is missing.

### Recommendation

Use a distinct account/access persistence boundary. The minimum clean candidate is:

- one new `user_accounts` collection for USER_ACCOUNT;
- an embedded `identity_crosswalk` object inside each USER_ACCOUNT document, preserving the separate logical mapping contract without requiring a second top-level collection;
- a separate Provisioning Request child collection under the account record, because requests are multiple, stateful workflow records and must not be mixed into append-only Audit Events;
- the existing Actor Master remains separate in `actors`;
- the existing `audit_events` collection is reused only after an explicit D-05-to-BM-SDB field mapper is approved.

This is a **proposal**, not an approved physical schema. It would require a documented exception/revision to the current “no new Collection” physical instruction and a new BM-SDB schema revision, or an explicit decision to keep account/access storage as a platform sidecar outside the BM-SDB coffee-domain document. No production implementation should begin before that boundary is resolved.

## 2. Source-backed facts

### 2.1 D-05 logical contract v0.2

Source: [BM-02-D05-LOGICAL-CONTRACT-20261126-001 v0.2](https://app.notion.com/p/424e5a4ced89814393a1c04d7ea0616d)

Confirmed logical rules:

- User Account / User Identity belongs to USER_ACCOUNT and manages canonical_user_id and internal_alias.
- IdentityCrosswalk is the authoritative bidirectional 1:1 mapping between Firebase Auth UID and owner_user_id.
- IdentityCrosswalk is immutable after creation; no reassignment, reuse, multi-UID link, account merge or ownership transfer without separate approval.
- Account Lifecycle belongs to USER_ACCOUNT and is distinct from Provisioning Request processing status.
- Provisioning Request is an independent logical workflow record with request_id idempotency, multiple requests per account, partial-failure / RESPONSE_UNKNOWN recovery, and serialized claim/lease behavior.
- Audit Event is an append-only logical event. It must not be used as a mutable Provisioning Request or as an account-state record.
- USER_IDENTITY is an identity-information grouping and ACCOUNT_LIFECYCLE is an attached logical status grouping; neither must become a separate physical collection solely because it is a logical concept.
- IdentityCrosswalk is a logical mapping concept; D-05 does not require a separate Firestore Collection for it.

The source explicitly says the logical design does not approve Firestore Collection / Document / Field / Index / API / DTO or actual data changes.

### 2.2 D-05 physical verification ALL-007 v0.1

Source: [BM-02-D05-PHYSICAL-VERIFY-20261127-ALL007 v0.1](https://app.notion.com/p/424e5a4ced8981ffb64dce651b5d91dd)

Confirmed:

- USER_ACCOUNT.account_lifecycle_status physical Collection / Document / field path is not verified.
- The stored inactive Enum and full lifecycle transitions are not verified.
- IdentityCrosswalk physical path, reverse uniqueness and storage fields are not verified.
- Actual Firestore Rules, owner isolation enforcement and physical Reader/Writer are not evidenced.
- This report explicitly prohibits inventing a new Entity, Collection, top-level area, Audit outbox or queue to fill the evidence gap.

D-05's logical names and example statuses must not be used as evidence that matching physical fields or stored Enum values already exist.

### 2.3 BM-SDB Schema v1.1.0

Source: `BrewMap_Standard_DB_Schema_v1.1.0.json`

The actual root collection definition has:

**25 required collection properties**
actors, bean_masters, coffee_lots, vendors, vendor_products, purchase_records, roast_batches, brewing_devices, grinders, sources, source_evidence, brew_guides, recipes, recipe_versions, blend_profile_families, blend_profile_versions, brew_sessions, coffee_notes, coffee_note_session_links, tasting_evaluations, default_value_policies, recommendation_snapshots, prediction_snapshots, audit_events, backup_manifests.

**5 optional collection properties**
parameter_definitions, extraction_measurements, brew_environment_snapshots, recipe_import_batches, recipe_search_snapshots.

The root collections object uses `additionalProperties: false`. USER_ACCOUNT, IdentityCrosswalk and Provisioning Request are not in the 30 collection-property definitions.

Relevant existing records:

- Actor: required actor_id, actor_type, display_name, status and created_at; actor_type is person / organization / system. The optional external_identity_ref is one generic string/null field, not a complete account lifecycle or bidirectional ownership contract.
- Actor.status is a required string with no allowed-token enum in Schema v1.1.0.
- Audit Event exists with its own schema. Its physical fields are not automatically interchangeable with all D-05 logical Audit Event attributes.
- Schema metadata sets production_import_approved=false and program_code_changed=false.

Adding a new root collection to this standard requires a new, versioned schema decision. The permissive Actor item additionalProperties setting, where present, does not approve undocumented field semantics.

### 2.4 DB Design v2.4

Source: `BrewMap_통합_DB_설계_v2.4_수정2_20261031.md`

Its nine listed areas are coffee-domain groupings. The reviewed document does not define USER_ACCOUNT, IdentityCrosswalk, account_lifecycle_status, or the account-to-Actor binding as part of those areas.

The DB v2.4 document's nine-area count cannot be used as proof that D-05's account/access taxonomy has a physical placement there.

### 2.5 Current implementation evidence

- PR #31 implements injected identity/account/Actor locators and a transaction-bound owner Actor resolver.
- PR #31 demo Emulator tests prove the logical flow and actual 03_4 HostSessionAuthority integration using synthetic `user_accounts` and `identity_crosswalks` test paths.
- PR #31 exact tested HEAD `8e4adcc09554c0f55a9c0d6e6c9a8b6f41552f47`: 158 PASS / 0 FAIL across Timer Worker, HostSessionAuthority, A-binding, DB Safety and actual PR #32 Local Actor Store backup integration.
- PR #32 uses the approved local key `brewmap_local_actors_v1`; after account linking, the exact same Local Actor ID is used as Actor.actor_id. It does not establish cloud ownership by itself.
- The current repository's checked-in emulator Rules are deny-all safety rules. No production USER_ACCOUNT locator, identity crosswalk Writer, Actor Master Writer, Actor.status token, or production BrewSession document locator has been evidenced.

All PR #31 test collection names and physical mappings are synthetic demo fixtures or injected contracts. They are not approved production collection paths.

Implementation alignment note:
- PR #31's current demo resolver uses injected independent Crosswalk query ports (synthetic `identity_crosswalks` query paths) and a separate USER_ACCOUNT query port.
- The recommended Option A in this report would embed `identity_crosswalk.auth_uid` inside the USER_ACCOUNT document. If Option A is selected, PR #31's Crosswalk Reader / Resolver must be refactored to query and validate that embedded mapping within the same USER_ACCOUNT record.
- If the separate IdentityCrosswalk collection is chosen instead, PR #31's current adapter shape is closer to that alternative, but its query and document locators are still synthetic and are not approved physical paths.
- Consequently, PR #31's 158 PASS proves the logical identity contract and HostSession integration against demo fixtures only. It does not prove either physical storage option.

## 3. Physical placement alternatives

| Option | Physical representation | Benefits | Main risks / required changes | Assessment |
|---|---|---|---|---|
| A. Separate USER_ACCOUNT collection; Crosswalk embedded | USER_ACCOUNT document contains canonical_user_id, internal_alias, owner_user_id, account_lifecycle_status, immutable identity_crosswalk.auth_uid and actor_id. Provisioning Requests are separate child records. Actor Master remains in actors. | Preserves the logical boundary between account, identity mapping and Actor; only one new top-level account collection; account state and crosswalk can be checked in one transaction. | New user_accounts collection is not in BM-SDB v1.1.0 and conflicts with the current no-new-Collection instruction. Requires schema revision / explicit sidecar boundary, exact document locator, immutable UID uniqueness tests, Provisioning Request persistence and Rules. | **Recommended candidate**, conditional on policy/schema decision. |
| B. USER_ACCOUNT + separate IdentityCrosswalk collections | Account records and immutable UID↔owner mappings live in separate collections; Actor remains separate. | Closest physical separation to the logical entity diagram; Crosswalk writer and uniqueness lifecycle can be independently isolated. | At least two new root collections plus Provisioning Request persistence; more complex atomic binding, backup, recovery and Rules; broader schema revision. | Viable but larger than necessary. |
| C. Embed account data into existing Actor | Add account lifecycle, owner_user_id and Auth identity information to Actor records. | Avoids a new top-level collection. | Conflates distinct D-05 USER_ACCOUNT and Actor responsibilities; Actor includes organization/system types, while USER_ACCOUNT represents a login account; external_identity_ref alone cannot store both identity mapping and lifecycle; still requires new field semantics and schema review. | Not recommended. |
| D. Firebase Auth custom claims as the whole USER_ACCOUNT | Store owner_user_id / lifecycle / actor link only in ID-token claims. | Reduces Firestore account-state reads in some authorization paths. | Firebase documentation says custom claims are for access control, not profile/custom data; limit is 1000 bytes and updates reach tokens on sign-in/token refresh. Does not provide the required durable USER_ACCOUNT, Provisioning Request and Audit Event records. | Reject as the authoritative USER_ACCOUNT store. |
| E. Reuse audit_events or backup_manifests as account storage | Add account state or mapping to audit/backup records. | No new collection name. | Audit is append-only and backup_manifests describes backup operations; neither is an authoritative mutable account record or 1:1 identity mapping. | Reject. |

### Why Option A is the recommended candidate

It preserves the separation of logical responsibilities without adding a separate top-level Crosswalk collection:

- USER_ACCOUNT owns canonical identity and Account Lifecycle.
- identity_crosswalk.auth_uid represents the immutable UID ↔ owner_user_id relationship. It remains a distinct logical authority even though physically nested in the USER_ACCOUNT record.
- actor_id points to the existing Actor Master and must equal the Local Actor ID retained by PR #32 after explicit linking.
- Provisioning Request remains a separate, mutable workflow record. It must not be merged into append-only Audit Event.
- Audit Event remains append-only and uses the existing audit_events collection only through a field mapping that matches both the approved D-05 requirements and BM-SDB schema.

This option still needs one new physical collection (USER_ACCOUNT) and a physical location for Provisioning Request. The existing D-05 “no new Collection” constraint must therefore be explicitly reconciled before implementation.

## 4. Candidate logical-to-physical mapping (Option A)

This section is a candidate only; it does not define an approved document path or final field spelling.

### USER_ACCOUNT document

- owner_user_id: stable BrewMap data-owner identity.
- canonical_user_id: administrator-controlled canonical user identifier.
- internal_alias: private Firebase Authentication login alias.
- account_lifecycle_status: logical account lifecycle state; stored value policy remains to be confirmed against the approved lifecycle contract.
- identity_crosswalk.auth_uid: immutable Firebase Auth UID mapping; null/unbound before explicit account linking.
- actor_id: nullable before cloud linking; after linking it equals the exact pre-existing Local Actor ID and the corresponding Actor Master actor_id.

The document locator should be a deterministic, path-safe identifier derived by a trusted server-side owner/account allocator. The exact path key cannot be fixed until the existing owner ID allocator output and path constraints are evidenced. Do not accept a document ID or owner_user_id chosen by the client.

### Provisioning Request

A user can have multiple provisioning requests. Each request needs durable request_id idempotency, processing status, claim/lease, partial-failure and RESPONSE_UNKNOWN recovery. It must not be stored as an unbounded mutable array in USER_ACCOUNT and must not be represented as Audit Events.

Candidate: a separate provisioning_requests collection or a child collection beneath a USER_ACCOUNT document. The physical choice and its inclusion in the versioned schema remain unapproved.

### Audit Event

Reuse the existing audit_events collection only after mapping D-05's event_id/event_type/actor_ref/target_account_ref/request_id/occurred_at/result/reason_code/correlation_ref to the actual Schema v1.1.0 audit event properties. Do not assume field names are equivalent. No password, credential, token or secret may be stored.

### Actor Master

Continue using the existing Actor Master as a separate logical record. After explicit linking, the same Local Actor ID from brewmap_local_actors_v1 becomes actor_id. No replacement ID is minted. Actor.status stays blocked until actual Writer / persisted-value evidence and a status policy are approved.

## 5. Atomicity, uniqueness and owner isolation

The final physical implementation must satisfy all of these in one trusted server transaction or an explicitly documented, recoverable saga:

1. Start from a verified Firebase Auth UID supplied by the server authentication context. Never trust a client request body for UID, owner_user_id or actor_id.
2. Resolve exactly one USER_ACCOUNT / IdentityCrosswalk for the UID and exactly one reverse mapping for the owner_user_id.
3. Prevent the same Auth UID from being bound to two owner records.
4. Prevent the same owner_user_id from being bound to multiple Auth UIDs.
5. Ensure the USER_ACCOUNT belongs to the resolved owner_user_id.
6. Enforce immutable Crosswalk and USER_ACCOUNT.actor_id after first successful link; only same-pair replay is idempotent.
7. Create or verify the Actor Master with the exact Local Actor ID and an approved Actor.status; no guessed status.
8. Set oneToOneVerified=true only after all identity, account, reverse-uniqueness and Actor checks pass.
9. Read account lifecycle inside the HostSession transaction and reject any state not explicitly approved for protected data.
10. Ensure BrewSession.owner_actor_id is the verified Actor ID, and parent BrewSession + OPEN Gate remain one transaction.
11. Any missing, duplicate, conflicting, malformed, unapproved or unavailable state fails closed with zero protected-data writes.

Firestore documents serializable transaction isolation and transaction retry/contestion behavior. The implementation must therefore place uniqueness reads and the corresponding writes inside the same transaction, then test simultaneous conflicting binds against the exact server REST / Firestore Emulator path. A prior independent pre-read is not sufficient.
Reference: https://firebase.google.com/docs/firestore/transaction-data-contention

## 6. Backup, migration, rollback and access rules

Before any non-Emulator implementation:

- Add USER_ACCOUNT, Provisioning Request and Audit mapping to the canonical backup manifest and verify checksum / record counts.
- Back up Actors and account references together; verify restore does not create orphan Actor or owner links.
- Keep Local Actor client storage in the existing JSON package's client_local_state section; it is not a Firestore collection.
- Inventory actual Firestore records and paths before any migration. Do not infer emptiness from schema seed counts.
- Produce a dry-run with counts for accounts, UID crosswalks, actor bindings, duplicate owners, duplicate UIDs and orphan Actor references.
- Provide a rollback plan that restores the exact pre-migration snapshot and verifies both directions of the identity relationship.
- Rules / server access must prevent clients from writing owner_user_id, auth_uid, account_lifecycle_status, actor_id, request claim state or audit records.
- Admin provisioning remains a trusted server/admin boundary. No client can directly create or reassign a Crosswalk.

## 7. Required follow-up evidence

| Item | Owner | Current status |
|---|---|---|
| Map D-05 nine-area account/access taxonomy to DB v2.4 nine coffee areas and BM-SDB collection taxonomy | 00_10 + 02 | OPEN — no crosswalk document found |
| Confirm whether account/access is a platform sidecar or part of the BM-SDB versioned schema | 00_10 | DECISION REQUIRED |
| Approve / reject one new USER_ACCOUNT collection and candidate Provisioning Request storage | 00_10 | DECISION REQUIRED |
| Actual owner ID allocator format and path-safe document locator | 02 | UNVERIFIED |
| Production USER_ACCOUNT / IdentityCrosswalk readers and writers | 02 | UNVERIFIED |
| Provisioning Request durable Writer, lease and recovery | 02 + 05 | UNVERIFIED |
| Actual Actor Master Writer and approved Actor.status token | 02 | BLOCKED |
| Audit Event physical field mapping and Writer | 02 | UNVERIFIED |
| Production Firestore Rules and owner isolation | 02 + 05 + 06 | UNVERIFIED |
| Backup/restore / migration / rollback validation | 05 + 06 | NOT STARTED |
| Galaxy browser localStorage / quota / restart / restore test | 05 + 06 | NOT STARTED |

## 8. Single 00_10 decision package

The evidence supports one recommended direction:

**Approve a dedicated account/access sidecar with one USER_ACCOUNT collection, an embedded immutable IdentityCrosswalk mapping, a separate Provisioning Request child collection, the existing Actor Master and existing Audit Event collection — while keeping the nine coffee-domain areas in DB v2.4 unchanged.**

This requires explicitly resolving the conflict with the previous “no new Collection” physical instruction and deciding whether the account/access sidecar is represented in a new BM-SDB schema revision or governed as a separate platform-support schema.

No production schema or data change has been applied. The next change requiring 00_10 judgment is the account/access physical boundary and the corresponding schema authority — not another code-level adapter adjustment.

## 9. External technical references

- Firebase recommends custom claims for access control, not user profile/custom data; custom claims are limited to 1000 bytes and are propagated when the ID token is refreshed or reissued: https://firebase.google.com/docs/auth/admin/custom-claims
- Firestore documents serializable transaction isolation and how concurrent transactions are retried or fail on contention: https://firebase.google.com/docs/firestore/transaction-data-contention
