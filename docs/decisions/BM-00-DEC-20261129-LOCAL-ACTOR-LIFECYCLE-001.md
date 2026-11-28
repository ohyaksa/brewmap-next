# BM-00 Local Actor Lifecycle Decision

- Decision ID: BM-00-DEC-20261129-LOCAL-ACTOR-LIFECYCLE-001
- Decision owner: 00_10 BrewMap Project Governance
- Date: 2026-11-29
- Status: APPROVED POLICY / IMPLEMENTATION GATED BY ROOM CONTRACTS
- Source report: BM-02-REPORT-20261129-LOCAL-ACTOR-BOUNDARY-002
- Source PR: https://github.com/ohyaksa/brewmap-next/pull/23
- Related logical contract: PR #20, HostSessionAuthority

## 1. Decision summary

00_10 adopts **Option A — Local Actor first; cloud BrewSession creation only after explicit account linking and verified cloud Actor ownership**.

The first implementation phase creates and preserves a Local Actor identity only. It does not create a local BrewSession and does not weaken or bypass the existing cloud HostSession / Timer Authority ownership gates.

## 2. Approved decisions

### DEC-A — Local Actor lifecycle

1. A Local Actor may be created before Firebase Authentication.
2. Its Actor ID is generated once, persisted, and reused across application restarts.
3. Cloud BrewSession creation remains blocked until account linking and the complete cloud Actor ownership chain have been verified.
4. Local Actor creation is not evidence of Firebase account ownership and is not evidence of a cloud Actor Master record.

### DEC-B — Local BrewSession scope

Local-only BrewSession creation, local Timer authority, and offline-to-cloud Session promotion are **out of scope for this phase**.

Before account linking, the application may preserve the Local Actor identity, but it must not:
- create a BrewSession;
- initialize a cloud HostSessionGate;
- start a server-authoritative Timer lifecycle;
- create or imply a Confirmed Pour Event.

Any future offline/local BrewSession feature requires a separate cross-room design and 00_10 decision.

### DEC-C — Canonical Local Actor persistence location

The canonical client-side persistence container is approved as a **dedicated browser localStorage key**:

`brewmap_local_actors_v1`

Rules:
- This key is a local-only persistence container, not a Firestore collection.
- Do not repurpose or modify any existing BrewMap v1.655 localStorage keys.
- Do not add a BM-SDB collection, field, enum, or DB Design v2.4 entity for this decision.
- Keep credentials, Firebase tokens, secrets, and authorization claims out of this key.
- The Local Actor DTO is a local identity handle, not a complete Firestore Actor Master record.
- Do not assign a cloud Actor.status value to the Local Actor record while DEC-13 remains unresolved.
- 02 and 05 must define the minimum Local Actor DTO, stable ID creation/validation, corrupt-record handling, and backup/restore mapping before implementing the writer.

The existing Database Safety Core has generic localStorage export and JSON backup/restore utilities, but this does not mean Local Actor data is already included in a canonical backup. 02/05 must explicitly integrate and test this key with the approved backup/restore flow.

### DEC-D — Actor ID continuity after account linking

When the user explicitly links a Firebase account:
- retain the existing Local Actor ID unchanged;
- bind the verified account/owner relationship to that existing Actor ID;
- create or verify the remote `actors/{actor_id}` record using that same ID;
- do not silently mint a replacement Actor ID.

If the ID already belongs to a conflicting remote Actor, if either direction of the mapping is duplicated, or if ownership cannot be proven, stop and fail closed. Do not auto-merge, overwrite, or reassign identity.

### DEC-E — oneToOneVerified contract

The meaning of `oneToOneVerified` is **not weakened or broadened**.

It may be `true` only after the trusted cloud resolver has verified the complete, unique relationship:

`Firebase Auth UID → owner_user_id → actor_id → actors/{actor_id}`

The mapping must be unique in both directions, the remote Actor document must match its path ID and owner relationship, and the Actor status must have an approved and evidenced interpretation.

A Local Actor without an account link must never be represented as `oneToOneVerified: true`. The Local Actor must not be passed to the current cloud HostSessionAuthority as if it were a verified cloud owner.

### DEC-F — Actor.status remains unapproved

DEC-13 remains in force.

- `ACTIVE` appears in current implementation and synthetic tests, but the reviewed evidence does not prove that it is the actual approved persisted Actor.status value.
- `INACTIVE` appears in negative tests; that also does not establish an approved status vocabulary.
- No Actor.status token, enum, or transition policy is approved by this decision.
- Do not write a remote Actor Master record with an assumed status.
- 02 must continue searching for the actual Actor Master Writer and persisted Actor values, and report source-backed evidence separately from test fixtures and documentation examples.

The adapter may return logical `lifecycleStatus: "ACTIVE"` and `oneToOneVerified: true` only after the approved raw Actor.status has been evidenced and mapped through the trusted resolver.

## 3. Implementation sequence and ownership

1. **03_4 — logical boundary:** confirm the current HostSessionAuthority remains cloud-only and fail-closed; add/retain tests proving an unlinked Local Actor cannot create a BrewSession and cannot satisfy `oneToOneVerified`. Do not add a local Session mode.
2. **02 — physical contract:** define the minimal Local Actor DTO and ID constraints; document the account-link mapping and remote Actor creation preconditions; continue Actor.status evidence investigation. Do not add a Firestore collection or field.
3. **05 — client persistence:** implement the approved localStorage key and Local Actor reader/writer only after the 02 DTO contract is reviewed; preserve the exact ID across reload and backup/restore; do not modify legacy keys.
4. **06_3 — independent tests:** verify stable ID reuse, first-run initialization, corruption/fail-closed behavior, backup/restore continuity, no local BrewSession writes, no bypass of cloud ownership gates, and account-link collision handling.
5. **00_10:** review each report and authorize the next phase separately.

This document records policy decisions only. It does not authorize PR merge, Production Firebase access, Rules/Indexes changes, migration, or deployment.

## 4. Protected baseline and explicit non-changes

- BM-SDB Schema v1.1.0: unchanged.
- DB Design v2.4: unchanged.
- BrewSession and Timer Authority cloud semantics: unchanged.
- Existing BrewMap v1.655 localStorage keys and data: unchanged.
- Existing BrewSession, Recipe, BrewLog, CoffeeNote, and other user data: unchanged.
- Actor.status vocabulary and transitions: not approved.
- IdentityCrosswalk / Actor mapping Writer: not implemented by this document.
- Production Firebase, Rules, Indexes, user data, PR merge, and deployment: not touched.

## 5. Acceptance conditions before implementation is considered complete

- One Local Actor identity is created only once for a fresh local profile.
- Reload/re-entry returns the exact same Actor ID.
- Backup and restore preserve the exact Actor ID and validate the restored structure before any write.
- Invalid/corrupt storage does not silently generate a replacement ID or overwrite recoverable data.
- The Local Actor is never accepted by cloud HostSessionAuthority before verified account linking.
- After explicit account linking, the same Actor ID is used and bidirectional ownership checks pass.
- Actor.status remains blocked until actual writer/persisted-value evidence and a separate approval exist.
- Existing regression tests and independent Emulator tests pass at the exact tested commit.
