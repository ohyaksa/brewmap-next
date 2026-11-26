# General User Password Change Contract

- Status: **Provider-independent Auth service core and Mock test source exist; Firebase/DB/Audit adapters and UI integration are not implemented**
- Original instruction: `BM-00-REQ-20261126-ALL-004`
- Follow-up instruction: `BM-00-REQ-20261127-ALL-007`
- Latest reviewed code HEAD: `ad5fb6d7c688ef0b52e63cf545f293ee0dc4e3d6`
- Auth service source: `tools/provisioning/src/auth-service.js` (blob `9866aba01c54664422f134bcc46816251a36484d`)
- Auth service Mock tests: `tools/provisioning/test/auth-service.test.js` (blob `7aca0c5ebd5adc0e8e0edb0e73131afaa793f1e2`)
- Alignment instruction: `BM-00-REQ-20261127-ALL-006`
- Contract authority: `BM-02-D05-LOGICAL-CONTRACT-20261126-001 v0.3` (02_4)
- Consolidated implementation boundary: `AUTH_IMPLEMENTATION_BOUNDARY_ALL005.md`, as corrected by ALL-006
- Precedence: the 02_4 v0.3 logical contract governs account-state and Audit semantics; this file is a supporting password-policy/flow contract; the ALL005 boundary consolidates application/adapter responsibilities. In a conflict, follow 02_4 and record the discrepancy for 00_9.
- Decision basis: `BM-00-DEC-20261126-006 v0.1`
- Reviewed code baseline: `4233d41869d1280664ebea3914f4b2994ea33038`
- Scope: design only for the existing Firebase Authentication Email/Password direction
- Explicit exclusions: Firebase Emulator, live Auth accounts, Firestore writes, Security Rules deployment, production deployment, and PR merge

## 1. Existing implementation finding at ALL-007 code HEAD

The repository now contains a **provider-independent service core and Mock-based unit-test source**, but not a live general-user authentication feature.

- `tools/provisioning/src/auth-service.js` exports `createAuthService()` and currently implements `signInWithPassword()`, `signOut()`, and `changeOwnPassword()` against injected ports.
- `tools/provisioning/test/auth-service.test.js` provides Mock-based tests for the service core. The existence of these test cases is not a test-pass result; independent execution and reporting belong to 06_2.
- The service core does not import Firebase SDK packages and does not implement a Firebase Auth adapter, Firestore AccountState adapter, existing Audit persistence adapter, application login UI/controller, or Security Rules.
- `getCurrentUser()` and `subscribeAuthState()`/session restoration remain outside this current service core. The current password-change path reads `getCurrentProviderUser()` through the injected Auth port.
- `validateUserPassword()` is now imported and called by `changeOwnPassword()` only after confirmation-match validation. Ordinary `signInWithPassword()` does not call it.
- `aliasDomain` is an explicit required factory input. The repository does not define or approve an operating alias domain; the literal domain in the test harness is test-only.

The service core is therefore partially implemented. It must not be described as a Firebase-connected or production-ready login/password-change feature.

## 2. Voluntary password-change flow

The future application must follow this sequence:

1. **Sign-in remains unchanged.** Never call `validateUserPassword()` during ordinary login. Do not block login because a current password is outside the new 6–12 character rule.
2. Show a separate **Change password** action in the signed-in user's account/settings area. Do not force a change on first login and do not interrupt normal use with a mandatory prompt.
3. Start the change operation only after the user explicitly selects that action and submits the form.
4. Require an authenticated current user. The UI accepts the current password, new password, and confirmation of the new password. Keep the virtual Auth email alias internal; do not display it as the user's email address.
5. Read the authoritative existing `USER_ACCOUNT.account_lifecycle_status` defined by 02_4. The injected AccountState adapter must internally resolve the authenticated UID through the existing `IdentityCrosswalk` to exactly one `owner_user_id`, then read the existing `USER_ACCOUNT` lifecycle state. It must not trust a caller-supplied owner ID. Permit voluntary password change only for `ACTIVE` and `PENDING_ACTIVATION`. Deny `ACTIVATING`, any existing inactive state, `UNKNOWN`, missing/duplicate/conflicting mapping, missing state, or read failure (fail closed). `PENDING_ACTIVATION` remains pending; password change must not activate the account. The physical collection/document path and exact persisted inactive enum remain unconfirmed. Do not create a new collection or data area.
6. Confirm that the two new-password fields match, then call `validateUserPassword(newPassword)`. The accepted range is 6–12 characters; numeric-only passwords are allowed. No composition rule is added.
7. Reauthenticate the current user with the existing credential, then call Firebase Auth `updatePassword`. Firebase requires a recent sign-in for password changes; reauthentication is the supported recovery path.
8. Report success only after the provider operation succeeds. Clear password form state after success or cancellation.

After the provider confirms the credential update, request the existing Audit event `PASSWORD_CHANGED` under the 02_4 contract. The injected Audit adapter must resolve the actor/target references through the existing UID↔Crosswalk↔USER_ACCOUNT relationship and map to the existing Audit structure; the physical Audit path and writer are not implemented. The operation changes the Firebase Authentication credential only. It does not change `uid`, `owner_user_id`, Crosswalk, `USER_ACCOUNT.account_lifecycle_status`, or any BrewMap coffee data.

## 3. Existing service core and required adapter boundary

The service core already exists at `tools/provisioning/src/auth-service.js`. Its current factory signature is `createAuthService({ auth, accountState, audit, aliasDomain })`. The following ports are the exact current dependency surface; Firebase/Firestore/Audit provider implementations are not present.

```ts
interface AuthPort {
  signInWithEmailAndPassword(input: { virtualEmail: string; password: string }): Promise<{ uid: string }>;
  getCurrentProviderUser(): Promise<{ uid: string } | null>;
  signOut(): Promise<void>;
  reauthenticateCurrentUser(input: { currentPassword: string }): Promise<void>;
  updateCurrentUserPassword(input: { newPassword: string }): Promise<void>;
}

interface AccountStatePort {
  // Internally resolve UID -> existing IdentityCrosswalk -> exactly one owner_user_id -> USER_ACCOUNT.
  getOwnAccountLifecycleStatus(input: { uid: string }): Promise<string>;
}

interface AuditPort {
  // Map the authenticated UID to existing actor/target references and append the existing logical event.
  appendPasswordChanged(input: { uid: string }): Promise<void>;
}
```

Current application-facing methods implemented by the core are `signInWithPassword()`, `signOut()`, and `changeOwnPassword()`. The previously proposed `getCurrentUser()` and `subscribeAuthState()`/session-restoration application APIs are not implemented in this file and remain a separate app-integration requirement.

Adapter obligations:

- Resolve the current Firebase Auth user internally. The UI must not receive or display the virtual email alias.
- Use Firebase Auth client SDK reauthentication and password-update operations for the current UID. Do not send passwords to a custom API, Firestore, an audit writer, or the Admin SDK for this user-initiated path.
- Pass the new password only after the calling application has run `validateUserPassword()`.
- Treat both password arguments as short-lived secrets. Never log, persist, serialize into generic request objects, include in analytics/crash reports, or include in error messages.
- Return normalized error codes only; never return a raw provider error object to a generic logger.
- Do not silently retry an ambiguous password-update result. Ask the user to sign in again or retry the explicitly initiated operation after the session state is re-established.

The current service-core call order is:

```text
User explicitly submits voluntary password-change form
  -> auth.getCurrentProviderUser()
  -> accountState.getOwnAccountLifecycleStatus({ uid })
       (adapter obligation: UID -> IdentityCrosswalk -> exactly one owner_user_id -> USER_ACCOUNT)
  -> allow only ACTIVE / PENDING_ACTIVATION
  -> compare new password and confirmation
  -> validateUserPassword(newPassword)
  -> auth.reauthenticateCurrentUser({ currentPassword })
  -> auth.updateCurrentUserPassword({ newPassword })
  -> audit.appendPasswordChanged({ uid })
  -> return PASSWORD_CHANGED or PASSWORD_CHANGED_AUDIT_PENDING
  -> UI clears all password fields; session handling remains adapter-dependent
```

The service calls the AccountState port before password policy validation and reauthentication. It does not directly query Crosswalk, USER_ACCOUNT, or Audit storage; those mappings are adapter responsibilities and remain unimplemented.

The 6–12 character limit is an application rule. A Firebase project-level password policy may also be configured to match it, but must not require uppercase, lowercase, numeric, or symbol composition. Do not enable force-upgrade-on-sign-in. Any project setting must be inspected and approved separately; it has not been changed or verified in this work.

## 4. Failure and user-message contract

| Condition | Internal result | User-facing handling |
|---|---|---|
| Provider-user lookup fails | `SESSION_UNAVAILABLE` | Stop the operation and ask the user to sign in again |
| No authenticated user | `UNAUTHENTICATED` | Ask the user to sign in again |
| `ACTIVATING`, inactive, `UNKNOWN`, missing, duplicate/conflicting Crosswalk mapping, or other non-allowed state | `ACCOUNT_NOT_ELIGIBLE` (adapter read/mapping failure currently normalizes to `ACCOUNT_STATE_UNAVAILABLE`) | Deny safely (fail closed); do not reveal internal account or mapping details |
| `PENDING_ACTIVATION` | Eligible if authenticated | Allow voluntary password change; lifecycle remains `PENDING_ACTIVATION` |
| New password outside 6–12 | `USER_PASSWORD_LENGTH_MUST_BE_6_TO_12` | Show the 6–12 character rule |
| Confirmation mismatch | `PASSWORD_CONFIRMATION_MISMATCH` | Ask the user to re-enter the two new-password fields |
| Current password rejected | `REAUTHENTICATION_FAILED` | Ask the signed-in user to check the current password |
| Recent sign-in required | `REAUTHENTICATION_REQUIRED` | Reauthenticate, then allow one explicit continuation |
| Provider throttling / `too-many-requests` | `AUTH_TEMPORARILY_THROTTLED` | Stop attempts and ask the user to try again later |
| Network error before password update is submitted (for example during reauthentication) | `NETWORK_ERROR` | Do not claim password change; allow only explicit continuation after connection recovery |
| Network or unknown provider result after update request | `PASSWORD_CHANGE_RESULT_UNKNOWN` | Do not claim success or automatically replay. Re-establish authentication and use the approved provider-specific result-check procedure before any user-initiated retry |
| Audit append fails after provider confirms update | `PASSWORD_CHANGED_AUDIT_PENDING` | Credential change remains successful; do not present a password-change failure or auto-submit again. Audit retry/recovery must remain inside the existing Audit structure and is not yet implemented |

For login itself, use one generic message for invalid ID/password combinations. Do not expose whether a user ID or virtual alias exists. The actual UI error mapping remains unimplemented.

## 5. Free security-control assessment at this baseline

| Control | Current status | Evidence / boundary |
|---|---|---|
| Login attempt limiting and delay | **Platform baseline only; project configuration unverified** | Firebase documents Auth quotas and recommends tightening the Identity Toolkit sign-in endpoint quota. No app-level counter, delay, or lockout exists in this repository. |
| Basic defense against repeated failures | **Platform baseline only; not project-tested** | Firebase Auth can return throttling errors such as `auth/too-many-requests`; there is no application-level repeated-failure policy in the current code. Do not claim a specific failed-login threshold. |
| TLS and safe password storage | **Provider capability; app integration unverified** | When Firebase Auth Email/Password is used, the managed provider handles password storage; Firebase documents its modified scrypt password hash. The current app has no active Auth flow, so end-to-end use is not verified. |
| Per-user data isolation | **Not implemented / not verified** | Provisioning models UID ↔ owner ID mapping, but no checked-in Firestore Rules configuration is present in the reviewed baseline. Mapping alone does not enforce data isolation. |
| Account-enumeration-resistant errors | **Provider setting; project state unverified; UI not implemented** | Firebase recommends email-enumeration protection. The actual project setting cannot be inferred from source code. A generic application message still needs implementation. |
| Plaintext password storage/logging prevention | **Partially implemented in provisioning layer; adapter boundary unverified** | Provisioning Request and audit record construction omit passwords and tests assert their omission. The temporary password is necessarily passed transiently to the injected Auth adapter; that adapter does not yet exist, so its logging/telemetry behavior is unverified. No general-user login/change-password code exists. |

Do not introduce paid Identity Platform features, general-user MFA, paid CAPTCHA, paid API gateways, or a paid custom server as part of this contract.

## 6. P0 trusted-adapter follow-up

| P0 item | Current code/design state | Required evidence before closure |
|---|---|---|
| Request Claim/Lease atomicity | Adapter obligation is documented and the orchestration calls `requests.claim()`; no real persistent adapter exists | Independent concurrent-claim test against the chosen atomic backend operation |
| Crosswalk two-way atomicity | UID and owner ID pre-check plus `createImmutablePair()` contract exist; no transactional adapter exists | Concurrent conflict tests proving both directions remain unique in the actual transaction |
| Master MFA verification boundary | `adminAuth.assertMasterMfa()` is a required interface; current test uses a mock proof string, not a real verifier | Trusted server-side proof verification, freshness/replay rules, and negative tests |
| Security Rules fail-closed | No Firestore Rules file or Rules deployment configuration is present in the reviewed repository baseline | Rules that deny by default and enforce authenticated UID-to-owner mapping, followed by independent rule tests |

These are implementation gaps, not approvals to add collections. Continue to use existing approved logical entities and storage areas. Any missing account-state or audit field must be referred to 02_4 rather than invented here.

## 7. Existing Audit event contract

02_4 confirms that successful password changes are recorded as `PASSWORD_CHANGED` in the existing Audit structure. This is a required success event, not an optional event. Record only the approved non-secret attributes allowed by the existing Audit schema. Never include current/new password, virtual email alias, ID/refresh token, credential object, or raw provider error. Do not add an Entity, Collection, or top-level data area. If the credential update succeeds but Audit append fails, report/reconcile `PASSWORD_CHANGED_AUDIT_PENDING` separately; do not describe the credential update as failed and do not attempt to roll it back.

## 10. 02_4 / 04 / 06_2 handoff

### 02_4 physical-design findings

- The logical authority remains existing `USER_ACCOUNT.account_lifecycle_status`; its physical Collection/Document path and field key are still unknown.
- The physical INACTIVE enum is not verified; do not treat logical examples as stored values.
- Audit's logical required fields are known, but physical path, document ID, field names and writer are not verified.
- Audit recovery is unresolved: use only verified existing idempotency/correlation support. No new outbox/queue/entity is authorized.
- UID → IdentityCrosswalk → exactly one owner_user_id → USER_ACCOUNT is the intended mapping; Firestore Rules and physical uniqueness enforcement remain unverified.

### 04 result mapping

Use `BM-04-D05-AUTH-UX-RESULT-MAPPING-20261127-001 v0.3` as the current mapping for service return values and error codes. Its key rule is that `PASSWORD_CHANGED_AUDIT_PENDING` is a successful credential change, not a password-change failure. Do not assert session retention or forced re-login before the Firebase Auth adapter is implemented and verified.

### 06_2 review scope

- Independently execute and report the new `auth-service.test.js` separately from the existing provisioning test suite.
- Keep Mock/unit tests distinct from provider integration tests; no Firebase Emulator or live services.
- Preserve BMN-TC-001~084 and existing Test Matrix. Do not create official Test IDs.
- Verify current code SHA `ad5fb6d7c688ef0b52e63cf545f293ee0dc4e3d6` and subsequent documentation commits separately.

## 8. 02_4 physical-design boundary and 04 result mapping

The latest 02_4 physical verification (`BM-02-D05-PHYSICAL-VERIFY-20261127-ALL007 v0.1`) confirms that the current source tree has no checked-in Firestore collection/document map, Firebase Auth adapter, AccountState persistence adapter, Audit writer, or Security Rules. Therefore:

- `USER_ACCOUNT.account_lifecycle_status` is a logical field only; its physical Collection/Document locator and field key remain unverified.
- The exact existing INACTIVE enum is not confirmed. `SUSPENDED`, `DISABLED`, `DELETION_PENDING`, and `DELETED` are examples in a logical category, not verified stored values. `UNKNOWN` is a fail-closed read/interpretation result, not a physical stored enum unless later proved otherwise.
- Existing Audit logical fields are `event_type=PASSWORD_CHANGED`, `actor_ref`, `target_account_ref`, `occurred_at`, `result=SUCCESS`, and `reason_code=USER_SELF_SERVICE`; `correlation_ref` is optional under the existing contract. Physical field mapping and append-only writer remain unverified.
- If Audit append fails after Auth success, use only an already-existing event ID/correlation/idempotency facility if verified. No Queue/Outbox/Entity may be added without 00_9 approval. If safe durable recovery is impossible, keep the internal pending status and escalate; never repeat the Auth password update.
- AccountState adapter must resolve UID → existing IdentityCrosswalk (exactly one owner) → existing USER_ACCOUNT. This link and per-user Firestore Rules enforcement are not implemented or verified.

The current 04 result-mapping addendum v0.3 is the UX reference for actual service outputs. It maps `PASSWORD_CHANGED` and `PASSWORD_CHANGED_AUDIT_PENDING` to password-change success, and `PASSWORD_CHANGE_RESULT_UNKNOWN` to an unresolved status with no automatic retry. The 04 mapping itself confirms that it did not run tests; 06_2 remains responsible for independent test results.

## 9. References

- Firebase Web password authentication and password policy: https://firebase.google.com/docs/auth/web/password-auth
- Firebase Web user management, password update, and reauthentication: https://firebase.google.com/docs/auth/web/manage-users
- Firebase Authentication limits: https://firebase.google.com/docs/auth/limits
- Firebase security checklist (sign-in endpoint quota and email-enumeration protection): https://firebase.google.com/support/guides/security-checklist
- Firebase password hash handling: https://firebase.google.com/docs/auth/admin/import-users
- Firestore Security Rules and per-user UID checks: https://firebase.google.com/docs/firestore/security/rules-conditions

---

**Implementation status at ALL-007: PARTIAL.** Provider-independent `auth-service.js` core and Mock test source exist. Firebase Auth adapter, account-state/Crosswalk adapter, existing Audit writer, app-level `getCurrentUser()`/auth-state restoration, login/password-change UI/controller, and Security Rules remain unimplemented or unverified. No Firebase Emulator, live Auth, Firestore operational data, Rules, Production, or PR merge action was performed.
