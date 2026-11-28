# BM-20_4-OBSERVATION-BOUNDARY-20261128-001

- Owner: 20_4 BrewMotion 3D
- Parent directive: BM-00-DISPATCH-20261128-20-RENDERER-001
- Base implementation: PR #17 stabilization branch
- Current branch: feat/20-brewmotion-host-renderer-boundary-20261128
- Status: Renderer-local implementation and unit-test additions; Host Observation Writer is not implemented or inferred.

## 1. Responsibility boundary

Renderer may:
- Read and display only Host-supplied Timer Runtime Projection and Host-owned frame state.
- Collect transient manual-pour pointer observations.
- Deliver an Observation through an explicitly injected callback.
- Dispose its own pointer listeners, RAF, audio and GPU resources.

Renderer must not:
- Create or mutate BrewSession or HostSessionGate.
- issue Timer Lifecycle commands or derive authoritative elapsed time from RAF/browser time.
- create or confirm an execution event.
- determine Owner/Actor identity or bypass Actor Mapping.
- write directly to Firestore.

## 2. Observation identity

The adapter creates a transient observationId. Within one adapter instance it rejects a duplicate ID for the same Session. The tracking is in-memory and lasts only for the adapter lifetime.

This is not a durable idempotency guarantee. If delivery was accepted by Host but its response was lost, only an approved Host Writer can reconcile a retry using durable idempotency. Renderer does not automatically retry.

## 3. Sample ordering

Each Observation starts sampleSequence at 1. The Renderer appends accepted samples with contiguous sequence values.

The adapter:
- rejects a repeated sample with identical bedX, bedZ and diagnostic client timestamp;
- rejects known client timestamps that move backward within a gesture;
- rejects an end timestamp earlier than the final accepted sample;
- retains unknown timestamps as null;
- checks sequence continuity before constructing the Observation;
- drops an Observation if the Session changes during the gesture.

Client timestamps are diagnostic input metadata only. They are not authoritative time, server UTC, Timer Runtime Projection time, or durable event sequence.

## 4. Dispose and Safe-Stop

Safe-Stop disposes the Observation adapter before disposing ManualPourInputController. This order is required because controller disposal synchronously emits a final controller-disposed gesture callback.

An incomplete active gesture is discarded. Any already-started Host callback cannot be retracted by Renderer, but a Promise completion that arrives after Renderer disposal is not forwarded to onPourObservationResult.

## 5. Host integration dependency

The inspected HostSessionAuthority exposes:
- createBrewSession()
- cancelSession()
- authorizeTimerStart()

The 02 HostSessionPersistenceAdapter / Timer persistence implementation and emulator tests cover parent creation plus OPEN Gate, Host Cancel shared Gate, and Timer START arbitration. These interfaces do not define a Pour Observation Writer or Confirmed Pour Event commit operation.

Therefore:
- onPourObservation remains an injected boundary;
- no new Host method, Firestore path, DTO, idempotency collection, or Confirmed status is introduced here;
- actual Observation persistence / confirmation remains pending the Host owner and 02/03 contract;
- Actor Identity Mapping remains upstream and unimplemented/unverified, and is not addressed in Renderer.

## 6. Validation plan

- Adapter tests: duplicate Observation IDs, sample duplicate suppression, timestamp regression, contiguous local sequence, Session switch, overflow, Promise delivery, adapter disposal.
- Renderer integration tests: active gesture disposal does not invoke Host callback; asynchronous Host completion after disposal does not invoke UI result callback.
- Full BrewMotion suite and Desktop/Mobile Chromium WebGL smoke tests through BrewMotion Renderer Runtime CI.
- Physical Galaxy testing remains separate from Chromium mobile emulation.
