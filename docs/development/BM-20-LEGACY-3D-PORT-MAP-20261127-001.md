# BM-20 Legacy 3D Renderer Port Map — 2026-11-27

## Purpose

Inventory the preserved Test 1.95 standalone renderer so its rendering capabilities can be ported into the internal BrewMap Next BrewMotion module without importing its legacy page-level UI, demo timer, recipe catalog, or persistence assumptions.

## Immutable source baseline

- Source: `3DBrewing_Test_1.95_Standalone.html`
- Size: 136,794 bytes
- SHA-256: `36bc7c6253393d1cf3332156676ed94761945327a7e0083cf8c7517137f231f6`
- Extracted script: `legacy-script-1.js` (100,671 bytes)
- Original HTML was not modified.
- Static JavaScript syntax check passed. No browser/WebGL execution was performed as part of the source audit.

## Port inventory

| Source range | Capability | Port destination | Notes |
|---|---|---|---|
| 150–289 | WebGL context + GLSL shaders | RendererProgramOwner | Move context acquisition into RendererHost; compile/link through checked runtime helpers |
| 292–443 | Color, triangle, mesh, primitive geometry | geometry.mjs / MeshUploader | CPU geometry must be independent of WebGL; GPU upload belongs to owner scope |
| 444–546 | Table, server, V60, Blue Bottle, Kalita static meshes | scene/static-assets.mjs | Preserve geometry and dripper-specific visual distinctions |
| 547–553 | Mesh disposal | ResourceScope / MeshOwner | Replace direct deletion with explicit ownership |
| 554–950 | Drain lag, thermal, bed, slurry, pour trail, kettle, liquid, scale | scene/simulation-mesh-builders.mjs | Pure input/output builders; transient output scoped to each frame |
| 953–1048 | Projection, camera matrices, ray-to-bed mapping | camera/ | Separate view projection from pointer controller |
| 1050–1146 | Event time segment and guide meshes | guide/ | UI segment bar stays outside Renderer; guide mesh generation remains scene-side |
| 1148–1274 | Web Audio ASMR and cues | audio/ | Separate audio preference and source registry; no audio context closure from Renderer Safe-Stop |
| 1279–1357 | Brew state and manual practice scoring | simulation/ | Must not be treated as Timer Core; replace time source with Host-owned immutable projection |
| 1358–1549 | Canvas resize and full 3D frame composition | scene/renderer.mjs | Render-only function; all transient meshes must be scoped and freed in finally |
| 1554 onward | Draft input validation, UI synchronization, event handlers, timer loop, bridge | Excluded from Renderer port | These belong to application Host / feature UI / simulation domain, not 3D Renderer |

## Critical separation rules

1. The legacy `time`, `playing`, `raf`, `tick()`, `ensureLoop()` are not a replacement for BrewTimer/Timer Core.
2. The legacy recipes are demo fixtures, not Bean Master, Purchase Record, Recipe or BrewSession records.
3. The legacy `BrewMap3DBrewing` bridge is read-only and draft-only; it is not the new Host contract.
4. The Renderer receives a read-only frame projection and cannot create, pause, resume, complete, or persist BrewSession.
5. Manual pouring interaction is an input controller that emits candidate control values; it does not write BrewLog.
6. Procedural ASMR is a separately owned optional capability. Turning it off must not change global audio preferences or close AudioContext.
7. Static meshes are owned by a scene owner; per-frame meshes are owned by a frame scope. A frame failure must not dispose static scene assets.
8. Output mesh replacement must allocate/upload/verify the new output before releasing owned source meshes.

## Migration order

1. Pure CPU geometry primitives and mesh data contract.
2. GPU MeshUploader and static scene asset owner.
3. Camera matrices + input controller (pointer/touch/wheel) with stop latch.
4. Simulation scene builders, using immutable frame projection.
5. Scene composition and frame-scoped transient resources.
6. Separate optional audio engine.
7. Mount into BrewMap Next only after the Host integration boundary is available and reviewed.

## Current implementation status

- Renderer runtime ownership foundation: implemented.
- Renderer Host lifecycle: implemented.
- CPU geometry toolkit: implemented in this branch.
- Legacy static geometry port: implemented for table/scale, glass server, V60, Blue Bottle and Kalita models.
- Static scene renderer: implemented and mounted in BrewMap Next BrewMotion module; dripper selector supported.
- Dynamic scene builders (bed/slurry/stream/kettle/liquid/steam): initial implementation completed; detailed legacy thermal/percolation/shape fidelity remains pending.
- BrewTimer / BrewSession integration: intentionally not implemented here.
- Browser, WebGL and Android device verification: not performed.
