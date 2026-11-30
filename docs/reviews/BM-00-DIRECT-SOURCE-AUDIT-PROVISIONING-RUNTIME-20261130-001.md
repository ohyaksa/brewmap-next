# BM-00 Direct Source Audit — Provisioning T0–T3 Runtime Boundaries

- Report ID: BM-00-DIRECT-SOURCE-AUDIT-PROVISIONING-RUNTIME-20261130-001
- Date: 2026-11-30 (Asia/Seoul)
- Auditor: BrewMap 00 총괄
- Status: **REPOSITORY / ORCHESTRATOR SOURCE REVIEW COMPLETE / REAL AUTH RUNTIME NOT WIRED**
- Scope: PR #44 / #45 / #46 / #48; Identity Sidecar contract and provisioning runtime boundaries
- Safety: Static review only. No real Firebase Auth account, Production Firestore, secret, Rules, IAM, migration, merge or deployment.

## 1. Executive result

The T0–T3 Repository and Orchestrator source provides a useful transaction-backed implementation skeleton and Demo Emulator evidence. It is not yet a deployable or production-capable provisioning runtime because its authority-bearing integrations remain injected contracts without concrete, approved implementations.

| Boundary | Result | Evidence |
|---|---|---|
| USER_ACCOUNT / Provisioning Request / Crosswalk repository operations | IMPLEMENTED — DEMO TESTED | PR #45 transaction-backed Repository; Run #35 |
| Lease fencing / T0–T3 transitions | IMPLEMENTED — DEMO TESTED | PR #45 source and Emulator tests |
| Orchestrator sequence and retry/reconciliation logic | IMPLEMENTED — MOCK + DEMO TESTED | PR #46 source and tests; Run #36 |
| Stale nonterminal replay fencing | IMPLEMENTED — DEMO TESTED | PR #48; Run #37, 79 PASS |
| HMAC owner ID allocator | INJECTED / NOT WIRED | Orchestrator requires allocate(); no concrete approved key provider/allocator in PR #45/#46 |
| Internal alias domain/resolver | INJECTED / BLOCKED | Alias domain remains unapproved; no concrete resolver |
| Master MFA authority | INJECTED / NOT WIRED | assertMasterMfa() required; no concrete provider |
| Firebase Auth Admin adapter | INJECTED / NOT WIRED | findByEmail/createUser/getUserByUid/setDisabled required; no concrete adapter in PR #45/#46 |
| Auth provisioningRequestId marker | UNVERIFIED | Orchestrator requires marker in create/readback result; no source proves concrete Auth persistence/readback |
| Auth enabled verifier | INJECTED / NOT WIRED | Repository completeProvisioning requires verifyAuthEnabled; no concrete verifier |
| trusted server clock / timestamp providers | INJECTED | Repository requires injected now/timestamp factories; Production source not wired |
| Worker/runtime composition | NOT IMPLEMENTED | No complete Admin/Auth/Repository/Orchestrator runtime entrypoint evidenced |

## 2. Source baselines

- PR #45 Repository exact HEAD: `48acba637c45b1cee04955575b720584eac3b1f9`
- PR #46 Orchestrator exact HEAD: `e51437acf9df5f197cb231cea7db3f2ef925fdbf`
- PR #48 Lease replay fence exact HEAD: `4a2871486f38cd519b78805be8fa50066bbc949c`
- PR #37 Sidecar Schema / Field Dictionary exact HEAD: `0aaded2a99361e1f4c7172e9451375a967b04d6f`

Relevant files:
- `tools/provisioning/src/firestore-provisioning-repository.js`
- `tools/provisioning/src/provisioning-orchestrator.js`
- `tools/provisioning/test/firestore-provisioning-repository.test.js`
- `tools/provisioning/test/provisioning-orchestrator.test.js`
- `tools/provisioning/test/provisioning-orchestrator-firestore-emulator.test.js`
- `docs/contracts/PLATFORM-SUPPORT-PROVISIONING-REPOSITORY-API-ADDENDUM-1.0.1-DRAFT.md`

## 3. Repository source findings

### 3.1 Physical path and field handling

The Repository uses only the three path patterns approved by the 00 Sidecar decision:
- `user_accounts/{owner_user_id}`
- `user_accounts/{owner_user_id}/provisioning_requests/{request_id}`
- `identity_crosswalks/{auth_uid}`

It creates the USER_ACCOUNT and REQUESTED child atomically at T0, and creates the Crosswalk + USER_ACCOUNT.auth_uid backpointer + Provisioning Request status atomically at T2.

The Repository uses the fields defined by the Sidecar v1.0.1 Draft, including nullable fields explicitly stored as null. However, PR #37's JSON Schema still identifies itself as DRAFT and had no Draft 2020-12 meta-validation / runtime conformance evidence at the time of this audit. PR #50 separately adds schema validation tests; its CI result must be checked before reporting PASS.

### 3.2 Lease and transaction safeguards

Static source review confirms:
- trusted server clock is mandatory; there is no Date.now() fallback in the Repository;
- Parent and Request lease owner / generation / expiry are checked by the fence;
- stale worker release and FAILED paths are fenced;
- T2 Parent backpointer, Crosswalk and Request update are one transaction;
- T3 ACTIVE + COMPLETED + Parent lock release are one transaction after external Auth-enabled proof;
- external Auth verification is performed outside retryable Firestore transactions;
- the Repository never automatically marks FAILED merely because a worker step failed.

PR #48 adds current-fence checks before nonterminal AUTH_CREATED, T2 Crosswalk and ACTIVATING replay success is returned. Its exact HEAD Run #37 completed successfully: 79 PASS / 0 FAIL / 0 SKIP on `demo-brewmap-next`.

### 3.3 Current known boundaries

- The code does not provision the HMAC key or configure key custody, backup, rotation or recovery.
- The code does not select or configure an internal alias domain.
- The Repository's injected verifier functions are trust ports, not concrete Auth evidence.

## 4. Orchestrator source findings

File: `tools/provisioning/src/provisioning-orchestrator.js`

The Orchestrator requires all of these adapters:
- `repository`
- `ownerIdAllocator.allocate`
- `aliasResolver.resolve`
- `authAdmin.findByEmail`
- `authAdmin.createUser`
- `authAdmin.getUserByUid`
- `authAdmin.setDisabled`
- `masterAuth.assertMasterMfa`

The source correctly fails closed when an adapter is missing, identity configuration is unavailable, MFA fails, Auth readback is unknown, or an external side effect cannot be reconciled. It does not create a random owner ID fallback or accept caller-supplied owner/Auth identity values.

### 4.1 Auth marker unresolved

The Orchestrator calls:
- `authAdmin.createUser({ email, password, disabled: true, provisioningRequestId: requestId })`
- `authAdmin.findByEmail(internalAlias)`
- `authAdmin.getUserByUid(uid)`

and requires returned Auth user objects to contain `provisioningRequestId === requestId`.

No concrete Auth adapter in PR #45/#46 demonstrates:
1. where this marker is durably stored;
2. how it is written to a newly created Firebase Auth user;
3. how it is read back after a timeout or worker restart;
4. how marker integrity is protected from client mutation;
5. how a real Firebase Auth response is mapped to the Orchestrator's normalized user shape.

Therefore this is currently an injected adapter contract and test fixture behavior, not proven Firebase Auth persistence. Do not assume an arbitrary extra `createUser` property is durably retained by Firebase Auth. Before any real Auth account creation, define and test a concrete marker strategy using an approved trusted server boundary. If the marker cannot be proven, the ambiguous-create reconciliation path must remain disabled.

### 4.2 Auth enable and completion verifier unresolved

The Orchestrator reads the Auth user, conditionally calls `setDisabled({ uid, disabled: false })`, then reads back and requires `disabled === false`. Repository T3 independently requires `verifyAuthEnabled` to prove UID, request marker and enabled state.

This separation is sound as a contract, but no concrete Auth Admin / REST adapter is included in PR #45/#46. A test stub returning a matching marker or enabled state is not a Production proof.

### 4.3 MFA, HMAC and alias domain unresolved

The Orchestrator requires Master MFA before T0 and calls the owner allocator and alias resolver before the first Repository write. This ordering is safe. The actual MFA authority, HMAC secret provider/allocator and approved alias domain are not implemented in the reviewed PRs. Missing configuration correctly blocks T0.

## 5. Exact implementation CI evidence

| PR | Run | Exact HEAD | Result |
|---|---:|---|---|
| #45 | #35 / 46337001328 | `48acba637c45b1cee04955575b720584eac3b1f9` | 65 PASS / 0 FAIL; Demo Firestore Emulator |
| #46 | #36 / 46337624670 | `e51437acf9df5f197cb231cea7db3f2ef925fdbf` | 76 PASS / 0 FAIL; Demo Firestore Emulator |
| #48 | #37 / 46338499347 | `4a2871486f38cd519b78805be8fa50066bbc949c` | 79 PASS / 0 FAIL / 0 SKIP; Demo Firestore Emulator |

These are implementation CI results, not independent Production acceptance. No real Firebase Auth account was created. No Production Firestore or secrets were accessed.

## 6. 00 direct disposition

1. Keep PR #45/#46/#48 Draft/Open/Unmerged.
2. Keep HMAC allocator, alias resolver, Master MFA, Firebase Auth Admin adapter and Auth marker strategy as explicit blockers until concrete implementations and tests exist.
3. Do not enable real Auth creation or Auth enable operations while marker persistence/readback is unproven.
4. Keep `verifyAuthUidForRequest`, `verifyAuthEnabled`, `verifyNoExternalSideEffect`, and trusted clock as mandatory server-side ports.
5. No schema, DB Design, Rules, indexes, IAM, Migration, Production, merge or deploy changes.

## 7. Next direct 00 work

- Check PR #50 Draft 2020-12 schema validation CI and resolve any schema/fixture mismatch without editing the Sidecar contract unless necessary and separately reviewed.
- Add a concrete Auth adapter design proposal only after determining the supported Firebase Auth API marker mechanism and trust boundary; do not issue secrets or create accounts.
- Review Orchestrator recovery across process restart and lease takeover, especially after Auth create succeeds but marker readback is unavailable.
- Keep PR #48 stale replay fence and its regression tests in the stack.


## 8. PR #50 Sidecar Schema validation result — 00 follow-up

PR #50 added a Draft 2020-12 meta-schema check and positive/negative fixtures without changing the Sidecar JSON Schema content.

- Exact HEAD: `da5547b47318911f771ea9b5906d929736896ed3`
- DB Safety Run #316 / `46339308616`: SUCCESS
- Exact checkout confirmed in workflow logs.
- `demo-brewmap-next` Emulator safety step passed.
- Unit suite: 94 PASS / 0 FAIL / 0 SKIP.
- Local Actor backup integration: 2 PASS / 0 FAIL.
- Auth / Firestore Demo Emulator: 2 PASS / 0 FAIL.
- Draft 2020-12 meta-schema validation and schema compilation: PASS.
- USER_ACCOUNT / IDENTITY_CROSSWALK / PROVISIONING_REQUEST valid fixtures: PASS.
- Missing required field, unexpected property, invalid owner ID, slash UID, invalid lifecycle/status and invalid UUIDv4 negative fixtures: PASS.

Run #315 initially failed because the first invalid owner-ID fixture accidentally used a permitted final Base64URL character. The fixture was corrected from a valid ID to an invalid final character, and Run #316 passed. This was a test-fixture correction; no schema contract change was made.

PR #50 remains Draft/Open/Unmerged. Schema runtime validation in production and physical data conformance are still separate from this JSON Schema meta-validation.
