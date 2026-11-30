# BM-00 Host Create Idempotency — Exact Source Review and Decision Proposal

- Report ID: BM-00-HOST-CREATE-IDEMPOTENCY-SOURCE-DECISION-20261130-001
- Date: 2026-11-30 (Asia/Seoul)
- Reviewer: BrewMap 00 총괄
- Status: **SOURCE REVIEW COMPLETE / OPTION A RECOMMENDED / LOGICAL CONTRACT APPROVAL REQUIRED**
- Protected baseline: BM-SDB Schema v1.1.0; DB Design v2.4; shared HostSessionGate contract
- Scope: PR #20 HostSessionAuthority, PR #38 HostSession REST persistence, PR #18 Timer REST Gate writer, PR #47 HTTP proposal
- Safety: Documentation-only. No application source, schema, physical field, Gate state, Firebase data, route, or runtime configuration changed.

## 1. Executive finding

The current Host Create path requires a non-empty operationId in the logical API but does not persist or compare it. The actual replay test is the existence of the mapped BrewSession record with exactly equal canonical mapped fields, followed by validation of the existing shared HostSessionGate.

The shared Gate cannot safely be repurposed to store Create operation identity:
- Its OPEN state contract requires all winner-related fields to be null.
- The Gate evaluator explicitly rejects an OPEN Gate that contains a winner kind, winning operation ID, request fingerprint, committed time, or result.
- Its persisted serializer contains only the existing shared-gate contract fields.
- The existing Gate is reserved for the mutually exclusive Timer START / Host Cancel winner.

No already-approved BrewSession field or current Gate field has been identified for a durable Host Create operationId binding. Adding such a binding would require a new/extended persistence contract, which is outside this review and is not authorized here.

**Recommendation:** adopt Option A below — Host Create replay identity is the resolved logical sessionId plus exact equality of the canonical mapped BrewSession record; operationId is correlation-only and is not an idempotency key. This is a proposal for 00 approval, not an implementation change or claim that the logical contract is already approved.

## 2. Exact source evidence

### 2.1 HostSessionAuthority — PR #20

Source:
- Commit: 6a2bb31608e053ae0c4b45686ae290aa02ee289e
- File: tools/host-session-authority/src/host-session-authority.mjs
- Blob: d0e80a8dc5d3ef37284977bfcc043efe98c33eb8

Observed behavior:
- createBrewSession({sessionId, operationId, sessionDraft}) requires non-empty sessionId and operationId.
- The service passes operationId through to tx.createBrewSession().
- The create persistence result contains sessionId, sessionDocumentId, replay and optional existingGate. The HostSessionAuthority does not independently persist or compare Create operationId.
- On replay, the service verifies the existing Gate's state, sessionId and ownerScopeId; it does not compare a stored Create operationId.
- On a new Create, the same caller-owned transaction stages the BrewSession parent and initial OPEN Gate.

Conclusion: operationId is part of the method input but its idempotency semantics are not implemented by the HostSessionAuthority logic itself.

### 2.2 HostSession REST Persistence — PR #38

Source:
- Commit: 6a8c70e129d4a3d7b6208edd47ebc95672ea95cf
- File: tools/timer-authority/src/firestore-rest-host-session-persistence.mjs
- Blob: f116bb8273915593d013a33202ee0080154459a7

Observed behavior in createBrewSession():
1. operationId is checked only with requiredText().
2. The Actor and BrewSession physical locator are resolved inside the caller-owned transaction.
3. mapBrewSessionDraft() creates the complete mapped BrewSession record.
4. If the physical BrewSession already exists, the adapter decodes the stored fields and compares them with the new mapped record using stable key ordering and sameValue().
5. Any difference produces BREW_SESSION_IDEMPOTENCY_CONFLICT.
6. If the mapped record is equal, the adapter reads and validates the existing shared Gate and returns replay=true.
7. On new creation, the parent is staged with create-only precondition; the HostSessionAuthority stages OPEN Gate using the same transaction.

Observed gap: operationId is not written into the mapped BrewSession record, OPEN Gate, or another operation record. It is not compared in the existing-parent replay branch.

### 2.3 Shared HostSessionGate — PR #18 / PR #38 source

Source:
- File: tools/timer-authority/src/firestore-rest-timer-persistence.mjs
- Commit: 6a8c70e129d4a3d7b6208edd47ebc95672ea95cf
- Blob: 0b3317c18e3a95749c498a718e6614c6e7270555

Relevant Gate fields:
- extension_id
- extension_version
- brew_session_id
- owner_actor_id
- gate_revision
- status
- winner_kind
- winning_operation_id
- request_fingerprint
- committed_at_server_utc_ms
- result

The OPEN Gate serializer uses the existing logical Gate values. Host Cancel and Timer START populate the winner fields when one of those operations wins. The Gate path is the existing session-scoped shared Gate:
brew_sessions/{sessionDocumentId}/host_session_gate/current

The source does not define a Host Create operation slot or an additional Create metadata field.

### 2.4 Pure HostSessionGate contract — PR #20 pinned dependency

Source:
- Commit: 6a2bb31608e053ae0c4b45686ae290aa02ee289e
- File: tools/timer-authority/src/host-session-gate.mjs
- Blob: 2d1fdab176e1af8280873589fdc4f7693716d7db

createOpenHostSessionGate() creates:
- status = OPEN
- winnerKind = null
- winningOperationId = null
- requestFingerprint = null
- committedAtMs = null
- result = null

verifyWinner() explicitly rejects an OPEN Gate if any winner-related field is non-null. The Gate is a single-winner arbiter for TIMER_START vs HOST_CANCEL, not a general-purpose Create operation ledger.

Conclusion: storing Host Create operationId or fingerprint in the OPEN Gate would violate the existing Gate contract. Do not do so.

## 3. Options compared

### Option A — sessionId + exact canonical mapped BrewSession payload (recommended)

Replay identity:
- Resolve the logical sessionId to its approved physical document locator.
- Map sessionDraft through the approved BrewSession mapper.
- If the parent does not exist, stage create-only parent plus initial OPEN Gate in the same transaction.
- If the parent exists, require exact semantic equality of every mapped BrewSession field after deterministic key ordering and then verify the shared Gate.
- Exact equality returns replay=true with zero writes.
- Any difference returns BREW_SESSION_IDEMPOTENCY_CONFLICT.

operationId semantics:
- Required at the HTTP/method boundary only as a correlation identifier.
- Not persisted as a Host Create idempotency key.
- Changing operationId while repeating the same sessionId + identical mapped record does not change replay outcome.
- Reusing the same operationId for a different sessionId is not globally detected by this design; operationId is not a durable uniqueness key.
- If the API needs durable global operationId uniqueness, a separate approved persistence representation and contract decision will be required.

Benefits:
- Uses the current implemented comparison and no additional stored field/collection.
- Preserves the shared Gate's single-winner semantics.
- Does not change BM-SDB Schema v1.1.0, DB Design v2.4 or existing Gate fields.
- Does not require a new Host Create writer or a second operation ledger.

Limitations:
- This is session-scoped request-content idempotency, not operationId-keyed idempotency.
- It does not preserve the caller's first operationId.
- The current REST adapter's stable equality comparison is the mechanism; a cryptographic payload digest is not stored. Do not claim a persisted request fingerprint exists for Host Create.
- The approved physical Session locator and production mapper/validator are still not evidenced, so this recommendation does not authorize Host routes.

### Option B — bind Create operationId into the existing HostSessionGate

Rejected under the current contract:
- OPEN Gate requires winner fields to be null.
- Reusing winning_operation_id or request_fingerprint for Create would make OPEN Gate invalid and blur the Timer START / Host Cancel winner semantics.
- Adding new Create fields to the Gate would be a contract extension, not an existing approved representation.
- No such extension is authorized by BM-SDB Schema v1.1.0 / DB Design v2.4 or current DEC decisions.

### Option C — add a separate durable Host Create operation record

Not available under current approval:
- No existing approved Host Create operation collection/field or mapping was found.
- Creating a new collection, subcollection, field or entity would require a separate schema/design decision and is prohibited by this review's scope.
- Do not implement a side ledger, outbox, array, or hidden metadata field as a workaround.

### Option D — remove operationId from Host Create API/method entirely

Possible only as a future logical contract change. It would be a breaking change to the current HostSessionAuthority method surface and all callers/tests. Option A is narrower: retain operationId for correlation but explicitly state it is not an idempotency key.

## 4. Recommended contract text for 00 approval

Proposed rule:

"Host Create idempotency is scoped to the resolved logical sessionId and exact canonical BrewSession record produced by the approved mapper. For an existing sessionId, the same canonical mapped record plus a verified existing shared HostSessionGate returns a read-only replay; a different mapped record conflicts. operationId is a correlation identifier only and is not persisted or used as the Create idempotency identity. Reuse of operationId across different sessions is not detected by this contract."

This rule must be documented in the HostSessionAuthority and HTTP API contracts before a Host Create route is implemented. It must not be described as operationId-keyed idempotency.

## 5. Required tests if Option A is approved

1. New Host Create commits BrewSession parent + OPEN Gate once in one transaction.
2. Same sessionId + same canonical mapped record + different operationId returns replay=true and zero writes.
3. Same sessionId + same canonical mapped record + same operationId returns replay=true and zero writes.
4. Same sessionId + changed mapped field conflicts and stages zero writes.
5. Same sessionId + equal object with different property insertion order is treated as the same canonical record.
6. Existing parent with missing, malformed or mismatched OPEN Gate fails closed.
7. Existing parent with START_COMMITTED or CANCEL_COMMITTED Gate returns replay only if the existing HostSessionAuthority replay contract explicitly permits that terminal Gate state; no parent mutation occurs.
8. Host Create first transaction abort leaves neither BrewSession parent nor OPEN Gate.
9. Host Create concurrent same-session requests produce exactly one parent + OPEN Gate; loser rereads and follows the approved exact replay/conflict rule.
10. Verify operationId is absent from persisted BrewSession/Gate fields and response semantics describe it as correlation-only.

## 6. 00 disposition

- **Recommended:** Option A, subject to 00's explicit logical contract approval.
- **Not selected/implemented:** no code or route changes in this report.
- **Rejected under current contract:** writing Create operationId into OPEN Gate winner fields.
- **Blocked:** new durable Create operation record or fields.
- **Still blocked independently:** Actor physical locator/Writer/status policy; BrewSession logical-to-physical locator; approved mapper/validator; Worker default entrypoint and route contract.

All related PRs remain Draft / Open / Unmerged. No schema, DB Design, Gate state machine, physical path, Production data, Rules, Indexes, IAM, migration, merge, or deployment change is made.
