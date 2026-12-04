# BM-00 — Host Create Pending Store account scope contract

- Document ID: BM-00-HOST-CREATE-PENDING-STORE-ACCOUNT-SCOPE-20261201-001
- Date: 2026-12-01 (Asia/Seoul)
- Status: Draft implementation contract; exact-HEAD CI and review pending
- Related: DEC-12B, BM-00 Actor Master single-source resolver, Identity Sidecar v1.0.1 DRAFT, PR #75
- Protected baseline: BM-SDB Schema v1.1.0 / DB Design v2.4 unchanged

## 1. Problem

The initial Pending Store used one shared browser IndexedDB database name for every signed-in account. Its object store was keyed by logical `sessionId`, and `listRecoverable()` returned every PREPARED / SUBMITTED record in that database.

The Pending Store record intentionally has no authenticated UID, `owner_user_id`, `owner_actor_id`, or other owner claim. Consequently, the local store could not prove which account owned a pending record and had no safe account filter.

## 2. Contract alignment

This change preserves the approved decisions:

- DEC-12B: Host Create replay identity remains logical `sessionId` + exact canonical mapped BrewSession record + verified shared HostSessionGate. `operationId` remains correlation-only; it is not changed into a global idempotency key.
- Identity Sidecar: Firebase Auth UID maps through the immutable IdentityCrosswalk to `owner_user_id`; USER_ACCOUNT remains the account authority.
- Actor resolver: authenticated UID, Crosswalk, USER_ACCOUNT, Actor ownership and Actor status must be verified through the authoritative composite resolver before cloud HostSession writes.
- Local Actor ID, Firebase Auth UID, `owner_user_id`, and `owner_actor_id` remain distinct identifiers.
- No new Firestore collection, field, entity, outbox, or side ledger is introduced.
- BM-SDB Schema v1.1.0 and DB Design v2.4 remain unchanged.

## 3. Approved implementation approach for this PR

### 3.1 Local database namespace

Each Pending Store instance is bound to the exact Firebase Auth UID captured from the current authenticated session.

- New database name: `brewmap-host-operations-v2-{sha256-hex}`.
- Namespace input uses a versioned domain separator plus the exact Auth UID. Firebase Auth UID validation follows its 1–128 character contract; no Firestore document-ID/path restriction is imposed because the UID is not used as a Firestore document ID.
- Only the SHA-256 namespace hash appears in the IndexedDB database name. The raw UID is not written into the record or Host Create request payload.
- The existing object store name and pending record fields remain unchanged.
- The account namespace is local browser storage organization only; hashing is not encryption and does not make IndexedDB a security boundary.

### 3.2 Live session guard

The factory requires:
- `authUid`: exact captured Firebase Auth UID for this store instance.
- `getAuthenticatedUid()`: synchronous adapter that returns the current Firebase Auth UID from the live Auth SDK state.

All public reads, writes, recovery listing and state transitions compare the live UID with the captured UID. A mismatch, signed-out state, or unavailable Auth context fails closed with `HOST_CREATE_AUTH_SCOPE_CHANGED` or `HOST_CREATE_AUTH_CONTEXT_UNAVAILABLE`.

The application must create a new Store instance when the Auth UID changes and must not reuse the previous instance for a different user. An old instance cannot read, mutate, or list pending entries after its live Auth UID changes.

### 3.3 Server identity remains authoritative

The local namespace does not claim account ownership and is not sent to the server.

- `authUid` is not added to `sessionDraft` or `requestPayload`.
- `owner_user_id` and `owner_actor_id` are not accepted from client payloads.
- Host Create must still derive owner identity from the verified server-side Auth UID → IdentityCrosswalk → USER_ACCOUNT → authoritative Actor resolver chain.
- The local hash is not accepted as proof of identity, authorization, ownership, or Actor binding.

## 4. Legacy unscoped IndexedDB records

The former database `brewmap-host-operations` has no proven Auth UID / Owner mapping on its records.

Therefore this change:
- does not read legacy unscoped records into any account namespace;
- does not assign those records to the currently signed-in user;
- does not delete or overwrite the legacy database;
- leaves the prior database intact for a separately reviewed recovery/migration decision.

Automatic migration is unsafe because it would require guessing which account created each pending record. A future recovery process must prove ownership before attaching a legacy record to an account.

## 5. Required tests

- Constructor requires a valid Auth UID and a live UID provider.
- Account A and account B create distinct IndexedDB namespaces.
- Account B cannot read or list account A's PREPARED / SUBMITTED records.
- The same account can close/reopen its store and recover its own SUBMITTED record.
- A stale Store fails closed on logout and account switch for get / prepare / markSubmitted / markCommitted / listRecoverable.
- The same account can resume its own pending work after re-authentication.
- Raw Auth UID and owner identifiers do not appear in stored record fields or request payload.
- Legacy unscoped records remain untouched and are never auto-assigned.
- Existing PREPARED → SUBMITTED → COMMITTED transitions, canonical payload fingerprint, DEC-12B changed-payload conflict, and operationId correlation-only behavior remain unchanged.

## 6. Scope and limitations

- This contract is for local browser Pending Store isolation only.
- It is not a Production Identity/Actor physical mapping, Rules, IAM or server authorization approval.
- `tools/host-session-client/src/firebase-auth-pending-store.mjs` now provides a narrow Firebase Modular SDK composition helper. It captures `auth.currentUser.uid` only after Auth initialization and supplies a live getter that reads `auth.currentUser` on each Store operation.
- The composition helper reuses `assertFirebaseAuthUidDocumentId()` from the existing Identity Sidecar adapter, so client-side UID preflight matches the server's exact 1–128 code-point, well-formed, Firestore single-segment contract. The lower-level local namespace factory still accepts opaque 1–128 character values; the Firebase composition layer applies the stricter identity-sidecar rule because the server uses UID as the deterministic Crosswalk document ID.
- The current PR #75 branch has no Host Create UI call site to wire; this helper is the approved client-side seam, not a full application integration or HTTP route.
- Browser multi-tab, actual device storage quota, browser restart and physical Galaxy recovery acceptance remain separate tests.
- The code is restricted to a Draft branch and automated tests. No Production Firebase, schema, Rules, indexes, IAM, data, migration, merge, or deployment operation is authorized.

## 7. Current implementation status

- Separate Auth-UID-derived IndexedDB namespace: implemented in the fix branch.
- Live Auth UID guard: implemented in the fix branch.
- Account A/B and stale-session regression tests: added.
- Firebase Modular SDK `auth.currentUser` composition helper: implemented; unit test added for Auth-not-ready, invalid Sidecar UID, account switch, account isolation and same-account recovery.
- CI exact-HEAD result for the Firebase composition helper: pending.
- Independent review and browser physical acceptance: pending.
