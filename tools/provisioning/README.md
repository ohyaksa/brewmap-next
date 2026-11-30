# BrewMap Admin Provisioning — Slice 1 foundation

This package is an isolated Node.js foundation for the administrator-only account provisioning boundary. It separates the provider-independent orchestration core from trusted Firestore and Auth adapters.

## Current implementation scope

- Normalize general-user IDs as case-insensitive ASCII alphanumeric strings, 4–24 characters.
- Require exactly 6 characters for administrator-issued temporary passwords.
- Validate user-selected passwords as 6–12 characters; numeric-only values are permitted.
- Build a deterministic virtual email alias only when an explicit alias domain is configured.
- Use immutable provisioning request IDs.
- Preserve the declared provisioning Request state machine.
- Use a typed, fenced Firestore Provisioning Repository for Demo Emulator execution:
  - T0: create/read USER_ACCOUNT + nested REQUESTED Request atomically.
  - T1: claim / lease / generation fencing.
  - A1: record AUTH_CREATED + UID using a fenced transaction.
  - T2: create immutable Crosswalk + USER_ACCOUNT.auth_uid + Request CROSSWALK_CREATED atomically.
  - T3: PENDING_ACTIVATION → ACTIVATING; after Auth enable confirmation, ACTIVE + COMPLETED + Parent lock/lease release atomically.
  - PARTIAL / RESPONSE_UNKNOWN fenced transitions, nonterminal release, and trusted-reconciliation-only FAILED.
- Keep Auth provider calls outside retryable Firestore transaction callbacks.
- Provide a plan-only CLI.

## Safety boundary

**Live execution remains disabled.** The Firestore Repository implementation is exercised only with the Demo Firestore Emulator project `demo-brewmap-next`. It does not authorize Production Firebase writes or initialize a production Firebase Admin/Auth SDK adapter.

The `--execute` flag remains rejected. Before live use, the system still needs separately approved runtime configuration, production HMAC key custody, trusted Auth SDK adapter, Master authorization/MFA, audit persistence, Security Rules/IAM, operational recovery and independent acceptance.

Never place service-account JSON, private keys, HMAC key bytes, passwords, tokens, real Auth UIDs, or real user records in this repository.

## Requirements

- Node.js 20 or newer
- npm

## Local setup and tests

From this directory:

```sh
npm install
npm test
```

Demo Firestore Emulator command used by the Repository workflow:

```sh
npx --yes firebase-tools@14.22.0 emulators:exec \
  --only firestore \
  --project demo-brewmap-next \
  --config tools/provisioning/firebase.emulator.json \
  "npm --prefix tools/provisioning test"
```

The Emulator fixture uses synthetic identifiers and a synthetic injected owner allocator. It is not a production HMAC allocator or account provisioning configuration.

Plan-only example:

```sh
BREWMAP_AUTH_ALIAS_DOMAIN=auth.your-controlled-domain.tld npm run plan -- --plan --user-id User123
```

The domain above is illustrative only. No production Alias Domain has been approved.

## Password policy (DEC-006)

- Temporary password: exactly 6 characters.
- User-selected password: 6–12 characters.
- Numeric-only passwords are permitted.
- No first-login password-change enforcement is implemented or required by this policy.
- General-user MFA and paid security services are out of scope.
- Password plaintext must never be stored in Provisioning Request, Audit, logs, CSV, or repository files. It is passed only to the trusted Auth adapter at account creation.
- This is a deliberately minimal policy for accounts that do not collect personal information. User-specific data isolation remains mandatory and must be enforced by server-side authorization rules.

## General-user password change status

The repository also contains a **provider-independent Auth service core** at `src/auth-service.js` and Mock-based test source at `test/auth-service.test.js`. The core currently implements `signInWithPassword()`, `signOut()`, and `changeOwnPassword()` against injected ports. It invokes `validateUserPassword()` only during an explicit voluntary password-change request; ordinary sign-in does not invoke the new-password validator.

That separate Auth service core is not connected to the Demo Provisioning Repository or a Firebase Auth SDK. The package still does not contain a production Firebase Auth SDK adapter, general-user AccountState/Crosswalk authorization adapter, existing Audit Event writer, app-level `getCurrentUser()` / auth-state restoration API, login/password-change UI/controller, or Security Rules. This is not a production-ready login or account-management feature.

See [PASSWORD_CHANGE_CONTRACT.md](./PASSWORD_CHANGE_CONTRACT.md) for the password-policy and voluntary-change contract, and [AUTH_IMPLEMENTATION_BOUNDARY_ALL005.md](./AUTH_IMPLEMENTATION_BOUNDARY_ALL005.md) for service/adapter boundaries, status/error handling, Audit mapping, UX and test plan. The authoritative source for account lifecycle semantics and the required `PASSWORD_CHANGED` Audit event is 02_4's logical contract `BM-02-D05-LOGICAL-CONTRACT-20261126-001 v0.3` and its D-05 addenda; in a conflict, the 02_4 contract prevails. Under the aligned contract, `ACTIVE` and `PENDING_ACTIVATION` permit voluntary password change; `ACTIVATING`, inactive, `UNKNOWN`, missing, or unreadable state deny it (fail closed). A pending account remains pending after password change.

## Typed Repository adapter boundary

The Provisioning Orchestrator uses one typed Repository boundary instead of arbitrary Request `get()/save()` and independent Crosswalk pre-read/write calls.

Required operations:

- `createOrReadRequest({canonicalUserId, internalAlias, requestId})`
- `claim({ownerUserId, requestId, leaseOwnerId, leaseMs})`
- `recordAuthCreated({ownerUserId, requestId, leaseOwnerId, claimGeneration, authUid})`
- `persistAuthUidAndCrosswalk({ownerUserId, requestId, leaseOwnerId, claimGeneration, authUid})`
- `transitionLifecycle({ownerUserId, requestId, leaseOwnerId, claimGeneration, expectedStatus, nextStatus})`
- `recordRecoverableFailure({ownerUserId, requestId, leaseOwnerId, claimGeneration, expectedStatus, nextStatus, safeErrorCode})`
- `release({ownerUserId, requestId, leaseOwnerId, claimGeneration})`
- `markFailed({ownerUserId, requestId, leaseOwnerId, expectedGeneration, safeErrorCode})`

The original five Sidecar Repository operations remain. `markFailed()` is a separate required terminal operation. `recordAuthCreated()` and `recordRecoverableFailure()` are the 00_11 implementation adapter addendum for the existing §8 state/transaction requirements; they add no physical fields or collections.

The owner_user_id allocator is injected as a trusted server dependency and runs before the retryable transaction. The Demo tests use only a synthetic deterministic allocator. No HMAC key material is stored in source or Firestore.

- `auth.createUser()`, `auth.findByEmail()` and `auth.setDisabled()` are external Auth operations and must remain outside Firestore transaction callbacks.
- Master MFA is verified once before T0; do not re-run MFA inside transaction callbacks.
- `release()` clears only the current lease tuple. The active request lock remains until terminal completion or definitive FAILED.
- `markFailed()` requires trusted server-side reconciliation proof. It is not a generic exception handler.
- The final `ACTIVATING → ACTIVE` transaction also writes Request `COMPLETED` and releases the Parent active request lock / lease atomically.

## Pending before live provisioning

1. Separately approve and configure the production Alias Domain.
2. Complete trusted production HMAC key custody, rotation, access and allocator wiring.
3. Implement and review the Firebase Auth SDK adapter, including immutable request marker lookup and enable-state reconciliation.
4. Implement trusted administrator authentication, fresh Master MFA verification and credential handling.
5. Implement the existing approved Audit Event writer and recovery procedures.
6. Confirm Security Rules, server IAM and least-privilege access budgets.
7. Complete Saga recovery, lease renewal/expiry and operator reconciliation procedures.
8. Complete 06_3 independent Unit / Demo Emulator acceptance on exact PR HEADs.
9. Do not connect live accounts until every blocker is closed by 00_11.

## Compatibility

No existing BrewMap application files, entities, collections, localStorage keys, CSV formats, or deployed Firebase settings are changed by this package. BM-SDB Schema v1.1.0 and DB Design v2.4 remain unchanged.
