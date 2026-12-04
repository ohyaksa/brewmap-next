# BM-03 HostSessionGate Logical State / Transition Contract

- Document ID: BM-03-DOC-20261128-HOSTSESSIONGATE-TRANSITIONS-001
- Owner: 03_4 Timer Core / Host authority coordination
- Joint physical/field owner: 02 DB / Firebase
- Approval basis: BM-00-DEC-20261128-TIMER-FREE-001
- Status: 03 logical contract proposal — 02 Runtime Authority Extension v1.0.0 joint review and co-sign required
- Physical paths, field names, serializers and transaction wiring: NOT defined here

## 1. Authority rule

HostSessionGate is the one shared Host / Timer Start-Cancel serialization point for a single committed BrewSession.

The evaluator's `ownerScopeId` is supplied by 02 only after verifying the approved Auth UID → IdentityCrosswalk → owner_user_id → Actor → BrewSession.owner_actor_id chain. It must resolve to the canonical owner scope of the requested BrewSession. It is not inferred from raw Auth UID or owner_user_id, and it is never supplied by the browser caller.

It is not:
- Timer lifecycle state;
- BrewSession.session_status;
- BrewSession.execution_events;
- a second Timer-only gate;
- a client-side lock or optimistic UI flag.

The Gate winner is determined only by the successful commit order of the single trusted Firestore REST transaction. Browser request arrival time, local timestamps, UI state, Timer Core IDLE, or Renderer state cannot decide the winner.

## 2. Logical state machine

The Gate has exactly three logical states:

| Current state | Action | Resulting state | Decision |
|---|---|---|---|
| OPEN | Timer START | START_COMMITTED | Timer START wins |
| OPEN | Host Cancel | CANCEL_COMMITTED | Host Cancel wins |
| START_COMMITTED | Exact same Timer START operation | unchanged | Return exact original committed result |
| START_COMMITTED | Different Timer START operation | unchanged | Reject; another START already won |
| START_COMMITTED | Host pre-start Cancel | unchanged | Reject; START won first |
| CANCEL_COMMITTED | Exact same Host Cancel operation | unchanged | Return exact original committed result |
| CANCEL_COMMITTED | Different Host Cancel operation | unchanged | Reject; another Cancel already won |
| CANCEL_COMMITTED | Timer START | unchanged | Reject; Host Cancel won first |

No transition returns to OPEN. No START_COMMITTED ↔ CANCEL_COMMITTED transition is permitted.

A missing, unreadable, malformed, wrong-Owner or wrong-Session Gate is not equivalent to OPEN. It is an unavailable/Unverified state and must fail closed.

## 3. Timer lifecycle after the Gate winner

- Timer START is permitted only by the OPEN → START_COMMITTED transaction.
- PAUSE / RESUME / STOP are permitted only after START_COMMITTED and remain TimerLifecycle transitions owned by 03.
- Timer PAUSE / RESUME / STOP do not change the HostSessionGate winner state.
- Host pre-start Cancel is not a Timer Core command and must not be translated to STOP.
- If a separate post-start abort/stop user action is needed, it requires a distinct Host/Timer lifecycle decision. It must not retroactively rewrite the pre-start Gate winner.

## 4. Operation identity and replay

The winning action records an operation identity and a server-computed canonical request fingerprint.

- Timer START uses the Timer Operation identity and fingerprint governed by the 03 Timer Authority contract.
- Host Cancel uses the existing Host operation identity / canonical request contract.
- Exact same winner kind + Operation ID + fingerprint returns the exact prior committed result.
- Same Operation ID with different command or request content is OPERATION_ID_CONFLICT.
- A different Operation ID cannot silently replace a committed winner.
- Operation lookup precedes expectedSequence checks for Timer command retries.
- The Gate result, winning operation, Timer Event/Head/Operation (for START), and Host Cancel's own committed outcome (for Cancel) must be durable in the same transaction as the winner state.

The Gate must not make its own result diverge from the durable TimerOperation or Host Cancel operation result.

## 5. Atomic transaction boundary

Both contenders must read the same common Gate record in the same Firestore REST read-write transaction:

**Timer START transaction**
1. Verify Firebase ID token / authenticated Owner in the approved Worker boundary.
2. Verify the required Auth UID → IdentityCrosswalk → owner_user_id → owner_actor_id → BrewSession.owner_actor_id chain.
3. Read the same HostSessionGate used by Host Cancel.
4. Resolve Timer Operation replay before expectedSequence.
5. Read Timer Head and full Timer Event history.
6. Require Gate OPEN and validate Timer lifecycle command / server UTC.
7. Stage Gate = START_COMMITTED.
8. Atomically commit Gate + TimerLifecycleEvent + TimerLifecycle Head + TimerOperation exact result.

**Host Cancel transaction**
1. Verify the same authenticated Owner and BrewSession.
2. Read the exact same HostSessionGate.
3. Resolve Host Cancel Operation replay.
4. Require Gate OPEN.
5. Stage Gate = CANCEL_COMMITTED and the existing Host Cancel outcome.
6. Atomically commit Gate + Host Cancel operation/result.

All transaction reads must complete before writes. A transaction retry restarts the whole read/validate/evaluate process and samples a fresh Worker UTC for that attempt. Aborted attempt time values are discarded.

If START and Cancel race, Firestore transaction conflict/retry semantics determine which successfully commits first. The loser must re-read the committed winner and return the corresponding stable rejection/replay; it must never overwrite the winner.

## 6. Semantic contract versus physical mapping

The following semantic facts must be represented, but this document does not choose their physical names or encoding:

- BrewSession identity / Gate scope;
- current winner state: OPEN / START_COMMITTED / CANCEL_COMMITTED;
- winner kind: TIMER_START / HOST_CANCEL;
- winning operation identity;
- canonical request fingerprint/version;
- server-confirmed committed UTC;
- exact durable winner result.

02 Runtime Authority Extension v1.0.0 must define exact physical field names, data types, allowed values, key encoding, missing-document initialization, locator rules, security boundaries and Firestore REST transaction mapping. Those details must be consistent with this logical state machine and require the existing 00 approval scope.

The initial OPEN Gate must be created or provisioned by the approved HostSession owner boundary. Timer START must not invent a Gate document when it is missing.

## 7. 03 executable reference implementation

- \`tools/timer-authority/src/host-session-gate.mjs\`
- \`tests/brewmotion/host-session-gate.test.mjs\`

This is a pure state-transition evaluator. It returns a staged nextGate candidate but performs no read/write/commit. The 02 transaction adapter must call it using the Gate read in the same transaction and commit the returned transition with the appropriate Timer/Host facts.

The unit tests exercise the logical decision table only. They are not Firestore Emulator race evidence.

## 8. Joint review requested from 02

02 should compare Runtime Authority Extension v1.0.0 against this state machine and answer:
1. Does one logical HostSessionGate represent the approved Host Start / Cancel winner rule?
2. Is initial OPEN creation owned by the correct Host/Session lifecycle transaction?
3. Does Timer START atomically persist Gate + Event + Head + Operation?
4. Does Host Cancel use the exact same Gate document and transaction conflict boundary?
5. Are exact winner replay and changed Operation ID reuse conflict handled consistently?
6. Are missing Gate, owner mapping uncertainty, and malformed states fail-closed?
7. Does Worker retry re-read Gate and sample a fresh UTC without reusing aborted-attempt time?

Any required semantic change must be jointly recorded by 02/03 and sent to 00_10 before implementation.

## 9. Status

- Logical decision table: prepared by 03_4.
- Pure evaluator + unit tests: implemented on 03 Timer branch.
- 02 exact physical Runtime Authority Extension: pending.
- Actor / BrewSession physical mapping: pending verification.
- Worker / Firestore REST transaction adapter: 02 implementation pending.
- Emulator Start-vs-Cancel concurrency proof: pending.
- Production wiring: not performed.
