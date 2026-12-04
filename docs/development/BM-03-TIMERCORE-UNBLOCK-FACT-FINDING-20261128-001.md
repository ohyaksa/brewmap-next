# BM-03-TIMERCORE-UNBLOCK-FACT-FINDING-20261128-001

- Instruction: BM-00-EXEC-20261128-TIMERCORE-UNBLOCK-001
- Repository: ohyaksa/brewmap-next
- Branch: feat/03-timer-core-20261128
- Inspection ref: 7f8a71b30ec523b626850c07b04117ed6fa03d04
- Status: FACT FINDING COMPLETE / PHYSICAL IMPLEMENTATION BLOCKED
- Scope: repository code/config inspection and minimum logical-to-physical field proposal only
- No Schema/DEC/Firebase/production changes

## 1. Executive result

The inspected BrewMap Next branch does not contain an implemented Host/Session Start/Cancel Gate, Firestore transaction adapter, Firebase Admin/Functions runtime, Timer persistence adapter, or BrewSession execution-event persistence path.

The repository README documents a Firebase project and a Firestore database in asia-northeast3, but the checked-in firebase.json contains only Hosting configuration. The current public app explicitly describes itself as UI-only and not connected to Firebase/persistence. The existing provisioning service is dependency-injected and explicitly excludes Firebase SDK and physical persistence adapters.

Therefore:
- No existing Gate code or physical storage locator could be confirmed in this repository revision.
- No transaction boundary currently exists in this codebase that Timer START can atomically join.
- The current repository cannot implement Server Authority by reusing an existing deployed server function shown in source.
- A minimum three-record Timer physical proposal can be prepared for 02/00 review, but no collection/path/index can be created or committed from this report.
- Confirmed Pour Event is conceptually distinct from Timer Lifecycle. BrewSession.execution_events is a possible location only for actual extraction execution observations if its existing approved payload contract matches; it must not store Timer START/PAUSE/RESUME/STOP and must not be populated from a planned pour or Timer Projection.

## 2. Findings by requested item

### 2.1 Existing Host/Session Start/Cancel Gate — code and storage location

**Verified facts**
- Repository tree at inspected ref contains no `functions/`, `server/`, or Firestore adapter directory.
- `firebase.json` contains only a `hosting` block. It does not declare Functions, Firestore emulator, or deployment configuration.
- `public/app.js` begins with the explicit comment: UI-only Slice 1; no Firebase, persistence, account, or legacy-data writes.
- The current UI has only local `timerRunning`, `elapsedSeconds`, and `timerInterval` variables. Start/pause toggles a browser `setInterval`; reset clears it. No BrewSession or Host gate is read or written.
- The existing provisioning package is a provider-independent service core with injected adapters. Its README says live execution is disabled and no Firebase SDK adapter, Firestore AccountState/Crosswalk adapter, Audit writer, or Security Rules are present.

**Not verified / not found**
- No Host Start/Cancel gate implementation, Firestore document path, collection, field, transaction helper, callable function, or Security Rule was found in the inspected branch.
- No evidence in this branch identifies a pre-existing physical Gate owner or storage locator.
- README's statement that the Firebase project and default Firestore database were created is environment/project setup information, not evidence of an implemented Gate.

**Implementation consequence**
- Reuse of a Gate cannot be implemented or tested against actual code in this repository yet.
- Do not invent a new Gate or create a Timer-specific gate as a workaround.
- 02 must identify the authoritative Host/Session Gate from the approved logical model or the separate existing application/backend source, if one exists outside this repository.

### 2.2 Gate authority and transaction boundary

**Verified facts**
- The current public app is client-only and has no authentication or persistence adapter.
- `tools/provisioning/src/auth-service.js` explicitly requires injected Auth/accountState/audit adapters. Its module comment says Firebase SDK, physical account-state lookup, and existing Audit persistence are not implemented here.
- The provisioning package has only Node test/plan scripts; no Firebase Admin, Functions, or Firestore SDK dependency is declared.

**Not verified**
- No authenticated server principal → BrewSession owner authorization transaction is implemented in this repository.
- No transaction method that serializes Host Start against Cancel exists in the inspected source.
- No current transaction owner can be named from source. The authority owner and Gate must therefore remain unresolved, not inferred to be the browser, Firestore client, or provisioning service.

**Implementation consequence**
- The Server Timer Authority must eventually derive the owner from a trusted authenticated server context and verify BrewSession ownership before accessing Timer records.
- START and Cancel must contend on the same pre-existing authoritative Gate in one server transaction. Until that Gate and its transaction owner are located, atomic coupling is not implementable here.

### 2.3 Can Timer START be atomically coupled to the existing Gate?

**Verified facts**
- The Timer Core itself exposes an injected authority port; it does not contain a server transaction implementation.
- The approved logical contract requires a single successful transaction to commit the Start/Cancel winner, Timer START event, sequence/state, and durable operation result.
- The inspected repository has no Gate implementation or server transaction adapter to connect to.

**Conclusion**
- Logical atomic coupling is specified.
- Actual coupling to an existing Gate is **not verified and cannot currently be implemented from this repository**.
- The blocker is not Timer Core domain logic; it is the missing authoritative Host/Session server Gate and transaction adapter/source.
- A new independent Timer gate would create split-brain authority and is not an acceptable workaround.

### 2.4 Server Authority Service runtime and reusable components

**Verified facts**
- `firebase.json` has Hosting only.
- Repository root has no root `package.json`, no Functions source directory, no Firebase Functions config, and no Firestore rules/index files in the inspected tree.
- `README.md` lists Firebase Authentication and Cloud Firestore as intended backend technologies and records project setup, but also lists architecture confirmation, application source development, authentication implementation, schema implementation, testing, and deployment as pending.
- `tools/provisioning` is a Node.js ESM service-core package (Node >=20) with dependency-injected adapters. It is not a Firebase-connected runtime.
- The provisioning README explicitly states live execution is disabled and no Firebase SDK/Firestore adapters are implemented.

**Not verified**
- No deployed Cloud Functions, Cloud Run service, callable HTTPS endpoint, Firebase Admin initialization, or reusable server transaction helper was identified in this branch.
- The existence and configuration of any server runtime outside this repository cannot be established by source inspection here.

**Implementable**
- Reuse the architectural pattern of dependency-injected service core + adapters from `tools/provisioning`.
- Define a separate Timer Authority Service interface and a transaction/persistence port, then test it with an in-memory adapter before choosing a runtime.
- This is interface/domain work only; the provisioning service itself must not be repurposed as Timer Authority.

**Requires separate decision**
- Select/approve the trusted server runtime (for example, a Firebase server-side runtime compatible with the project's existing deployment policy).
- Add the corresponding source/config/dependencies only after 00 approval.
- No runtime initialization, endpoint, rules, or deployment is created by this report.

## 3. Minimum physical-field proposal for 02/00 review

The following is a minimum candidate mapping of already-required logical facts. Names below are illustrative field labels, not approved Schema properties or Firestore paths. They must be reconciled with BM-SDB Schema v1.1.0 and DB v2.4 before use.

### 3.1 TimerLifecycle — one authoritative current projection per BrewSession

Candidate minimum facts:
- `sessionId`: BrewSession identity (may be represented by the approved document key rather than duplicated field).
- `status`: IDLE / RUNNING / PAUSED / STOPPED lifecycle state.
- `lastSequence`: highest durably committed TimerLifecycleEvent sequence.
- `accumulatedElapsedMs`: sum of completed RUNNING intervals.
- `runningSinceServerUtc`: current RUNNING interval anchor; null when not RUNNING.
- `lastEventServerUtc`: latest committed lifecycle event timestamp.
- `updatedAtServerUtc`: optional projection-maintenance timestamp, not a substitute for event time.

Invariants:
- Projection is transactionally updated with event and operation result.
- It is a materialized projection, not the sole audit authority.
- On recovery, event replay and watermark must agree.
- No reuse of BrewSession.session_status, plan_snapshot, or execution_events.

### 3.2 TimerLifecycleEvent — append-only confirmed lifecycle facts

Candidate minimum facts:
- `sessionId`: owning BrewSession.
- `eventId`: unique event identity.
- `sequence`: positive contiguous Session-local sequence.
- `type`: START / PAUSE / RESUME / STOP.
- `serverConfirmedAt`: trusted server UTC timestamp.
- `operationId`: link to the operation that committed this event, subject to 02 review.
- `authorityVersion` or equivalent server-authority evidence, only if required by the approved contract.

Invariants:
- Append-only; no rewrite of confirmed event facts.
- Unique (sessionId, sequence) and unique event identity within the approved scope.
- Server timestamps are non-decreasing.
- No Planned Pour Event, Renderer frame, pointer sample, or client-only observation is stored as a TimerLifecycleEvent.

### 3.3 TimerOperation — durable idempotency and exact result

Candidate minimum facts:
- `authenticatedOwnerId`: derived from authenticated server principal, not caller-supplied.
- `sessionId`: authorized BrewSession.
- `operationId`: caller-generated stable operation identity.
- `requestFingerprint`: SHA-256 of the approved canonical request.
- `command`: START / PAUSE / RESUME / STOP.
- `expectedSequence`: sequence expected by the original request.
- `result`: exact durable confirmed result or definitive no-commit result as approved.
- `committedAtServerUtc`: server time for the committed result.

Logical identity:
`(authenticatedOwnerId, sessionId, operationId)`

Rules:
- Same key + same fingerprint returns the exact original durable result.
- Same key + different fingerprint returns definitive OPERATION_ID_CONFLICT without writes.
- Operation lookup precedes expectedSequence validation.
- No TTL before approved Session/audit retention policy; if policy is not approved, retain without TTL.

### 3.4 Atomic write set for Timer START

The server transaction must read and, where appropriate, contend on:
- authenticated principal and BrewSession owner/eligibility;
- existing Host/Session Start/Cancel Gate;
- TimerOperation identity;
- TimerLifecycle current sequence/state;
- authoritative event sequence.

On successful START it must atomically commit:
- the existing Gate winner outcome (reuse existing Gate; no parallel Timer gate);
- TimerLifecycleEvent START;
- TimerLifecycle projection and sequence;
- TimerOperation fingerprint and durable result.

If any part cannot be committed atomically, reject START with no partial writes.

This section is a field-level proposal only. No collection name, path, composite index, Security Rule, or physical Gate field is approved.

## 4. Confirmed Pour Event and BrewSession.execution_events

**Existing conceptual distinction**
- Planned pour events belong to the recipe/plan domain (for example, the committed Session plan snapshot).
- `BrewSession.execution_events` represents actual extraction execution observations, not Timer lifecycle.
- Timer START is not evidence that water was poured.
- Timer Projection, elapsed time, or a Renderer animation must not create a Confirmed Pour Event.

**Current code facts**
- `ManualPourInputController` emits local pointer position and pouring on/off callbacks.
- `ManualPourPracticeEngine` stores only local practice water, score, position, and trail; its module comment explicitly says it never writes BrewSession, BrewLog, or persistence.
- The current public app labels the water stream and practice score as preview/practice and says it does not create actual pour records or BrewSession.
- No server-confirmed Pour Event writer or BrewSession execution_events persistence adapter exists in the inspected branch.

**Mapping decision**
- Candidate: a Confirmed Pour Event may map to an existing `BrewSession.execution_events` item only if the approved v1.1.0 event payload contract explicitly represents the same actual-execution fact and required provenance.
- Not permitted: placing Timer START/PAUSE/RESUME/STOP in execution_events; promoting planned events or pointer observations directly to confirmed events; changing the meaning or shape of execution_events.
- If the existing event payload does not carry the required Session/plan revision, actual execution observation, confirmation provenance, and ordering/integrity facts, a separate schema decision is required. Do not add fields or a new entity without 02/00 approval.
- Confirmed Pour Event confirmation must be a Host/Session-authorized server commit; Renderer receives the resulting execution fact read-only.

## 5. Independently implementable work

Can continue without Schema/physical changes:
1. Timer Core domain tests and in-memory Authority conformance tests.
2. Pure canonical request fingerprint and typed error contract tests.
3. Server Authority Service interface and repository transaction-port interface, without Firebase imports or physical paths.
4. Emulator-independent transaction scenario tests using a deterministic fake transaction harness (clearly marked as non-Firestore evidence).
5. Renderer Projection adapter contract tests after 20_3 confirms the consuming boundary.
6. Pour Observation lifecycle tests that do not claim server confirmation or persistence.

Blocked pending 02/00:
- Actual Host Gate reuse and atomic Start/Cancel transaction.
- Firestore physical paths, collections, fields, and indexes.
- Firebase Admin/Functions/Cloud Run implementation and endpoint configuration.
- Security Rules and deployment.
- Persisted Confirmed Pour Event mapping to execution_events.

## 6. Evidence files inspected

At ref `7f8a71b30ec523b626850c07b04117ed6fa03d04`:
- `firebase.json`
- `README.md`
- `public/app.js`
- `public/brewmotion/renderer-host.mjs`
- `public/brewmotion/manual-pour-input.mjs`
- `public/brewmotion/manual-pour-engine.mjs`
- `tools/provisioning/package.json`
- `tools/provisioning/src/auth-service.js`
- `tools/provisioning/README.md`
- `docs/development/BM-20-BREWMOTION-INTEGRATION-REVIEW-20261127-001.md`
- `docs/development/BM-03-TIMER-AUTHORITY-ADAPTER-CONTRACT-DRAFT-20261128.md`

The inspected tree contains no checked-in Timer persistence adapter, Host/Session Gate implementation, Firebase Functions source, Firestore rules/index config, or Confirmed Pour Event persistence writer.

## 7. Required follow-up from 02

1. Confirm the canonical Host/Session Gate logical owner and locate its physical source outside this repository, if any.
2. Confirm whether `BrewSession.execution_events` can represent Confirmed Pour Event without schema/meaning change; provide the exact approved event payload contract.
3. Review the candidate minimum field list against v1.1.0 / DB v2.4 and return exact additions/omissions needed, without applying them.
4. Confirm the approved transaction boundary and server runtime owner.

## 8. Protection status

- BM-SDB Schema v1.1.0 unchanged.
- DB v2.4 unchanged.
- DEC-07 / DEC-09 / DEC-10-03 / DEC-11 unchanged.
- No BrewSession field semantics changed.
- No Firebase Production, Firestore, Security Rules, Collection, or Index changes.
- PR #12 remains Draft / Open / Unmerged.
