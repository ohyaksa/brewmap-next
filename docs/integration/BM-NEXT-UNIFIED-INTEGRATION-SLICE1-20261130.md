# BM Next Unified Integration Slice 1

- Branch: `feat/bm-next-unified-integration-20261130`
- Base: `d71c18f54173c085d712fb01b4c85190813009e6` (PR #65 head)
- Scope: React application integration of the existing BrewMotion Renderer and its Node test suite.
- Preview integration only. No Firebase data, Security Rules, legacy data, or production hosting changes are included.

## Preserved source

The existing `public/brewmotion/*.mjs` modules and `tests/brewmotion/*.test.mjs` files are copied byte-for-byte from reviewed Renderer commit `4cee4fccea32f7b85aa40b498f047ea1bffa1db1`. Their relative imports remain unchanged.

## React integration

- Adds BrewMotion to the existing Tools navigation.
- Mounts `StaticSceneRenderer` inside a React page and disposes it on unmount.
- Reuses the existing Manual Pour practice engine.
- Provides dripper, cutaway, thermal, audio, flow-rate, and drop-height controls.
- Keeps the elapsed timer explicitly labelled as a local demo; it is not Timer Core and does not create BrewSession or BrewLog data.

## Verification

- `npm test` runs existing Vitest tests and the preserved BrewMotion Node tests.
- `npm run build` checks TypeScript and the Vite production build.
- Browser / physical Galaxy device verification is not claimed by this slice.

## Boundaries

Timer Core lifecycle commands, server-confirmed timestamps, BrewSession / BrewInputSnapshot persistence, confirmed Pour Events, Firestore repositories, and legacy data migration remain outside this slice until their contracts and integration are approved.
