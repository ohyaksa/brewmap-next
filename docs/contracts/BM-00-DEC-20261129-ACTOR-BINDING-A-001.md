# BM-00-DEC-A — USER_ACCOUNT.actor_id binding / A option implementation note

- Document ID: BM-00-DEC-20261129-ACTOR-BINDING-A-001
- Status: Draft implementation contract; not a schema amendment
- Decision: A option selected by 00_10 on 2026-11-29
- Scope: logical relation, injected physical adapter contract, demo Emulator proof
- Execution authority: on 2026-11-29, 00_10 received the user's broad approval to continue the required design, implementation, verification and release-preparation work until a genuine final user decision is needed.
- Safety gate: physical Production locators, trusted Actor ID issuance/Writer, approved Actor.status policy, security/owner enforcement, backup/restore and rollback must be evidenced before Production data writes or migration. PR merge and deploy remain final release actions after these prerequisites and test gates are satisfied. No step-by-step approval is required for reversible design, code, documentation and demo Emulator work.

## 1. Decision and identity boundaries

The selected logical relation is:

`Firebase Auth UID → IdentityCrosswalk → owner_user_id → USER_ACCOUNT.actor_id → Actor.actor_id`

- IdentityCrosswalk remains limited to Auth UID ↔ owner_user_id.
- USER_ACCOUNT remains the authority for internal account identity and Account Lifecycle.
- `USER_ACCOUNT.actor_id` is the proposed one-to-one reference to the existing Actor Master; after linking, its value must equal the pre-existing `local_actor_id`.
- The existing Local Actor ID is retained unchanged and is used as the remote `actors/{actor_id}` key after verified account linking (DEC-D). It remains distinct from Firebase Auth UID and owner_user_id. No replacement Cloud Actor ID is minted.
- The client/request body cannot choose or prove owner_user_id. The binding operation must use the exact persisted Local Actor ID from the approved Local Actor Store, but that ID alone is not ownership evidence; the server must verify the authenticated UID → owner_user_id chain, both-direction uniqueness, and the remote Actor record before setting oneToOneVerified.

## 2. Current approval boundary

The D-05 account/auth addendum confirms USER_ACCOUNT as the authority entity and confirms that its physical locator and physical field storage are unresolved. BM-SDB Schema v1.1.0 defines Actor Master and BrewSession.owner_actor_id, but does not define USER_ACCOUNT.actor_id. No physical path or field mapper has been approved.

Therefore this Draft has not modified BM-SDB Schema v1.1.0 or DB v2.4 and does not claim that `actor_id` is already persisted. The user's broad approval permits further schema/physical design work when justified by evidence; it does not make an unverified physical path or field real. The implementation uses injected locators/mappers; the default write mode is disabled. The write path can be enabled only against an attested `demo-*` Firestore Emulator, never a Production project.

## 3. Proposed logical contract

| Field | Entity | Type | Cardinality | Rule |
|---|---|---|---|---|
| user_id | USER_ACCOUNT | existing identifier | 1 | stable internal account ID |
| owner_user_id | USER_ACCOUNT | existing owner identity | 1 | remains canonical owner ID |
| actor_id | USER_ACCOUNT | proposed nullable-then-bound string reference | 0..1 during provisioning; exactly 1 before Cloud BrewSession access | points to Actor.actor_id |
| actor_id | Actor | existing primary ID | 1 | existing Actor Master key |

Invariants:
1. Each USER_ACCOUNT has at most one actor_id.
2. A Cloud Actor ID is bound to at most one USER_ACCOUNT.
3. Binding is immutable after first successful assignment; same-pair retry is idempotent.
4. Conflicting, missing, duplicated, malformed, or unverified records fail closed.
5. BrewSession.owner_actor_id must equal the Actor ID resolved from the authenticated owner context.
6. Before account linking, a Local Actor ID cannot satisfy the cloud ownership gate. After verified linking, the exact same ID is used as Actor.actor_id; it is never replaced by a different ID.

## 4. Physical adapter contract (paths deliberately unresolved)

Required injected locators:
- `userAccountsByOwnerUserIdQuery({ ownerUserId })`
- `userAccountsByActorIdQuery({ actorId })`
- `actorMasterDocument({ actorId })`

Required injected mappers:
- `userAccountFromDocument(document) → { ownerUserId, actorId|null }`
- `actorMasterFromDocument(document) → { actorId, actorType, status }`
- `mapActorBindingUpdate({ accountDocumentName, actorId }) → Firestore REST Write`

The legacy binding adapter verifies exact-one USER_ACCOUNT match, exact-one reverse actor binding, Actor Master existence and a separately approved Actor.status verifier. The new ensureAndBindLocalActor path derives owner_user_id from a trusted server-side Auth UID provider and verifies both forward and reverse IdentityCrosswalk cardinality inside the same Firestore transaction. It verifies USER_ACCOUNT and reverse Actor binding uniqueness, creates the remote Actor Master with the exact existing Local Actor ID, and stages the Actor Master create-if-absent plus USER_ACCOUNT.actor_id update in the same transaction. The USER_ACCOUNT write mapper is restricted to the single actor_id field and exact account document.

The actual USER_ACCOUNT collection/document path, field names, and production mapper remain unresolved and must be approved by the physical schema owner before any non-Emulator integration.

## 5. Local Actor ID continuity / Actor Master Writer

The Local Actor Store is the approved issuer and durable holder of the Local Actor ID. The ID is created once on the client and must be retained unchanged through account linking; the linking flow must use that exact value as the remote `actors/{actor_id}` key. No separate replacement Cloud Actor ID is issued.

The client-provided Local Actor ID is only a requested identity handle, not proof of ownership. A trusted server-side Actor Master Writer / account-link transaction must:
- derive owner_user_id only from the authenticated UID through the existing IdentityCrosswalk;
- verify the USER_ACCOUNT belongs to that owner and is not already bound to a different actor;
- verify the Local Actor ID has no conflicting Actor Master or reverse account binding;
- create the remote Actor Master with exactly that same actor_id, using an approved Actor.status policy;
- bind USER_ACCOUNT.actor_id atomically or through a recoverable idempotent sequence; and
- report oneToOneVerified=true only after the complete chain is verified.

The demo-Emulator-only Actor Master Writer is now implemented by ensureAndBindLocalActor in this PR. It uses the exact Local Actor ID, derives owner_user_id from the authenticated UID → IdentityCrosswalk chain, and writes the Actor Master and USER_ACCOUNT link atomically. The actual Auth token verifier/provider, production USER_ACCOUNT and IdentityCrosswalk locators/mappers, and an approved Actor.status policy are not yet present or proven. All initial-status and status-verifier implementations used in tests are synthetic fixtures. Therefore this implementation cannot be enabled for Production; no Production Actor record may be written yet.

## 6. Verification and recovery plan

- Unit: existing binding adapter checks plus same-ID Actor create/write-set checks, exact Auth UID → IdentityCrosswalk forward/reverse lookup requirements, fail-closed missing trusted dependency, idempotent retry, and immutable conflict.
- Emulator: demo project only; create Actor Master and USER_ACCOUNT.actor_id from same Local Actor ID inside one Firestore transaction; retry same pair without extra writes; reject unapproved status without either write; reject two accounts competing for one Local Actor ID; reject duplicate reverse IdentityCrosswalk mapping.
- Production: no reads/writes, migration, Rules, indexes, or deploy. The injected Auth UID provider, locator paths, mappers, and status policy are not Production implementations.
- Recovery: Emulator tests clear only their seeded test documents in finally. Production migration/rollback is out of scope until a schema change and migration plan are separately approved.

## 7. Status

The code and Emulator tests prove the adapter contract against synthetic demo paths only. They do not prove that the production USER_ACCOUNT path, actor_id field, Actor Writer, or Actor.status vocabulary exists. Physical production mapping remains BLOCKED pending separate schema/physical locator approval.


## 8. Verification addendum — 2026-11-29 19:19 KST (historical earlier adapter-only run)

Earlier tested branch HEAD: `1f62a11c65d8c8dc2d01ed9eccfee3a3625c5148`.

GitHub Actions on this exact SHA:

| Workflow | Run | Result |
|---|---:|---:|
| Timer Authority Worker | #86 / 46251754706 | Unit 44 PASS; Worker Emulator 3 PASS; HostSessionAuthority Emulator 3 PASS; A-binding Emulator 3 PASS |
| DB Safety | #239 / 46251754711 | Unit 82 PASS; Auth/Firestore Emulator 2 PASS |

Combined job totals: 137 PASS / 0 FAIL.

New cases on this SHA:
- Same account + same Actor retry returns the already-bound result and stages no additional write.
- Two USER_ACCOUNT records concurrently attempting to bind the same Actor in the demo Firestore Emulator produce exactly one winner; only one account retains the Actor ID.

Evidence limits:
- All new USER_ACCOUNT/Actor documents and physical locators are synthetic demo fixtures and injected test dependencies.
- The concurrent test is an Emulator test, not a production contention test.
- The tests do not establish a production USER_ACCOUNT collection/document path, persisted `actor_id` field, Actor Master Writer, approved Actor.status token, BrewSession documentId locator, or live Security Rules.
- The official BM-SDB Schema v1.1.0 and DB v2.4 files have not been modified by this PR.

Next prerequisites:
1. 02 must provide evidence for the existing USER_ACCOUNT and Crosswalk physical locators/mappers, or a precise design package for the minimum new physical structure.
2. Implement the trusted account-link / Actor Master Writer using the exact Local Actor ID from PR #32; that ID is not ownership evidence and must not be replaced. Derive owner_user_id only from trusted authenticated UID mapping.
3. Approve Actor.status creation/use policy based on actual persisted data or a new policy decision.
4. Prove BrewSession sessionId-to-documentId mapping and owner_actor_id FK validation in the HostSession transaction.
5. Integrate the resolver into HostSessionAuthority and run no-write/fail-closed and successful-create Emulator tests against that exact code path.
6. Complete backup/restore and rollback proof before any non-Emulator data change.


## 9. Verification addendum — full same-ID Local Actor create-and-bind path

- Latest tested PR HEAD: `ead653726e7feb2ce9a3c91c5b7fd767ef23be52`
- Timer Authority Worker Run: [46253632842](https://github.com/ohyaksa/brewmap-next/actions/runs/46253632842) — success
- DB Safety Run: [46253632846](https://github.com/ohyaksa/brewmap-next/actions/runs/46253632846) — success

| Test suite | Result |
|---|---:|
| Timer Authority Worker Unit | 46 PASS / 0 FAIL |
| Existing Worker Emulator | 3 PASS / 0 FAIL |
| Existing HostSessionAuthority Emulator | 3 PASS / 0 FAIL |
| A-binding / Local Actor Emulator | 7 PASS / 0 FAIL |
| DB Safety Unit | 82 PASS / 0 FAIL |
| DB Safety Auth/Firestore Emulator | 2 PASS / 0 FAIL |
| **Total** | **143 PASS / 0 FAIL** |

New Local Actor / A-binding Emulator cases:
1. Create Actor Master and USER_ACCOUNT.actor_id with the exact same pre-existing Local Actor ID in one transaction; replay is idempotent.
2. Unapproved Actor.status fails closed and leaves neither Actor Master nor USER_ACCOUNT.actor_id written.
3. Concurrent account claims for one Local Actor ID result in one winner only.
4. Duplicate reverse IdentityCrosswalk ownership is rejected without writes.

Evidence boundary:
- All 143 tests ran in CI against exact HEAD above.
- The demo test uses synthetic collection names and document paths, injected mappers, a test-only Auth UID provider, and synthetic ACTIVE status verifier. It does not prove Production physical mappings or authorize ACTIVE as a persisted token.
- No actual Firebase Auth ID token verification, Production IdentityCrosswalk query, Production USER_ACCOUNT document, Actor.status stored-token policy, BrewSession logical sessionId-to-documentId locator, or HostSession create integration through this new resolver is yet proven.
- PR remains Draft/Open/Unmerged. No BM-SDB Schema v1.1.0 or DB v2.4 amendment was made. No Production data, migration, Rules, indexes or deployment changed.

Next required integration gates:
1. 02 must evidence/approve actual USER_ACCOUNT and IdentityCrosswalk physical document locators and field mappers, or supply a minimum physical design package.
2. Integrate the real verified Firebase Auth server context into the getAuthenticatedUid port; never accept caller-supplied owner_user_id.
3. Approve Actor.status policy from actual Writer/persisted evidence; replace synthetic fixture policy only after approval.
4. Implement and verify the BrewSession logical Session ID → physical documentId locator and owner_actor_id FK validation.
5. Connect the owner resolver to 03_4 HostSessionAuthority create flow and verify same-transaction identity/OPEN Gate behavior in Emulator.
6. Add Local Actor state to the canonical BrewMap backup package and verify restore continuity before any migration or production use.


## 9. HostSessionAuthority integration verification — 2026-11-29 20:09 KST

Latest tested PR HEAD: `9e39076e035a08607971f4e84e8a930f8ca6d481`.

The current test branch injects `resolveOwnerActorInTransaction` from this adapter directly into the actual 03_4 `createHostSessionAuthority()` and 02 `createFirestoreRestHostSessionPersistence()` path. The HostSession persistence adapter calls the resolver with its exact active Firestore REST transaction and the authenticated UID provider.

Verified in demo Firestore Emulator:
- Existing Local Actor ID is read from a synthetic USER_ACCOUNT binding and used unchanged as `BrewSession.owner_actor_id`.
- BrewSession parent and initial OPEN HostSessionGate are committed in the same transaction.
- Logical `sessionId` may map to a distinct physical BrewSession documentId; the HostSession result and Gate point to the physical record while the stored `brew_session_id` preserves the logical ID.
- `PENDING_ACTIVATION` USER_ACCOUNT fails before parent or Gate writes.
- Existing Host Cancel / Timer START race and rollback tests continue to pass.

Exact-SHA CI:
- Timer Authority Worker Run #107 / 46256585597: Unit 48 PASS; Worker Emulator 3 PASS; HostSessionAuthority Emulator 5 PASS; A-binding Emulator 9 PASS.
- DB Safety Run #265 / 46256585509: Unit 82 PASS; Auth/Firestore Emulator 2 PASS.
- Combined: 149 PASS / 0 FAIL.

### Remaining source and physical gaps

This successful integration consumes synthetic demo documents through injected locators. It is not production physical mapping evidence. Re-opened authoritative source checks show:

- BM-SDB Schema v1.1.0 contains `actors` and `audit_events`, but no `USER_ACCOUNT`, `IdentityCrosswalk`, or `account_lifecycle_status` collection/property definition.
- BrewMap DB Design v2.4 (modified 2) describes the 9 coffee-domain logical areas and does not define `USER_ACCOUNT`, `IdentityCrosswalk`, `account_lifecycle_status`, `actor_id`, or `owner_actor_id` as its field definitions.
- D-05 logical contract v0.2/v0.3 defines account/identity/access management as logical concepts and requires lifecycle to belong to USER_ACCOUNT, but expressly says physical Collection/Document/Field mapping remains separately designed and approved. D-05 physical verification v0.1 found no actual locator, persisted field, Writer, or Rules evidence.
- The prior physical evidence note records that the 9 logical coffee-domain areas do not provide an evidenced placement for USER_ACCOUNT / IdentityCrosswalk / Audit. Do not silently equate the two different 9-area taxonomies.

Accordingly:
1. `user_accounts`, `identity_crosswalks`, `account_lifecycle_status`, and `USER_ACCOUNT.actor_id` used in this PR's demo tests are synthetic emulator fixtures / injected physical contracts only.
2. No production schema amendment or new production Collection has been made.
3. The next DB design deliverable is a reconciliation package: existing D-05 account/access logical concepts vs the 9 BrewMap coffee-domain areas vs the 25 required / 5 optional physical BM-SDB collection definitions; viable storage alternatives; exact schema impacts; access-control and backup/restore effects; migration/rollback plan.
4. Until the storage placement and Actor.status writer/token are approved, Production user identity writes remain disabled.


## 10. Canonical JSON backup integration — 2026-11-29

The existing tools/database/src/backup-package.js is reused. A new adapter adds one package segment named client_local_state containing the Local Actor Store snapshot.

Important: client_local_state is a backup envelope section name only, not a Firestore Collection, BM-SDB entity, additional DB domain area, or server-side record group.

Adapter behavior:
- Preserves all other record groups supplied to createLocalActorBackupPackage().
- Uses the existing BREWMAP_JSON_BACKUP_V1 envelope, SHA-256 checksum, manifest and record counts.
- Stores the approved brewmap_local_actors_v1 key name and the versioned Local Actor snapshot.
- Rejects an existing duplicate section, unsupported snapshot shape, invalid Local Actor ID, invalid timestamp, and corrupted checksum.
- prepareLocalActorRestore() performs package verification and the generic full-package restoreBackupDryRun(); no writes occur in prepare.
- Existing different Local Actor ID on the device causes LOCAL_ACTOR_RESTORE_CONFLICT; it is never replaced.
- applyLocalActorRestore() rechecks the package checksum and snapshot against the prepare plan before calling the Store's conflict-safe restoreSnapshot().
- Snapshot equivalence comparison is canonical / key-order independent, matching the generic backup package normalization.

Actual PR #32 source integration:
- DB Safety workflow checks out the pinned PR #32 Store source SHA 9b231664d22b7a9fe63dc092f9d2223d6cdae09d.
- tools/database/test/local-actor-backup-adapter.integration.mjs exercises the actual createLocalActorStore() implementation with the backup adapter.
- The cross-branch integration tests verify actual localStorage-port-backed Store creation, JSON backup, no-write prepare, restore with same Local Actor ID, same-ID no-op replay, conflicting-ID rejection, and preservation of legacy BrewMap keys.

Exact tested HEAD: 8e4adcc09554c0f55a9c0d6e6c9a8b6f41552f47.

CI on that HEAD:
- DB Safety Run 46257475420: 89 Unit PASS, 2 Local Actor Store integration PASS, 2 Auth/Firestore Emulator PASS; 0 FAIL.
- Timer Authority Worker Run 46257475418: 48 Unit PASS, 3 Worker Emulator PASS, 5 HostSessionAuthority Emulator PASS, 9 A-binding Emulator PASS; 0 FAIL.
- Combined assertion/test count: 158 PASS / 0 FAIL.

Evidence boundary:
- The browser Storage port is still supplied by an in-memory test Storage in CI; this does not prove Galaxy browser localStorage/quota/device restart behavior.
- The backup group is named client-local state and is not a Firestore restore target.
- No Production data, migration, Firestore Rules/index changes, schema changes, PR merge or deployment occurred.


## 11. Documentation-head exact-SHA revalidation — 2026-11-29 20:34 KST

PR #31 current HEAD: `f562037e217460b5e2e844d98f7628a6311b612a`. The documentation update was followed by a fresh full CI run on that exact SHA:

- Timer Authority Worker Run #117 / 46257672366: Unit 48 PASS; Worker Emulator 3 PASS; HostSessionAuthority Emulator 5 PASS; A-binding Emulator 9 PASS — 65 PASS / 0 FAIL.
- DB Safety Run #275 / 46257672372: Unit 89 PASS; actual PR #32 Local Actor Store backup integration 2 PASS; Auth/Firestore Emulator 2 PASS — 93 PASS / 0 FAIL.
- Combined exact-SHA result: **158 PASS / 0 FAIL**.
- Both workflow jobs completed with conclusion success.

Current design status:
- PR #31 remains Draft/Open/Unmerged.
- PR #32 remains Draft/Open/Unmerged.
- PR #35 is the separate Draft physical-design reconciliation package.
- No Schema version, Firestore data, Rules, Indexes, Production access, migration, merge or deployment changed.
