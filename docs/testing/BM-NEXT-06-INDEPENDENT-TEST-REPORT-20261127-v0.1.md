# BM-NEXT-06 GitHub Independent Test Report — 2026-11-27

- Directive: `BM-00-EXEC-20261127-GITHUB-MAX`
- Owner: 06 Test / Release Management
- Repository: `ohyaksa/brewmap-next`
- Working branch: `feat/d05-admin-provisioning-slice1`
- Protected verification commit: `21c5d40ffafccf9727cb132d4a71c02562beed5a`
- Branch HEAD inspected before this report commit: `931c86571b3a8b20d8ae229eba52fd32099ddbaf`
- PR #1: Draft / Open / Unmerged
- Test environment: Node.js v22.16.0 / npm 10.9.2
- Status: **Partial completion — isolated suites passed; browser, device, and live integration checks remain unverified.**

## 1. Scope and preservation

This report records 06's independent test work only. It does not alter application source, data contracts, DB v2.4, BM-SDB Schema v1.1.0, official test IDs, or the existing Test Matrix.

Preserved:
- ALL-010-B accepted result: Auth 29 PASS / 0 FAIL; Provisioning 14 PASS / 0 FAIL; total 43 PASS / 0 FAIL.
- BMN-TC-001~084 and the Test Matrix: no additions, deletions, renumbering, or edits.
- Protected commit `21c5d40ffafccf9727cb132d4a71c02562beed5a` remains an ancestor of the inspected branch.
- No Firebase operational data, real user account, Security Rules, Production Hosting, or PR merge was changed.

## 2. Branch and change inspection

GitHub compare from the protected commit to the inspected branch HEAD reported:
- 16 commits ahead, 0 behind.
- Changes were additive implementation/report work across UI shell, BrewIQ isolated utility, and documentation.
- The existing provisioning source and test package were not listed among the files changed after the protected commit.
- The latest inspected PR #1 remained Draft, Open, and Unmerged.
- Commit status endpoint: 0 status contexts.
- Check-runs endpoint: 0 check runs.
- GitHub Actions workflow-runs endpoint for this branch: 0 workflow runs.

The branch HEAD above is the inspected pre-report commit. This report is added as a separate documentation-only commit.

## 3. Tests executed

### 3.1 ALL-010-B Auth / Provisioning package

The supplied 13-file `ALL-010-B-tools-provisioning.zip` was extracted with Windows-style backslash paths normalized to POSIX paths for Linux execution. The 13 extracted file contents, with CRLF line endings normalized to LF for Git object hashing, matched the corresponding GitHub Blob SHA values 13/13.

Command:
```sh
npm test
```

Result:
- Auth tests: 29 PASS / 0 FAIL.
- Provisioning tests: 14 PASS / 0 FAIL.
- Combined: **43 PASS / 0 FAIL**.
- No skipped or cancelled tests.

This independently reproduces the already accepted ALL-010-B unit-test result. It remains a Mock/unit-test result, not a Firebase or production integration result.

### 3.2 BrewIQ Slice 1 proportional mass scaling

The exact GitHub files were copied into an isolated local test directory. Before execution, local Git Blob hashes matched the current branch files:
- `tools/brewiq/package.json`: `c68669908c06b379786842760fab8afbe657541f`
- `tools/brewiq/recipe-scaling.js`: `b5d1e859780a6a4f2e1a5aec5033e3ea6df5feca`
- `tools/brewiq/test/recipe-scaling.test.js`: `0ed2db09ed60e9d87810b5ba13b7f6dd2948bf01`

Command:
```sh
npm test
```

Result: **9 PASS / 0 FAIL**.

Coverage includes proportional dose/contact-water conversion, optional bypass-water conversion, omitted and null bypass handling, source immutability, pass-through fields, and invalid input rejection.

### 3.3 Public UI static checks

The current GitHub file Blob hashes were confirmed for:
- `public/app.js`: `bd41fddde3a71ac21294f9aeff40acd86029a54e`
- `public/index.html`: `0054f06a05c9f465c1909c5ddd3ed2da4275e265`
- `public/styles.css`: `fecb8998fdc8d9cb5baa552aac8187d40cb53982`

Results:
- `node --check public/app.js`: PASS.
- HTML static checks: Korean document language, viewport metadata, stylesheet link, and deferred application script present.
- CSS static checks: balanced braces, mobile breakpoint, and reduced-motion media query present.
- Static application-source checks: all nine module identifiers present; no actual localStorage, sessionStorage, IndexedDB, Firebase SDK, Firestore, or network-fetch call detected.

A Chromium headless UI smoke test was attempted, but the browser process did not complete within the execution limit in this environment. Therefore browser rendering and click-path results are **NOT RUN / NOT VERIFIED**, not PASS.

## 4. Test disposition

| Area | Result | Evidence / boundary |
|---|---|---|
| ALL-010-B Auth + Provisioning | PASS | 43/43 Node unit tests |
| BrewIQ mass scaling | PASS | 9/9 Node unit tests; source Blob SHA matched |
| Public app JavaScript syntax | PASS | Node syntax check on Blob-matched source |
| HTML/CSS structural checks | PASS | Static source inspection only |
| Browser rendering and navigation | NOT RUN | Headless Chromium did not complete |
| Physical mobile / desktop device | NOT RUN | No device session |
| Firebase Auth / Firestore / Emulator | NOT RUN | No adapters or live integration exercised |
| Security Rules / account data isolation | NOT RUN | No deployment or Rules runtime test |
| Backup / restore / import / export | NOT RUN | Not implemented in current app shell |
| Legacy v1.655 / 24-bean / Coffee Notes migration | NOT RUN | No legacy data was read or modified |
| BMN-TC-001~084 execution | NOT RUN | Existing official IDs and matrix preserved |

## 5. Implementation findings relevant to test readiness

1. The public application is a UI shell. Beans, Recipes, Brew, BrewLog, BrewLink, and BrewVault currently show implementation-pending states; there are no persistence or API operations to test for these modules.
2. BrewIQ UI performs a proportional mass preview. It is not TDS/EY, sensory, or extraction prediction. The standalone `tools/brewiq/recipe-scaling.js` package is not imported by `public/app.js`; equivalent arithmetic currently exists in both places, so post-integration regression tests should prevent formula drift.
3. BrewMotion currently provides an elapsed-time timer only. It does not orchestrate pour stages or persist timer state. Background timing accuracy is explicitly not guaranteed.
4. Authentication and Provisioning remain provider-independent/mock-tested foundations. Firebase Auth, USER_ACCOUNT state reading, IdentityCrosswalk persistence, Audit writer, auth-state restoration, UI controller, and enforced Security Rules are not verified as live adapters.
5. No GitHub Actions workflow or check result was available for the inspected branch HEAD.

## 6. Remaining work through 2026-11-30

- Obtain an authorized browser runtime and perform responsive desktop/mobile rendering and navigation smoke tests.
- Exercise BrewIQ form success, invalid-input feedback, reset behavior, and consistency against the standalone calculation module in the actual browser.
- Test BrewMotion start, pause, reset, route changes, and timing behavior on a physical mobile device.
- Keep RecipeVersion persistence, BrewInputSnapshot/Manual Start, BrewSession, BrewLink, BrewVault, and recovery tests NOT RUN until those features are implemented against approved contracts.
- Add no official BMN-TC ID without 00_9 approval; maintain the existing Test Matrix unchanged.
- After all independent room reports are received, perform the requested cross-review of contract/code/UI/test integration and record findings separately.

## 7. Safety boundary

No PR merge, Production deployment, Firebase operational write, real account issuance/change, Security Rules deployment, migration, or legacy data modification was performed.

**06 disposition: PARTIAL.** The independently runnable Node unit suites passed. End-to-end UI, device, persistence, security, backup/restore, legacy compatibility, and production readiness remain unverified.
