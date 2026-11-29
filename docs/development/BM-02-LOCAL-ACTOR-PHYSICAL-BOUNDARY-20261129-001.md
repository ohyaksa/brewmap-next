# BM-02 Local Actor / HostSession Physical Boundary Report

- Report ID: BM-02-REPORT-20261129-LOCAL-ACTOR-BOUNDARY-002
- Owner: 02 DB / Physical Mapping
- Date: 2026-11-29
- Status: EVIDENCE COMPLETE / OPTION A APPROVED / CLOUD IMPLEMENTATION STILL BLOCKED BY ACTOR MASTER WRITER + ACTOR.STATUS EVIDENCE
- Base: `feat/02-timer-authority-physical-proposal-20261128`
- Working branch: `feat/02-local-actor-boundary-20261129`

## 1. Executive result

The current 02 Firestore HostSession persistence adapter cannot create a BrewSession for a Local Actor that has not been linked to a Firebase Auth identity and passed the current identity resolver.

This is not solved by adding a local Actor storage key alone. The 03_4 HostSessionAuthority logical writer also requires the adapter result to contain `lifecycleStatus: "ACTIVE"` and `oneToOneVerified: true`. The current 02 adapter obtains that result only after an authenticated UID and an injected owner/Actor resolver succeed.

The current code therefore implements an account-linked Actor path, not the newly directed Local Actor-first lifecycle.

No code, schema, database, Firebase, Rules, Indexes, production data, PR merge, or deployment was changed in this report branch.

## 2. Source-backed findings

### 2.1 Current 02 HostSession persistence adapter

File: `tools/timer-authority/src/firestore-rest-host-session-persistence.mjs`

Confirmed behavior:

1. Construction requires `getAuthenticatedUid`.
2. Construction requires `resolveOwnerActorInTransaction`.
3. `resolveActor()` obtains an authenticated UID and invokes the injected resolver in the active Firestore transaction.
4. The resolver must return the same Auth UID, non-empty `ownerUserId`, non-empty `ownerActorId`, `lifecycleStatus === "ACTIVE"`, and `oneToOneVerified === true`.
5. The adapter reads the existing physical path `actors/{actor_id}`.
6. It requires the document's `actor_id` to equal the path ID, `actor_type` to be one of `person | organization | system`, and `status === "ACTIVE"`.
7. BrewSession creation maps and validates `brew_session_id` and `owner_actor_id`, and uses the resolved Actor ID as the owner scope.

Consequences:

- A local profile without Firebase Auth UID cannot pass the current resolver path.
- A local Actor that exists only in local storage cannot pass the remote `actors/{actor_id}` document read.
- The adapter does not contain a Local Actor reader, Local Actor writer, local Actor ID issuer, or local-profile reuse implementation.
- The adapter does not create Actor Master records.

### 2.2 Current 03_4 logical HostSessionAuthority

File: `tools/host-session-authority/src/host-session-authority.mjs`

Confirmed behavior:

- `verifiedActor()` rejects unless `ownerScopeId`, `ownerActorId`, `lifecycleStatus === "ACTIVE"`, and `oneToOneVerified === true`.
- `createBrewSession()` obtains this verified identity inside the persistence transaction before creating the parent BrewSession and staging the initial OPEN HostSessionGate.
- The logical writer rejects caller-supplied owner identity aliases.

Consequences:

- Changing only the 02 adapter is insufficient if the Local Actor path cannot satisfy the 03_4 identity contract.
- The meaning of `oneToOneVerified` must be clarified for a Local Actor that has no linked Auth UID. It must not be falsely set to true merely to bypass the existing guard.

### 2.3 Actor schema and status evidence

- BM-SDB Schema v1.1.0 defines the existing `actors` collection and requires `actor_id`, `actor_type`, `display_name`, `status`, and `created_at`.
- `actor_type` has the existing values `person | organization | system`.
- `status` is a required string; the Schema does not define an allowed-token enum.
- The current 02 reader and synthetic tests use `ACTIVE`; negative tests use `INACTIVE`.
- No production Actor Master Writer or actual Local Actor stored record was evidenced in the inspected branch.
- Therefore `ACTIVE` is a current implementation/test expectation, not yet an approved Actor.status token.

### 2.4 Local storage and backup boundary

- The inspected legacy v1.655 localStorage keys do not provide a dedicated Actor store.
- The existing recipe, tasting-log, and temporary master-session keys must not be repurposed as Actor storage.
- The 02 Database Safety Core already provides generic JSON-safe backup, checksum, record-count, validation, and restore dry-run utilities. These are generic utilities and do not prove that Actor data is currently included in any canonical local bundle.
- No user localStorage contents were accessed or changed.

## 3. What 02 can safely complete now

| Work item | 02 action | Result |
|---|---|---|
| Actor schema conformance | Reuse the existing Actor schema definition; do not add fields | Confirmed |
| Actor ID validation | Enforce non-empty stable IDs and reject path-invalid IDs at adapter boundaries | Existing remote adapter has path validation |
| BrewSession owner reference | Require `owner_actor_id` to match the verified Actor ID | Existing adapter enforces this |
| Missing Actor behavior | Fail closed when the remote Actor document is absent | Existing adapter enforces this |
| Backup/restore integrity | Require Actor records and all references to be preserved together when a canonical Actor bundle is approved | Contract requirement; no Actor bundle currently evidenced |
| Local Actor persistence | Do not create a storage key or writer before canonical storage and status policy are approved | Blocked |
| Actor.status | Do not promote `ACTIVE` from code/test expectation to approved policy | Blocked |
| Local Actor → HostSession integration | Do not bypass `oneToOneVerified` or fabricate an Auth mapping | Blocked by 03_4 contract |

## 4. Historical alternatives (superseded by the subsequent 00_10 decision)

The following lifecycle choice is required before implementation.

### Option A — Local Actor is created first; cloud Session is gated until account linking

1. Create and persist a stable Local Actor in an approved local persistence container.
2. Reuse the same Actor ID for that local profile across app restarts and backup/restore.
3. Before Firebase-backed BrewSession creation, link the Local Actor to an authenticated account through an approved identity-mapping operation.
4. Create/verify the remote `actors/{actor_id}` record using an approved Actor.status policy.
5. Only then allow the current Firestore HostSession adapter to create a cloud BrewSession.

This preserves Local Actor-first identity, but cloud-authoritative BrewSession creation remains unavailable before account linking. Whether local-only BrewSessions are allowed is a separate decision.

### Option B — Local Actor and local BrewSession are supported without account linking

1. Local Actor and local BrewSession persistence must be defined as a separate local execution mode.
2. Timer/Host authority must explicitly define whether offline/local sessions are supported and how they are distinguished from server-confirmed cloud sessions.
3. The 03_4 logical writer and 03 Timer authority contracts must not treat local identity as a verified cloud owner.
4. Sync and conflict behavior must be defined before local records can be promoted to cloud records.

This is a broader cross-room design change and cannot be implemented by 02 alone.

### 02 recommendation

**Option A is the least disruptive path** if the immediate goal is to preserve the current Firebase-backed HostSession and Timer Authority architecture. It allows the Local Actor to be established first and keeps its ID stable, while preventing cloud BrewSession creation until the Actor record and account relationship are verifiably established. This avoids inventing a second offline Timer authority or weakening the current server ownership checks.

Option B should be selected only if offline/local BrewSession creation is an explicit product requirement. It requires coordinated changes across 02, 03_4, 03 Timer Core, 05, and 06_3; it is not a small persistence-only task.

### Required 00 decisions

- Select Option A, Option B, or explicitly defer Local BrewSession creation.
- Identify the canonical local persistence container (existing approved bundle or separately approved local key).
- Approve the Actor.status token policy based on actual evidence.
- Decide whether the Local Actor ID is retained unchanged when an Auth account is later linked.
- Ask 03_4 to define how Local Actor identity is represented without falsely asserting `oneToOneVerified`.
- Ask 05 to align local persistence, backup, and restore implementation after the canonical container is selected.

## 5. Non-negotiable implementation guards

Until the above decisions are recorded:

- Do not add a BM-SDB collection, field, enum, or schema definition.
- Do not change DB Design v2.4 or BM-SDB Schema v1.1.0.
- Do not add or use an unapproved `brewmap_local_actors_v1` key.
- Do not write an Actor record with an assumed `ACTIVE` status.
- Do not fabricate Auth UID, owner_user_id, or one-to-one mapping evidence.
- Do not weaken the current fail-closed Actor or BrewSession ownership checks.
- Do not modify existing BrewSession records or user data.
- Do not connect to Production Firebase or change Rules/Indexes.
- Do not merge or deploy.

## 6. 00_10 handoff summary

**Finding:** The Local Actor-first decision and the current HostSession physical/logical writer contract are not yet compatible without an explicit local/cloud lifecycle choice.

**02 completed:** Inspected the 02 physical adapter and 03_4 logical writer; confirmed the exact Auth/Actor/Session gates; confirmed Actor.status remains unapproved; documented safe implementation scope and decision options.

**02 did not implement:** Local Actor storage key, Actor Writer, status default, identity bypass, schema/DB changes, or production operations.

**Next owner actions:**
- 00_10: choose the Local Actor/cloud Session lifecycle.
- 03_4: align the logical identity contract with the selected lifecycle.
- 02: implement the approved physical adapter and integrity checks.
- 05: align canonical local persistence and backup/restore.
- 06_3: independently test local persistence, Actor reference integrity, and restore behavior.



## 7. Superseding 00_10 decision and current implementation direction

The decision gap described in this report was subsequently resolved by the approved record:

- Decision: `BM-00-DEC-20261129-LOCAL-ACTOR-LIFECYCLE-001`
- Source: PR #24 — https://github.com/ohyaksa/brewmap-next/pull/24
- Status: APPROVED POLICY / IMPLEMENTATION GATED BY ROOM CONTRACTS

The approved decision selects **Option A — Local Actor first; Cloud BrewSession only after explicit account linking and verified Cloud Actor ownership**. The two alternatives in §4 are retained as historical context and are no longer awaiting selection.

Binding consequences:
1. Canonical Local Actor storage key: `brewmap_local_actors_v1`.
2. A Local Actor ID is generated once and persisted locally.
3. After explicit account linking, the exact same Local Actor ID must be used as `actors/{actor_id}`; do not mint a replacement Cloud Actor ID.
4. Local Actor ID is not an Auth UID or owner_user_id and is not itself proof of account ownership.
5. Local-only BrewSession, offline Timer, and offline-to-cloud Session promotion remain out of scope.
6. `oneToOneVerified=true` remains cloud-only and may be returned only after the full authenticated UID → owner_user_id → actor_id → Actor Master chain is verified in both directions.
7. Actor.status remains unapproved. Do not write the remote Actor Master until a trusted writer and approved status policy are evidenced.

## 8. Current implementation and handoff

- PR #32 implements the isolated Local Actor storage module using the approved key; Node tests pass 7/7. The module does not yet wire browser `window.localStorage` because the app bootstrap is not present in the reviewed repository.
- PR #31 implements the USER_ACCOUNT-to-Actor binding adapter with injected physical locators. Demo Firestore Emulator tests pass, including idempotent retry and concurrent one-winner checks. It does not create Actor Master records or decide Actor.status.
- PR #30 keeps the HostSession adapter fail-closed until Actor.status interpretation is approved.
- PR #18 remains the physical HostSession integration branch. No production USER_ACCOUNT/Crosswalk locator, Actor Master Writer, approved Actor.status token, or BrewSession logical ID → physical documentId locator has yet been evidenced.

### Updated work for 02

Do not reopen the already-selected Local Actor lifecycle choice. Continue with evidence and implementation inside the approved direction:

1. Verify how the Local Actor ID from `brewmap_local_actors_v1` is passed as the requested `actor_id` during account linking without treating it as ownership evidence.
2. Define and implement a trusted account-link / Actor Master Writer that derives owner_user_id from the authenticated UID and uses the exact existing Local Actor ID. Do not mint a replacement ID.
3. Obtain source-backed evidence for the actual Actor.status stored token and keep writes disabled until the policy is approved.
4. Resolve existing USER_ACCOUNT and IdentityCrosswalk physical locators/field mappers. If no approved structure exists, present the minimum physical schema alternative without silently extending the standard schema.
5. Verify BrewSession `sessionId` → documentId locator and owner_actor_id validation.
6. Integrate 03_4 HostSessionAuthority and 02 persistence adapter in one transaction path and prove Local Actor no-link no-write, duplicate/collision fail-closed, same-ID continuity after linking, and verified cloud creation in the demo Emulator.
7. Specify backup/restore inclusion for the approved key and independently test exact ID continuity with 06_3.

No Production data write, migration, Rules/Indexes deploy, PR merge, or application deploy has been performed by this report update.
