# BM-00 — Host Manual Start Session ID Issuance Contract Proposal

- Document ID: BM-00-HOST-SESSION-ID-ISSUANCE-20261130-001
- Version: 0.1 APPROVED (2026-12-01)
- Owner: 00 BrewMap integrated operations
- Date: 2026-11-30 (Asia/Seoul)
- Status: **APPROVED by the BrewMap user on 2026-12-01 — implementation authorized**
- Related: PR #20 HostSessionAuthority, PR #38 Identity Sidecar / HostSession preparation, PR #60 BrewSession physical locator Option A
- Baselines: BM-SDB Schema v1.1.0 / DB Design v2.4 unchanged

## 1. Purpose

Define who creates the logical `sessionId` and `operationId` used by Host Manual Start, and how those identifiers survive retries, app restarts, and uncertain network outcomes.

This proposal is separate from PR #60. PR #60 implements the approved physical mapping:

`sessionId === brew_session_id === Firestore documentId`

It does not issue IDs. This proposal does not change that mapping, the database schema, the HostSessionGate model, or the HostSessionAuthority transaction contract.

## 2. Confirmed source findings

The following are source-backed findings from the inspected repository revisions:

1. PR #20 `HostSessionAuthority.createBrewSession({ sessionId, operationId, sessionDraft })` requires the caller to provide both IDs. It validates them as non-empty, unpadded strings; it does not generate either ID.
2. The PR #20 README explicitly says the caller must hold stable IDs for retries.
3. PR #38 / the HostSession HTTP proposal treats `sessionId` and `operationId` as request inputs, but the candidate Host Create route is not implemented or approved.
4. The current `public/index.html` is still the Firebase Hosting setup placeholder. No app-level Manual Start flow or Session ID issuer is present in the inspected PR #60 tree.
5. No `crypto.randomUUID`, Session ID generator, or Manual Start issuance implementation was found in the inspected repository search.
6. PR #60 Option A makes a supplied logical Session ID the exact Firestore document ID after validation. It does not guarantee that the caller generates globally unique IDs.

**Historical finding at proposal authoring:** authoritative Host Manual Start ID issuance and durable client-side retry state were not implemented in the source inspected at that time. The current implementation status is recorded in Section 13; this historical source finding is not the current repository status.

## 3. Responsibility boundary — recommended

### 3.1 Issuer

Approved issuer: **the trusted Host Manual Start application boundary on the client**, immediately after the user confirms a new Manual Start and before any Host Create network request.

The client may generate opaque logical identifiers. It must never choose or supply owner identity. Auth UID, owner_user_id, actor_id, owner_actor_id and ownerScopeId continue to be derived only by the trusted server-side identity / persistence path.

Approved generation:
- `sessionId = "bs_" + crypto.randomUUID()`
- `operationId = "op_" + crypto.randomUUID()`

Requirements:
- Use a cryptographically secure UUIDv4 implementation from the platform CSPRNG (Web Crypto `crypto.randomUUID()` in a supported secure context, or an explicitly reviewed equivalent).
- Do not use `Math.random()`, timestamps alone, counters alone, device IDs, Local Actor IDs, or user-entered values.
- Generate a new pair only for a genuinely new user-intended Session creation.
- Keep `sessionId` and `operationId` distinct. Do not overload one value for both roles.
- The generated values are identifiers, not authentication credentials or proof of ownership.

Why client-side generation is preferred for the current architecture:
- HostSessionAuthority already accepts caller-supplied IDs.
- It avoids inventing an unapproved ID-allocation service, new server endpoint, new persistent mapping entity, or new database field.
- The exact ID can be persisted locally before the first network attempt and reused unchanged.
- The current Host Create HTTP proposal already anticipates receiving both values from the caller.

UUIDv4 uniqueness is probabilistic, not a mathematical guarantee. The estimated collision probability remains negligible for the expected personal BrewMap scale, but the persistence layer must still fail closed on an existing ID with a different owner or payload. It must never overwrite or silently adopt a conflicting record.

### 3.2 Server responsibilities

The trusted server / persistence path must:
- Validate both IDs before transaction entry.
- Resolve ownership only from the verified Firebase ID Token and the approved identity mapping; never from client-provided owner fields.
- Enforce create-only physical uniqueness at `brew_sessions/{sessionId}` under approved Option A.
- Apply the approved DEC-12B Host Create rule: the logical `sessionId` plus the exact canonical mapped BrewSession payload and verified owner determine semantic replay; the existing common HostSessionGate must also be verified in the same transaction.
- Treat `operationId` as a required correlation identifier, not the Host Create idempotency key. Under DEC-12B, the same Session ID and same canonical payload may replay even when a retry carries a different operationId.
- Return a conflict for an existing Session ID with a different canonical payload or verified owner. Never overwrite or silently adopt a conflicting record.
- Never silently generate a replacement ID after a conflict.

The server is not required to maintain a separate ID allocator or ID mapping collection under this proposal.

## 4. Durable pending-create record

Before the first Host Create request, the client must persist a pending operation locally.

Recommended storage: an IndexedDB-backed Host operation store (or a future approved durable client-store abstraction with equivalent transaction and restart guarantees). This is client operational state, **not** a new BM-SDB entity or Firestore collection.

Minimum logical record:

| Field | Purpose |
|---|---|
| `recordVersion` | Local record format version |
| `sessionId` | Stable logical BrewSession ID |
| `operationId` | Stable request-correlation ID retained for retry / diagnostics; not the Host Create semantic idempotency key |
| `requestPayload` | Exact canonical request payload needed for replay |
| `payloadFingerprint` | Detect accidental payload mutation locally |
| `state` | PREPARED / SUBMITTED / COMMITTED |
| `createdAt` | Client diagnostic timestamp; not authoritative server time |
| `lastAttemptAt` | Client diagnostic timestamp; not authoritative server time |

Storage rules:
1. Persist the complete pending record successfully before sending the first network request.
2. Do not persist Auth tokens, refresh tokens, passwords, owner identifiers, or other credentials in this record.
3. Do not use the client timestamp for Timer elapsed-time authority or server commit time.
4. Store the exact immutable request payload or an equivalent lossless representation. A retry must not reconstruct a semantically different payload from mutable UI state.
5. If local persistence fails, do not send Host Create. Surface a recoverable local-storage error.
6. On app restart, load pending PREPARED / SUBMITTED operations and offer deterministic recovery; do not silently discard them.
7. Do not create a second pending Host Create while the same user-intended creation is unresolved.

At proposal authoring, this store was not yet implemented. It is now implemented as an IndexedDB-backed, Auth-UID-scoped pending store; see Section 13. Additional retention, cross-device recovery and backup behavior remain outside this approval.

## 5. State machine and retry semantics

### 5.1 New Manual Start

1. User explicitly confirms a new Manual Start.
2. Generate one `sessionId` and one `operationId`.
3. Construct and validate the immutable Host Create request.
4. Persist the pending record as PREPARED.
5. Only after successful persistence, submit Host Create.
6. On request dispatch, mark SUBMITTED.
7. On a verified committed or exact-replay response, mark COMMITTED and transition to the returned Session.

### 5.2 Retry after timeout, disconnect, app suspension, or process restart

If the outcome is unknown:
- Reuse the exact same `sessionId`.
- Reuse the exact same `operationId`.
- Reuse the exact same request payload and payload fingerprint.
- Do not generate a new pair.
- Do not assume that a timeout means the server did not commit.
- Let the server's existing DEC-12B Host Create transaction return the committed result as a semantic replay (same Session ID + same canonical payload + same verified owner + valid Gate), or a conflict.

If the server confirms that no commit occurred and the same operation can safely be retried, retry the same request. A new ID pair is permitted only after the prior operation is definitively resolved as not committed / abandoned and the user explicitly starts a new Session.

### 5.3 App restart recovery

On startup:
- Read pending PREPARED / SUBMITTED records from durable local storage.
- Revalidate the record version, ID format, and payload fingerprint.
- If the record is intact, retry the exact request after authentication is re-established.
- If the record is corrupt or the payload fingerprint differs, do not submit it; preserve it for diagnostics and show a recovery error.
- If the server reports exact replay, treat it as successful recovery.
- If the server reports an idempotency conflict, do not overwrite, regenerate, or automatically create a replacement Session.

A local record cannot guarantee recovery after the user clears site data, uninstalls the app, or loses the device. Cross-device recovery would require a separately approved server-side operation lookup / idempotency design; it is out of scope here.

## 6. Identifier validation contract

Both IDs must be validated before Firestore transaction entry. For `sessionId`, apply the PR #60 Option A Firestore document-ID constraints without rewriting the value.

Required validation:
- Type is string; value is non-empty and has no leading or trailing whitespace.
- Valid Unicode scalar sequence; reject unpaired UTF-16 surrogates.
- UTF-8 encoded length is at most 1,500 bytes.
- Reject `/`, `.`, and `..`.
- Reject Firestore-reserved IDs matching `__.*__`.
- Reject any value that cannot be represented as one Firestore document path segment.
- Do not trim, lowercase, normalize Unicode, hash, encode, or otherwise transform a supplied ID.
- Generated `bs_<UUIDv4>` and `op_<UUIDv4>` values are ASCII and remain well below the byte limit.

For `operationId`, apply a similarly strict canonical opaque-ID validator and a documented maximum length. The exact operationId storage/field constraints must match the existing idempotency implementation; do not assume that the Session document ID rule alone defines the operationId contract.

Validation failure must produce zero Firestore transaction entries and zero writes.

## 7. Concurrency and collision handling

- A UI-level single-flight guard prevents repeated taps from creating multiple pending records for one user action.
- Durable local storage must enforce one active pending Host Create for the same user-intended action.
- Firestore create-only semantics at the deterministic `brew_sessions/{sessionId}` path are the final collision/uniqueness guard.
- If the document already exists:
  - Same canonical payload + same verified owner + valid existing Gate: return semantic replay, even if the retry's operationId differs.
  - Different canonical payload or verified owner: return a conflict; do not overwrite.
- Two independent devices can generate different UUIDv4 IDs. The probability of accidental collision is negligible but not zero.
- No global counter, sequential allocator, or cross-device ID registry is introduced.

## 8. Alternatives considered

| Option | Advantages | Disadvantages | Disposition |
|---|---|---|---|
| Client CSPRNG UUIDv4 + durable pending record | Fits existing caller-supplied API; no new backend allocator/schema; restart retry is straightforward | Device-local recovery only; probabilistic uniqueness | **Recommended** |
| Trusted server issues ID before Host Create | Central issuance and potential cross-device recovery | Requires an issuer endpoint, durable request-key mapping, transaction/idempotency design, runtime wiring and likely new persistence semantics | Defer unless cross-device recovery becomes a requirement |
| Firestore auto-ID | Native random ID generation | Does not by itself solve stable retry/restart recovery; requires ID to be obtained and durably retained before create; current Option A expects logical ID to be the document ID | Not selected |
| Timestamp / counter / Local Actor-derived ID | Simple | Predictable, collision-prone, device-scoped, or violates identity separation | Reject |

## 9. Required acceptance and regression tests

1. CSPRNG unavailable: fail closed; no weak-random fallback and no network request.
2. New Manual Start generates exactly one Session ID and one operation ID.
3. Double tap / concurrent submit uses one pending operation and sends no duplicate create with new IDs.
4. Local persistence completes before the first network request.
5. Timeout after server commit: retry uses identical IDs and payload and receives exact replay.
6. Timeout before server commit: retry uses identical IDs and payload and commits once.
7. App restart with PREPARED / SUBMITTED record: recovery uses identical IDs and payload.
8. App restart with corrupt / changed payload fingerprint: zero network request.
9. Local storage unavailable / quota failure: zero network request.
10. Existing document with exact verified owner / canonical payload / valid Gate returns semantic replay, including when the retry uses a different operationId.
11. Existing document with different verified owner or canonical payload returns conflict and zero overwrite.
12. Two generated IDs differ in the test sample; deterministic uniqueness is still enforced by create-only persistence rather than relying on this test alone.
13. Session ID invalid cases: empty, padded, slash, dot, dot-dot, reserved `__.*__`, malformed surrogate, 1,501 UTF-8 bytes.
14. Session ID 1,500 UTF-8 bytes remains accepted by the existing Option A validator.
15. Validation failure occurs before Firestore transaction entry.

Tests must run against unit mocks and Demo Firestore Emulator. No Production Firebase access is required.

## 10. Dependencies and non-goals

This proposal depends on:
- PR #60 Option A physical locator contract remaining unchanged.
- DEC-12B Host Create semantic idempotency: same logical sessionId + semantically exact canonical mapped BrewSession record + verified existing shared Gate is a read-only replay; operationId is correlation-only.
- Host Create idempotency semantics remaining stable and exact-SHA tested.
- A future Host application / Manual Start UI boundary.
- A future durable local Host operation store.

This proposal does not:
- Approve or implement Host Create / Cancel HTTP routes.
- Add a Worker default entrypoint or deployment.
- Change BM-SDB Schema v1.1.0 or DB Design v2.4.
- Add a Firestore collection, entity, field, index, or mapping registry.
- Change Actor / Identity Sidecar ownership proof.
- Change Timer Core server UTC authority.
- Perform Production Firebase reads/writes, migration, merge, or deployment.
- Claim that the recommended issuer or pending store currently exists.

## 11. Approval record

The BrewMap user approved the **client CSPRNG UUIDv4 + durable local pending operation** model on 2026-12-01, subject to the approved DEC-12B Host Create semantic idempotency rule. This document is the implementation baseline for client-side Host Manual Start ID issuance and recovery.


## 12. Source references

- PR #20 HostSessionAuthority: https://github.com/ohyaksa/brewmap-next/pull/20
- PR #60 Option A implementation: https://github.com/ohyaksa/brewmap-next/pull/60
- PR #57 Host Create canonical-payload idempotency / DEC-12B: https://github.com/ohyaksa/brewmap-next/pull/57
- HostSession HTTP contract proposal v0.1: `docs/contracts/BM-00-HOSTSESSION-HTTP-CONTRACT-PROPOSAL-20261130-001.md`
- BrewSession physical locator decision: `docs/contracts/BM-00-BREWSESSION-PHYSICAL-LOCATOR-DECISION-20261130-001.md`
- HostSessionAuthority source at PR #20 HEAD: `tools/host-session-authority/src/host-session-authority.mjs`


## 13. 2026-12-01 implementation amendment

- Approval: The BrewMap user approved this document in its then-current wording on 2026-12-01. No server-side ID allocator or new database entity is introduced.
- Existing implementation reused:
  - `tools/host-session-client/src/host-session-id-issuer.mjs`: CSPRNG UUIDv4 issuer and Firestore document-ID / operation-ID validators.
  - `tools/host-session-client/src/host-create-pending-store.mjs`: Auth-UID-scoped IndexedDB pending Host Create record, SHA-256 semantic fingerprint, PREPARED / SUBMITTED / COMMITTED states, corruption detection and restart recovery.
  - `tools/host-session-client/src/firebase-auth-pending-store.mjs`: store scoped to settled Firebase Auth currentUser UID; sign-out or account switch invalidates the stale handle.
- New implementation:
  - `tools/host-session-client/src/host-session-http-client.mjs`: verified Firebase ID Token Bearer request client for the approved Host Create / Host Cancel routes. It does not retry automatically or generate identifiers.
  - `tools/host-session-client/src/host-manual-start.mjs`: Manual Start coordinator. It checks pending recoveries, generates one ID pair, persists the exact payload, marks SUBMITTED before HTTP, and marks COMMITTED only after a validated server response. Retry uses the existing Session ID, operation ID and stored payload; it never generates a replacement pair.
  - Unit tests cover persist-before-network, retry with unchanged identifiers/payload, unresolved-operation blocking and single-flight concurrent Start.
  - `tools/host-session-client/src/firebase-auth-host-manual-start.mjs`: one composition entrypoint binds the CSPRNG issuer, Firebase Auth UID-scoped IndexedDB store, ID-token HTTP client and Manual Start coordinator to the settled current user.
  - The Timer Authority Worker workflow runs the new client and host-route regression tests.
- HTTP API connection is implemented at the Worker handler factory boundary. A React Manual Start screen and production Worker default entrypoint are not yet connected.
- Host Create will continue to fail closed until the separate BrewSession / BrewInputSnapshot physical mapper and validator are approved and injected. The pending store and coordinator do not claim that a session has been saved merely because identifiers were issued.
- Host Create semantic replay follows DEC-12B: exact logical Session ID + exact canonical mapped BrewSession record + verified existing shared Gate; operationId remains correlation-only.
- Production Auth/Firestore, Security Rules, IAM, indexes, account provisioning, deployment, migration and release are not authorized by this approval.
- Protected baselines: BM-SDB Schema v1.1.0, DB Design v2.4, existing BrewMap v1.655 and Coffee Notes 1.0 remain unchanged.
