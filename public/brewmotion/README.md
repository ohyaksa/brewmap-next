# BrewMotion Renderer Runtime Foundation

Status: **mounted in the BrewMap Next BrewMotion screen as an internal 3D preview and local practice module; authoritative Recipe / Timer Core / BrewLog integration remains pending**.

This module is an internal BrewMap Next Renderer support layer. It is not a separate application and it does not own BrewSession or Timer Core state.

## Implemented responsibilities

- `ResourceScope`: reverse-order, idempotent cleanup for resources created by one operation/frame.
- `createOwnedBuffer`: checked WebGL buffer allocation/upload with candidate cleanup on failure.
- `combineMeshesOutputFirst`: upload replacement output before releasing explicitly owned source meshes.
- `RendererSafeStop`: one-way Renderer stop latch; RAF/input/audio/transient cleanup precedes best-effort UI notification.
- `AudioSourceRegistry`: source+gain ownership and stop; does not close AudioContext or alter user audio preferences.
- `observeWebGLContext`: context-loss fail-stop hook; no automatic restoration/restart.
- `compileShader` / `linkProgram`: null/status/error checks and candidate cleanup.

## Hard boundaries

- No Timer Core or BrewSession imports.
- No Timer lifecycle mutations.
- No elapsed-time authority or server timestamp generation.
- No persistence, Firestore, authentication, recipe or BrewInputSnapshot writes.
- No automatic WebGL context restoration.
- No disposal of borrowed/static resources unless their owner explicitly registers them.

## Local unit tests

Run with Node.js 20 or later:

```bash
node --test tests/brewmotion/renderer-runtime.test.mjs
```

These tests exercise ownership and cleanup logic with mocks. They do not constitute Browser/WebGL device integration or visual rendering verification.

## Renderer Host

`renderer-host.mjs` provides the browser mount lifecycle, WebGL canvas sizing, ResizeObserver cleanup, RAF scheduling, host-owned frame-state projection, and terminal Safe-Stop on context loss or render exceptions. RAF timestamps are visual-only and never replace BrewTimer/Timer Core elapsed time. Unit tests: `node --test tests/brewmotion/*.test.mjs`.


## CPU Geometry Toolkit

`geometry.mjs` provides pure CPU mesh builders for triangle data, guide tubes/cylinders, spheres, Y-axis frusta, disks, rings, tori, and boxes. The shared vertex layout is 10 Float32 values (position 3, normal 3, RGBA 4). Geometry builders do not access WebGL; GPU upload remains the responsibility of an explicitly owned scene/mesh uploader.


## GPU Mesh Ownership

`mesh-uploader.mjs` converts the CPU 10-float vertex layout to owned WebGL buffers, concatenates CPU meshes without mutating sources, performs output-first GPU mesh replacement, and tracks scene-owned meshes through `MeshOwner`. Borrowed meshes are never released by the combine helper. If output upload fails, source meshes remain intact.


Geometry validation coverage includes finite vertex data, primitive bounds/counts, and invalid dimension rejection. GPU upload and source replacement have independent ownership tests.


## Static Scene Assets

`static-scene.mjs` ports the legacy Test 1.95 table/scale, glass server, and the three V60, Blue Bottle, and Kalita dripper/filter model groups into CPU-only geometry assets. It intentionally excludes the legacy page UI, timer loop, recipe fixture data, and live BrewSession integration. Each group can be uploaded by the MeshOwner/GPU uploader layer.


## Renderer Program and Materials

`renderer-program.mjs` ports the Test 1.95 vertex/fragment shader paths, including the material modes, cutaway section edge, and thermal color ramp. Shader compile/link checks use the shared checked helpers; required attribute/uniform locations are validated, temporary shader objects are released after linking, and the linked program has explicit ownership.


## Static Scene Renderer

`static-scene-renderer.mjs` composes the static asset groups, checked shader program, GPU mesh ownership, camera projection, and WebGL draw calls. The BrewMotion screen dynamically imports this module and mounts it only while that module is active; leaving the screen disposes the Renderer and its owned resources. Dripper switching supports V60, Blue Bottle, and Kalita. This first screen integration is a static scene preview, not yet the animated pour/bed simulation or Timer Core connection.


## Camera Controls

`camera-controller.mjs` adds orbit rotation by pointer drag (including touch through Pointer Events), wheel zoom, and keyboard controls (arrow keys plus/minus). Camera state is local to the Renderer; it does not mutate BrewSession or Timer Core. Input listeners and pointer capture are released on Renderer Safe-Stop/unmount.


## Dynamic Brewing Scene Preview

`dynamic-scene.mjs` builds render-only CPU geometry for the coffee bed, slurry surface, kettle, pour stream, moving droplets, impact ripples, server liquid, drips, and steam. `StaticSceneRenderer` consumes the Host's immutable frame-state projection, caches transient GPU meshes and refreshes them at up to 30 Hz, then releases replaced frame resources. The BrewMotion UI currently supplies an explicitly labelled demo-timer projection and separate pour/cutaway preview toggles. This projection is not a BrewSession, BrewTimer or Timer Core record.


## Optional ASMR Audio

`audio-engine.mjs` ports the procedural filtered-noise pour sound, droplet tones and beeps. It is created without opening an AudioContext; the user must explicitly enable ASMR from the BrewMotion screen. Audio sources are registered as source+gain pairs. Renderer Safe-Stop stops sources and disconnects its owned nodes but never closes AudioContext or silently changes the user's audio preference.


## Legacy Bed / Thermal Model

`legacy-bed-model.mjs` ports the Test 1.95 bed-surface equations, dome/crater shape, radial bed and crust geometry, cutaway wall, CO₂ bubble and percolation particles, slurry retention pool, and kettle/stream/slurry/server thermal decay model. The BrewMotion screen exposes cutaway and thermal modes separately; thermal colors are not applied unless the user explicitly enables the thermal preview.


## Legacy Pour / Kettle / Server Geometry

`pour-path.mjs` ports the legacy `targetFor` bloom/heavy/standard/reverse paths, event duration calculation, active pour trail, recipe guide path, gooseneck kettle geometry, parabolic stream, and server volume-level geometry. Dynamic preview now uses the volume-derived server liquid surface and the legacy stream/kettle builders. The current UI supplies a labelled standard-pour preview event; actual recipe events must come from the authoritative Recipe/Host projection before production use.


## Manual Pour Practice (Local Only)

`manual-pour-engine.mjs` ports a local practice timeline and scoring model for path accuracy, flow/drop-height accuracy, and total water amount. `manual-pour-input.mjs` maps pointer/touch gestures onto the bed plane; in practice mode, orbit pointer dragging is suspended and restored on exit. Flow rate and drop height can be adjusted from the BrewMotion UI. The current practice recipe is a clearly labelled demonstration recipe and all practice values remain in memory; nothing is written to BrewLog or BrewSession.


## Background / Visibility Policy

RendererHost suspends its visual RAF while the document is hidden and resumes rendering when visible. This is strictly a rendering/battery optimization: it does not pause, stop, or mutate BrewSession or Timer Core state. Context loss remains a terminal Renderer Safe-Stop condition.


## Renderer Performance Diagnostics

`RendererHost.performanceSnapshot` exposes a read-only rolling window (up to 120 frames) with FPS, last/average/p95 render callback duration, and last frame interval. `StaticSceneRenderer.performanceSnapshot` forwards the snapshot for local diagnostics and future profiling. Metrics reset their FPS sampling window when the document is hidden; no Timer Core state is read or changed by the monitor.


## Practice Scoring Policy

Path and flow/drop-height scores accumulate only while the user is actively pouring during an active recipe event. Idle time during an event does not penalize technique scores. Pouring outside an active recipe event remains penalized. The practice engine remains local-only and does not write BrewSession or BrewLog.


## Manual Pour Pointer Cancellation

The manual input controller ends the active pour on pointerup, pointercancel, or lostpointercapture. Ending is idempotent for a pointer ID: duplicate cancellation/lost-capture notifications do not emit a second stop transition. Renderer disposal releases any active pointer capture and ends local practice input.

## Dynamic Scene Cache Invalidation

The dynamic GPU scene cache key includes manual pour trail points in addition to the current impact position and water state. This ensures a changed path trail invalidates the cached geometry even when the pointer is stationary or water accumulation has reached its cap. Candidate-first GPU replacement remains in place: the previous valid scene is retained until all candidate meshes upload successfully.


## Follow-up Verification — 2026-11-28

GitHub Actions run [46028626673](https://github.com/ohyaksa/brewmap-next/actions/runs/46028626673) completed successfully on code commit `1e25ecc9e8fd3fff4dc57d48b37019afe1ac08cc`:

- Application shell syntax check: passed.
- Node unit tests: 89 passed, 0 failed.
- Playwright Chromium desktop WebGL smoke test: passed.
- Playwright mobile viewport-emulation WebGL smoke test: passed.
- Screenshot artifact: [desktop and mobile captures](https://github.com/ohyaksa/brewmap-next/actions/runs/46028626673/artifacts/15212813506).

This does not constitute physical Galaxy/Android device verification.


## Manual Pour Coordinate and Trail Verification — 2026-11-28

- Manual pointer coordinates are ray-projected from CSS client coordinates onto the coffee-bed plane using the same 40-degree vertical field of view and camera basis as the Renderer.
- Coordinate round-trip tests cover portrait, landscape and square viewport aspect ratios with a non-zero canvas offset. The projection uses the CSS canvas rectangle, so device-pixel-ratio scaling is not applied a second time.
- Manual trail samples are added only after at least 3 mm of bed-plane movement; stationary animation frames do not create duplicate points.
- The local practice trail is capped at 48 points. This bounds retained CPU trail data independently of practice duration.
- Manual trail segments use a consistent 5.5 mm tube radius and a small additional surface offset to reduce z-fighting against the moving bed surface.
- Segment interpolation now reaches the exact final trail point; endpoint radius and color are no longer truncated by dividing by the point count.

## Long-session Resource Boundaries

- Manual practice trail memory is bounded to 48 two-dimensional points; reset clears the trail.
- Dynamic scene GPU resources are candidate-built and uploaded before the prior scene scope is released. Failed candidate upload does not replace the last valid scope.
- The renderer refreshes dynamic GPU geometry at a maximum of approximately 30 Hz and disposes replaced owned buffers through ResourceScope.
- Automated tests cover the fixed trail bound, duplicate-sample suppression, reset cleanup, cache-key invalidation and owned-resource disposal.
- This is an automated ownership/bounded-data verification, not a measured physical-device GPU-memory or thermal benchmark.

## Render Failure Recovery Boundary

- A render exception or WebGL context loss stops the current RendererHost permanently and releases its owned resources.
- Recovery is performed by disposing the failed renderer and mounting a fresh StaticSceneRenderer; the stopped host is not restarted or reused.
- A new integration test injects a draw failure, confirms Safe-Stop, then mounts a new Renderer on the same test canvas and verifies drawing resumes.
- WebGL context loss remains terminal for that context. This test does not claim that a lost WebGL context can be restored in place.


## Dynamic GPU Refresh Rate Enforcement — 2026-11-28

The dynamic-scene cache key includes frame-derived values such as `timeSec`, so the key may change on every animation frame. The refresh gate now enforces the 33 ms minimum interval after an initial scene build even when the key changes continuously. Identical keys are skipped regardless of elapsed time. This keeps expensive CPU geometry generation and GPU buffer replacement to approximately 30 Hz maximum while the Renderer may continue drawing at the display refresh rate. A renderer integration test changes `timeSec` on every frame and verifies GPU buffer creation is skipped inside the interval and resumes after it.


## Committed GPU Buffer Diagnostics — 2026-11-28

- `uploadMeshData` reports the uploaded Float32 vertex payload size (`byteLength`) for every owned GPU mesh.
- `StaticSceneRenderer.resourceSnapshot` provides read-only counts and payload-byte totals for the currently committed static and dynamic mesh buffers, plus a lifetime dynamic-scene build counter.
- When the Renderer is stopped or disposed, live committed-buffer counts and bytes report zero.
- The byte count is the uploaded vertex payload only. It is not a measurement of physical VRAM allocation and excludes driver overhead, command buffers, textures, framebuffer storage, and temporary candidate allocations during output-first replacement.
- Use `renderer.resourceSnapshot` together with `renderer.performanceSnapshot` when profiling long manual-practice sessions.

## 2026-11-28 Resize / Pointer / Cache / Resource Regression Follow-up

- **ResizeObserver:** an injected observer test changes the canvas CSS rectangle, verifies the backing resolution and WebGL viewport are updated, confirms a render is scheduled, and checks that Safe-Stop disconnects the observer.
- **Manual Pour boundary:** an invalid or throwing initial projection is rejected before pointer capture or pouring begins. Invalid move projections are ignored so the last valid bed coordinate is retained. Pointer starts require a finite pointer identifier.
- **Ray boundary:** portrait/mobile-style rectangles with non-zero offsets are covered by round-trip tests. Extreme off-canvas rays are checked for finite coordinates and bed-radius clamping. Rays parallel to the bed plane or intersecting only behind the camera return `null`; they are never coerced to the bed center.
- **Dynamic cache invalidation:** disabling dynamic rendering releases its committed buffers; re-enabling builds a fresh scene. The 33 ms refresh guard continues to suppress rebuilds inside the interval.
- **Candidate upload failure:** the integration test injects failure during the second candidate Buffer upload. It verifies the failed allocation and already-uploaded candidate are released before the previous committed dynamic scene is released by Safe-Stop.
- **Repeated replacement:** 40 successive dynamic scene replacements verify that committed static/dynamic Buffer counts and payload-byte totals remain bounded, old dynamic buffers are released, and disposal returns live counts/bytes to zero.
- **Performance diagnostics:** the RendererHost retains at most 120 render-duration samples during long-running sessions.
- **Automated CI:** run [46074297928](https://github.com/ohyaksa/brewmap-next/actions/runs/46074297928) on commit `ef01165767568bc0e05f85f454f9cac3789a7d08` completed successfully: 98 Node tests passed, 0 failed; Desktop and Mobile Chromium WebGL Smoke Tests passed. Screenshot artifact: [desktop/mobile captures](https://github.com/ohyaksa/brewmap-next/actions/runs/46074297928/artifacts/15234092875).
- **Device boundary:** these results are hosted Ubuntu/Chromium and mock-WebGL automation. Physical Galaxy GPU memory, thermal behavior, touch latency, and audio output remain unverified.

## Final Regression Verification — 2026-11-28

- Latest verified implementation includes the no-intersection ray correction: parallel rays and rays that meet the bed plane only behind the camera return `null`; Manual Pour refuses to start on an invalid initial projection.
- GitHub Actions [46074635730](https://github.com/ohyaksa/brewmap-next/actions/runs/46074635730) completed with **99 Node tests passed, 0 failed**, plus successful Desktop and Mobile Chromium WebGL Smoke Tests.
- Verified commit: `c7c74c343b6eee0274bb565980cce2e6d752478a`.
- Screenshot artifact: [Desktop + Mobile captures](https://github.com/ohyaksa/brewmap-next/actions/runs/46074635730/artifacts/15233798568).
- This CI run validates the implementation and test changes in that commit. Later changes to the acceptance-map document do not modify runtime source or tests.

## Timer Core / Pour Event Integration Boundary — 2026-11-28

This section records the current 03_3 handoff result and the safe integration seam for the Renderer. It documents boundaries only; it does not define a new API, DTO, field, enum, collection, persistence path, or Schema extension.

### Current implementation status

- No authoritative Timer Core source module, lifecycle export, server-time provider, runtime projection, or subscribe/unsubscribe API has been found in the reviewed repository branches.
- The `elapsedSeconds` counter in `public/app.js` is a local demonstration timer. Renderer RAF `timestampMs` and `deltaSeconds` are visual-frame values only. Neither is authoritative brew elapsed time.
- No implemented Confirmed Pour Event creator or Host publication mapper has been found.
- The 02 Schema-backed PourEvent validator is accepted as the structural validation basis, but it does not establish event identity uniqueness, array ordering, Session eligibility, Timer lifecycle, or Host publication policy.

### Data ownership and meaning

- `RecipeVersion.pour_events` is the versioned brew plan.
- `BrewSession.plan_snapshot.pour_events` is the plan snapshot selected for that Session.
- `BrewSession.execution_events` represents actual execution observations. It must not be reconstructed by mutating or relabelling the plan events.
- “Confirmed” at the current logical handoff means that Host has accepted the committed Session plan for publication. It is not a new PourEvent Schema enum and does not assert that water was physically poured.
- Actual pour observations remain separate from planned recipe events.

### Renderer input and update channels

- The Renderer may consume only a Host-approved immutable View belonging to the active committed Session.
- `RendererViewAdapter` remains contract-neutral. The Host must inject the approved view inspection, revision comparison, and digest verification rules; no production field mapper is currently implemented.
- The immutable Host View publication revision and Timer runtime updates are separate channels. A Timer tick must not increment Host `view_revision`.
- Calculation Input revision/hash, committed BrewInputSnapshot input_revision/hash, Host view_revision, and any future Timer runtime update token are distinct identity/version axes. They must not be substituted for one another.
- RendererHost's `getFrameState` callback and RAF loop are rendering mechanisms, not a Timer Core subscription contract.

### Event and fact handling constraints

- Do not sort or rewrite event arrays, synthesize event IDs/sequences, or assume event_id/sequence uniqueness until the Host ordering/idempotency policy is agreed by 02, 03_3 and 20_3.
- Do not treat Schema-valid structure as proof that an event is eligible for execution or publication.
- Preview, Candidate, and uncommitted data must not enter a runnable Renderer View.
- Reject the complete candidate View when required event structure or Host eligibility fails; do not partially publish a malformed event sequence.
- Preserve `water.added_g` and `water.cumulative_g` as distinct facts. Cumulative mass is not another added-mass amount.
- Preserve Unknown, null, absent, and numeric zero as distinct states. Never coerce Unknown mass to zero or estimate it.
- Demo/manual-practice numeric defaults and fallbacks remain limited to the explicitly labelled demo/practice path. They must not be reused to fill missing authoritative Host facts.

### Session teardown and Safe-Stop

- On actual Session end or Session switch, the Host owner must unsubscribe that Session's runtime source, dispose its subscription resources, and clear the Adapter's accepted Session View before accepting another Session.
- `RendererViewAdapter.clearSession()` clears the active Session, accepted View, and accepted revision. A delivery received with no active Session is rejected; a previous Session's delivery is rejected after a different Session begins.
- Renderer Safe-Stop remains limited to Renderer-owned RAF, input, observer, audio, and GPU resources. It must not Pause, Stop, Reset, or end Timer Core/BrewSession.
- Hiding the document may suspend visual RAF only. Timer lifecycle and elapsed time continue to follow the authoritative DEC-10 policy independently.
- Re-entry/remount must obtain the same BrewSession's latest Host View and Timer runtime projection from their owners; Renderer-local elapsed time must never restart or reconcile authoritative time.

### Integration gates — pending authoritative implementation

The following work stays blocked until the real Timer Core/Host contracts are provided with code paths, types, tests, and revisioned evidence:

1. Timer Core read-only Runtime Projection and subscribe/unsubscribe.
2. Server-confirmed UTC/elapsed-time binding and background/re-entry reconciliation.
3. Confirmed plan-publication gate and separate execution-event publication.
4. Host mapper from the approved Session snapshot to the immutable Renderer View.
5. Agreed event identity, ordering, idempotency, and all-or-nothing rejection rules.

Until those gates are met, the Renderer remains an independently tested visualization/practice module. No new runtime API is invented, and BM-SDB Schema v1.1.0, DB v2.4, and DEC-07/10/11 remain unchanged.


### Timer Runtime Projection bridge — 2026-11-28

- `RendererTimerRuntimeBridge` is a read-only subscription consumer for the existing Timer Core `subscribe(listener)` projection channel.
- The Host owner must call Timer Core `reconcile()` before connecting and pass its successful same-Session result. The bridge itself never calls `reconcile()`, `start()`, `pause()`, `resume()`, or `stop()`.
- The bridge validates Session identity, verification state, elapsed/null semantics, sequence and channel-local `runtimeToken`; duplicate or reordered tokens are ignored.
- Session replacement invalidates the previous generation, unsubscribes the previous source, clears the previous projection, and rejects callbacks retained by an older generation.
- An `UNVERIFIED` projection immediately clears the previous elapsed value. A malformed same-Session projection also fails closed; it cannot leave a stale RUNNING value visible.
- The bridge exposes the last accepted projection for the existing Renderer frame-state callback. It does not increment Host `view_revision` and does not interpolate elapsed time using browser clocks or RAF.
- The bridge is an integration seam only. The checked repository material still does not identify an implemented Host/Session Start/Cancel Gate or an approved production Host subscription owner. No Timer Core authority adapter, Firestore write, or Execution Event writer is added here.
- Pour Observation remains a separate input-observation concern. It is not a Timer lifecycle event and is not a Confirmed Execution Event. Actual Host delivery must use an existing Host path confirmed by 02; no persistence path is invented by Renderer.


### Manual Pour Observation collection — 2026-11-28

- The existing `ManualPourInputController` and `ManualPourPracticeEngine` remain in place. The controller now offers optional gesture start/sample/end callbacks; existing practice callbacks and pointer-capture behavior remain available.
- `RendererPourObservationAdapter` collects a temporary `observationId`, active Host-provided Session ID, input kind, local sample sequence, bed coordinates, diagnostic client timestamps, and termination reason.
- Pointer-up, pointer-cancel, lost capture, and controller disposal are retained as distinct termination reasons. Session change during a gesture, missing active Session, invalid samples, or sample overflow prevent delivery.
- The observation deliberately contains no durable `event_id`, no authoritative execution `sequence`, no Confirmed status, and no actual added/cumulative water mass. It is only a Renderer input observation.
- `StaticSceneRenderer` accepts optional `getObservationSessionId` and `onPourObservation` injection points. Without an active committed Session resolver, the existing local practice behavior continues and no observation is delivered.
- The callback is an integration seam, not a Host implementation. 02 has not verified an existing Host/Session Gate or approved execution-event writer path; no new Gate, API, DTO, persistence path, Schema field, or Firestore operation is introduced.


### IF-01 / IF-02 verification and delivery outcome separation — 2026-11-28

**IF-01 exact Timer Core Projection contract**
- The consumer preserves the seven producer fields without renaming or deriving them: `sessionId`, `status`, `verification`, `elapsedMs`, `serverConfirmedAtMs`, `lastSequence`, and `runtimeToken`.
- `runtimeToken` is the Timer Runtime Channel's in-memory channel-local ordering token. It is not Host `view_revision`, a BrewSession revision, or a durable sequence.
- `serverConfirmedAtMs` is the server read/reference instant (`serverNowUtcMs`) used to calculate the published `elapsedMs`. It is not the START event's `serverConfirmedAtMs`.
- Re-entry requires a successful same-Session `reconcile()` result supplied by the owner before the bridge subscribes. The bridge itself never calls `reconcile()` or Timer lifecycle commands.
- Session switch invalidates the old generation and detaches the old subscription before the new subscription is installed. Callbacks captured by an old generation cannot update the new Session.
- On Session replacement, the bridge also publishes an explicit `null` projection to external observers before the next Session's first projection. If a synchronous subscription replay is followed by a failed subscription setup, the bridge revokes that externally published projection as well.
- `UNVERIFIED` clears the previous elapsed immediately; malformed same-Session projections fail closed. Duplicate and reordered runtime tokens are rejected.
- The existing StaticSceneRenderer frame-state seam reads the current projection from an injected `getTimerRuntimeProjection` callback. Host `view_revision` remains untouched.
- The application demo entry point in `public/app.js` still uses its local demonstration timer and does not instantiate a production Timer Core/Host owner. Therefore the Renderer consumer seam is implemented and unit-tested, but end-to-end application wiring remains pending the actual Host owner/Gate path. This is not reported as a live production Timer integration.

**IF-02 Observation creation versus Host delivery**
- `RendererPourObservationAdapter.end()` returns `observationCreated` separately from `deliveryStatus`.
- If an Observation is created, the result includes a `delivery` Promise resolving to `{status:"DELIVERED"|"FAILED", ...}`. A Promise-returning Host callback initially reports `deliveryStatus:"PENDING"`; a synchronous throw reports `FAILED` immediately.
- Missing Host callback is `FAILED / HOST_DELIVERY_NOT_CONFIGURED`; it is never treated as a successful no-op.
- Synchronous callback throw, asynchronous rejection, and malformed thenable access are converted to explicit failed delivery results. No automatic retry is performed; retry/idempotency remains a Host contract decision.
- A returned thenable's `then` accessor is read once and the captured method is invoked, so stateful/throwing accessors cannot escape the explicit delivery-result boundary. `DELIVERED` still means callback completion only, not Host approval or persistence.
- `StaticSceneRenderer` reports the eventual outcome through optional `onPourObservationResult`. This notification does not promote the Candidate to a durable or Confirmed event.
- The local gesture is cleared before the Host callback runs. Pointer-up/cancel/disposal and Manual Pour Practice completion do not wait for Host delivery; Host failure cannot leave the local practice pointer active.
- No durable event_id, authoritative sequence, Confirmed status, BrewSession write, or new persistence path is created by Renderer.


## Renderer Observation identity, ordering, and disposal boundary — 2026-11-28

- A Renderer Observation is a transient user-input record scoped to the currently committed Session ID supplied by the Host. It is not a BrewSession execution event, Timer Lifecycle event, or Confirmed Pour Event.
- The Renderer creates a candidate `observationId` and prevents reusing that ID within the same Session for the lifetime of that Renderer-side adapter instance. This is an in-memory guard only; it is not durable idempotency and does not replace Host-side deduplication.
- Each accepted gesture sample receives a local `sampleSequence` beginning at 1 and increasing by one. The sequence is scoped to that Observation only; it is not a durable execution sequence and does not establish server ordering.
- Exact repeated samples with the same bed coordinates and diagnostic client timestamp are not appended. A known client timestamp lower than the preceding accepted sample, or an end timestamp lower than the final accepted sample, is rejected. Unknown client timestamps remain null and are never guessed.
- If the committed Session changes during a gesture, the Observation is discarded. A missing Session, invalid sample, duplicate Observation ID, sample overflow, or invalid sequence also fails closed.
- Renderer Safe-Stop permanently disposes the Observation adapter before disposing the pointer controller, because pointer-controller disposal emits a synchronous terminal gesture callback. The incomplete gesture is discarded; no new Host delivery is initiated.
- Any asynchronous Host callback completion that arrives after Renderer disposal is ignored by the Renderer/UI result callback. This does not cancel a Host operation that had already been invoked before disposal; its result remains the Host's responsibility.
- Host callback completion (`DELIVERED`) remains distinct from Host approval, durable persistence, or execution confirmation.

### Host dependency status

- The inspected 03_4 `HostSessionAuthority` exposes BrewSession create, Host Cancel, and Timer START authorization. Its 02 persistence adapter supports the shared OPEN/Cancel Gate transaction path.
- No Host Pour Observation intake/Writer method or Confirmed Pour Event commit contract was found in those interfaces. 20_4 must continue to expose only the injected `onPourObservation` callback boundary and must not invent a Writer, Gate mutation, Firestore path, or confirmation status.
- Auth UID → Owner/Actor mapping remains an upstream dependency. Renderer does not resolve or synthesize Actor identity.


## Host Integration Facade — 2026-11-28

`integration-facade.mjs` is the stable composition point for the application Host. It exposes the existing Renderer injection points and owns the read-only Timer Projection bridge; it does not become a second authority.

Example:

```js
import { createBrewMotionIntegration } from "./brewmotion/integration-facade.mjs";
import { StaticSceneRenderer } from "./brewmotion/static-scene-renderer.mjs";

const integration = createBrewMotionIntegration({
  // Must return the Host's currently committed Session ID, or null.
  getObservationSessionId: () => host.getCommittedSessionId(),
  // Must forward the transient observation to the existing Host Gate/writer.
  // Until that path is confirmed, leave null; delivery will report FAILED.
  onPourObservation: observation => host.deliverPourObservation(observation)
});

// Host owner performs reconcile; Renderer never calls it.
const reconciliation = await timerCore.reconcile();
integration.connectTimerCore({ sessionId, timerCore, reconciliation });

const renderer = new StaticSceneRenderer({
  canvas,
  ...integration.rendererBindings,
  getFrameState: () => host.getRendererFrameState(),
  practiceEngine
}).mount();

// On Session change/end, Host explicitly clears the old projection.
integration.clearTimerSession("host-session-changed");

// On module unmount, dispose Renderer and then the integration facade.
renderer.dispose();
integration.dispose();
```

The names `host.getCommittedSessionId`, `host.deliverPourObservation`, and `host.getRendererFrameState` above are illustrative Host-side functions, not existing BrewMap APIs. Replace them only with verified functions from the owning module. Do not create a parallel Gate or writer to satisfy this example.

### Integration ownership

- Host owns Session eligibility, Timer Core instance, successful reconciliation, lifecycle commands, persistence, idempotency, and confirmed execution facts.
- `integration-facade.mjs` only composes existing callbacks and the read-only Projection bridge.
- Renderer receives `getTimerRuntimeProjection`, `getObservationSessionId`, and `onPourObservation` through `rendererBindings`.
- Observation callback completion means delivery callback completion only. It does not prove durable persistence or a Confirmed execution event.
- If the Host delivery callback is absent, Renderer reports `HOST_DELIVERY_NOT_CONFIGURED`; no success is fabricated.
- Clear the Timer Session on Host Session switch/end, and dispose the integration facade when the module is permanently unmounted.

Automated facade tests: `node --test tests/brewmotion/integration-facade.test.mjs`.


## Timer Core lifecycle domain

`timer-core.mjs` is the pure lifecycle and authoritative elapsed-time domain core. It accepts only an injected authority port (`readLifecycle` and `commitTransition`) and derives elapsed time from server-confirmed UTC. It does not implement authentication, Owner/Session authorization, a Host Start/Cancel Gate, Firebase access, Firestore paths, persistence, API endpoints, or physical Schema mapping.

The Host must first reconcile the same Session successfully, then pass that reconciliation result to `createBrewMotionIntegration().connectTimerCore()`. The integration facade exposes a read-only Runtime Projection to Renderer; it does not expose Timer lifecycle commands. The Host remains the sole caller of Timer Core commands and the owner of reconciliation, authority, and persistence.

`timer-runtime-bridge.mjs` validates the seven-field Runtime Projection, rejects stale runtime tokens and cross-Session callbacks, and clears invalid or UNVERIFIED elapsed values. `integration-facade.mjs` is a composition point for an eventual Application Host; it is not itself the BrewSession Host or a server adapter.

**Current application boundary:** `public/app.js` still uses a clearly labelled local demo timer and does not instantiate Timer Core or the integration facade. This integration branch adds the domain module and executable bridge-level tests; it does not claim live BrewSession, Host Gate, server authority, or persistence integration.
