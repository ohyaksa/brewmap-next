# General User Password Change Contract

- Status: **Design contract; not implemented**
- Original instruction: `BM-00-REQ-20261126-ALL-004`
- Alignment instruction: `BM-00-REQ-20261127-ALL-006`
- Contract authority: `BM-02-D05-LOGICAL-CONTRACT-20261126-001 v0.3` (02_4)
- Consolidated implementation boundary: `AUTH_IMPLEMENTATION_BOUNDARY_ALL005.md`, as corrected by ALL-006
- Precedence: the 02_4 v0.3 logical contract governs account-state and Audit semantics; this file is a supporting password-policy/flow contract; the ALL005 boundary consolidates application/adapter responsibilities. In a conflict, follow 02_4 and record the discrepancy for 00_9.
- Decision basis: `BM-00-DEC-20261126-006 v0.1`
- Reviewed code baseline: `4233d41869d1280664ebea3914f4b2994ea33038`
- Scope: design only for the existing Firebase Authentication Email/Password direction
- Explicit exclusions: Firebase Emulator, live Auth accounts, Firestore writes, Security Rules deployment, production deployment, and PR merge

## 1. Existing implementation finding

The reviewed repository contains no implemented general-user sign-in or password-change flow.

- `public/index.html` is the Firebase Hosting starter page. The Auth state listener is a commented example, not an active listener.
- No application call to `signInWithEmailAndPassword`, `reauthenticateWithCredential`, or `updatePassword` was found.
- `tools/provisioning/src/password-policy.js` exports `validateUserPassword()`, but the current application/service code does not import or call it. Its current consumer is the unit-test file.
- `tools/provisioning` is an isolated administrator provisioning package. It has injected provisioning adapters, not a general-user session/Auth adapter.

Therefore, the validator is a policy utility only. It is not evidence that login or password change is implemented.

## 2. Voluntary password-change flow

The future application must follow this sequence:

1. **Sign-in remains unchanged.** Never call `validateUserPassword()` during ordinary login. Do not block login because a current password is outside the new 6–12 character rule.
2. Show a separate **Change password** action in the signed-in user's account/settings area. Do not force a change on first login and do not interrupt normal use with a mandatory prompt.
3. Start the change operation only after the user explicitly selects that action and submits the form.
4. Require an authenticated current user. The UI accepts the current password, new password, and confirmation of the new password. Keep the virtual Auth email alias internal; do not display it as the user's email address.
5. Read the authoritative existing `USER_ACCOUNT.account_lifecycle_status` defined by 02_4. Permit voluntary password change only for `ACTIVE` and `PENDING_ACTIVATION`. Deny `ACTIVATING`, the existing inactive state, `UNKNOWN`, missing state, or read failure (fail closed). `PENDING_ACTIVATION` remains pending; password change must not activate the account. The exact persisted inactive enum remains unconfirmed until 02_4 supplies it. Do not create a new collection or data area.
6. Confirm that the two new-password fields match, then call `validateUserPassword(newPassword)`. The accepted range is 6–12 characters; numeric-only passwords are allowed. No composition rule is added.
7. Reauthenticate the current user with the existing credential, then call Firebase Auth `updatePassword`. Firebase requires a recent sign-in for password changes; reauthentication is the supported recovery path.
8. Report success only after the provider operation succeeds. Clear password form state after success or cancellation.

After Firebase confirms the credential update, record the existing Audit event `PASSWORD_CHANGED` under the 02_4 contract. The operation changes the Firebase Authentication credential only. It does not change `uid`, `owner_user_id`, Crosswalk, `USER_ACCOUNT.account_lifecycle_status`, or any BrewMap coffee data.

## 3. Required Auth Adapter boundary

No implementation exists yet. The following is the proposed client-side port; names are contractual examples, not existing methods:

```ts
interface GeneralUserAuthAdapter {
  getCurrentUser(): Promise<{
    uid: string;
    isAuthenticated: true;
  } | null>;

  reauthenticateCurrentUser(input: {
    currentPassword: string;
  }): Promise<void>;

  updateCurrentUserPassword(input: {
    newPassword: string;
  }): Promise<void>;
}
```

Adapter obligations:

- Resolve the current Firebase Auth user internally. The UI must not receive or display the virtual email alias.
- Use Firebase Auth client SDK reauthentication and password-update operations for the current UID. Do not send passwords to a custom API, Firestore, an audit writer, or the Admin SDK for this user-initiated path.
- Pass the new password only after the calling application has run `validateUserPassword()`.
- Treat both password arguments as short-lived secrets. Never log, persist, serialize into generic request objects, include in analytics/crash reports, or include in error messages.
- Return normalized error codes only; never return a raw provider error object to a generic logger.
- Do not silently retry an ambiguous password-update result. Ask the user to sign in again or retry the explicitly initiated operation after the session state is re-established.

The application-level call order is:

```text
User explicitly selects Change password
  -> verify authenticated session and ACTIVE account state
  -> compare new password and confirmation
  -> validateUserPassword(newPassword)
  -> auth.reauthenticateCurrentUser({ currentPassword })
  -> auth.updateCurrentUserPassword({ newPassword })
  -> show success; clear form state
```

The 6–12 character limit is an application rule. A Firebase project-level password policy may also be configured to match it, but must not require uppercase, lowercase, numeric, or symbol composition. Do not enable force-upgrade-on-sign-in. Any project setting must be inspected and approved separately; it has not been changed or verified in this work.

## 4. Failure and user-message contract

| Condition | Internal result | User-facing handling |
|---|---|---|
| No authenticated user | `UNAUTHENTICATED` | Ask the user to sign in again |
| `ACTIVATING`, inactive, `UNKNOWN`, missing, or unreadable account state | `ACCOUNT_NOT_ELIGIBLE` / `ACCOUNT_STATE_UNAVAILABLE` | Deny safely (fail closed); do not reveal account existence to another ID |
| `PENDING_ACTIVATION` | Eligible if authenticated | Allow voluntary password change; lifecycle remains `PENDING_ACTIVATION` |
| New password outside 6–12 | `USER_PASSWORD_LENGTH_MUST_BE_6_TO_12` | Show the 6–12 character rule |
| Confirmation mismatch | `PASSWORD_CONFIRMATION_MISMATCH` | Ask the user to re-enter the two new-password fields |
| Current password rejected | `REAUTHENTICATION_FAILED` | Ask the signed-in user to check the current password |
| Recent sign-in required | `REAUTHENTICATION_REQUIRED` | Reauthenticate, then allow one explicit continuation |
| Provider throttling / `too-many-requests` | `AUTH_TEMPORARILY_THROTTLED` | Stop attempts and ask the user to try again later |
| Network or unknown provider result after update request | `PASSWORD_CHANGE_RESULT_UNKNOWN` | Do not claim success or automatically replay. Re-establish authentication and verify the credential before any user-initiated retry |
| Audit append fails after provider confirms update | `PASSWORD_CHANGED_AUDIT_PENDING` | Credential change remains successful; distinguish audit failure and reconcile using the existing Audit recovery contract; do not roll back |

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

## 8. 02_4 and 06_2 handoff

### 02_4 questions

- Confirm the authoritative existing source for account lifecycle status and the meaning of `ACTIVE`, `PENDING_ACTIVATION`, `ACTIVATING`, disabled, and unknown states.
- Confirm that user-initiated password change is a Firebase Auth credential operation, not a Firestore domain-data update.
- Confirm failure semantics for reauthentication failure, provider throttling, network ambiguity, and unknown lifecycle state.
- Decide whether an existing Audit contract records only a non-secret password-change event. Do not add a collection or top-level data area.
- Preserve the 02_4 v0.3 baseline; record any agreement as a separate addendum.

### 06_2 review scope

- Review this contract against the source baseline and preserve existing Test IDs and Test Matrix.
- Separate policy unit tests from UI/controller tests and provider/Auth-adapter integration tests.
- A future mock-auth test must prove ordinary login never invokes the password validator and is not blocked when a password change is skipped.
- A separate voluntary-change test must prove the validator runs only after explicit submit, rejects lengths 5 and 13, accepts 6 and 12 and numeric-only values, and only then calls reauthentication/update.
- Test error mapping and ensure captured logs, audit records, and request payloads contain no password values.
- No Firebase Emulator is authorized by this instruction.

## 9. References

- Firebase Web password authentication and password policy: https://firebase.google.com/docs/auth/web/password-auth
- Firebase Web user management, password update, and reauthentication: https://firebase.google.com/docs/auth/web/manage-users
- Firebase Authentication limits: https://firebase.google.com/docs/auth/limits
- Firebase security checklist (sign-in endpoint quota and email-enumeration protection): https://firebase.google.com/support/guides/security-checklist
- Firebase password hash handling: https://firebase.google.com/docs/auth/admin/import-users
- Firestore Security Rules and per-user UID checks: https://firebase.google.com/docs/firestore/security/rules-conditions

---

**Implementation status: NOT IMPLEMENTED.** This document records a proposed contract only. No application login flow, password-change UI/API, general-user Auth adapter, live Firebase setting, Security Rules, or database collection was created or changed.
