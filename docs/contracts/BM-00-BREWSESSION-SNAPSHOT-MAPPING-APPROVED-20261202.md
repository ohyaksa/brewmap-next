# BM-00 — BrewSession / BrewInputSnapshot Physical Mapping Approval

- Document ID: BM-00-BREWSESSION-SNAPSHOT-MAPPING-APPROVED-20261202
- Status: User-approved implementation contract
- Approval basis: User approval recorded in 00_18 on 2026-12-01 and reaffirmed in A방's 2026-12-02 integration work order
- Scope: PR #84 Draft branch only

## 1. Physical representation

1. The existing `BrewSession.plan_snapshot` is the physical representation of the logical BrewInputSnapshot.
2. The logical identity is derived from the parent `brew_session_id`.
3. Do not add a `brew_input_snapshots` collection, document, field, entity, or separate ID.
4. Keep the existing `parameters`, `pour_events`, and approved optional children inside `plan_snapshot` unchanged.
5. The initial BrewSession `session_status` is `committed`. Timer Core lifecycle remains a separate authority state.
6. Use only pour stages present in the selected immutable RecipeVersion or explicitly supplied by the user. An intentional no-stage Manual Recipe uses `pour_events: []`; no stage is synthesized.
7. `brew_type` is exactly `single` or `blend`. It does not mean a brewing method such as pour-over or immersion.
8. `device_id` is required and must identify an existing canonical Device Master record. Its physical Firestore locator is not established by DEC-12 or the current DB implementation report; the Writer requires an injected, approved locator and validates the record in the same transaction as Session and HostSessionGate creation. Missing locator configuration fails closed (HTTP 503). Emulator tests use an explicitly test-only locator; it is not Production configuration.

## 2. Writer mapping

The Host Create input is limited to the existing Session-domain fields:
- Required: `brew_type`, `device_id`, `plan_snapshot`.
- No additional top-level Session fields are accepted by this mapper. Any approved Recipe/LOT references or optional children must remain in their already-defined location and shape under the official contract; no top-level fields are added by inference.

The trusted Writer derives:
- `brew_session_id` from the issued session ID.
- `owner_actor_id` from the verified Firebase UID → IdentityCrosswalk → USER_ACCOUNT actor resolution.
- `execution_events: []` for a new Session.
- `session_status: "committed"`.
- `created_at` from server time.

The mapper does not accept client-supplied owner, lifecycle, operation, or timestamp fields. It does not translate app-level RecipeInput form fields into `plan_snapshot.parameters`. The official BrewSession Schema declares `parameters` as an object, but does not define equivalence with RecipeVersion.parameters. Do not invent a mapping, unit, provenance, or subfield policy. Until that conversion contract is separately approved, unsupported Manual Start input must remain blocked rather than be fabricated.

## 3. Schema validation source

The Draft branch contains the BrewSession item schema extracted from the official file:
- Source: `BrewMap_Standard_DB_Schema_v1.1.0.json`
- Source JSON Pointer: `/properties/collections/properties/brew_sessions/items`
- Extracted schema is stored in `tools/database/src/bm-sdb-brew-session-item-v1.1.0.mjs` as a gzip/base64 source artifact and is expanded by the Emulator test before Ajv validation.
- The full extracted item schema is retained, including nested `pour_events` event validation and all existing optional properties.

This is an extraction for validator use; it does not modify BM-SDB Schema v1.1.0 or DB Design v2.4.

## 4. Atomicity and replay

Host Create must perform owner resolution, Session lookup, canonical Device Master validation through an injected approved physical locator, BrewSession create, and HostSessionGate OPEN creation in the same Firestore transaction. The production locator remains unconfigured until separately approved; an absent locator causes fail-closed behavior and no writes.
- Same `brew_session_id` + same canonical mapped record: read-only replay; no write.
- Same `brew_session_id` + different canonical mapped record: conflict; no write.
- Invalid Session shape or missing/mismatched Device Master: reject before writes.
- Timer Core lifecycle remains independent from the initial Session status.

## 5. Safety boundary

This approval allows implementation and Emulator validation on PR #84's Draft branch only. It does not authorize PR merge, Production Firebase data writes, Production Auth/Rules/Indexes/IAM changes, or Hosting deployment.
