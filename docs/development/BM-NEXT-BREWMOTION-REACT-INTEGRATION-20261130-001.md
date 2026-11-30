# React + BrewMotion Integration Slice 1

Date: 2026-11-30
Status: Draft integration branch; no merge or deployment.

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
- Added a dedicated CI workflow to run React tests, BrewMotion Node tests, and production build.

## Explicit limitations

This slice connects only the static 3D scene and dripper selection. It does not connect BrewSession, BrewInputSnapshot, Timer Core lifecycle commands, server-confirmed elapsed time, confirmed pour events, BrewLog, Firestore, authentication, or persistence. No local demo timer is represented as an authoritative brew timer.

Manual Pour practice is intentionally not enabled in this React page until its Host input contract and Timer Core projection are connected and verified.

## Protected boundaries

- BM-SDB Schema v1.1.0 unchanged.
- DB Design v2.4 unchanged.
- DEC decisions unchanged.
- No Firebase production reads/writes or Security Rules changes.
- No main-branch merge or GitHub Pages deployment.

## Verification still required

- CI result for this branch.
- Browser smoke test against the built Vite app.
- Physical Galaxy device verification (touch, WebGL, memory, thermal and lifecycle behavior).
- Full Timer Core / BrewSession integration contract review.
