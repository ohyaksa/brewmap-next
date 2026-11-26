# BrewMap Admin Provisioning — Slice 1 foundation

This package is an isolated Node.js tool foundation for the approved administrator-only account provisioning boundary.

## Current scope

- Normalize general-user IDs as case-insensitive ASCII alphanumeric strings, 4–24 characters.
- Build a deterministic virtual email alias only when an explicit alias domain is configured.
- Track an immutable provisioning request identifier.
- Validate provisioning state transitions.
- Enforce the logical UID ↔ owner_user_id one-to-one invariant before a trusted writer attempts a mapping.
- Provide a plan-only CLI.

## Safety boundary

**Live execution is disabled.** This package does not initialize Firebase Admin, create Auth users, write Firestore documents, change Security Rules, or migrate existing data.

The `--execute` flag is intentionally rejected. A later implementation must add a separately reviewed trusted execution adapter, explicit environment allowlisting, MFA/administrator authorization, credential handling, audit persistence, and failure recovery before live use.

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
