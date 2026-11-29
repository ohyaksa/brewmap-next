# 06_3 Galaxy Browser Local Actor Storage — Manual Test Plan

- Document ID: BM-06-TEST-20261129-GALAXY-LOCALSTORAGE-001
- Status: READY FOR DEVICE EXECUTION — NOT RUN
- Owner: 06_3 Test & Release
- Scope: actual Galaxy browser persistence and Local Actor restore behavior
- Safety: test account/profile only; do not clear all site data or alter existing BrewMap keys

## 1. Why this test remains manual

CI now exercises the pinned Local Actor Store source using a browser-like Storage port, including reconstruction, corruption, write-failure, \`SecurityError\`, and \`QuotaExceededError\` cases. Those tests do not prove Android WebView / Chrome / Samsung Internet behavior on a physical Galaxy device.

No Production or preview deployment is authorized by this test plan. Execute only when a dedicated non-production test build and test account are available.

## 2. Device and build record

Record before testing:
- Galaxy model:
- Android / One UI version:
- Browser and exact version:
- BrewMap build / commit:
- Test account / test profile identifier (do not record credentials):
- Date and time (KST):
- Available device storage:
- Browser storage estimate, if exposed by the browser:

## 3. Preconditions

1. Use a dedicated test account and a fresh browser profile or isolated test origin.
2. Confirm the test build does not point to Production Firebase.
3. Confirm a recoverable backup exists before using any restore flow.
4. Do not clear all site data, browser data, or existing BrewMap localStorage.
5. Limit any cleanup to the test-specific profile through the application's supported test reset path.

## 4. Test cases

| ID | Test | Procedure | Expected result |
|---|---|---|---|
| G-01 | First Local Actor creation | Open the test build and create a test profile | One Local Actor is created; ID uses the \`local_\` namespace |
| G-02 | Storage contract | Inspect the test origin's application storage through available browser tooling | Key is \`brewmap_local_actors_v1\`; JSON has \`schema_version: 1\` and one \`actor\` object |
| G-03 | Page reload | Reload the page and reopen the profile | Same Local Actor ID and \`created_at\`; no second ID is issued |
| G-04 | Browser close / reopen | Close the browser completely, reopen it, and revisit the test origin | Same Local Actor remains available |
| G-05 | Display-name replay | Attempt profile initialization with a different display name | Existing Local Actor ID and stored profile are reused; no silent identity replacement |
| G-06 | Backup export | Export a backup through the test build | Backup contains the Local Actor snapshot / \`client_local_state\` section; legacy data remains untouched |
| G-07 | Restore to empty profile | Restore the backup into a separate empty test profile | Exact original Local Actor ID is restored |
| G-08 | Conflicting restore | Attempt to restore into a profile that already has a different Local Actor ID | Restore is rejected; existing profile is unchanged |
| G-09 | Private / blocked storage | Where supported, test a browser context that blocks site storage | Operation fails safely; app does not claim profile creation succeeded |
| G-10 | Quota / storage full | Use a dedicated disposable test origin and safe browser test tooling to simulate a storage write failure | App reports a safe storage error; no success state or replacement identity is shown |

## 5. Evidence to collect

For each case record PASS / FAIL / BLOCKED, test time, build SHA, browser version, and a short note. Attach screenshots only where they do not reveal credentials, personal data, or unrelated localStorage values.

For G-02, record only the Local Actor key name, schema version, and a redacted ID prefix. Do not export or share the full localStorage contents.

## 6. Release interpretation

- CI PASS means the Local Actor storage port contract and backup adapter passed automated tests.
- Physical Galaxy PASS is a separate requirement; do not infer it from CI.
- G-10 may require a dedicated test harness because normal mobile browser UI does not reliably provide a way to force quota exhaustion.
- A failure, unexpected identity change, or inaccessible saved profile blocks release until the cause and recovery path are verified.
