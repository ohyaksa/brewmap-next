# BM Next existing Google principal bootstrap readiness — 2026-12-05

Status: candidate preflight / no production writer / no permissions change.

## Evidence and boundary
- Main cf39404c; user screenshot on 2026-12-05 (00_24 reply 076) shows actual owner-only Runtime diagnostic READ_VERIFIED / identity crosswalk missing. This proves authenticated UID, live account lookup, service-account OAuth and one document read; it does not prove an empty entire database or write readiness.
- PR #37 exact head 0aaded2a99361e1f4c7172e9451375a967b04d6f: approved v1 HMAC design, three approved paths, required non-null internal_alias; alias domain and operational key custody remain unapproved. Its existing lifecycle describes creation/enable of a disabled email/password Auth account, not adoption of an already-enabled Google principal.
- Main user-account-actor-binding.mjs uses deterministic reads and exact UID reverse pointer, checks unique actor binding and persisted status "active" (DEC 2026-12-01). The existing write mode explicitly permits demo Emulator only.
- PR #32 exact head 9b231664d22b7a9fe63dc092f9d2223d6cdae09d implements single-profile Local Actor Store; it is unmerged. The current Main does not wire that store into the browser bootstrap. Existing actual local Actor presence is unknown; do not generate a replacement ID if an existing snapshot can be recovered.
- Current service account has Cloud Datastore Viewer; Rules deny-all and runtime feature flags false. Keep them unchanged for this PR.

## Implemented in this PR
Pure trusted-server v1 allocator and known-answer tests. ASCII D-05 normalization and exact HMAC-SHA-256 message, NUL separator, canonical Base64URL output. The minimum 32-byte explicit key input is a proposed conservative implementation constraint, not an approved operational key format or a key generation step. No environment access, runtime route, credential storage, account writes, alias or account creation.

## Proposed first-owner registration flow — requires explicit contract/operational review before use
1. Preserve the already authenticated Google principal. No new Firebase Auth user, password, alias credential, user disabling, or email change. Verify owner intent and privileged administrator authority separately; the temporary diagnostic UID allowlist alone is NOT Master/MFA authority.
2. Set a stable admin-selected canonical_user_id (4–24 ASCII alphanumeric, normalized lowercase), not derived from email or UID. Resolve the existing required internal_alias contract explicitly. Options: approved reserved alias domain with a non-login reference for existing Google principals, or a versioned nullable/provider-aware field amendment. Neither is approved here. Do not invent a domain.
3. Establish HMAC key custody, version, backup/restore and access separation. Use the approved canonical allocator. No key in repository/chat/logs. Never derive owner ID directly from UID or actor ID.
4. Before any write, read exact UID crosswalk and deterministic account, inspect reverse uniqueness and conflicts. Retrieve/backup the existing local actor snapshot if present; preserve ID exactly. If absent, separately authorize the first issuance via approved Local Actor Store. Never assume a new device is a new Actor.
5. Candidate existing-principal onboarding contract: create-only USER_ACCOUNT, IdentityCrosswalk and provisioning receipt/request using approved paths and native timestamps in one transaction; same request and identity replay returns existing result; any mismatch or partial state fails closed. The existing seven-state D-05 and lifecycle progression must be reconciled with the fact that this Google account is already enabled; do not falsely record AUTH_CREATED or invoke enable/disable. Exact transition and receipt contract requires review before implementation.
6. Bind Actor through the existing resolver/one-to-one invariant; preserve exact local ID and active person status. Separate privileged bootstrap from normal runtime. Require production-equivalent emulator proof (existing UID unchanged, same-request replay, concurrent contenders, conflict zero-write, failed transaction atomicity, read-back of full trusted resolver, backup and recovery). No direct console manual document fabrication.
7. Review the minimum IAM write permission set for the eventual narrowly scoped server/admin action; no delete, Owner, Editor, Firebase Admin or Rules relaxation by default. Validate rollback and data protection before enabling any operation. Remove temporary diagnostic allowlist after live confirmation.
8. Only after read-back full identity proof, prepare catalog and private history import with reviewed manifests and deterministic migration/replay, then enable actual calculation/session/result flows separately.

## Blockers and decisions
- Existing-Google-principal sidecar lifecycle and internal_alias treatment are not finalized in the inspected contracts.
- Actual local actor presence/backup, canonical ID selection and HMAC operational custody are not yet verified.
- Production writes and key issuance not performed. No schema alteration, account creation, permission grant, data migration or deployment by this PR.
