# BM-00 — BrewSession physical locator decision packet

- Report ID: BM-00-BREWSESSION-PHYSICAL-LOCATOR-DECISION-20261130-001
- Date: 2026-11-30 (Asia/Seoul)
- Owner: 00 Project Governance
- Status: IMPLEMENTED / EXACT-HEAD CI PASS (DEMO EMULATOR)
- Protected baseline: DB Design v2.4 / BM-SDB Schema v1.1.0 unchanged
- Related: PR #3, #4, #18, #19, #20, #31, #38, #55, #57, #58

## 1. Approved decision

00 approved Option A on 2026-11-30: Firestore `documentId` equals the exact canonical `brew_session_id`. The implementation must validate a legal single Firestore document-ID segment, reject alternate locators, and preserve create-only uniqueness at the deterministic document path.

## 2. Decision record

Approve or reject the physical document locator for an already logical Host BrewSession ID.

The current Host persistence requires an injected `resolveBrewSessionDocumentIdInTransaction` and fails closed when no approved resolver is supplied. This is intentional. The source audit found no existing authoritative BrewSession-specific Writer or mapping registry that proves the logical `sessionId` to Firestore `documentId` relationship.

This packet proposes the smallest schema-preserving mapping for 00 review. It does not implement the locator and does not authorize Production writes.

## 3. Source evidence

### 2.1 Approved physical schema facts

The PR #3 mapping draft quotes the unchanged BM-SDB Schema v1.1.0:
- Existing collection: `brew_sessions`.
- Required BrewSession fields include `brew_session_id` and `owner_actor_id`.
- The schema does not itself specify that Firestore `documentId` equals `brew_session_id`.
- No separate approved BrewSession ID mapping collection or field is evidenced.

The PR #3 draft explicitly marks BrewSession identity and physical storage mapping UNMAPPED and states that a candidate mapping is not permission to persist it.

### 2.2 Existing code boundaries

- PR #3 generic Firestore owner repository accepts injected collection/document locators and serializers. Its generic `addDoc` implementation produces an SDK-generated document ID, but it is not a BrewSession-specific Host writer and does not establish a BrewSession mapping.
- PR #18 Host persistence fixes the approved collection segment `brew_sessions`, but requires the injected `resolveBrewSessionDocumentIdInTransaction`. It validates the returned logical session ID, BrewSession ID and owner Actor ID before reading/writing.
- PR #18 REST transaction client supports transaction-scoped point reads and `runQuery`; neither capability supplies the missing mapping policy.
- PR #19 domain repository explicitly marks BrewSession and BrewInputSnapshot as `HOST_COMMITTED_ONLY`; generic create/update is blocked and physical mapping is delegated to 02.
- PR #4 keeps BrewSession creation inside the Host Manual Start flow; Recipe Engine does not own BrewSession creation.
- PR #20 owns logical HostSessionAuthority orchestration, not Firestore document ID allocation.
- PR #38 leaves the BrewSession locator injected.
- PR #57 implements Host Create idempotency over logical `sessionId` + exact canonical mapped BrewSession record; it deliberately does not decide the Firestore document ID.
- PR #58 removes the duplicate Actor Master read and keeps the BrewSession locator as a separate required dependency.

### 2.3 Test evidence limitations

Existing Host unit/Emulator fixtures inject synthetic locators and synthetic document IDs. These prove Host transaction behavior after a locator returns a verified mapping. They do not prove a Production or approved DB mapping rule.

## 4. Candidate options

### Option A — Firestore documentId equals BrewSession.brew_session_id (RECOMMENDED FOR APPROVAL)

Mapping:
- Collection path: existing `brew_sessions`.
- Document path: `brew_sessions/{brew_session_id}`.
- The locator returns the exact logical ID as `documentId`, only after validating it is a legal single Firestore document-ID segment.
- The physical record must contain the same `brew_session_id` and the exact verified `owner_actor_id`.
- No normalization, hashing, alternate ID, mapping collection or additional schema field is allowed.
- Invalid IDs fail closed before any BrewSession/Gate write.

Advantages:
- Reuses the existing required primary identifier field as the document identity.
- Requires no new collection, field, index, mapping registry or secondary query.
- Deterministic across retries, app restarts and separate workers.
- Existing PR #57 canonical payload idempotency remains compatible.
- A transaction can point-read the exact document and create it with an `exists:false` precondition; replay/collision checks remain in the same transaction as HostSessionGate.

Risks / approval conditions:
- The project must explicitly confirm that all issued `brew_session_id` values are valid Firestore document-ID segments.
- The project must approve global uniqueness of `brew_session_id` within the `brew_sessions` collection, or define the ID's uniqueness scope. The proposed mapping assumes global uniqueness.
- This is a new physical mapping decision, even though it adds no schema fields; do not silently implement it before approval.

### Option B — Firestore-generated document ID plus query by brew_session_id

Mapping:
- Use an SDK/REST-generated random Firestore document ID.
- Resolve logical IDs by transaction-scoped query on existing `brew_session_id`, and verify `owner_actor_id`.

Advantages:
- Decouples document IDs from logical IDs.

Risks:
- Requires uniqueness enforcement for `brew_session_id` across concurrent Host Create transactions.
- Querying for zero results followed by writing a random document ID can permit duplicate logical IDs unless the exact transaction/locking semantics are proven and tested.
- Replays must discover the same physical document without a separate mapping registry.
- More complex than Option A and no existing implementation/evidence currently supports it.

Disposition: not recommended without a separate uniqueness proof and concurrency design.

### Option C — Deterministic transformed/hash document ID

Mapping:
- Derive a physical document ID from `brew_session_id` using a specified canonicalization/hash rule.

Risks:
- Introduces a new ID derivation algorithm, collision analysis, versioning and compatibility obligations.
- Does not improve the current requirements unless logical IDs are proven invalid as Firestore document IDs.
- No such requirement or evidence is currently established.

Disposition: reject unless Option A's Firestore segment validation proves insufficient and 00 separately approves a versioned derivation policy.

## 5. Implemented contract (in progress)

`resolveBrewSessionDocumentIdInTransaction({ tx, sessionId, ownerUserId, ownerActorId })` must:

1. Validate `sessionId` as a non-empty canonical logical ID and as one legal Firestore document-ID segment.
2. Set `documentId = sessionId` without rewriting it.
3. Return an immutable proof:
   - `mappingVerified: true`
   - `sessionId` exactly equal to input
   - `brewSessionId` exactly equal to input
   - `ownerActorId` exactly equal to the transaction-verified Actor ID
   - `documentId` exactly equal to input `sessionId`
4. Not claim a record exists merely because the locator resolved the deterministic path. The Host adapter must still point-read that path inside the transaction.
5. On existing document, verify physical `brew_session_id` and `owner_actor_id` match; then apply PR #57 canonical mapped-record comparison.
6. On absent document, stage parent creation with an `exists:false` precondition in the same transaction as OPEN HostSessionGate creation.
7. On ID/owner/payload mismatch, fail closed with zero writes.
8. Never use Auth UID or owner_user_id as a substitute for owner_actor_id.

## 6. Required acceptance tests

If approved, the implementation must prove on Demo Firestore Emulator:
- Exact ID mapping: documentId equals brew_session_id without transformation.
- Invalid/path-injection ID fails before writes.
- First Create writes exactly one BrewSession parent and one OPEN HostSessionGate atomically.
- Same logical ID + same canonical record replays with zero writes, including a different operationId.
- Same logical ID + changed canonical record returns `BREW_SESSION_IDEMPOTENCY_CONFLICT` with zero writes.
- Same logical ID + different owner_actor_id fails closed with zero writes.
- Existing physical document whose stored `brew_session_id` differs from its path fails closed.
- Concurrent duplicate Create produces one logical parent and one winning Gate; no duplicate parent.
- Different logical IDs produce distinct physical documents.
- All checks use the same transaction and preserve Timer Core / HostSessionGate authority.

## 7. Explicit non-goals

- No schema field, collection, index, ID registry or status enum addition.
- No changes to DB Design v2.4 or BM-SDB Schema v1.1.0.
- No change to DEC-12B Host Create idempotency identity.
- No local/offline BrewSession creation or Local Actor ownership bypass.
- No Production Firebase reads/writes, Rules/IAM/index changes, migration, merge or deployment.

## 8. 00 decision record

Decision requested:
- [x] **APPROVED (00, 2026-11-30): Option A — `documentId === brew_session_id`.**
- [ ] Reject Option A and require a different mapping proposal.
- [ ] Defer physical mapping and retain the current fail-closed injected locator.

Approval conditions remain mandatory acceptance criteria: exact single-segment Firestore document-ID validation, canonical logical-ID validation, and global uniqueness of `brew_session_id` within `brew_sessions`. No normalization or transformation is permitted. Implementation is restricted to a Draft PR and Demo Firestore Emulator; Production, merge, and deployment remain prohibited.

Option A is approved. Implementation is restricted to the Draft branch and Demo Firestore Emulator until the complete acceptance evidence is reported.


## 9. Option A implementation notes — 2026-11-30

- HostSession and Timer persistence now share one approved deterministic resolver as their default dependency.
- The resolver returns an immutable proof with `documentId === sessionId === brewSessionId` and the verified `ownerActorId`.
- Both adapters independently reject any injected resolver that returns a different physical document ID; Timer persistence also verifies the stored `brew_session_id` and `owner_actor_id` before lifecycle access.
- Firestore document-ID segment validation covers `/`, `.` / `..`, reserved `__.*__` IDs, UTF-8 round-trip validity, and the 1,500-byte UTF-8 limit. No ID normalization or transformation is performed.
- Parent creation retains the existing transaction-scoped `exists:false` precondition; this deterministic document key is the uniqueness enforcement point. A collision cannot create a second BrewSession under the same logical ID; it fails closed or is accepted only as an exact owner-and-payload replay.
- The source review found no separate server-side BrewSession ID allocator in the current Host HTTP / Worker composition. Therefore this implementation does not claim collision-free ID generation. It enforces uniqueness at the Firestore collection key and rejects conflicting reuse.
- Unit and Demo Firestore Emulator tests now exercise the approved exact-ID mapping across Host Create, Host Cancel, Timer lifecycle, and shared Gate access. The former test that allowed a different Timer physical ID is replaced with a fail-closed regression.


## 10. Exact-HEAD verification — 2026-11-30

- Implementation source before final documentation refresh: `3b5801afa519a41acfed874b02accf498ec3e7db`.
- GitHub Actions Timer Authority Worker Run #171 / `46346215436`: SUCCESS.
- Unit: 70 PASS / 0 FAIL.
- Demo Firestore Emulator: Worker 3 PASS, HostSessionAuthority 6 PASS, Actor-binding 10 PASS; 19 PASS / 0 FAIL.
- Combined: 89 PASS / 0 FAIL.
- Coverage includes exact logical-to-physical ID equality, invalid segment rejection, injected alternate ID rejection, owner mismatch rejection, concurrent Host Create convergence, Host Gate atomicity, and Timer lifecycle access through the same exact ID.
- A preceding intermediate Emulator run failed because a Worker test fixture omitted the required `brew_session_id` field. The fixture was corrected; the final Run #171 passed.
- No Production access, schema or DB design changes, Rules/IAM changes, migration, merge, or deployment occurred.


## 11. Host Manual Start Session ID issuance audit — 2026-11-30

### Source paths inspected

- PR #4 (`feat/brewiq-recipe-scaling-slice1`): BrewIQ Recipe Engine / DB-neutral Recipe repository bridge only. It does not add Host Manual Start or BrewSession ID issuance code.
- PR #20 (`feat/03-host-session-authority-20261128`): exposes `createBrewSession({ sessionId, operationId, sessionDraft })`; it validates the supplied `sessionId` but does not generate it.
- PR #18 (`feat/02-timer-authority-physical-proposal-20261128`): Worker handler exposes only the Timer route `/v1/brew-sessions/{sessionId}/timer`; no Host Create route or Manual Start ID issuer is present.
- PR #38 (`feat/03-identity-sidecar-integration-prep-20261129`): Sidecar / Host persistence integration and tests; no Manual Start UI or ID issuance function is added.
- PR #2 (`feat/20-brewmotion-renderer-20261127`): `public/app.js` mounts a local Demo Timer and Manual Pour Practice UI. Its own UI text states the practice does not create BrewSession and is not persisted. It is not the authoritative Host Manual Start flow.
- PR #60 source tree: no application-level Host Manual Start entrypoint or Session ID generator is present.

### Finding

**NOT IMPLEMENTED / NOT EVIDENCED in the inspected repository source.**

The existing logical authority accepts `sessionId` as an input. The physical locator deterministically maps that input to Firestore `documentId`, and Firestore create-only transaction semantics prevent a second parent at the same key. Neither behavior generates a globally unique logical Session ID.

No UUID / random ID issuance algorithm, collision policy, retry identity policy, or app-restart persistence contract can be confirmed from the inspected Host Manual Start implementation because that implementation is not present in the inspected branches.

### Consequence

- Do not describe Option A as proof of collision-free Session ID generation.
- Do not add a new ID generator inside PR #60's persistence adapter; that would mix issuance ownership with physical locator responsibilities.
- Before enabling an actual Host Manual Start flow, define and implement a trusted logical Session ID issuance contract at the Host Manual Start/application boundary, including uniqueness assumptions, retry reuse, and restart recovery.
- Keep Host Create/Cancel HTTP routes and default Worker runtime blocked until their contracts and runtime composition are separately approved.
- This finding does not invalidate the current exact logical-to-physical mapping implementation, but it remains an explicit acceptance prerequisite for end-to-end Host Manual Start.

