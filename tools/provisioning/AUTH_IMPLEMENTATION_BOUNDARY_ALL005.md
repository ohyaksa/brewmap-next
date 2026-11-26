# D-05 General User Authentication and Voluntary Password Change — Implementation Boundary

- Instruction: `BM-00-REQ-20261127-ALL-005`
- Decision: `BM-00-DEC-20261126-006 v0.1`
- Repository baseline: `95b2df607d902adca245379a5730f8649d7ae21d`
- Executable-code baseline: `4233d41869d1280664ebea3914f4b2994ea33038`
- Status: **ALL-007 reviewed: provider-independent Auth service core and Mock test source exist; Firebase/DB/Audit/UI adapters remain unimplemented**
- Follow-up alignment: `BM-00-REQ-20261127-ALL-006`
- Current instruction: `BM-00-REQ-20261127-ALL-007`
- Latest document baseline: `575aa3a7a280103394b0ff2d900036574e33e84c`
- Latest code baseline: `ad5fb6d7c688ef0b52e63cf545f293ee0dc4e3d6`
- Auth service blob: `9866aba01c54664422f134bcc46816251a36484d`
- Auth test blob: `7aca0c5ebd5adc0e8e0edb0e73131afaa793f1e2`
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

The repository contains a provider-independent service core and Mock-test source only. This does not mean Firebase Auth, Firestore, Audit persistence, UI, or production login/password-change functionality is connected.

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

The following remains the intended application-facing contract. At code HEAD `ad5fb6d7`, only `signInWithPassword()`, `signOut()`, and `changeOwnPassword()` are implemented in the provider-independent core. `getCurrentUser()` and `subscribeAuthState()`/session restoration are not yet implemented by this file.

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

The adapter receives only the UID obtained from `auth.getCurrentProviderUser()` inside the service core. Internally it must resolve UID → existing `IdentityCrosswalk` → exactly one `owner_user_id` → existing `USER_ACCOUNT`, then read `USER_ACCOUNT.account_lifecycle_status`. It must not accept a caller-supplied owner ID as authority. Missing, duplicate, conflicting, inaccessible, malformed, or unavailable mapping/state must fail closed. The physical Collection/Document path, field key, and exact persisted inactive enum remain unconfirmed under the 02_4 ALL-007 physical verification; do not invent them. `UNKNOWN` is a fail-closed interpretation result unless a current physical schema proves it is a stored value.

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

1. Resolve the current authenticated provider user via `auth.getCurrentProviderUser()`. If lookup throws, the current implementation returns `SESSION_UNAVAILABLE`; if no user/UID exists, it returns `UNAUTHENTICATED`.
2. Call `accountState.getOwnAccountLifecycleStatus({ uid })`. The adapter must resolve UID → existing IdentityCrosswalk (exactly one owner) → USER_ACCOUNT before returning the authoritative lifecycle status. An adapter read error currently normalizes to `ACCOUNT_STATE_UNAVAILABLE`.
3. Allow only `ACTIVE` and `PENDING_ACTIVATION`. Any other, missing, null, empty, or unrecognized status returns `ACCOUNT_NOT_ELIGIBLE`. A `PENDING_ACTIVATION` password change must not transition the account to `ACTIVE`.
4. Compare new password and confirmation. If unequal, return `PASSWORD_CONFIRMATION_MISMATCH`.
5. Call `validateUserPassword(newPassword)` at this point only. Accept 6–12 characters; numeric-only is allowed.
6. Call `reauthenticateCurrentUser({currentPassword})`.
7. If reauthentication succeeds, call `updateCurrentUserPassword({newPassword})`.
8. Only after the provider confirms success, call `audit.appendPasswordChanged({ uid })`. The Audit adapter must map the UID through existing identity/account references and append `PASSWORD_CHANGED` in the existing Audit structure. The current logical required fields are `event_type`, `actor_ref`, `target_account_ref`, `occurred_at`, `result=SUCCESS`, and `reason_code=USER_SELF_SERVICE`; `correlation_ref` is optional if already supported. The physical field mapping/writer is not present.
9. Clear all password values from UI/controller memory after success, cancellation, or failure.

No first-login forced change, periodic forced change, general-user MFA, or paid identity feature is introduced.

## 5. Failure, retry, and unknown-result contract

| Condition | Internal result | Required handling |
|---|---|---|
| Invalid user ID/password on sign-in | `INVALID_CREDENTIALS` | One generic message; no account enumeration |
| Sign-in network failure | `NETWORK_ERROR` | Do not describe as invalid credentials; verify Auth state before allowing protected access |
| Auth state not initialized | `AUTH_STATE_PENDING` | Wait for provider restoration; do not treat as signed out prematurely |
| Provider user lookup fails during change | `SESSION_UNAVAILABLE` | Stop and ask the user to sign in again |
| No authenticated user during change | `UNAUTHENTICATED` | Ask user to sign in |
| Account `ACTIVATING`, inactive, or `UNKNOWN` | `ACCOUNT_NOT_ELIGIBLE` | Deny change; do not guess or fall back to client cache |
| AccountState adapter cannot read/resolve lifecycle state | `ACCOUNT_STATE_UNAVAILABLE` | Fail closed; do not change password; adapter must not fall back to client data |
| IdentityCrosswalk missing/duplicate/conflicting | Adapter must fail closed; current service normalizes adapter throws to `ACCOUNT_STATE_UNAVAILABLE` | No owner inference; block password change and protected access |
| New password invalid | `USER_PASSWORD_LENGTH_MUST_BE_6_TO_12` | Show the 6–12 character rule |
| Confirmation mismatch | `PASSWORD_CONFIRMATION_MISMATCH` | Keep form open and ask for correction |
| Current password rejected | `REAUTHENTICATION_FAILED` | No automatic retry; user may explicitly re-enter current password |
| Provider requires recent sign-in | `REAUTHENTICATION_REQUIRED` | Reauthenticate explicitly; then permit one continuation |
| Provider throttling | `AUTH_TEMPORARILY_THROTTLED` | Stop repeated attempts and ask user to wait |
| Network failure before provider call | `PASSWORD_CHANGE_NOT_SUBMITTED` | User may explicitly retry after connection recovery |
| Network failure / timeout after update request | `PASSWORD_CHANGE_RESULT_UNKNOWN` | Do not claim success or blindly replay. Re-establish authentication and use a separately approved Provider result-check procedure; current core has no result-resolution API |
| Audit append fails after provider confirms password changed | `PASSWORD_CHANGED_AUDIT_PENDING` | Credential change remains successful. Report the Audit failure separately and reconcile the non-secret event under the existing Audit recovery contract; do not roll back the credential or claim password-change failure |

Do not retry credential mutation automatically after an ambiguous provider response. A repeated password update may be unsafe or confusing; require a user-visible recovery step.

## 6. Existing Audit event

02_4 v0.3 and its ALL-007 physical verification confirm that every successful password change must be represented in the existing Audit structure using event `PASSWORD_CHANGED`, with no secret fields and no new Audit entity/collection. The logical required fields are listed above; the physical writer and field mapping are not present in the repository.

Required logical event attributes from 02_4 (physical names/path still unverified):
- `event_type = PASSWORD_CHANGED`
- `actor_ref` (existing safe reference)
- `target_account_ref` (existing USER_ACCOUNT reference)
- `occurred_at`
- `result = SUCCESS`
- `reason_code = USER_SELF_SERVICE`
- `correlation_ref` only if an existing correlation field is already supported

Never include:
- current or new password
- virtual email alias
- ID token, refresh token, credential object, or provider error object
- password length or password content

No event is written for a failed reauthentication or a rejected policy validation. If Audit is unavailable after the provider confirms the credential update, the service returns `PASSWORD_CHANGED_AUDIT_PENDING`. Use only an existing verified event ID/correlation/idempotency facility for Audit-only retry. The current physical Audit schema and durable recovery mechanism are unknown; do not invent a queue/outbox/collection or repeat the Auth password update. Escalate for 00_9 decision if durable recovery cannot be achieved within existing structures.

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

04 has published `BM-04-D05-AUTH-UX-ADDENDUM-20261127-001 v0.2` and the ALL-007 result-code mapping `BM-04-D05-AUTH-UX-RESULT-MAPPING-20261127-001 v0.3`. The v0.3 mapping is the controlling screen-state reference for the actual outputs of `auth-service.js`: `PASSWORD_CHANGED` and `PASSWORD_CHANGED_AUDIT_PENDING` both produce a password-change success screen; the latter is internal Audit-pending only. `PASSWORD_CHANGE_RESULT_UNKNOWN` is unresolved, not a confirmed success or failure, and no automatic retry is allowed. Keep session persistence/re-login message undecided until the Provider adapter is implemented and tested.

## 8. Expected implementation file list (planning only)

The exact repository frontend structure is not yet established; these are proposed logical file responsibilities, not approved paths or created files.

| Candidate file / module | Responsibility | Expected change |
|---|---|---|
| `tools/provisioning/src/auth-service.js` | Provider-independent `createAuthService()` core: `signInWithPassword`, `signOut`, `changeOwnPassword` | Exists (core only; blob `9866aba01c54664422f134bcc46816251a36484d`) |
| Future Firebase Auth adapter module (path not yet approved) | Implement the injected `auth` port using Firebase Web SDK; keep virtual alias internal | Not implemented |
| Future AccountState adapter module (path not yet approved) | UID → existing IdentityCrosswalk → exactly one owner_user_id → USER_ACCOUNT lifecycle lookup | Not implemented; physical path/enum unconfirmed |
| Existing login HTML/CSS/JS module | Login form and state rendering | Modify after 04 approval |
| Existing account/settings HTML/CSS/JS module | Voluntary password-change form and feedback | Modify after 04 approval |
| Existing Audit adapter/module | Map UID to current actor/target references and append `PASSWORD_CHANGED` using existing Audit fields | Not implemented; physical path/writer/recovery unconfirmed |
| Existing application bootstrap | Initialize Auth state listener before protected application routing | Modify |
| `tools/provisioning/test/auth-service.test.js` | Mock tests for the provider-independent core | Exists (blob `7aca0c5ebd5adc0e8e0edb0e73131afaa793f1e2`); execution result pending 06_2 |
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

## 10. ALL-007 source, physical-schema, and independent-test boundary

The requested code HEAD `ad5fb6d7c688ef0b52e63cf545f293ee0dc4e3d6` is the current branch HEAD. Compared with document HEAD `575aa3a7a280103394b0ff2d900036574e33e84c`, exactly two files were added: `tools/provisioning/src/auth-service.js` and `tools/provisioning/test/auth-service.test.js` (2 commits ahead, 0 behind). No Firebase adapter or physical DB writer was added in that compare.

02_4's ALL-007 physical verification reports the following are not evidenced in the current source tree: USER_ACCOUNT physical locator/field key; existing inactive stored enum; Audit physical path/document ID/field mapping/writer; Audit idempotency/recovery; Crosswalk physical locator/uniqueness and Security Rules path/enforcement. It explicitly prohibits treating examples as confirmed physical enum values or adding a new Audit queue/outbox.

04's result mapping v0.3 directly reviewed the current service source and distinguishes service success `status` from thrown `error.code`. It confirms `PASSWORD_CHANGED_AUDIT_PENDING` must be displayed as password-change success, not failure. It also records that 04 did not execute tests.

06_2 must independently execute and report `auth-service.test.js` separately from the existing provisioning suite, with no Firebase Emulator/live services. Preserve BMN-TC-001~084 and the existing Test Matrix; no official Test IDs are added by this work.

## 11. Approval gates

Before implementation:
1. 02_4 confirms the exact inactive enum and final Audit schema compatibility.
2. 04 finalizes and reports the UX addendum, preserving UX v0.3.
3. 06_2 completes the independent document review of the baseline and this addendum.
4. 00_9 approves the implementation file mapping and code scope.

**Implementation status at ALL-007: PARTIAL.** The provider-independent service core and Mock test source exist. The Firebase Auth adapter, AccountState/Crosswalk adapter, Audit writer, `getCurrentUser()`/auth-state restoration API, UI/controller, physical Firestore mapping, and Security Rules remain unimplemented or unverified. No Emulator, real Auth account change, operational Firestore write, Rules deployment, Production deployment, or PR merge occurred.
