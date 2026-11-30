# React + BrewMotion Integration Slice 1

Date: 2026-11-30
Status: CI-verified integration slice; Draft PR; no merge or deployment.

## Baseline

- React application baseline: `d71c18f54173c085d712fb01b4c85190813009e6` (PR #65 head).
- BrewMotion source baseline: `4cee4fccea32f7b85aa40b498f047ea1bffa1db1`.
- Integration branch: `integration/react-brewmotion-20261130`.

## Preserved assets

The original BrewMotion ES modules remain under `public/brewmotion/` with their relative imports unchanged. Node unit tests remain under `tests/brewmotion/`. This is a preservation-first port; the legacy static shell is not copied over the React app.

## React integration completed in this slice

- Added `src/features/brewmotion/BrewMotionPage.tsx`.
- Added BrewMotion to the React navigation.
- Mounted the existing `StaticSceneRenderer` inside the React page.
- Added Vite public asset mapping for the BrewMotion module directory.
- Added responsive page styles.
- Added a dedicated CI workflow to run React tests, BrewMotion Node tests, production build, and desktop/mobile browser smoke tests.
- Surfaced asynchronous Renderer errors and stopped states instead of reporting every non-stopped callback as running.
- Added desktop navigation teardown/re-entry verification to ensure the prior canvas is detached and a fresh WebGL Renderer can mount.

## Explicit limitations

This slice connects only the static 3D scene and dripper selection. It does not connect BrewSession, BrewInputSnapshot, Timer Core lifecycle commands, server-confirmed elapsed time, confirmed pour events, BrewLog, Firestore, authentication, or persistence. No local demo timer is represented as an authoritative brew timer.

Manual Pour practice is intentionally not enabled in this React page until its Host input contract and Timer Core projection are connected and verified.

## Protected boundaries

- BM-SDB Schema v1.1.0 unchanged.
- DB Design v2.4 unchanged.
- DEC decisions unchanged.
- No Firebase production reads/writes or Security Rules changes.
- No main-branch merge or GitHub Pages deployment.

## Verification evidence

Latest verified integration commit: `4d60ba9a90eb7c8ba00d93905be47e9269c9eaf4`.

- React + BrewMotion Integration Push Run #46373385624: **SUCCESS**.
- Application Foundation PR Run #46373385636: **SUCCESS**.
- Browser integration test includes desktop/mobile WebGL and desktop navigation teardown/re-entry.
- React unit suite: 4 test files / 19 tests passed.
- BrewMotion Node suite: 165 tests passed / 0 failed.
- Vite TypeScript production build: **SUCCESS**.
- BrewMotion runtime asset presence checks: **SUCCESS**.
- Desktop Chromium: WebGL context created, backing resolution 902 × 496, `gl.getError() = 0`, Renderer running.
- Mobile Chromium emulation: WebGL context created, backing resolution 648 × 810 for CSS size 324 × 405 (2× DPR cap), Renderer running.
- Desktop navigation lifecycle: leaving BrewMotion detached the original canvas; re-entry created a fresh canvas and WebGL context.
- Browser page errors: 0.
- Desktop and mobile screenshots uploaded as the `react-brewmotion-browser-smoke` workflow artifact.

## Still required

- Physical Galaxy device verification (real touch input, WebGL driver behavior, memory, thermal behavior, background/resume and app lifecycle).
- Full Timer Core / BrewSession integration after the server-authority, physical Session mapping and Host writer boundaries are verified.
- Firestore-backed persistence and BrewLog connection remain outside this integration slice.
