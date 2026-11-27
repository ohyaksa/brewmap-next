# BM-20-D05-INDEPENDENT-REVIEW-20261127-001

- Review room: 20_3
- Instruction: `BM-00-EXEC-20261127-GITHUB-MAX`
- Repository: `ohyaksa/brewmap-next`
- Branch reviewed: `feat/d05-admin-provisioning-slice1`
- Branch HEAD at review: `bcbda069430c278eeef693e7442457cb38fb3f3b`
- Protected authentication verification commit: `21c5d40ffafccf9727cb132d4a71c02562beed5a`
- PR: #1 (Draft / Open / Unmerged)
- Review type: GitHub remote static inspection only
- Status: PARTIAL — logical contract and provider-independent core exist; trusted persistence/provider adapters and end-to-end integration remain absent.

## 1. Scope

This report records the independent 20_3 review of the D-05 account/authentication logical-contract boundary assigned by the 2026-11-27 00_9 execution instruction. It does not replace 02_4's authoritative logical model, 05's implementation documents, or 06's test results.

No local runtime, Firebase Emulator, live Firebase service, account issuance, Firestore write, Security Rules deployment, Production deployment, PR merge, or official BMN-TC test was performed.

## 2. GitHub evidence inspected

The following files were read from the branch above:

- `tools/provisioning/README.md`
- `tools/provisioning/AUTH_IMPLEMENTATION_BOUNDARY_ALL005.md`
- `tools/provisioning/PASSWORD_CHANGE_CONTRACT.md`
- `tools/provisioning/src/auth-service.js`
- `tools/provisioning/src/identity.js`
- `tools/provisioning/src/provisioning-service.js`
- `tools/provisioning/src/provisioning-state.js`
- `tools/provisioning/test/auth-service.test.js`
- `tools/provisioning/test/provisioning-service.test.js`
- `tools/provisioning/test/provisioning.test.js`

Repository visibility is Private. The connected GitHub permission response reports push access. The target branch exists and its current HEAD is the SHA recorded above.

## 3. Logical contract findings

### 3.1 Identity and account ownership

- General-user ID normalization is implemented as case-insensitive ASCII alphanumeric, 4–24 characters.
- Virtual email alias construction requires an explicit configured domain; there is no approved production alias domain in the inspected code.
- The intended account ownership chain remains authenticated UID → existing IdentityCrosswalk → exactly one owner_user_id → existing USER_ACCOUNT.
- The code/documentation correctly treats two-way Crosswalk uniqueness and trusted atomic persistence as adapter obligations, not as proven guarantees of the in-memory pre-check.
- No physical Collection/Document path, USER_ACCOUNT field key, or persisted inactive enum is inferred in this report.

### 3.2 Account lifecycle and voluntary password change

The documented logical rule is preserved:

- ACTIVE and PENDING_ACTIVATION may perform an explicitly requested voluntary password change after authentication and account-state checks.
- ACTIVATING, inactive, UNKNOWN, missing, unreadable, or unrecognized state must fail closed.
- A password change for PENDING_ACTIVATION must not activate the account.
- Ordinary sign-in must not apply the new-password validator.
- New-password validation occurs only after explicit password-change submission and confirmation; 6–12 characters are accepted and numeric-only values remain permitted.
- Current-password reauthentication precedes the provider password update.
- An ambiguous provider update result must not be automatically replayed.
- Confirmed credential update followed by Audit append failure is represented separately as PASSWORD_CHANGED_AUDIT_PENDING; it is not rolled back.

### 3.3 Provisioning and audit boundary

- Provisioning orchestration is adapter-injected and plan-only CLI scope remains documented.
- Temporary passwords are not intended to be persisted in Provisioning Request or Audit records.
- Master MFA verification, atomic request Claim/Lease, request-scoped owner allocation, immutable two-way Crosswalk uniqueness, Auth unknown-response reconciliation, lifecycle persistence, and append-only Audit are trusted-adapter obligations.
- No live Firebase implementation for these obligations was found in the inspected package.
- Existing Audit semantics remain authoritative; no new Entity, Collection, top-level data area, or Audit outbox is proposed.

## 4. Implementation status observed

Present in the inspected branch:

- Provider-independent `auth-service.js` implementing signInWithPassword, signOut, and changeOwnPassword orchestration through injected adapters.
- Provisioning orchestration, identity normalization, alias construction, password policy, and provisioning-state transition helpers.
- Mock-based test source for Auth and provisioning flows.
- Documentation describing logical contracts, failure handling, adapter responsibilities, and pending live-use conditions.

Not present in the inspected package:

- Firebase Auth SDK adapter.
- Firestore-backed USER_ACCOUNT lifecycle reader.
- Firestore-backed IdentityCrosswalk reader/writer with transactional two-way uniqueness.
- Existing Audit Event persistence writer.
- Application-level getCurrentUser / subscribeAuthState restoration integration.
- Login and password-change UI/controller integration.
- Enforced deployed Security Rules and data-isolation verification.

Therefore this is not an end-to-end authentication or provisioning feature and must not be represented as production-ready.

## 5. Documentation freshness issue

The inspected branch HEAD is `bcbda069430c278eeef693e7442457cb38fb3f3b). The current Auth source blob at this HEAD is `4781019d38f7bcde5b6569949bea92224a0ab19e`, and the current Auth test blob is `dcb0ec39401a20267f0ccf863bc02dffe91567fe`.

The headers in `AUTH_IMPLEMENTATION_BOUNDARY_ALL005.md` and `PASSWORD_CHANGE_CONTRACT.md` still identify earlier reviewed code baselines/blob IDs. This report records the newer observed branch HEAD and blob IDs without rewriting those existing documents, to avoid overlapping another room's owned files. Their metadata should be reconciled by the owning implementation/documentation workflow during the integration review.

## 6. Test and verification status

- Test source files were inspected statically.
- No tests were executed by 20_3.
- No GitHub Actions result was used to claim a test pass in this report.
- The reported 43 PASS result from ALL-010-B remains a separate previously reported result and is not reclassified or expanded here.
- BMN-TC-001~084 and the Test Matrix are unchanged.

## 7. 20_3 disposition

**PARTIAL — logical contract boundary documented and provider-independent core present; physical persistence and end-to-end adapters remain unimplemented/unverified.**

No executable code or existing contract file was changed by this review. No official test ID was added. No live account, database, Security Rules, or deployment state was changed.

## 8. Remaining work before end-to-end acceptance

1. Reconcile document baseline/blob metadata against current branch HEAD.
2. Implement and independently review trusted Firebase Auth, account-state, Crosswalk, and existing Audit adapters only after their physical mappings are confirmed by the authoritative schema owners.
3. Implement auth-state restoration and application UI/controller integration.
4. Verify Security Rules and user-specific data isolation without changing Production rules.
5. Execute approved tests in an authorized environment and preserve NOT RUN status for unavailable local/emulator checks.
6. Obtain 06 independent test review and 00_9 final integration decision.

## 9. Change record

This report is a new, additive Markdown artifact. It does not alter existing source, schema, authentication contracts, official test IDs, Firebase settings, or PR state.
