# Slice 1 Pre-Galaxy Hardening — 2026-11-30

- Status: Implemented on isolated hardening source; exact-head CI verification pending on the main-based integration candidate
- Parent review snapshot: PR #73, commit `55bd25868e6823f80bb50f37328de25e00a46786`
- Scope: Demo Emulator Slice 1 only

## Implemented changes

1. **Synchronous duplicate-submit guard**
   - BeanMaster create and PurchaseRecord create share a synchronous in-flight ref lock.
   - Recipe create and RecipeVersion append use a synchronous in-flight ref lock.
   - Existing disabled-while-saving UI remains in place.
   - Lock is released in `finally`, including error paths.

2. **Mobile touch and keyboard targets**
   - Slice 1 mobile form controls use a minimum 44px height and 16px font.
   - Mobile action buttons and recipe tabs use a minimum 44px height.
   - Bean and Recipe list rows use a minimum 48px height.
   - Existing responsive layout and sticky Recipe form actions are retained.

3. **Automated regression**
   - Pixel 7 E2E now dispatches two immediate click events for PurchaseRecord, BeanMaster, Recipe v1, and RecipeVersion v2 submissions.
   - PurchaseRecord count is asserted to remain exactly one.
   - Recipe history assertions continue to require exactly one v1 and two versions after v2.

## Review findings / boundaries

- Existing Auth Provider observes Firebase Auth state changes; when the user is signed out, Slice1RuntimeProvider removes the repository and save controls remain disabled.
- Owner resolution and Firestore Rules retain fail-closed behavior; emulator tests already cover missing/duplicate identity, non-ACTIVE accounts, unauthenticated access, cross-owner access, and invalid Bean/CoffeeLot relationships.
- Firestore demo repository create operations use stable caller-provided IDs and transactional create-once semantics. UI adapter generates a fresh ID per invocation, so the new synchronous UI lock is necessary to prevent two rapid UI invocations from becoming two different records.
- Existing mobile CSS already provides sticky Recipe form actions and 16px controls for Recipe; this change applies the same baseline to Bean and Purchase screens and normalizes touch targets.
- The Pixel 7 test is browser device emulation, not physical Galaxy acceptance.
- No Production Firebase configuration, data, Rules, indexes, Hosting, GitHub Pages, migration, deployment, schema or DB Design changes.
- BM-SDB Schema v1.1.0 and DB Design v2.4 remain unchanged.
- Physical Galaxy G-01..G-14 remains pending.
