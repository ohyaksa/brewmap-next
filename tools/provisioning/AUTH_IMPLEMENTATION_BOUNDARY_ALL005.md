# D-05 General User Authentication and Voluntary Password Change — Implementation Boundary

- Instruction: `BM-00-REQ-20261127-ALL-005`
- Decision: `BM-00-DEC-20261126-006 v0.1`
- Repository baseline: `95b2df607d902adca245379a5730f8649d7ae21d`
- Executable-code baseline: `4233d41869d1280664ebea3914f4b2994ea33038`
- Status: **Design consolidation, corrected by ALL-006 — no implementation authorization**
- Follow-up alignment: `BM-00-REQ-20261127-ALL-006`
- Authority: `BM-02-D05-LOGICAL-CONTRACT-20261126-001 v0.3` is authoritative for lifecycle state and Audit semantics. This document consolidates service/adapter boundaries; `PASSWORD_CHANGE_CONTRACT.md` is the supporting password policy and flow contract. In conflicts, 02_4 v0.3 prevails and the discrepancy is reported to 00_9.
- PR #1: remain Draft and unmerged

## 1. Scope and preservation

This addendum consolidates the confirmed 02_4 account-state contract, the available 04 UX baseline, and the prior 05_4 password-change contract.

Preserve:
- 02_4 logical model v0.3 and its 9 top-level data areas.
- 04 existing UX baseline v0.3 and S0–S8 application flow.
- Existing administrator-issued general-user ID and deterministic internal virtual email alias.
- No public self-registration.
- No first-login forced password change.
- No general-user MFA, paid authentication feature, paid server, or paid service.
- No new Collection, Entity, or top-level data area.
- No Firebase Emulator, live Auth account issuance, Firestore operational writes, Rules deployment, Production deployment, or PR merge.

This document is a design boundary, not a claim of implemented login or password change.

## 2. Authoritative account state contract (02_4)

Authoritative reference: existing `USER_ACCOUNT.account_lifecycle_status`.

| State | Meaning for this flow | May sign in? | May change own password? |
|---|---|---:|---:|
| `ACTIVE` | Account activated | Yes, subject to authentication success | Yes |
| `PENDING_ACTIVATION` | Account provisioned but activation not completed | Follow existing login/account policy; do not infer activation | Yes, if authenticated; changing password does not activate account |
| `ACTIVATING` | Activation transition in progress | Do not infer permission from this state | No |
| Inactive | Account disabled/suspended/otherwise inactive per 02_4 enum | No | No |
| `UNKNOWN` / missing / read failure | State cannot be authoritatively established | Fail closed | No |

The exact persisted inactive enum/value must remain the value defined by 02_4; this document does not invent one.

A successful password change updates only the Firebase Authentication credential. It must not modify `USER_ACCOUNT.account_lifecycle_status`, UID, `owner_user_id`, Crosswalk, Purchase Records, Coffee Notes, Brew Sessions, or other BrewMap data.

## 3. Authentication service contract

The application-facing service owns workflow and policy. The Firebase Auth adapter owns provider-specific operations. The account-state adapter reads the existing authoritative account-state field. The 02_4 v0.3 contract is authoritative; neither this document nor the supporting password contract may redefine its entity, field, enum semantics, or Audit event.

### 3.1 Application-facing methods

Proposed contract signatures (not existing code):

```ts
type AuthUser = {
  uid: string;
  userId: string; // normalized application user ID, not an email address
};

interface AuthService {
  signInWithPassword(input: {
    userId: string;
    password: string;
  }): Promise<AuthUser>;

  getCurrentUser(): Promise<AuthUser | null>;

  subscribeAuthState(
    listener: (user: AuthUser | null) => void
  ): () => void;

  signOut(): Promise<void>;

  changeOwnPassword(input: {
    currentPassword: string;
    newPassword: string;
    confirmNewPassword: string;
  }): Promise<void>;
}
```

`subscribeAuthState()` restores the UI session from Firebase Auth's persisted session state and reports the current user after provider initialization. The unsubscribe function must be called when the owning UI/controller is disposed. Do not persist a password, virtual alias, or raw ID token in application storage to restore the session; let Firebase Auth manage its own session persistence.

### 3.2 Firebase Auth adapter

The low-level provider adapter is responsible for Firebase-specific calls and error normalization. It must not decide UX policy or write BrewMap domain records.

```ts
interface FirebaseAuthAdapter {
  signInWithEmailPassword(input: {
    virtualEmail: string;
    password: string;
  }): Promise<{ uid: string }>;

  getCurrentProviderUser(): Promise<{
    uid: string;
    virtualEmail: string;
  } | null>;

  subscribeProviderAuthState(
    listener: (providerUser: { uid: string; virtualEmail: string } | null) => void
  ): () => void;

  signOut(): Promise<void>;

  reauthenticateCurrentUser(input: {
    currentPassword: string;
  }): Promise<void>;

  updateCurrentUserPassword(input: {
    newPassword: string;
  }): Promise<void>;
}
```

The virtual email is an internal provider credential identifier. It must be constructed/resolved within a trusted application boundary from the normalized administrator-issued user ID and the already-approved alias domain. It must never be returned to a UI component, shown as a user's email address, logged, or persisted in application-owned storage. No alias domain is selected or approved by this document.

### 3.3 Account-state adapter

```ts
interface AccountStateAdapter {
  getOwnAccountLifecycleStatus(input: {
    uid: string;
  }): Promise<"ACTIVE" | "PENDING_ACTIVATION" | "ACTIVATING" | "INACTIVE" | "UNKNOWN">;
}
```

The adapter must resolve the authenticated UID to the existing 02_4 account record and read `USER_ACCOUNT.account_lifecycle_status`. It must not accept a caller-supplied UID or owner ID as authority. Missing, duplicate, inaccessible, malformed, or unavailable state is treated as `UNKNOWN`. The exact inactive enum mapping must be supplied by 02_4's schema.

## 4. Method responsibilities and call order

### 4.1 `signInWithPassword()`

1. Accept administrator-issued user ID and password from the login form.
2. Normalize the user ID using the existing approved ID normalization rule.
3. Resolve the internal virtual email alias using the approved domain configuration.
4. Call Firebase Auth Email/Password sign-in through the low-level adapter.
5. Return only UID and normalized application user ID to the application.
6. Map invalid user ID/password to a generic login error; do not reveal whether an account exists.
7. Do not call `validateUserPassword()` during login. Existing passwords that do not satisfy the new-password length rule must not be blocked by this validator.

### 4.2 `getCurrentUser()` and authentication-state restoration

- Wait until Firebase Auth has completed initial state restoration before reporting the initial state.
- Return `null` when signed out; otherwise return only UID and normalized application user ID.
- The UI must not interpret a restored Auth session as proof that the account lifecycle is `ACTIVE`. Sensitive/domain data access remains subject to the existing server-side authorization contract.
- Do not copy provider ID tokens, passwords, or virtual aliases into localStorage, sessionStorage, IndexedDB, logs, analytics, or application request snapshots.

### 4.3 `signOut()`

- Delegate to Firebase Auth sign-out.
- Clear in-memory UI state and password form state.
- Do not delete account records, Crosswalk, or BrewMap data.

### 4.4 `changeOwnPassword()`

Only invoke this method after the user explicitly chooses Change password and submits the form.

1. Resolve the current authenticated user. If absent, return `UNAUTHENTICATED`.
2. Read the authoritative `USER_ACCOUNT.account_lifecycle_status` by the authenticated UID.
3. Allow only `ACTIVE` and `PENDING_ACTIVATION`. Deny `ACTIVATING`, inactive, missing, unknown, or unreadable state. A `PENDING_ACTIVATION` password change must not transition the account to `ACTIVE`.
4. Compare new password and confirmation. If unequal, return `PASSWORD_CONFIRMATION_MISMATCH`.
5. Call `validateUserPassword(newPassword)` at this point only. Accept 6–12 characters; numeric-only is allowed.
6. Call `reauthenticateCurrentUser({currentPassword})`.
7. If reauthentication succeeds, call `updateCurrentUserPassword({newPassword})`.
8. Only after the provider confirms success, append the required `PASSWORD_CHANGED` success event to the existing Audit structure, using only fields permitted by the 02_4 Audit contract. This event is mandatory under the existing contract; it does not create a new Entity or Collection.
9. Clear all password values from UI/controller memory after success, cancellation, or failure.

No first-login forced change, periodic forced change, general-user MFA, or paid identity feature is introduced.

## 5. Failure, retry, and unknown-result contract

| Condition | Internal result | Required handling |
|---|---|---|
| Invalid user ID/password on sign-in | `INVALID_CREDENTIALS` | One generic message; no account enumeration |
| Auth state not initialized | `AUTH_STATE_PENDING` | Wait for provider restoration; do not treat as signed out prematurely |
| No authenticated user during change | `UNAUTHENTICATED` | Ask user to sign in |
| Account `ACTIVATING`, inactive, or `UNKNOWN` | `ACCOUNT_NOT_ELIGIBLE` | Deny change; do not guess or fall back to client cache |
| Account-state read network error | `ACCOUNT_STATE_UNAVAILABLE` | Fail closed; do not change password |
| New password invalid | `USER_PASSWORD_LENGTH_MUST_BE_6_TO_12` | Show the 6–12 character rule |
| Confirmation mismatch | `PASSWORD_CONFIRMATION_MISMATCH` | Keep form open and ask for correction |
| Current password rejected | `REAUTHENTICATION_FAILED` | No automatic retry; user may explicitly re-enter current password |
| Provider requires recent sign-in | `REAUTHENTICATION_REQUIRED` | Reauthenticate explicitly; then permit one continuation |
| Provider throttling | `AUTH_TEMPORARILY_THROTTLED` | Stop repeated attempts and ask user to wait |
| Network failure before provider call | `PASSWORD_CHANGE_NOT_SUBMITTED` | User may explicitly retry after connection recovery |
| Network failure / timeout after update request | `PASSWORD_CHANGE_RESULT_UNKNOWN` | Do not claim success or blindly replay. Re-establish authentication and verify by explicit sign-in with the new credential; if unsuccessful, allow a deliberate retry |
| Audit append fails after provider confirms password changed | `PASSWORD_CHANGED_AUDIT_PENDING` | Credential change remains successful. Report the Audit failure separately and reconcile the non-secret event under the existing Audit recovery contract; do not roll back the credential or claim password-change failure |

Do not retry credential mutation automatically after an ambiguous provider response. A repeated password update may be unsafe or confusing; require a user-visible recovery step.

## 6. Existing Audit event

02_4 v0.3 confirms that every successful password change is represented in the existing Audit structure using event `PASSWORD_CHANGED`, with no secret fields and no new Audit entity/collection. This is a required success event, not conditional on optional Audit support.

Candidate minimum event attributes, subject to the existing Audit schema:
- event: `PASSWORD_CHANGED`
- actor: authenticated UID / existing actor reference
- target: same authenticated account reference
- occurredAt
- result: success

Never include:
- current or new password
- virtual email alias
- ID token, refresh token, credential object, or provider error object
- password length or password content

No event is written for a failed reauthentication or a rejected policy validation. If Audit is temporarily unavailable after Firebase confirms the credential update, use the existing Audit recovery contract; do not invent a new queue/collection.

## 7. 04 UX flow alignment

Preserve 04 UX baseline v0.3 and S0–S8. Authentication remains the entry boundary for S0; do not restructure the coffee workflow.

### Login screen

Use the approved general-user login concept:
1. Title: `BrewMap 사용자 로그인`
2. Administrator-issued account guidance
3. User ID
4. Password with show/hide control
5. Login action
6. Account-not-issued guidance
7. Password-forgotten guidance
8. Master login transition

Do not expose the internal virtual email alias and do not add public registration.

### Signed-in account settings and voluntary change

1. User completes ordinary login and reaches the existing application.
2. User opens account settings from the existing signed-in account area.
3. A separate `비밀번호 변경` action is available.
4. Selecting it opens fields for current password, new password, and new password confirmation.
5. User can cancel or leave the screen without changing the password; normal app use continues.
6. The new-password length rule is shown at the point of voluntary change.
7. Success state confirms that the password changed.
8. Error state distinguishes correctable validation errors from authentication/network/account-state failures without revealing account existence or provider internals.

No first-login forced change, mandatory interruption, general-user MFA, paid authentication, or UI code is authorized in this phase.

The detailed screen labels, navigation placement within the signed-in shell, and final 04 UX addendum v0.2 are not included in the source materials available to this 05_4 review. The flow above records the minimum required behavior and remains subject to reconciliation with 04's final addendum before UI implementation.

## 8. Expected implementation file list (planning only)

The exact repository frontend structure is not yet established; these are proposed logical file responsibilities, not approved paths or created files.

| Candidate file / module | Responsibility | Expected change |
|---|---|---|
| `public/js/auth/auth-service.js` | `signInWithPassword`, `getCurrentUser`, `subscribeAuthState`, `signOut`, `changeOwnPassword` orchestration | New |
| `public/js/auth/firebase-auth-adapter.js` | Firebase Auth SDK calls, alias resolution, provider error normalization | New |
| `public/js/auth/account-state-adapter.js` | Read existing `USER_ACCOUNT.account_lifecycle_status` by authenticated UID | New |
| Existing login HTML/CSS/JS module | Login form and state rendering | Modify after 04 approval |
| Existing account/settings HTML/CSS/JS module | Voluntary password-change form and feedback | Modify after 04 approval |
| Existing Audit adapter/module | Emit `PASSWORD_CHANGED` with allowlisted non-secret fields | Modify only if existing schema requires it |
| Existing application bootstrap | Initialize Auth state listener before protected application routing | Modify |
| Existing auth unit tests | Service and adapter contract tests | New/extend |
| Existing test matrix | Map scenarios to existing test IDs only | Update traceability, not ID namespace |

Do not create these paths blindly. Before implementation, inspect the actual app structure and map each responsibility to the established source layout.

## 9. Test plan (after separate implementation approval)

Do not run tests merely for this documentation-only change. After code implementation, 06_2 must independently review and test:

### Unit tests
- ID normalization and internal alias resolution; alias never returned to UI.
- Login does not call `validateUserPassword()`.
- `getCurrentUser()` returns null/user correctly after initial Auth restoration.
- Sign-out clears UI state but does not delete user/domain data.
- `changeOwnPassword()` invokes validator only after explicit submit.
- Password lengths 5/6/12/13 and numeric-only.
- Confirmation mismatch prevents reauthentication and update.
- Account status: ACTIVE/PENDING allowed; ACTIVATING/inactive/UNKNOWN/read failure denied.
- Reauthentication failure prevents update.
- Update success writes only the non-secret Audit event.
- Failure/unknown-result handling does not blindly retry.

### Mock Auth/controller tests
- Login screen accepts existing credentials without a forced change.
- User can skip/cancel password change and continue.
- Voluntary change UI submits current/new/confirmation only after explicit action.
- Success, validation, authentication, account-state, throttling, and network errors map to correct user messages.
- Captured logs, audit payloads, analytics, and generic request objects contain no password, virtual alias, or token.

### Integration tests (future, separately authorized)
- Actual Firebase Auth adapter behavior, including session restoration, reauthentication, and update.
- Actual account-state read and Audit integration.
- No Firebase Emulator or live service testing under this instruction.

Preserve BMN-TC-001~084 and the existing Test Matrix. Do not create new official Test IDs without 00_9 approval.

## 10. 06_2 review boundary

At the ALL-006 starting HEAD `66b745da47cd8e41db6482baf93119a538d873b3`, the earlier ALL-004 password contract incorrectly allowed password change only for `ACTIVE`. ALL-006 corrects that error: `ACTIVE` and `PENDING_ACTIVATION` are allowed; `ACTIVATING`, inactive, `UNKNOWN`, missing, and unreadable states are denied (fail closed). The exact persisted inactive enum remains the 02_4 schema authority and is not invented here.

The 06_2 independent review of the ALL-006 follow-up commits is pending and must be reported separately. This instruction does not authorize execution tests for documentation-only changes.

## 11. Approval gates

Before implementation:
1. 02_4 confirms the exact inactive enum and final Audit schema compatibility.
2. 04 finalizes and reports the UX addendum, preserving UX v0.3.
3. 06_2 completes the independent document review of the baseline and this addendum.
4. 00_9 approves the implementation file mapping and code scope.

**Implementation status: NOT IMPLEMENTED.** This document only consolidates contracts and a proposed implementation/test plan. No source code, UI, Auth adapter, Firestore record, Rules, or live Firebase configuration has been changed.
