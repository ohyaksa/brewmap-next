# BM-00 — Actor Master single-source resolver contract

- Report ID: BM-00-ACTOR-RESOLVER-SINGLE-SOURCE-20261130-001
- Date: 2026-11-30 (Asia/Seoul)
- Status: Draft implementation evidence; Production physical mapping remains unverified
- Depends on: PR #31 Actor binding adapter, PR #38 HostSession persistence, PR #57 Host Create idempotency
- Protected baseline: BM-SDB Schema v1.1.0 / DB Design v2.4 unchanged

## 1. Problem confirmed

PR #31's `resolveOwnerActorInTransaction({ tx, authUid })` resolves the Auth UID → IdentityCrosswalk → USER_ACCOUNT chain, checks reverse Actor binding uniqueness, reads the Actor Master through its injected `actorMasterDocument({ actorId })` locator, validates `actor_id` and `actor_type`, and invokes the injected Actor.status verifier in the caller-owned Firestore transaction.

PR #38 then performed a second read using a separately hard-coded `actors/{actorId}` path. The repository does not prove that this path equals the PR #31 injected locator. The second read therefore introduced an unapproved physical-path assumption and duplicated responsibility.

## 2. Implemented boundary

The composite Actor resolver is the single Actor Master physical reader.

Its successful result now explicitly requires:
- `identityMappingVerified === true`
- `actorOwnershipVerified === true`
- `actorStatusVerified === true`
- `oneToOneVerified === true`
- exact authenticated UID, owner_user_id, Actor ID and ACTIVE account lifecycle checks

The resolver emits these proof flags only after its injected Actor Master locator, mapper, actor identity/type checks, reverse binding uniqueness and separately injected status verifier all pass inside the same caller-owned transaction.

HostSession persistence consumes this composite proof and does not perform a second Actor document read or select a physical Actor path. Missing proof flags fail closed before BrewSession/Gate writes.

The Host persistence adapter no longer accepts a second Actor.status verifier. The verifier remains owned by the authoritative Actor resolver; duplicate verification against another path has been removed.

## 3. Verification scope

Unit tests require the explicit composite proof, reject missing Actor-status and Actor-ownership proof, and exercise Host Create/Cancel without an Actor document being seeded at `actors/{actorId}`.

The Firestore Emulator HostSession integration now uses a synthetic composite resolver and does not seed an Actor document at the formerly guessed Host path. This verifies that Host persistence no longer depends on that second path. It does not certify a Production Actor locator or actual Production Actor.status token.

The separate Actor-binding Emulator integration continues to exercise the injected Actor Master locator and status verifier. Its fixture paths and status value remain synthetic Demo Emulator evidence only.

## 4. BrewSession mapping remains independently blocked

No authoritative BrewSession Writer or resolver was found in the inspected source branches:
- PR #3 provides generic owner-scoped repositories and Firestore adapters whose physical locators/serializers are injected; it does not define a BrewSession-specific Writer.
- PR #18 provides Timer / Host REST transaction adapters; it leaves `resolveBrewSessionDocumentIdInTransaction` injected.
- PR #20 provides the logical HostSessionAuthority writer; physical storage remains an adapter responsibility.
- PR #31 provides identity/Actor binding only.
- PR #38 provides the injected BrewSession locator contract and validates its returned fields, but does not implement the authoritative locator.

The PR #3 mapping draft explicitly marks BrewSession identity and physical storage mapping UNMAPPED. The schema's `brew_sessions` collection and `brew_session_id` field do not by themselves define the Firestore document ID allocation rule.

Disposition:
- Keep `resolveBrewSessionDocumentIdInTransaction` mandatory and fail-closed.
- Do not assume documentId equals brew_session_id.
- Do not introduce a new collection, field, mapping registry, or ID allocation rule as a workaround.
- Do not implement Host Create/Cancel routes or Production persistence until the authoritative Writer/locator and owner verification are evidenced.

## 5. Safety

- No BM-SDB Schema v1.1.0 or DB Design v2.4 change.
- No Production Firebase reads/writes, Rules, indexes, IAM, secrets, migration, merge or deployment.
- No Actor.status token is approved by this implementation note.
- All emulator fixtures remain synthetic and Demo Emulator-only.
- PR remains Draft/Open/Unmerged pending review and independent CI verification.
