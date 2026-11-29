# BM-05 Local Actor + Backup V2 App Integration — 2026-11-29

- Directive: `[00_11] Local Actor Store 및 Backup V2 앱 연결 작업`
- Repository: `ohyaksa/brewmap-next`
- Integration branch: `feat/local-actor-backup-v2-preview-integration-20261129`
- Draft PR: https://github.com/ohyaksa/brewmap-next/pull/39
- PR base: `feat/local-actor-browser-preview-20261129` (PR #34)
- Tested application-source HEAD: `e6366d9aa6f091f1de18fb9c4928c879b857291a`
- Status: **GitHub integration committed; Node/CI verification PASS; real browser/device verification NOT RUN**

## 1. Source PRs and exact integration boundaries

- PR #32 Local Actor Store source HEAD: `9b231664d22b7a9fe63dc092f9d2223d6cdae09d`.
- PR #33 Backup V2 source HEAD: `b9506b7f781527c20d6a6663ba99dbc47d7d06ae`.
- PR #34 Local Actor browser preview source HEAD: `ff676fee384e96b2303079a97a7b485a14cef39e`.
- PR #39 adds the non-root integration route on top of PR #34.

The exact PR #33 `tools/database/src/backup-package.js` source was copied unchanged as a parity-test reference. Its Git Blob SHA is `7ab6183088c4461960df285576d0d480c612ea0d`, the same as the PR #33 source Blob.

The PR #33 Node module imports `node:crypto`, `node:fs/promises`, and `node:path`; these are not browser-loadable as-is. The browser Preview therefore uses `public/modules/backup-v2-client.mjs`, which uses Web Crypto and is tested against the exact Node package for V1/V2 payload and verification compatibility.

## 2. App connection

New isolated route:

`/local-actor-backup-preview.html`

The route:
- Creates the existing Local Actor store with `createLocalActorStore({ storage: window.localStorage })`.
- Reads the current profile and creates a profile only when the approved Local Actor key is empty.
- Calls `localActorStore.exportSnapshot()` through `createBackupPackageV2()`.
- Places the snapshot only at `payload.client_state.local_actor_store_v1`.
- Does not put Local Actor state in `records_by_collection`.
- Verifies SHA-256 over the complete V2 payload before enabling download.
- Imports JSON backups, verifies checksum/shape, performs a full package dry-run, and only then enables Local Actor restore.
- Uses the store's existing conflict-safe `restoreSnapshot()` to apply the Local Actor snapshot.

The route is intentionally separate from the Hosting root. Existing `public/index.html` was not changed; its Blob SHA remains `93a067d465fedee3d38d6ba0b2cc5fb85bf234c5`, equal to PR #34's root file.

## 3. Backup scope and explicit limitation

The isolated Preview has no domain-record repository connected. Therefore a backup created by this route contains:
- V2 manifest and full-payload SHA-256 checksum
- `client_state.local_actor_store_v1`
- Empty `records_by_collection`

This is a Local Actor V2 backup, not a complete backup of every BrewMap database record.

When an imported package contains domain records, this Preview's explicit domain-record validator rejects the dry-run because the corresponding repositories are not connected. It will not silently ignore domain records and still restore the Local Actor.

V1 backup verification and dry-run compatibility are preserved and compared directly to the original PR #33 Node package. V1 files are not rewritten or migrated.

## 4. Conflict, corruption, and recovery protections

Automated test coverage now includes:
- Exact browser/Node V2 JSON package parity and identical SHA-256 checksum.
- Snapshot export without another Local Actor storage write.
- Checksum mismatch after Local Actor client-state tampering.
- V1 exact payload shape and verification/dry-run result compatibility.
- Explicit Local Actor state validator requirement for V2 dry-run.
- Dry-run returns zero writes.
- Restore into empty store restores the exact original Local Actor ID.
- Same-ID replay is write-idempotent.
- Different existing Local Actor ID is rejected without replacement.
- Domain-record validation failure blocks Local Actor apply for the whole package.
- Simulated localStorage quota/write failure is not reported as success; the same valid backup succeeds after the storage failure is removed.
- Corrupt/unsupported Actor state is rejected before any restore write.
- Static Preview contract checks verify safe text rendering, no destructive storage reset, no cloud write, and no Hosting root-page modification.

## 5. Files added by PR #39

1. `.github/workflows/local-actor-backup-integration.yml`
2. `public/local-actor-backup-preview.html`
3. `public/modules/backup-v2-client.mjs`
4. `tools/database/src/backup-package.js` — unchanged PR #33 source for contract parity tests
5. `tools/local-actor/test/backup-v2-app-integration.test.mjs`
6. `tools/local-actor/test/local-actor-backup-preview.test.mjs`

The existing `public/index.html`, `public/local-actor-preview.html`, `public/modules/local-actor-store.mjs`, and the original Local Actor Store unit tests were not changed by this PR.

## 6. GitHub Actions results

Both workflows completed successfully for PR #39:

| Workflow | Run | Result |
|---|---:|---:|
| BrewMap Local Actor Store | 46270507621 | Success |
| BrewMap Local Actor Backup V2 Integration | 46270507512 | Success |

Each workflow ran:

`node --test tools/local-actor/test/*.test.mjs`

Each run reported **26 PASS / 0 FAIL / 0 skipped**.

Runtime:
- Node.js v22.23.5
- npm 10.9.9

The 26 tests are the combined existing Local Actor Store tests, existing browser-preview static tests, new Backup V2 parity/recovery tests, and new Backup V2 preview wiring tests.

## 7. Preservation and prohibited operations

- Approved `brewmap_local_actors_v1` key is used through the existing Local Actor store.
- Legacy keys `ohBaristaCumulativeRecipesDB_v3`, `brewmap_tasting_logs_v1652`, and `brewmap_master_session_v1651` are not used for writes.
- BrewMap v1.655 keys and CSV formats are unchanged.
- Coffee Notes 1.0 is not modified.
- Existing Hosting root `public/index.html` is unchanged.
- No Firebase Auth, account linking, Firestore, Security Rules, migration, Production data, deployment, PR merge, or data deletion was performed.
- PR #39 remains Draft / Open / Unmerged.
- PR #32, #33, and #34 were not merged or modified.

## 8. Verification limits / remaining work

**Verified:** GitHub integration commits, source-level Local Actor + Backup V2 call path, Node/CI unit and contract tests, full-payload checksum parity, V1 verification compatibility, dry-run no-write behavior, conflict protection, and simulated write-failure recovery.

**Not verified:** actual Chromium execution, a live browser's `window.localStorage`, Galaxy physical-device storage quota/restart/reload/restore, real downloadable file round-trip on a device, and recovery under actual device storage failure.

**Not implemented:** full domain-record export/import and transactional restore for all DB collections; this route is intentionally limited to Local Actor state until the DB repositories are integrated.

06_3 should independently review PR #39 and plan real-browser / Galaxy tests. Keep PR #39 Draft until the independent test and UX/DB contract reviews are complete.
