# BM-00-DEC-A — USER_ACCOUNT.actor_id binding / A option implementation note

- Document ID: BM-00-DEC-20261129-ACTOR-BINDING-A-001
- Status: Draft implementation contract; not a schema amendment
- Decision: A option selected by 00_10 on 2026-11-29
- Scope: logical relation, injected physical adapter contract, demo Emulator proof
- Explicit exclusions: BM-SDB Schema v1.1.0 change, DB v2.4 change, Production, migration, PR merge, deploy

## 1. Decision and identity boundaries

The selected logical relation is:

`Firebase Auth UID → IdentityCrosswalk → owner_user_id → USER_ACCOUNT.actor_id → Actor.actor_id`

- IdentityCrosswalk remains limited to Auth UID ↔ owner_user_id.
- USER_ACCOUNT remains the authority for internal account identity and Account Lifecycle.
- `USER_ACCOUNT.actor_id` is the proposed one-to-one reference to the existing Actor Master.
- Local Actor ID, Auth UID, owner_user_id, and Cloud Actor ID remain distinct namespaces.
- The client/request body cannot choose owner_user_id or actor_id. The binding operation must receive a trusted owner context and a server-issued Actor ID.

## 2. Current approval boundary

The D-05 account/auth addendum confirms USER_ACCOUNT as the authority entity and confirms that its physical locator and physical field storage are unresolved. BM-SDB Schema v1.1.0 defines Actor Master and BrewSession.owner_actor_id, but does not define USER_ACCOUNT.actor_id. No physical path or field mapper has been approved.

Therefore this Draft does not modify BM-SDB Schema v1.1.0 or DB v2.4 and does not claim that `actor_id` is already persisted. The implementation uses injected locators/mappers; the default write mode is disabled. The write path can be enabled only against an attested `demo-*` Firestore Emulator, never a Production project.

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
6. A Local Actor ID is never accepted as a substitute for this Cloud Actor ID.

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

## 5. Actor ID issuance / Actor Master Writer

This adapter does not create Actor Master records or issue IDs. A separate trusted Actor ID issuer / Actor Master Writer must be identified or designed against the existing Actor Master contract. Caller-supplied IDs are not trusted. This remains a distinct dependency and must be proven before end-to-end cloud ownership can be marked PASS.

## 6. Verification and recovery plan

- Unit: exact-one owner lookup; missing actor_id; duplicate reverse mapping; missing Actor; status verifier false/throw; immutable conflict; same-pair idempotency; write disabled by default; mapper cannot write fields other than actor_id.
- Emulator: demo project only; seed USER_ACCOUNT without actor_id and an existing Actor Master; bind transactionally; resolve through the same transaction-aware adapter; verify duplicate actor binding is rejected without writes.
- Production: no reads/writes, migration, Rules, indexes, or deploy.
- Recovery: Emulator tests clear only their seeded test documents in finally. Production migration/rollback is out of scope until a schema change and migration plan are separately approved.

## 7. Status

The code and Emulator tests prove the adapter contract against synthetic demo paths only. They do not prove that the production USER_ACCOUNT path, actor_id field, Actor Writer, or Actor.status vocabulary exists. Physical production mapping remains BLOCKED pending separate schema/physical locator approval.
