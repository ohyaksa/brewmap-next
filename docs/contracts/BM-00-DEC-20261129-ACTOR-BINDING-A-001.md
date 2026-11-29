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

The mapping adapter verifies exact-one USER_ACCOUNT match, exact-one reverse actor binding, Actor Master existence and a separately approved Actor.status verifier. It stages the binding update in the same Firestore transaction as the uniqueness reads. The write mapper is restricted to the single `actor_id` field and exact account document.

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

The Actor Master Writer is still not present in the reviewed source. Actor.status remains unapproved, so no remote Actor record may yet be written. This is a blocker to end-to-end cloud ownership, not a reason to mint another ID.

## 6. Verification and recovery plan

- Unit: exact-one owner lookup; missing actor_id; duplicate reverse mapping; missing Actor; status verifier false/throw; immutable conflict; same-pair idempotency; write disabled by default; mapper cannot write fields other than actor_id.
- Emulator: demo project only; seed USER_ACCOUNT without actor_id and an existing Actor Master; bind transactionally; resolve through the same transaction-aware adapter; verify duplicate actor binding is rejected without writes.
- Production: no reads/writes, migration, Rules, indexes, or deploy.
- Recovery: Emulator tests clear only their seeded test documents in finally. Production migration/rollback is out of scope until a schema change and migration plan are separately approved.

## 7. Status

The code and Emulator tests prove the adapter contract against synthetic demo paths only. They do not prove that the production USER_ACCOUNT path, actor_id field, Actor Writer, or Actor.status vocabulary exists. Physical production mapping remains BLOCKED pending separate schema/physical locator approval.


## 8. Verification addendum — 2026-11-29 19:19 KST

Latest tested branch HEAD: `1f62a11c65d8c8dc2d01ed9eccfee3a3625c5148`.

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
