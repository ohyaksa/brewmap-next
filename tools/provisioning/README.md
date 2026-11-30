# BrewMap Admin Provisioning — Slice 1 foundation

This package is an isolated Node.js tool foundation for the approved administrator-only account provisioning boundary.

## Current scope

- Normalize general-user IDs as case-insensitive ASCII alphanumeric strings, 4–24 characters.
- Require exactly 6 characters for administrator-issued temporary passwords.
- Validate user-selected passwords as 6–12 characters; numeric-only values are permitted.
- Do not require a password change at first login; any recommendation message belongs to the UX layer.
- Build a deterministic virtual email alias only when an explicit alias domain is configured.
- Track an immutable provisioning request identifier.
- Validate provisioning state transitions.
- Enforce the logical UID ↔ owner_user_id one-to-one invariant before a trusted writer attempts a mapping.
- Provide a plan-only CLI.

## Safety boundary

**Production execution remains disabled.** The source now includes injectable Firebase Admin Auth and Firestore Repository adapters, but no Production project, service credential, application bootstrap, or privileged runtime composition is configured here. The adapters perform mutations only when explicitly supplied with a privileged SDK client. CI invokes them only against the `demo-brewmap-next` Auth and Firestore Emulators.

The `--execute` flag remains intentionally rejected. Any non-Emulator runtime still requires separately reviewed environment allowlisting, Master MFA/administrator authorization, credential handling, Audit persistence, recovery, physical locator evidence, and a distinct release approval.

Never place service-account JSON, private keys, passwords, tokens, or real user records in this repository.

## Requirements

- Node.js 20 or newer
- npm

## Local setup

From this directory:

```sh
npm install
npm test
```

Plan-only example (use an approved, service-controlled domain; the value below is illustrative only):

```sh
BREWMAP_AUTH_ALIAS_DOMAIN=auth.your-controlled-domain.tld npm run plan -- --plan --user-id User123
```

The plan command prints a normalized ID, deterministic alias, and a generated request ID. It does not connect to Firebase.

## Password policy (DEC-006)

- Temporary password: exactly 6 characters.
- User-selected password: 6–12 characters.
- Numeric-only passwords are permitted.
- No first-login password-change enforcement is implemented or required by this policy.
- General-user MFA and paid security services are out of scope.
- Password plaintext must never be stored in Provisioning Request, Audit, logs, CSV, or repository files. It is passed only to the trusted Auth adapter at account creation.
- This is a deliberately minimal policy for accounts that do not collect personal information. User-specific data isolation remains mandatory and must be enforced by server-side authorization rules.

## General-user password change status

The repository now contains a **provider-independent Auth service core** at `src/auth-service.js` and Mock-based test source at `test/auth-service.test.js`. The core currently implements `signInWithPassword()`, `signOut()`, and `changeOwnPassword()` against injected ports. It imports and invokes `validateUserPassword()` only during an explicit voluntary password-change request; ordinary sign-in does not invoke the new-password validator. The tests describe expected core behavior, but their execution result must be reported independently by 06_2.

The repository still does **not** contain a Firebase Auth SDK adapter, Firestore AccountState/Crosswalk adapter, existing Audit Event writer, app-level `getCurrentUser()`/auth-state restoration API, login/password-change UI/controller, or Security Rules. The service core is not a Firebase-connected or production-ready authentication feature. `aliasDomain` is a required factory input with no default; a runtime value may only come from a separately approved configuration. The literal value used in the test fixture is not an approved operating domain.

See [PASSWORD_CHANGE_CONTRACT.md](./PASSWORD_CHANGE_CONTRACT.md) for the password-policy and voluntary-change contract, and [AUTH_IMPLEMENTATION_BOUNDARY_ALL005.md](./AUTH_IMPLEMENTATION_BOUNDARY_ALL005.md) for service/adapter boundaries, status/error handling, Audit mapping, UX, and test plan. The authoritative source for account lifecycle semantics and the required `PASSWORD_CHANGED` Audit event is 02_4's logical contract `BM-02-D05-LOGICAL-CONTRACT-20261126-001 v0.3` and its D-05 addenda; in a conflict, the 02_4 contract prevails. Under the aligned contract, `ACTIVE` and `PENDING_ACTIVATION` permit voluntary password change; `ACTIVATING`, inactive, `UNKNOWN`, missing, or unreadable state deny it (fail closed). A pending account remains pending after password change.

ALL-007 physical verification confirms that the physical USER_ACCOUNT locator/field key, exact inactive enum, Audit writer/path/recovery, Crosswalk physical locator/uniqueness, and Security Rules enforcement remain unverified. Do not add any Entity/Collection/top-level area or Audit queue/outbox to fill these gaps.

## Trusted adapter contract (current implementation boundary)

The orchestration requires injected trusted adapters. In particular:

- `requests.claim({requestId, normalizedUserId, leaseOwner, leaseMs})` must atomically claim a request and reject concurrent claims; `release` must be lease-owner scoped.
- Derive Firebase Auth UID deterministically from the immutable Request ID using the versioned `bma1_` prefix and canonical UUIDv4 suffix. The expected UID is the provisioning retry identity.
- Read the existing Auth user by expected UID first, then verify its exact internal alias. If the alias exists under a different UID, fail closed; never adopt or rebind it.
- Create a new Auth user with documented `uid`, `email`, `password`, and `disabled: true` fields. After success or an ambiguous response, read back by the same expected UID; do not blindly create again.
- Do not use a `provisioningRequestId` custom metadata / custom-claims marker. The UID derivation is checked again by the Repository before its Firestore transaction.
- `ownerIds.getOrAllocateForRequest({requestId, normalizedUserId})` must be idempotent for the same request.
- `crosswalk.createImmutablePair` must atomically enforce uniqueness in both UID and owner_user_id directions. The in-memory pre-check is not a substitute for transactional uniqueness.
- `adminAuth.assertMasterMfa` must verify a fresh, server-verifiable Master MFA proof; a caller-supplied boolean is not sufficient.
- Account lifecycle is separate from processing status: `PENDING_ACTIVATION -> ACTIVATING -> ACTIVE`. Auth is created disabled and enabled only after Crosswalk creation and the ACTIVATING transition.
- `audit.append` must be append-only and enforce its own actor/field allowlist. The current factory excludes password/token fields but is not a persistence control.

These are adapter obligations, not yet implemented Firebase guarantees. No adapter implementation is present in this repository slice.

## Pending before live provisioning

1. 00_9-approved alias namespace/domain recorded in configuration.
2. Master MFA enforcement and recovery procedure implemented and reviewed.
3. Trusted local operator authentication and OS credential storage selected.
4. Server-side account lifecycle and audit record contracts aligned with 02.
5. Firestore transaction/uniqueness implementation for both Crosswalk directions.
6. Saga recovery and reconciliation procedures.
7. Rules access-call budget validated against the actual ruleset.
8. 06 test traceability and approved test execution.

## Compatibility

No existing BrewMap application files, entities, collections, localStorage keys, CSV formats, or deployed Firebase settings are changed by this package.
