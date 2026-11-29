# BM-00 Local Actor Browser Preview — Isolated Integration Slice

- Date: 2026-11-29
- Status: Draft / preview route only
- Parent implementation: PR #32 Local Actor Store v1
- Route: `/local-actor-preview.html`
- Canonical served module: `/modules/local-actor-store.mjs`

## Purpose

Verify that the approved Local Actor Store can use the browser's real `window.localStorage` interface without creating an app-wide bootstrap or changing the existing Hosting home page.

## Implementation

- The canonical implementation is in `public/modules/local-actor-store.mjs`, served by Firebase Hosting.
- `tools/local-actor/src/local-actor-store.mjs` re-exports the same module so Node tests and browser preview exercise the same code rather than maintaining two copies.
- `public/local-actor-preview.html` injects `window.localStorage` into `createLocalActorStore()`.
- A first-time user provides a profile display label; the store generates and retains a `local_` ID in `brewmap_local_actors_v1`.
- On reload, the preview reads and reuses the exact stored Local Actor ID and displays only the label. Internal IDs are not rendered.
- Corrupt or unsupported storage disables profile creation and leaves the original bytes untouched.
- No clear/delete/reset action exists.
- No Auth, IdentityCrosswalk, USER_ACCOUNT, Actor Master, BrewSession, Firebase writes, migration, or cloud linking are performed.

## Preservation

- The root `public/index.html` remains unchanged.
- Existing v1.655 localStorage keys remain untouched:
  - `ohBaristaCumulativeRecipesDB_v3`
  - `brewmap_tasting_logs_v1652`
  - `brewmap_master_session_v1651`
- The preview is a development/test route, not the final S0/S1 UI. It must not be treated as application launch integration or a release-ready interface.

## Test scope

- Existing Local Actor Store Node unit tests.
- Static browser-preview contract tests verify: correct module/storage port, identity internals not rendered, textContent used instead of HTML injection, no key deletion/clear, and root Hosting page left unchanged.
- These static tests do **not** execute a real browser engine and do not prove Galaxy localStorage behavior.
- Real Hosting Emulator / Chromium smoke and Galaxy device persistence/recovery tests remain required under 06.

## Next integration

04 must review the user-facing profile label and Local Actor / account-linking UX against approved S0–S8. 05 must integrate the store into the actual app bootstrap when that application shell is implemented. Do not replace the Hosting root page with this preview or declare the application complete.
