# BM-20 Renderer Acceptance Mapping — F-01~F-09

Date: 2026-11-27  
Branch: `feat/20-brewmotion-renderer-20261127`  
PR: [#2](https://github.com/ohyaksa/brewmap-next/pull/2)

This map applies the historical Renderer F-01~F-09 review criteria to the new BrewMap Next internal module. It does not change the historical legacy-source findings.

| ID | Acceptance area | Next module evidence | Assessment |
|---|---|---|---|
| F-01 | Frame/operation resource ownership | `ResourceScope`, `MeshOwner`, dynamic candidate scope; reverse-order/idempotent cleanup | Implemented |
| F-02 | Output-first mesh replacement | `combineGpuMeshesOutputFirst`; dynamic scene retains previous scope until candidate uploads all succeed | Implemented |
| F-03 | WebGL errors / context loss / shader-program fail-stop | `createOwnedBuffer`, `compileShader`, `linkProgram`, `observeWebGLContext`, terminal RendererHost Safe-Stop | Implemented |
| F-04 | Input mutation stop latch | Camera and manual input listeners are disposed before UI notification; manual input ends on pointerup/pointercancel/lostpointercapture; duplicate end notifications are idempotent; manual mode suspends orbit pointer input | Implemented |
| F-05 | Safe-Stop core vs best-effort UI | RAF cancel → observer/input detach → audio stop → GPU disposal → UI notification; cleanup errors retained in `cleanupErrors` | Implemented |
| F-06 | Persistent loop / one-shot audio ownership | AudioSourceRegistry owns source+gain pairs; AudioEngine owns loop and one-shot sources; Safe-Stop stops sources without closing AudioContext | Implemented |
| F-07 | render/renderUI/setRecipe commit contract | Render exceptions propagate to RendererHost and Safe-Stop; dripper selection is validated. This module has no separate `renderUI` or `setRecipe` API; frame input is read-only projection | Adapted / no legacy API parity claim |
| F-08 | event.label fallback | No event-label UI rendering in the current module; recipe event type is used for local practice path calculation | Not applicable |
| F-09 | brewMap outer-shape validation | New module does not consume a `brewMap` outer object; it receives explicit Renderer options and frame projection | Not applicable |

## Verification boundary

- Node unit tests and Mock WebGL/WebAudio tests: 83 passed, 0 failed in GitHub Actions run [46002858398](https://github.com/ohyaksa/brewmap-next/actions/runs/46002858398).
- Playwright Chromium desktop and mobile viewport WebGL smoke tests: passed.
- Physical Galaxy/Android GPU, thermal, touch-latency and audio-output tests: not performed.
- BrewMap Recipe event timeline and authoritative Timer Core frame projection: not connected; current UI uses a labelled demo timer and demo recipe.
- No BrewSession, BrewLog, Firebase, Firestore, or production data writes.


## 2026-11-28 Follow-up Review

- Manual pour pointer lifecycle now has unit coverage for pointercancel, lostpointercapture, unrelated pointer IDs, duplicate end notifications, and disposal.
- Dynamic scene cache key now includes `manualTrailPoints`; unit coverage verifies that changing the trail changes the cache key.
- Follow-up GitHub Actions run [46028626673](https://github.com/ohyaksa/brewmap-next/actions/runs/46028626673): SUCCESS; 89 Node tests passed, 0 failed; Chromium desktop and mobile viewport-emulation WebGL smoke tests passed.
- Screenshot artifact: [desktop and mobile captures](https://github.com/ohyaksa/brewmap-next/actions/runs/46028626673/artifacts/15212813506).
- Physical Galaxy/Android verification remains pending.


## 2026-11-28 Manual Pour / Recovery Follow-up

- **Coordinate mapping:** added projection round-trip tests for portrait, landscape and square CSS viewport rectangles with non-zero canvas offsets. Input uses CSS client coordinates and does not multiply by device pixel ratio again.
- **Trail continuity:** fixed final-segment interpolation denominator; trail now uses a consistent 5.5 mm radius and a small surface lift to reduce z-fighting.
- **Trail data bound:** manual practice samples only append after 3 mm of movement, ignore stationary frame duplicates, cap at 48 points, and clear on reset.
- **Long-session resource policy:** dynamic scene replacement remains candidate-first; old owned GPU resources are disposed after successful candidate upload. Automated checks cover bounded CPU trail data and resource ownership. Physical GPU memory/thermal profiling on a Galaxy device remains pending.
- **Render recovery:** added integration coverage for a simulated draw failure, Safe-Stop and successful rendering after mounting a fresh Renderer instance. A lost WebGL context itself remains terminal; in-place context restoration is not implemented.
- **Latest code under verification:** a02fcc4ee4cb70e102beffa5d936cfe0aad79b96. Application shell syntax and the complete Node unit-test step passed. Desktop/mobile Chromium WebGL smoke tests were still running when this document update was prepared; do not treat this run as a full CI pass until its final conclusion is SUCCESS.


## 2026-11-28 Dynamic Refresh Rate Guard

- Corrected a refresh-throttle condition that previously limited updates only when the cache key stayed identical. Because the cache key includes frame-derived time, it could otherwise trigger dynamic CPU/GPU mesh replacement on every RAF frame.
- The renderer now skips an unchanged key unconditionally and enforces a minimum 33 ms interval before replacing a changed dynamic scene after the initial build.
- Added an integration test that changes time on successive frames, verifies no additional GPU buffers are created inside the 33 ms window, and verifies that the latest state is built after the interval.
- The display/render loop continues independently; only dynamic-scene CPU/GPU rebuilding is rate-limited.
- Verification is tied to the CI run for the follow-up code commit; report the final Actions conclusion separately.


## 2026-11-28 Committed GPU Payload Diagnostics

- GPU mesh wrappers now retain the uploaded Float32 payload byte length.
- `StaticSceneRenderer.resourceSnapshot` exposes static/dynamic committed buffer counts, byte totals, combined tracked payload bytes, and successful dynamic-scene build count.
- After Safe-Stop/disposal, the snapshot reports zero live committed buffer counts and bytes.
- These are deterministic application-level payload metrics, not physical VRAM measurements. Driver allocations, textures/framebuffers, GPU command overhead and transient candidate allocations are outside the metric.
- A renderer integration test verifies non-zero committed static/dynamic payload accounting and confirms that disposal resets live counts and bytes to zero.

## 2026-11-28 Follow-up Regression Suite — Verified

- **ResizeObserver / viewport:** verifies observer subscription, CSS-rectangle resize, backing-store dimension changes, WebGL viewport update, render scheduling, and observer disconnection on Safe-Stop.
- **Manual pointer boundaries:** invalid initial ray projection cannot start a pour or acquire pointer capture; invalid move coordinates preserve the last valid bed point; non-finite pointer identifiers are ignored. Extreme off-canvas ray samples remain finite and bounded by the coffee-bed radius. Rays parallel to the bed plane or intersecting only behind the camera return `null`, so a missed ray cannot silently become a pour at bed center.
- **Dynamic cache lifecycle:** verified that an identical key does not rebuild, the refresh gate limits changing-time rebuilds to approximately 30 Hz, disabling the dynamic layer releases its current buffers, and re-enabling causes a fresh build.
- **Candidate GPU upload failure:** injected an error on the second candidate Buffer upload. The test confirms failed/candidate allocations are released before Safe-Stop releases the previous committed dynamic resources.
- **Long-session replacement:** 40 successive dynamic scene replacements keep committed static/dynamic Buffer counts and vertex-payload bytes bounded; each replaced dynamic scope is released; disposal leaves zero live committed Buffer counts/bytes.
- **Renderer diagnostic history:** performance frame samples remain capped at 120.
- **Verification commit:** `ef01165767568bc0e05f85f454f9cac3789a7d08`.
- **GitHub Actions:** [46074297928](https://github.com/ohyaksa/brewmap-next/actions/runs/46074297928) — SUCCESS; 98 Node tests passed, 0 failed; Desktop and Mobile Chromium WebGL Smoke Tests passed.
- **Screenshot artifact:** [Desktop + Mobile captures](https://github.com/ohyaksa/brewmap-next/actions/runs/46074297928/artifacts/15234092875).
- **Not verified:** physical Galaxy/Android GPU memory usage, thermal behavior, touch latency, audio output, and full BrewMap Next integration regression. Mock-WebGL resource counters are application-owned committed vertex-payload metrics, not physical VRAM telemetry.

## 2026-11-28 No-Intersection Pointer Safety

- `screenToBedXZ` now returns `null` when the screen ray is parallel to the coffee-bed plane or intersects only behind the camera.
- `ManualPourInputController` rejects an invalid initial projection before setting pointer capture or entering the pouring state; invalid moves retain the last valid point.
- Automated tests cover parallel rays, backward-facing rays, extreme viewport-edge rays and invalid initial/move projections.
- This is an input-safety correction only; the Renderer still does not mutate BrewSession or Timer Core.

## Final Regression Verification — 2026-11-28

- Verified implementation/test commit: `c7c74c343b6eee0274bb565980cce2e6d752478a`.
- GitHub Actions [46074635730](https://github.com/ohyaksa/brewmap-next/actions/runs/46074635730): **SUCCESS**.
- Node unit tests: **99 passed, 0 failed**.
- Desktop and Mobile Chromium WebGL Smoke Tests: **SUCCESS**.
- Screenshot artifact: [Desktop + Mobile captures](https://github.com/ohyaksa/brewmap-next/actions/runs/46074635730/artifacts/15233798568).
- Current branch also contains later documentation-only updates. No runtime implementation or test source was changed after the verified commit.
- Physical Galaxy/Android validation, measured VRAM/thermal profiling and full BM Next integration remain unverified.
