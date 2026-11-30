# BM-03 Identity Sidecar Integration Preparation

- Report ID: BM-03-REPORT-20261129-IDENTITY-SIDECAR-PREP-001
- Owner: 03_4 BM Next Engine
- Status: **Static source review complete / integration code blocked pending finalized 02 field contract**
- Review date: 2026-11-29 (Asia/Seoul)
- Base implementation: PR #31 at `ec61b61c5a331c92e681902bd8fc591114095fad`
- Protected baseline: BM-SDB Schema v1.1.0 / DB Design v2.4

## 1. Purpose and decision boundary

This document records work that 03_4 can complete before 02_7 finalizes the versioned Platform-Support Identity Sidecar field/locator contract.

00_11 has approved the separate-path pattern:

- `user_accounts/{owner_user_id}`
- `identity_crosswalks/{auth_uid}`
- `user_accounts/{owner_user_id}/provisioning_requests/{request_id}`

The approved path pattern is not approval of all fields, query semantics, the owner ID allocator, Actor.status, Actor Master creation, or BrewSession physical location.

PR #37 is 02_7's current **DRAFT** field dictionary. Its header explicitly says field contract drafted and implementation / Demo Emulator verification pending. This report reviews that draft as a proposed integration contract, not as a production schema or permission to write. 03_4 will not guess fields or convert a Draft into approval.

## 2. Source baseline reviewed

| Area | Source baseline | Important files / evidence |
|---|---|---|
| PR #31 A-binding Resolver | `ec61b61c5a331c92e681902bd8fc591114095fad` | `tools/database/src/user-account-actor-binding.mjs`, blob `97169e28115481cfa3666af2814d562501760be4` |
| PR #31 Worker test | same SHA | `tools/timer-authority/src/cloudflare-worker-handler.mjs`, blob `774d3c3067ccb05da6599704abce6fb797f05e37`; `tests/timer-authority/cloudflare-worker-firestore-emulator.test.mjs`, blob `bddb1273fcc67d39151760c2dbfa39cc9dccc1b0` |
| PR #31 HostSession Emulator test | same SHA | `tests/timer-authority/host-session-authority-firestore-emulator.test.mjs`, blob `7d8f53ba2de251cc9de4d91824a09e22c13abef5` |
| PR #31 Worker workflow | same SHA | `.github/workflows/timer-authority-worker.yml`, blob `d18a04f8bfea02bb4be32fa1391cb2dfc75b7f85` |
| PR #18 physical adapter branch | `83f735f0a13f9bd044effc1ceed383962ec86256` | `tools/timer-authority/src/firestore-rest-host-session-persistence.mjs`, blob `bb31fb1c3b13a0c05b1a4ad8a607fe760258ee5d`; Worker Handler blob `774d3c3067ccb05da6599704abce6fb797f05e37` |
| PR #20 HostSessionAuthority | `6a2bb31608e053ae0c4b45686ae290aa02ee289e` | `tools/host-session-authority/src/host-session-authority.mjs`, blob `d0e80a8dc5d3ef37284977bfcc043efe98c33eb8` |
| PR #37 Sidecar field dictionary | `feat/02-identity-sidecar-schema-v1-20261129` | `PLATFORM-SUPPORT-IDENTITY-SIDECAR-SCHEMA-1.0-DRAFT.md`, blob `4884d37cc690b16ca9ef1607bb8f1d937cd3ab88`; JSON contract blob `c0ce66b3000341a4dd298eaa9380b31eb63c6f15` |
| 06_3 test-only closure | PR #36 HEAD `485c05ba2bcf984a8d22ba904b01ea5a11fc3d6f` | test-only base PR #31 `ec61b61...`; no product implementation change |

## 3. PR #31 Resolver analysis

### 3.1 Current resolver implementation

In `tools/database/src/user-account-actor-binding.mjs`:

- Lines 74–110: `createUserAccountActorBindingAdapter()` requires injected locator and mapper functions. Write mode defaults to `disabled`; `emulator-only` requires an emulator attestation.
- Lines 312–352: `resolveTrustedOwnerFromCrosswalk(tx, authUid)` queries forward by Auth UID, requires exactly one result, reads owner_user_id, then queries reverse by owner_user_id and requires exactly one matching Auth UID.
- Lines 355–383: `resolveOwnerActorInTransaction({ tx, authUid })` uses the same caller-owned transaction argument, resolves the Crosswalk owner, reads exactly one USER_ACCOUNT, requires account lifecycle ACTIVE, requires account.actor_id, checks reverse Actor binding uniqueness, verifies the remote Actor through injected `verifyActorStatus`, and returns `ownerScopeId`-equivalent identity data with `oneToOneVerified: true`.
- Lines 385–393: the adapter exposes both `resolveOwnerActorInTransaction()` and `resolveByAuthenticatedUid()`. The latter opens its own transaction; it must **not** be used from HostSessionAuthority or Timer persistence when a caller-owned transaction is already active.
- Lines 60–72 and 74–110: USER_ACCOUNT.actor_id is explicitly described as not approved by BM-SDB Schema v1.1.0; no physical path is guessed, and writes default disabled.
- `ensureAndBindLocalActor()` is a demo-only create-and-bind path guarded by emulator attestation and injected status provider/verifier. It is not a Production Actor Writer or an approved status policy.

### 3.2 Mismatch with the newly approved Sidecar path pattern

PR #31 currently expects two Crosswalk query locators:

- `identityCrosswalkByAuthUidQuery`
- `identityCrosswalkByOwnerUserIdQuery`

00_11's newer Sidecar boundary selects a deterministic separate document pattern `identity_crosswalks/{auth_uid}` and `user_accounts/{owner_user_id}`. PR #37 §7.1/§7.3 describes deterministic document reads and account backpointer verification.

Therefore the current query-based Crosswalk reader is a **refactor target**, not the final Sidecar reader. It should not be configured with guessed paths or silently mapped to a different collection. After 02 confirms its exact versioned locator/field contract, 03_4 can replace the query ports with document locators and validate:
1. Crosswalk document ID equals the verified Auth UID.
2. Crosswalk.auth_uid equals the verified Auth UID.
3. Crosswalk.owner_user_id equals USER_ACCOUNT.owner_user_id and its document ID.
4. USER_ACCOUNT.auth_uid equals the verified Auth UID.
5. The account lifecycle permits protected BrewMap access.
6. Actor mapping / Actor Master / BrewSession locator are independently verified before HostSessionAuthority receives a trusted Actor DTO.

## 4. PR #18 Worker REST Persistence and Handler Factory analysis

### 4.1 HostSession physical Persistence Adapter

The PR #18 branch's `createFirestoreRestHostSessionPersistence()` requires the caller to inject:

- `getAuthenticatedUid`
- `resolveOwnerActorInTransaction`
- `verifyActorStatus` only in the PR #30 fail-closed overlay / PR #31 base
- `resolveBrewSessionDocumentIdInTransaction`
- BrewSession mapper and validator

Its transaction flow is structurally correct for the intended boundary:

**Create**
1. `runCreateBrewSessionTransaction(work)` opens one Firestore REST transaction.
2. It obtains the authenticated UID and calls `resolveOwnerActorInTransaction({ tx, authUid })` using that exact transaction object.
3. It verifies the Actor and BrewSession locator.
4. It stages BrewSession parent creation.
5. The HostSessionAuthority callback stages OPEN Gate through the same transaction.
6. Any callback rejection prevents the transaction commit.

**Cancel**
1. `runHostCancelTransaction(work)` opens one transaction.
2. `assertSessionOwner()` resolves the authenticated owner and verifies the parent BrewSession.
3. `stageHostCancel()` reads and stages the common HostSessionGate via the caller-owned transaction.
4. The Host Cancel result is represented by the shared Gate result; no second result collection is added.
5. Gate and result commit together.

**Status guard difference between PRs:** the PR #18 branch source blob `bb31fb1c3b13a0c05b1a4ad8a607fe760258ee5d` directly compares raw `Actor.status` to `"ACTIVE"`. That value is not approved. The separate PR #30 fail-closed overlay (used as PR #31's base) adds an injected `verifyActorStatus` requirement. Do not treat the PR #18 raw comparison as approved; preserve the PR #30 verifier guard and keep it fail-closed.

### 4.2 Cloudflare Worker Handler Factory

`tools/timer-authority/src/cloudflare-worker-handler.mjs` exports `createCloudflareTimerWorkerHandler()`.

Static source findings:

- `parseRoute()` at lines 55–70 accepts only `/v1/brew-sessions/{sessionId}/timer`.
- The factory requires injected `createAuthorityService`, `resolveOwnerActorInTransaction`, and `resolveBrewSessionDocumentIdInTransaction`.
- The fetch handler verifies the Firebase ID token and obtains the trusted UID before constructing the Firestore REST Timer Persistence and Timer Authority service.
- It creates Timer Persistence, not `createFirestoreRestHostSessionPersistence()` or `createHostSessionAuthority()`.
- GET and POST therefore serve Timer lifecycle read/transition. There is no Host BrewSession create route or Host Cancel route in this handler.
- The factory does not construct the PR #31 A-binding adapter or automatically wire `resolveOwnerActorInTransaction`; it expects the resolver function to be injected by its caller.
- In the inspected PR #18 branch scope, no Wrangler config / default Worker entrypoint that instantiates and exports this handler was found. The code is an exported handler factory, not verified deployable Worker Runtime Wiring.

### 4.3 Existing Worker Emulator test scope

`tests/timer-authority/cloudflare-worker-firestore-emulator.test.mjs`:

- Builds the handler directly in test code.
- Injects a synthetic identity resolver returning `lifecycleStatus: "ACTIVE"` and `oneToOneVerified: true`.
- Injects a synthetic Session locator (the Timer test fixture uses sessionId as documentId).
- Seeds the BrewSession and OPEN Gate directly with a test transaction.
- Tests Timer START/read-back, competing START, and pre-existing Host Cancel Gate blocking Timer START.

These tests exercise the Timer Handler Factory with synthetic dependencies. They do not prove production Auth → Sidecar → Actor resolution or HostSession HTTP routes.

## 5. PR #20 HostSessionAuthority analysis

Current PR #20 HEAD: `6a2bb31608e053ae0c4b45686ae290aa02ee289e`.

- `verifiedActor()` requires `ownerScopeId`, `ownerActorId`, `lifecycleStatus === "ACTIVE"`, and `oneToOneVerified === true`. This guard must remain unchanged or stricter.
- `createBrewSession()` resolves the Actor through the injected Persistence transaction, stages the BrewSession parent, and stages OPEN Gate using the same transaction context.
- `cancelSession()` verifies Session ownership and stages the shared Gate transition plus the Host Cancel result through the same transaction.
- `authorizeTimerStart()` delegates to the existing Timer Authority service; it does not create a second Timer writer.
- The module exports domain functions; it is not an HTTP router and does not itself create a Cloudflare Worker request route.

### Pinned-source mismatch

PR #31's `.github/workflows/timer-authority-worker.yml` pins HostSessionAuthority commit `d63a4bf295a2be169fe31b40d06acc80951a9cca`. Current PR #20 HEAD `6a2bb31608e053ae0c4b45686ae290aa02ee289e` is 13 commits ahead of that pin.

Therefore existing PR #31 cross-branch Emulator evidence is valid for its recorded pinned HostSessionAuthority source, but it is **not exact-SHA coverage of the current PR #20 HEAD**. After the Sidecar adapter is integrated, update the pin to the selected approved 03_4 SHA and rerun CI; do not silently describe old pinned-source evidence as testing the latest HostSessionAuthority.

## 6. PR #37 Sidecar field-dictionary draft review

PR #37 is currently Draft and its document title/header explicitly identifies the contract as v1.0 DRAFT. The draft lists these approved path patterns:

- `user_accounts/{owner_user_id}`
- `identity_crosswalks/{auth_uid}`
- `user_accounts/{owner_user_id}/provisioning_requests/{request_id}`

The proposed fields relevant to a read-only 03_4 resolver include:

- Crosswalk: `auth_uid`, `owner_user_id`, `provisioning_request_id`.
- USER_ACCOUNT: `owner_user_id`, `account_lifecycle_status`, `auth_uid`, nullable `actor_id`, and provisioning lease/request fields.

The draft says the resolver reads Crosswalk then USER_ACCOUNT in the exact caller-owned transaction and compares document IDs, UID fields, owner fields, and the account backpointer. It also says protected BrewMap writes require account lifecycle ACTIVE.

### Open semantic mismatch: oneToOneVerified

PR #37 §7.1 currently states that `oneToOneVerified` means only Auth UID ↔ owner_user_id is verified, and explicitly says this does not prove Actor status, Actor ID issuance, or BrewSession locator.

That meaning is not interchangeable with the current HostSessionAuthority DTO contract: `verifiedActor()` consumes `oneToOneVerified` together with `ownerActorId`, `ownerScopeId`, and `lifecycleStatus`.

03_4 therefore recommends separating the proofs at the adapter boundary:
- Sidecar proof: Auth UID ↔ owner_user_id is exact and bidirectionally consistent.
- Actor proof: owner_user_id ↔ actor_id is verified, the remote Actor exists, and the approved Actor-status verifier passes.
- Session proof: the logical Session ID maps to an approved physical document ID and BrewSession.owner_actor_id matches that Actor.

Only the composite trusted Actor result should satisfy the existing HostSessionAuthority `verifiedActor()` contract. Do not rename, redefine, or synthesize `oneToOneVerified` in 03_4 without 00_11/02 confirming the semantic split.

Other still-blocked 02/00 items:
- Deterministic HMAC owner_user_id allocator is a 02 recommendation, not approved implementation.
- Alias domain is unapproved; account provisioning cannot run without approved runtime configuration.
- Actor Master Writer / ID issuance / stored Actor.status token are separately blocked.
- Production BrewSession document locator / owner_actor_id FK proof remains unverified.
- The Sidecar Draft is not proof that any Production collection or field has been created.

## 7. Prepared implementation flow (not yet wired)

After 02 delivers the final versioned field/locator contract and 00_11 resolves the proof semantics, the target flow is:

1. Worker request receives Firebase ID token; only the verified token UID is trusted.
2. Worker uses one Firestore REST transaction for the Host operation.
3. In that exact transaction, read the UID-keyed Crosswalk and owner-keyed USER_ACCOUNT using the approved Sidecar contract; compare document IDs, fields, and account reverse pointer.
4. Require the approved account lifecycle state for protected writes.
5. Resolve USER_ACCOUNT.actor_id only as a candidate pointer; independently verify the Actor Master document through the approved verifier. No raw Actor.status guess.
6. Verify the logical Session ID → physical document ID mapping and owner_actor_id reference through the separately approved Session locator.
7. Pass the composite trusted Actor DTO to HostSessionAuthority without changing `verifiedActor()`.
8. Host Create stages the parent BrewSession and OPEN Gate in the same transaction. Host Cancel stages the shared Gate winner/result in the same transaction. Timer START continues to use that same Gate.
9. Worker route/HTTP response contracts are implemented only after 00_11 approves the Host Create/Cancel route contract and 02/05 confirm the runtime entrypoint / secret binding boundary.

**Do not call PR #31's `resolveByAuthenticatedUid()` from inside a HostSession/Timer transaction:** that convenience method opens a new transaction. Use only the in-transaction resolver port that receives the caller-owned `tx`.

## 8. Prepared validation matrix

All tests below are planned for disposable `demo-brewmap-next` Emulator data only. They are not claimed as executed by this preparation PR.

| Layer | Test case | Expected result |
|---|---|---|
| Sidecar Resolver Unit | missing/blank Auth UID | fail-closed; no protected write |
| Sidecar Resolver Unit | Crosswalk missing | fail-closed |
| Sidecar Resolver Unit | Crosswalk document ID / auth_uid mismatch | fail-closed |
| Sidecar Resolver Unit | missing owner_user_id / malformed ID | fail-closed |
| Sidecar Resolver Unit | USER_ACCOUNT missing | fail-closed |
| Sidecar Resolver Unit | account document ID / owner_user_id mismatch | fail-closed |
| Sidecar Resolver Unit | USER_ACCOUNT.auth_uid missing or mismatched | fail-closed |
| Sidecar Resolver Unit | lifecycle PENDING_ACTIVATION / ACTIVATING / unknown | no Host Session creation |
| Actor Verification Unit | actor_id missing / remote Actor missing / actor_id mismatch | fail-closed |
| Actor Verification Unit | status verifier missing / false / throws | fail-closed; no assumed ACTIVE |
| Actor Binding Unit | actor already bound to another owner / reverse duplicate | fail-closed |
| Session Locator Unit | locator missing / mismatched IDs / owner mismatch | fail-closed |
| HostSession Emulator | parent + OPEN Gate same transaction | one atomic commit |
| HostSession Emulator | OPEN Gate stage failure | parent rollback; zero partial commit |
| HostSession Emulator | exact create replay / changed payload conflict | stable result / conflict |
| HostSession Emulator | Host Cancel + shared Gate result | same transaction |
| HostSession Emulator | Host Cancel vs Timer START race | exactly one winner |
| HostSession Emulator | exact Cancel replay / operation payload mismatch | read-only replay / conflict |
| Worker Handler | missing/invalid/expired Firebase ID token | 401; no Firestore protected writes |
| Worker Handler | client supplies auth_uid / owner_user_id / actor_id | reject or ignore; token UID is authoritative |
| Worker Handler | Host Create / Cancel route | only after route contract is approved |
| Worker Regression | Timer GET/POST, malformed request, origin, method, size limits | existing Timer behavior retained |
| Retry / Recovery | ABORTED / 409 retry cap and ambiguous commit | fresh transaction, bounded retry, no duplicate writes |
| Demo safety | non-Emulator origin or project | test guard refuses request |

Test results must be separated into Unit, Worker Emulator, HostSession Emulator, Sidecar/Actor Emulator, Auth Emulator, and browser/device categories. Emulator PASS does not approve Production physical mapping or Security Rules.

## 9. Current gates / 03_4 next actions

| Item | Status | Next action |
|---|---|---|
| PR #31 Resolver source analysis | COMPLETE | Refactor after approved direct-document field contract |
| PR #18 Persistence / Handler Factory analysis | COMPLETE | Add HostSession runtime factory and routes only after route/entrypoint contract |
| PR #20 HostSession logical writer analysis | COMPLETE | Preserve current guards and transaction APIs |
| Worker Runtime default entrypoint / deploy wiring | NOT FOUND in reviewed PR #18 scope | Confirm Worker entrypoint, Wrangler config, and secret bindings with 05 |
| Host Create / Cancel HTTP routes | NOT IMPLEMENTED in reviewed Worker Handler | Obtain approved route contract; do not invent paths |
| Sidecar exact field contract | DRAFT in PR #37 | 02 to finalize; 00_11 to accept/authorize |
| oneToOneVerified semantic alignment | OPEN | 00_11/02 decision required |
| Actor.status raw token / Actor Writer | BLOCKED | 02/00 source evidence and approval |
| BrewSession physical locator / owner_actor_id FK | UNVERIFIED | 02 source-backed locator and Emulator proof |
| Exact latest PR #20 SHA in PR #31 CI pin | GAP | Update pin only in integration implementation PR and rerun |

## 10. Safety record

- No implementation source code changed in this preparation PR.
- No physical Firestore path or field was implemented.
- No Actor.status value or Actor Writer was added.
- No Worker secret, service account or Firebase production configuration was provisioned.
- No BM-SDB Schema v1.1.0 / DB Design v2.4 change.
- No Rules / Indexes / IAM / Production access / migration / merge / deployment.
- PR #31 and PR #20 remain independently Draft; this PR is a stacked Draft preparation report only.
