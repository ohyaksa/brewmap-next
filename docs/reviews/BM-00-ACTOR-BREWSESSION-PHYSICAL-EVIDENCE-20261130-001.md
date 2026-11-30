# BM-00 Actor / BrewSession Physical Evidence Audit

- Report ID: BM-00-ACTOR-BREWSESSION-PHYSICAL-EVIDENCE-20261130-001
- Date: 2026-11-30 (Asia/Seoul)
- Reviewer: BrewMap 00 총괄
- Status: **STATIC SOURCE AUDIT COMPLETE / PRODUCTION ACTOR & SESSION PHYSICAL MAPPING UNVERIFIED**
- Scope: PR #3, #18, #20, #31, #32, #38 and their exact source snapshots
- Protected baseline: BM-SDB Schema v1.1.0 / DB Design v2.4 unchanged
- Safety: Documentation-only. No Firestore data, Rules, indexes, IAM, Production configuration, migration, merge or deployment changed.

## 1. Executive result

The repository contains a Local Actor ID store, a demo-only Actor Master create/bind adapter and HostSession transaction code. It does **not** contain source-backed proof of the complete Production physical chain:

Auth UID → IdentityCrosswalk → USER_ACCOUNT → Actor Master → BrewSession document.

Two distinct physical mapping gaps remain:

1. PR #31's Actor Master Reader/Writer uses injected locators and mappers, while PR #38 HostSession persistence independently hardcodes the document path actors/{actorId}. The source does not prove these are the same approved Production locator.
2. PR #38 requires an injected BrewSession logical-ID → physical-documentId resolver. Its Emulator tests use synthetic document IDs; no authoritative Production resolver or ID allocation rule was found.

The Actor status token is also unresolved. BM-SDB Schema v1.1.0 defines Actor.status as a required string but does not define an allowed-token enum. Test fixtures that use ACTIVE do not approve ACTIVE as a real persisted Production value.

**Disposition:** Host Create/Cancel routes and Production Host/Timer writes remain blocked. Do not infer the physical locator from a collection name or from an injected test fixture.

## 2. Exact source baselines

| Area | Exact source | Relevant evidence |
|---|---|---|
| BM-SDB / DB Safety core | PR #3 HEAD 16e379b513cc8f36786978b124b0f6c1104c15f8 | DB CRUD / validation / owner-context; no Actor Master writer found in PR #3 changed source files |
| Local Actor Store | PR #32 HEAD 9b231664d22b7a9fe63dc092f9d2223d6cdae09d | tools/local-actor/src/local-actor-store.mjs |
| Actor binding A | PR #31 HEAD ec61b61c5a331c92e681902bd8fc591114095fad | tools/database/src/user-account-actor-binding.mjs and DEC-A note |
| HostSession logical authority | PR #20 HEAD 6a2bb31608e053ae0c4b45686ae290aa02ee289e | tools/host-session-authority/src/host-session-authority.mjs |
| HostSession REST persistence / Sidecar resolver integration | PR #38 HEAD 6a8c70e129d4a3d7b6208edd47ebc95672ea95cf | tools/timer-authority/src/firestore-rest-host-session-persistence.mjs; tools/database/src/user-account-actor-binding.mjs |
| HostSession REST adapter base | PR #18 HEAD 83f735f0a13f9bd044effc1ceed383962ec86256 | original Timer / Host physical adapter proposal; no production Actor / Session mapping proven |

## 3. Local Actor is not a Cloud Actor record

### 3.1 PR #32 source

File: tools/local-actor/src/local-actor-store.mjs
Blob: 39a53455b45bbb3d8d4456e6ed0f8ca808bde398

Confirmed:
- Local Actor is a single-profile, local-only identity store.
- Its ID format is local_[A-Za-z0-9_-]+.
- Its stored record contains only local_actor_id, display_name and created_at.
- The Storage port is injected; the module itself does not access browser APIs directly.
- The implementation note says the actual application bootstrap does not yet wire the store to window.localStorage.

The approved key is brewmap_local_actors_v1. The backup adapter stores this in a client_local_state backup section, explicitly not a Firestore collection or BM-SDB entity.

### 3.2 Scope boundary

PR #32 does not:
- create a Firebase Auth user;
- create a Firestore Actor Master record;
- bind a Local Actor to USER_ACCOUNT;
- prove Auth UID → owner_user_id;
- prove HostSession ownership;
- write BrewSession.

The Local Actor ID is an identity handle that must be reused unchanged after a separately verified account-link operation. It is not itself ownership proof.

## 4. Actor binding A — demo implementation, physical locators remain injected

### 4.1 PR #31 source

File: tools/database/src/user-account-actor-binding.mjs
Source baseline: PR #31 HEAD ec61b61c5a331c92e681902bd8fc591114095fad; the PR #38 descendant uses the revised file blob b97984ede15a7be6ff9112c0abe510872e0e9159.

Confirmed:
- Actor Master document locator is injected as actorMasterDocument({actorId}).
- USER_ACCOUNT actor-binding reverse-query locator is injected as userAccountsByActorIdQuery({actorId}).
- USER_ACCOUNT, Actor and Crosswalk mappers are injected.
- verifyActorStatus is mandatory.
- The write mode defaults to disabled.
- The only enabled mode is emulator-only and requires a Demo Emulator target attestation.
- ensureAndBindLocalActor uses the exact Local Actor ID. It creates the Actor Master record and USER_ACCOUNT.actor_id link in one transaction after verifying the Sidecar identity and reverse binding uniqueness.
- The Writer uses the injected actorMasterDocumentName and mapActorBindingUpdate functions; it does not establish a Production path by itself.
- The Actor status value is supplied by getInitialActorStatus and approved by verifyActorStatus. Both are injected; tests use synthetic status fixtures.

The DEC-A note (PR #31) explicitly says:
- actual USER_ACCOUNT physical path/field mapper is unresolved;
- actual Actor physical path/field mapper is unresolved;
- status policy is unapproved;
- production Writer is blocked;
- test paths, mappers and status verifier are synthetic Demo Emulator fixtures.

### 4.2 Status token

BM-SDB Schema v1.1.0 makes Actor.status a required string but does not enumerate valid values. The PR #31 verifier is an injected policy boundary; it is not an authoritative persisted-token definition. Tests using status ACTIVE prove only the test callback behavior.

Do not:
- infer that ACTIVE is the approved Production Actor.status token;
- write a new Actor with ACTIVE in Production;
- weaken the verifier to accept unknown/missing status;
- treat account_lifecycle_status as interchangeable with Actor.status.

## 5. HostSession direct Actor path creates a source mismatch

### 5.1 PR #38 HostSession persistence

File: tools/timer-authority/src/firestore-rest-host-session-persistence.mjs
Blob: f116bb8273915593d013a33202ee0080154459a7

Inside resolveActor(tx, authUid), PR #38:
1. Calls the injected resolveOwnerActorInTransaction({tx, authUid}).
2. Requires authUid, ownerUserId, ownerActorId, lifecycleStatus ACTIVE and oneToOneVerified=true.
3. Separately reads actors/{ownerActorId} directly.
4. Checks actor_id equals the path suffix, actor_type is person / organization / system.
5. Calls an injected verifyActorStatus({actorId,status}).

### 5.2 Why this is not yet a proven physical locator

PR #31's composite resolver independently obtains Actor Master through the injected actorMasterDocument locator and verifies Actor status through its injected verifier.

PR #38 then makes a second, independently chosen actors/{actorId} read. No source-backed contract proves that:
- PR #31's injected actorMasterDocument locator resolves to actors/{actorId};
- the document ID is contractually equal to actor_id in the Production database;
- both reads refer to the same authoritative Actor record;
- the second raw path is the approved physical source rather than a demo convention.

The collection name actors exists in BM-SDB Schema v1.1.0. That alone does not approve the physical document-ID rule or a Production Writer. The collection's existence and the Actor Master document locator are distinct facts.

### 5.3 Safe disposition

Keep the discrepancy visible. Before HostSession routes or Production writes:
- either produce an approved source-backed Actor locator contract and prove both resolver and HostSession use the exact same locator;
- or revise the adapter boundary so the composite trusted Actor resolver is the sole Actor physical Reader, with its proof contract, exact transaction context and failure cases explicitly tested.

Do not silently substitute or configure a guessed path.

## 6. BrewSession logical ID → physical documentId remains unresolved

### 6.1 Existing schema evidence

BM-SDB Schema v1.1.0 defines the brew_sessions collection and BrewSession fields including:
- brew_session_id
- owner_actor_id
- brew_type
- device_id
- plan_snapshot
- execution_events
- session_status
- created_at

Schema presence proves that the logical BrewSession entity and required fields exist in the schema. It does not define a Firestore document-ID allocation rule or prove that the document ID equals brew_session_id.

### 6.2 PR #38 implementation boundary

PR #38 requires the injected function:
resolveBrewSessionDocumentIdInTransaction({tx, sessionId, ownerUserId, ownerActorId})

The returned locator must assert:
- mappingVerified === true
- locator.sessionId === requested logical sessionId
- locator.brewSessionId === requested logical sessionId
- locator.ownerActorId === verified Actor ID
- locator.documentId is a valid physical document ID

The persistence adapter then uses brew_sessions/{documentId} and verifies the stored brew_session_id and owner_actor_id fields against the logical sessionId and verified Actor ID.

This is a sound fail-closed adapter contract, but the injected locator itself is not implemented by PR #38.

### 6.3 Emulator limitation

The PR #38 HostSession tests inject synthetic mappings such as:
- logical sessionId = a test string;
- physical documentId = a separate fixed test string such as physical-host-linked-doc-001;
- mappingVerified = true returned by the test callback.

This proves that the adapter validates the shape and fields of the injected result. It does not prove the real BrewSession locator, document-ID rule, production mapper, validator or existing-record relationship.

### 6.4 Required source evidence

Before Host Create/Cancel route implementation:
1. Identify the existing authoritative BrewSession writer or approved locator source.
2. Prove how brew_session_id maps to the Firestore document ID.
3. Prove that lookup uses the same caller-owned transaction as Actor/Sidecar checks.
4. Prove the stored document's brew_session_id equals the requested logical ID.
5. Prove BrewSession.owner_actor_id equals the composite verified Actor ID.
6. Test missing, duplicate, ambiguous, cross-owner, path/ID mismatch and transaction-abort cases with the exact production-intended mapper/locator implementation in Demo Emulator.

## 7. Proof layers — do not merge them

| Proof | What it establishes | What it does not establish |
|---|---|---|
| Sidecar identity proof | Verified Auth UID ↔ owner_user_id and USER_ACCOUNT reverse pointer | Actor ID, Actor status, BrewSession locator |
| Actor ownership proof | USER_ACCOUNT.actor_id ↔ Actor.actor_id, exact Actor document, approved status | BrewSession physical document ID |
| Session mapping proof | logical sessionId ↔ physical documentId and owner_actor_id equality | Auth identity or Actor status on its own |
| Composite Host proof | All prior proofs are verified in the exact Host transaction and satisfy HostSessionAuthority | Production deploy approval, Rules/IAM, backup/restore |

Only the complete composite proof may satisfy HostSessionAuthority.verifiedActor(). Sidecar identityMappingVerified must not be passed as a substitute for oneToOneVerified.

## 8. Current independent static disposition

| Requirement | Result | Evidence limitation |
|---|---|---|
| Local Actor ID continuity | CONFIRMED locally | Browser bootstrap and device integration not proven |
| Local Actor → Cloud Actor same-ID policy | LOGICAL RULE CONFIRMED | Production Actor Writer / locator absent |
| Actor Master physical path | UNVERIFIED | Injected resolver locator; PR #38 also hardcodes a second direct path |
| Actor.status persisted token | BLOCKED | Required string only; no approved enum/value |
| USER_ACCOUNT.actor_id physical field | SIDECAR DRAFT / DEMO ONLY | Not in BM-SDB Schema v1.1.0; Production path/Writer unproven |
| Actor reverse uniqueness | DEMO TESTED | Synthetic locators/mappers only |
| BrewSession collection / required fields | SCHEMA CONFIRMED | No document-ID mapping rule |
| logical sessionId → physical documentId | UNVERIFIED | Injected locator; tests return synthetic IDs |
| BrewSession.owner_actor_id equality check | IMPLEMENTED AS ADAPTER GUARD | Test fixtures only; real record relationship absent |
| Host parent + OPEN Gate atomicity | DEMO TESTED | Physical identity/session mapping prerequisites remain unresolved |
| Host Create/Cancel HTTP routes | NOT IMPLEMENTED | PR #47 is contract proposal only |

## 9. 00 direct disposition

1. Keep PR #31 Actor binding writes emulator-only and default disabled.
2. Do not accept the direct actors/{actorId} path in PR #38 as approved Production mapping evidence.
3. Do not assume Actor.status === ACTIVE in Production.
4. Keep BrewSession resolver injected and fail-closed until an authoritative locator is found.
5. Keep Host Create/Cancel HTTP routes blocked.
6. Continue safe tests and code review only; no Production data or configuration changes.
7. Do not modify BM-SDB Schema v1.1.0, DB Design v2.4 or create new physical collections/fields as a workaround.

## 10. Next direct 00 tasks

- Reconcile PR #31 Actor locator and PR #38 HostSession direct Actor read at the adapter boundary without inventing a physical path.
- Search all current approved source branches for an existing BrewSession writer/locator and record exact symbols/commit SHA.
- If no authoritative source exists, retain the blocker and prepare the smallest implementation proposal for a 00 decision.
- Keep all tests in Demo Emulator and keep PRs Draft/Open/Unmerged.
