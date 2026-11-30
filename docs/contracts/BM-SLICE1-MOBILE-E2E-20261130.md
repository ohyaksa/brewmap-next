# BM Next Slice 1 — Mobile Browser E2E Contract

- Document ID: BM-SLICE1-MOBILE-E2E-20261130-001
- Status: Demo Emulator automated E2E — CI Run #35 PASS
- Target branch: feat/slice1-ui-emulator-integration-20261130
- Browser profile: Playwright Chromium with Pixel 7 viewport/device emulation
- Environment: Auth Emulator + Firestore Emulator project demo-brewmap-next

## Scenario

1. Visit BrewMap Next without authentication and verify BeanMaster save remains disabled.
2. Sign in using a disposable account created only in Auth Emulator.
3. Verify Demo IdentityCrosswalk and ACTIVE USER_ACCOUNT mapping enables the Slice 1 repository.
4. Open the seeded BeanMaster and select its seeded CoffeeLot.
5. Save a PurchaseRecord and verify its CoffeeLot ID is displayed with the purchase.
6. Create a new BeanMaster through the real Bean screen.
7. Create a Recipe and publish its first RecipeVersion through the real Recipe screen.
8. Append RecipeVersion 2 and verify version 1 remains read-only.
9. Reload the browser, verify Auth state is restored, and re-query BeanMaster, PurchaseRecord, Recipe and both RecipeVersions from Firestore Emulator.
10. Sign out and verify the login form returns and BeanMaster save is disabled again.

## Disposable fixtures

- Email and password are injected as non-secret CI test variables.
- Auth UID and ownerUserId are distinct.
- The seed script creates one BeanMaster and CoffeeLot fixture beneath the emulator user's demo data root.
- All fixture creation is performed against the demo-brewmap-next Emulator project only.
- The E2E test must never use a Production Firebase project, production account, real user credential or production data.

## Device coverage boundary

Pixel 7 is a Playwright browser/device emulation profile. It verifies a narrow mobile viewport, touch-oriented browser context and responsive menu interaction. It is not a test on a physical Galaxy/Android device. Physical-device verification remains a separate manual acceptance step.

## CI

The browser E2E job uses Node.js 22 because Playwright 1.65.1 no longer supports Node.js 20. The job starts Auth and Firestore Emulator with firebase emulators:exec, seeds the disposable identity, starts the Vite development server in Demo-only mode, runs Playwright, and uploads its HTML report and traces on failure.

Latest verified code HEAD: `c074d150071c8ccce18ff3e6019e3746a3afc4f4`.

- CI Run #35: **SUCCESS** — Demo Emulator 8 PASS / 0 FAIL; React regression 25 PASS / 0 FAIL; Pixel 7 browser E2E 1 PASS / 0 FAIL.
- Physical Galaxy verification remains pending. CI Pixel 7 emulation is not a substitute for manual device acceptance.

No Production Firebase data, Rules, indexes, hosting or GitHub Pages deployment is changed.
