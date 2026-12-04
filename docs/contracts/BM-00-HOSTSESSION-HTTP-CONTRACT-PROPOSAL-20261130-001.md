# HostSession HTTP API Contract v0.1 APPROVED

- Document ID: BM-00-HOSTSESSION-HTTP-CONTRACT-20261130-001
- Version: 0.1 APPROVED (2026-12-01)
- Owner: 00 BrewMap integrated operations
- Date: 2026-11-30 (Asia/Seoul)
- Related implementation: PR #20 HostSessionAuthority, PR #38 Identity Sidecar / HostSession persistence preparation
- Baselines: BM-SDB Schema v1.1.0, DB Design v2.4, Platform-Support Identity Sidecar v1.0.1 DRAFT
- Status: APPROVED by the BrewMap user on 2026-12-01. HTTP routes, request/response envelopes, error mapping, authentication composition, and existing HostSessionAuthority / DEC-12B semantics are approved for implementation. This approval does not approve a default Worker entrypoint, production configuration, mapper/validator, Firestore physical BrewInputSnapshot mapping, deployment, or Production changes.
- Purpose: Translate the existing HostSessionAuthority method surface into a reviewable external HTTP contract without implementing routes or guessing physical mappings.

## 1. Non-negotiable boundaries

1. Keep BM-SDB Schema v1.1.0 and DB Design v2.4 unchanged.
2. Preserve the existing Timer route and its request/response behavior.
3. Host Create/Cancel routes may be implemented only under this approved HTTP contract and closed identity proof. A default Worker entrypoint and deployment remain separately gated.
4. No request body, query parameter, header other than the verified Bearer token, or client state may choose owner_user_id, actor_id, owner_actor_id, ownerScopeId or auth_uid.
5. The Worker must verify the Firebase ID Token before constructing any trusted identity context.
6. The verified UID must be captured once and passed to HostSession Persistence as a closure value. Persistence preflight must run before Firestore transaction entry and preserve the same exact UID across transaction retries.
7. Identity mapping, Actor proof and BrewSession locator proof remain distinct gates. Only the composite verified Actor result may satisfy the existing HostSessionAuthority verifiedActor() contract.
8. Host Create and Host Cancel must use the existing HostSessionAuthority logical writer. Do not create another BrewSession writer or a separate Cancel-result collection.
9. Host Create must commit BrewSession parent + initial OPEN HostSessionGate in one caller-owned Firestore transaction.
10. Host Cancel and Timer START must continue to arbitrate on the same HostSessionGate in a caller-owned transaction. Exactly one winner is allowed.
11. Do not infer Actor.status values, BrewSession document IDs, BrewSession record field mappings or owner_actor_id integrity from demo fixtures.
12. No Production Firebase / Auth / Firestore, Security Rules, Indexes, IAM, migration, merge or deployment.

## 2. Source-backed logical method contracts

The current PR #20 HostSessionAuthority exposes:

### Host Create

createBrewSession({ sessionId, operationId, sessionDraft })

Source behavior:
- sessionId and operationId must be non-empty, unpadded strings.
- sessionDraft must be a plain JSON-compatible object. Unsupported values, sparse arrays, accessors, circular references, non-finite numbers and non-plain objects are rejected.
- Root input and sessionDraft reject owner/auth injection keys, including owner_user_id, owner_actor_id, actor_id, auth_uid and their camelCase forms.
- Owner Actor is resolved only through the trusted persistence transaction context.
- The same caller-owned transaction creates the BrewSession parent and its initial OPEN HostSessionGate.
- Exact replay reads the existing BrewSession and its Gate; it must not stage a second create-only Gate.
- Physical BrewSession mapping and schema validation remain injected functions.

### Host Cancel

cancelSession({ sessionId, operationId, reason = "USER_CANCELLED" })

Source behavior:
- sessionId, operationId and reason must be non-empty, unpadded strings.
- Persistence verifies the authenticated owner and BrewSession record inside the exact transaction.
- Server UTC must be trusted.
- Host Cancel is evaluated against the shared HostSessionGate.
- The durable cancellation result is written to that same Gate transaction. No separate Cancel-result collection is introduced.
- A matching operationId + request fingerprint replays the stored result. Reusing an operationId with a different request is a conflict.
- If Timer START won first, Host Cancel cannot override it. If Host Cancel won first, Timer START cannot override it.

### Existing Timer route

The current Worker Handler exposes only:

    /v1/brew-sessions/{sessionId}/timer

GET reads Timer lifecycle. POST commits one of START / PAUSE / RESUME / STOP using operationId and expectedSequence. This route is not changed by this proposal.

## 3. Approved HTTP routes

The paths below are the approved route baseline. PR #84 implements the route branches in the Worker handler. Host Create still requires a separately approved BrewSession mapper / validator before any Session or Gate write can occur.

| Operation | Approved method/path | Purpose |
|---|---|---|
| Host Create | POST /v1/brew-sessions | Commit one Host-owned BrewSession and its initial OPEN Gate |
| Host Cancel | POST /v1/brew-sessions/{sessionId}/cancel | Cancel a session before Timer START wins the shared Gate |

The existing Timer route remains:

| Operation | Method/path |
|---|---|
| Timer lifecycle read | GET /v1/brew-sessions/{sessionId}/timer |
| Timer transition | POST /v1/brew-sessions/{sessionId}/timer |

No alternate path, version, route alias, PATCH/DELETE method or public session query endpoint is proposed here.

## 4. Approved request contracts

### 4.1 Host Create

Approved JSON body:

    {
      "sessionId": "<logical BrewSession ID>",
      "operationId": "<client operation identifier>",
      "sessionDraft": {
        "...": "opaque draft accepted only by the approved BrewSession mapper"
      }
    }

Rules:
- sessionId and operationId are required and must be distinct values.
- sessionDraft is required and must be a plain JSON object.
- The final accepted sessionDraft schema is NOT defined here. It must be derived only from an approved existing BrewSession mapper and BM-SDB Schema v1.1.0. No new field or enum is authorized.
- Reject unexpected top-level fields.
- Reject owner/auth identity injection fields at the request root and recursively throughout sessionDraft.
- Never accept verified UID, owner_user_id, actor_id or owner_actor_id from the request body.
- Never trust an owner field copied from a prior client snapshot.
- A missing mapper, validator or verified Actor proof means fail-closed before any BrewSession / Gate write. BrewSession physical identity is the approved DEC-12 logical-ID-as-document-ID mapping.
- Host Create request body limit is 32 KiB (UTF-8 bytes), with an additional Content-Length precheck and actual body-size check. The Worker rejects oversize requests before the persistence transaction. Timer route retains its separate 4 KiB limit.

### 4.2 Host Cancel

Approved route parameter: sessionId.

Approved JSON body:

    {
      "operationId": "<client operation identifier>",
      "reason": "USER_CANCELLED"
    }

Rules:
- operationId is required.
- reason is optional at the HostSessionAuthority method layer and defaults to USER_CANCELLED. The external HTTP route accepts only USER_CANCELLED until a broader reason vocabulary is separately approved.
- Reject unexpected fields, including any owner/auth identity fields.
- sessionId comes only from the decoded route parameter. It must pass path/document ID validation in the trusted persistence adapter.
- The server computes the request fingerprint from the canonical HostSessionCancelRequest contract; clients do not provide a fingerprint.

## 5. Approved response envelope

Responses below are the approved sanitized public response envelopes. Never expose ownerActorId, ownerScopeId, owner_user_id, auth_uid, physical sessionDocumentId, Firestore paths, raw provider exceptions, secrets or internal mapper results.

### 5.1 Host Create

Approved newly committed response:

    HTTP 201
    {
      "status": "COMMITTED",
      "sessionId": "<logical BrewSession ID>",
      "gateStatus": "OPEN",
      "replay": false
    }

Approved exact replay response:

    HTTP 200
    {
      "status": "COMMITTED",
      "sessionId": "<logical BrewSession ID>",
      "gateStatus": "<verified current Gate status>",
      "replay": true
    }

For a new Host Create commit, gateStatus is OPEN. On an exact replay, gateStatus is the verified current shared HostSessionGate state: OPEN, START_COMMITTED, or CANCEL_COMMITTED. A replay must not reopen or rewrite the Gate. This field is the Gate state, not a BrewSession.session_status enum; do not persist or infer BrewSession.session_status from this response label.

### 5.2 Host Cancel

Approved newly committed response:

    HTTP 200
    {
      "status": "CANCELLED",
      "sessionId": "<logical BrewSession ID>",
      "operationId": "<operation identifier>",
      "reason": "<accepted reason>",
      "committedAtMs": 0,
      "replay": false
    }

Exact replay response has the same committed result and replay=true. committedAtMs must be taken from the stored verified Gate result on replay, not regenerated from current time.

## 6. Approved error mapping

Only public-safe errors should cross the Worker boundary. Detailed internal causes remain server-side logs and must never include passwords, private keys, ID/refresh tokens, internal aliases, HMAC material or raw provider messages.

| Condition | Approved HTTP status | Public error |
|---|---:|---|
| Missing / invalid / expired Bearer or Firebase ID Token | 401 | UNAUTHENTICATED |
| Request JSON malformed, missing field or unexpected field | 400 | INVALID_REQUEST |
| Disallowed Origin | 403 | ORIGIN_NOT_ALLOWED |
| Verified owner cannot access an existing Session | 403 or 404 after anti-enumeration decision | ACCESS_DENIED |
| Required Actor / identity proof is missing or unverified | 503 | AUTHORITY_UNAVAILABLE |
| Session does not exist | 404 | SESSION_NOT_FOUND |
| Host Cancel loses to Timer START | 409 | TIMER_START_WON |
| Timer START loses to Host Cancel | 409 | HOST_CANCEL_WON |
| Different Host Cancel already committed | 409 | HOST_CANCEL_ALREADY_COMMITTED |
| Different Timer START already committed | 409 | HOST_START_ALREADY_COMMITTED |
| Same operationId reused with different Cancel request | 409 | OPERATION_ID_CONFLICT |
| Host Create payload conflicts with the existing BrewSession | 409 | BREW_SESSION_IDEMPOTENCY_CONFLICT |
| Actor / Session physical mapping missing, ambiguous or unverified | 503 | AUTHORITY_UNAVAILABLE (fail-closed; do not disclose internal locator) |
| Firestore quota / transient dependency outage | 503 | AUTHORITY_UNAVAILABLE |
| Unknown internal failure | 503 | AUTHORITY_UNAVAILABLE |

Current implementation uses 403 ACCESS_DENIED for verified access denial and 404 SESSION_NOT_FOUND for an absent Session. Internal Actor/Session proof, mapper, schema and dependency failures are sanitized to 503 AUTHORITY_UNAVAILABLE. Raw provider errors and internal locator details are not returned.

## 7. Authentication and transaction composition

Required request order:

1. Validate method, candidate route, Origin and bounded request body.
2. Parse exactly one Bearer token.
3. Verify Firebase ID Token signature and claims. Only verified.uid is authoritative.
4. Construct the Firestore REST transaction client for the configured project/database.
5. Construct HostSession Persistence with getAuthenticatedUid bound to the verified UID from step 3.
6. HostSession Persistence must call the UID provider once before its Firestore transaction entry and run assertFirebaseAuthUidDocumentId() on the exact string.
7. Every retry of that transaction must reuse the same immutable verified UID; no token provider or UID provider call may occur inside the retryable callback.
8. Construct HostSessionAuthority using the same transaction-capable persistence adapter and the same Timer Authority instance used by the existing Timer route / shared Gate integration.
9. Resolve Crosswalk → USER_ACCOUNT → Actor proof inside the exact caller-owned transaction. Do not call a helper that starts a second transaction.
10. Resolve logical BrewSession ID → physical document ID and validate owner_actor_id within that same transaction.
11. Run HostSessionAuthority Create/Cancel. Commit only after all identity, Actor, Session, Gate and schema checks pass.
12. Return the sanitized response envelope above.

Default Worker Runtime wiring must instantiate the handler only when all approved physical locators, mappers, validators, status verifier and required trusted secret bindings are present. Missing dependencies must fail closed. This document does not define secret names or create a Worker entrypoint.

## 8. Approved Host Create idempotency contract — DEC-12B

Approved by 00 / user on 2026-11-30:
https://app.notion.com/p/428e5a4ced89811e9188e717beecca33

Host Create idempotency is defined by the following tuple:

- Resolved logical `sessionId`.
- Exact semantic equality of the canonical BrewSession record produced by the approved `mapBrewSessionDraft` mapper.
- A verified existing shared HostSessionGate for the same logical Session and Actor scope.

`operationId` remains required at the HostSession method / HTTP boundary, but is a **correlation identifier only**. It is not a persisted Create idempotency key and is not compared during replay.

### 8.1 New Create

- Resolve the approved Session locator inside the caller-owned transaction.
- Map and validate the complete BrewSession record.
- If the parent does not exist, stage the parent with create-only precondition and stage the initial OPEN HostSessionGate in the same transaction.
- Do not store operationId in the BrewSession record or OPEN Gate.

### 8.2 Replay

When the parent already exists:

1. Resolve the same logical sessionId to its approved physical locator inside the same transaction.
2. Compare every mapped BrewSession field using semantic canonical equality. Object key insertion order is irrelevant; array order and actual values remain significant.
3. If the mapped record differs in any semantic field, reject with `BREW_SESSION_IDEMPOTENCY_CONFLICT` before staging any write.
4. If the mapped record is exactly equal, read and verify the existing shared HostSessionGate: matching sessionId and ownerScopeId, and valid Gate state.
5. Return `replay=true` without writing the parent or Gate. This applies even when a retry supplies a different operationId.
6. The existing Gate state may be OPEN, START_COMMITTED or CANCEL_COMMITTED only where the existing HostSessionAuthority replay contract accepts that state. This rule does not authorize changing or reopening the Gate.

### 8.3 Correlation identifier limits

- operationId may be retained in request-scoped diagnostics or trace context where the existing logging/privacy policy permits.
- operationId is not included in the persisted BrewSession or OPEN Gate.
- Different operationIds with the same sessionId and exact mapped record produce the same replay result.
- Reuse of operationId across different sessions is not globally detected by this contract.
- A future requirement for durable global operationId uniqueness requires a separate versioned physical schema / contract decision; no hidden metadata, side ledger, outbox or new field is permitted as a workaround.

### 8.4 Gate protection

The OPEN HostSessionGate contract remains unchanged. Its winner-related fields remain null until Timer START or Host Cancel wins. Never write Host Create operationId or a Create fingerprint into `winner_kind`, `winning_operation_id`, `request_fingerprint`, `committed_at_server_utc_ms` or `result`.

### 8.5 Acceptance tests

- Same sessionId + identical canonical mapped record + same operationId: replay, zero writes.
- Same sessionId + identical canonical mapped record + different operationId: replay, zero writes.
- Semantically equal nested objects with different key insertion order: replay, zero writes.
- Same sessionId + any different mapped field: `BREW_SESSION_IDEMPOTENCY_CONFLICT`, zero additional writes and unchanged parent/Gate.
- Existing parent with missing or invalid shared Gate: fail closed, zero writes.
- New parent + OPEN Gate remain atomic; forced Gate stage failure rolls back parent.
- operationId is absent from persisted parent and OPEN Gate.
- Timer START / Host Cancel winner arbitration and current Timer route regressions continue to pass.

The 00 implementation branch adds these tests against the existing mapper and shared Gate. This approval does not resolve Actor or BrewSession physical locator blockers and does not approve Host HTTP route/runtime integration.

## 9. Remaining prerequisite evidence

| Gate | Required evidence | Current status |
|---|---|---|
| Sidecar paths/field dictionary | Exact v1.0.1 field contract, direct UID-keyed Crosswalk and owner-keyed USER_ACCOUNT reads | Draft source exists; exact PR #37 contract review remains separate |
| Actor Master | Existing locator, trusted Writer / ID continuity, persisted status token and approved verifier | BLOCKED |
| BrewSession mapping | Logical brew_session_id → physical documentId; owner_actor_id FK; approved mapper/validator | UNVERIFIED |
| HostSession proof | Sidecar identity proof + separate Actor proof + Session locator proof | Code gates exist; physical evidence incomplete |
| Host Create/Cancel HTTP contract | 00-approved route, input, response, error and idempotency behavior | THIS DOCUMENT IS DRAFT |
| Worker Runtime | Default entrypoint, exact binding and same-instance transaction composition | NOT FOUND in inspected PR #38 scope |
| Independent acceptance | 06_3 exact-HEAD Unit / Demo Emulator review | PENDING |
| Production | Rules / Indexes / IAM / migration / backups / E2E | PROHIBITED / NOT READY |

## 10. Required regression and acceptance tests

Before implementation PR acceptance:
- Invalid/missing/expired token: 401 and Firestore REST transaction entry count = 0.
- Malformed UID: Host Create and Host Cancel each stop before transaction entry.
- Verified UID provider called once per operation; retries reuse the same exact UID.
- Caller-supplied owner/auth IDs are rejected and never influence resolver selection.
- Crosswalk's four required fields are validated before reading USER_ACCOUNT.
- Missing / malformed Actor status proof produces zero BrewSession/Gate writes.
- Missing / mismatched BrewSession locator or owner_actor_id produces zero writes.
- Host Create parent + OPEN Gate commit atomically; forced Gate stage failure rolls back the parent.
- Host Create exact replay and conflicting payload behavior match the approved idempotency decision.
- Host Cancel result + Gate winner commit atomically; forced transaction abort leaves both unchanged.
- Host Cancel exact replay returns the stored result without a second write.
- Host Cancel vs Timer START race produces exactly one winner.
- Existing Timer GET/POST behavior, method/origin/body limits, UID preflight and Gate checks continue to pass.
- Tests use only demo-brewmap-next and synthetic identifiers. Independent 06_3 review uses the exact final HEAD.

## 11. Decision and protection record

The Host Create / Cancel HTTP contract is approved and implemented at the injectable Worker handler boundary. The following remain outside this approval:
- A deployable default Worker Runtime entrypoint, production secret bindings or deployment.
- A BrewSession mapper / validator and BrewInputSnapshot-to-plan_snapshot physical mapping.
- New database entities, collections, fields, indexes or schema versions.
- Production Auth/Firestore, Rules, Indexes, IAM, migration, merge or deploy.

Actor Master and BrewSession physical paths/status are governed by approved DEC-12 and integrated in PR #84. Host Create replay semantics follow approved DEC-12B: exact logical Session ID + canonical mapped record + verified existing shared Gate; operationId is correlation-only. The remaining Create blocker is the BrewSession / BrewInputSnapshot mapper, not the former physical locator.


## 12. 2026-12-01 approval and implementation amendment

- Approval: The BrewMap user approved this document in its then-current wording on 2026-12-01. The candidate route names and request/response/error contracts in Sections 3–7 are now the implementation baseline.
- Approved routes:
  - `POST /v1/brew-sessions`
  - `POST /v1/brew-sessions/{sessionId}/cancel`
  - Existing `GET/POST /v1/brew-sessions/{sessionId}/timer` remains unchanged.
- Implementation branch: `integration/bm-next-unified-20261201`, PR #84 (Draft / Open / Unmerged).
- Implemented source:
  - `tools/timer-authority/src/cloudflare-worker-handler.mjs`: route parsing, bounded strict JSON inputs, Firebase ID Token verification, one shared Timer Authority instance, HostSessionAuthority wiring, sanitized response envelopes and route-specific public error mapping.
  - `tools/timer-authority/src/firestore-rest-host-session-persistence.mjs`: Host Create and Cancel share the injected verified-UID resolver and caller-owned Firestore transaction; Host Create stages BrewSession + OPEN Gate atomically; Host Cancel uses the same Gate as Timer START.
  - `tests/timer-authority/cloudflare-worker-firestore-emulator.test.mjs`: synthetic Demo Emulator coverage for Host Create new/replay/conflict, Host Cancel winner and Timer START rejection, malformed request, and missing-mapper fail-closed behavior.
- Host Create remains intentionally unavailable (503 AUTHORITY_UNAVAILABLE) unless an approved `mapBrewSessionDraft` and `validateBrewSessionRecord` are injected. The current BrewSession / BrewInputSnapshot physical mapping draft does not approve treating `plan_snapshot.parameters` as the immutable BrewInputSnapshot. No field, enum, snapshot mapper or production schema mapping is invented by this amendment.
- Host Cancel adapter construction does not require the Host Create mapper; it can authorize an existing BrewSession and arbitrate the shared Gate. It still requires the approved verified identity resolver and a valid existing Session/Gate.
- The Worker handler remains a factory. A deployable default Worker entrypoint, production secret bindings, IAM, Rules, indexes, and CORS production configuration are not included in this approval or this implementation.
- Exact PR-head validation is required after the latest commit. Unit/Emulator results must be read from CI; no claim of full acceptance is made before those checks complete.
- Protection: BM-SDB Schema v1.1.0 / DB Design v2.4 unchanged; no Production Firebase/Auth/Firestore changes, no PR merge, no main update, and no Hosting deployment.
