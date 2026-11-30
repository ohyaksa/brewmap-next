# BM Next Slice 1 — Physical Galaxy Manual Acceptance

- Document ID: BM-SLICE1-GALAXY-MANUAL-ACCEPTANCE-20261130-001
- Status: Ready for user-operated device verification
- Target branch: `integration/slice1-pr74-rebased-20261201`
- Required check: use the latest open PR #77 HEAD; do not test an old feature branch or a stale local checkout.
- Scope: Slice 1 UI + Auth Emulator + Firestore Emulator only
- Device profile: physical Samsung Galaxy; Chrome or Samsung Internet
- Network method: USB ADB reverse; no public tunnel and no LAN listener

## 1. Purpose and limits

This procedure verifies the real touch/browser experience on a physical Galaxy after the Pixel 7 Playwright device-emulation test passed. It is a manual acceptance test; it is not a Production acceptance test.

All data must be created in Firebase Auth Emulator and Firestore Emulator under project ID `demo-brewmap-next`. Do not enter a real Firebase account, real personal data, or a Production credential. Do not change Production Firebase data, Rules, indexes, Hosting, GitHub Pages, or deploy anything.

The existing E2E configuration and demo seed script use loopback endpoints. USB `adb reverse` maps the phone's loopback ports to the development PC without exposing the test server to the local network or Internet.

## 2. Prerequisites

- Development PC with the repository checked out at `integration/slice1-pr74-rebased-20261201` and verified against the current remote branch HEAD.
- Node.js 22 or later, npm, Android Platform Tools (`adb`), and a USB data cable.
- Physical Galaxy with Chrome (or Samsung Internet).
- USB debugging enabled and the PC's RSA debugging authorization accepted on the phone.

Before starting services, update the checkout and verify that the local commit exactly matches the remote integration branch. Run from the repository root:

PowerShell:
```powershell
git fetch origin
git switch integration/slice1-pr74-rebased-20261201
git pull --ff-only origin integration/slice1-pr74-rebased-20261201
$localHead = (git rev-parse HEAD).Trim()
$remoteHead = ((git ls-remote origin refs/heads/integration/slice1-pr74-rebased-20261201) -split '\\s+')[0]
if ($localHead -ne $remoteHead) { throw "Local HEAD does not match remote branch HEAD." }
git status --short --branch
git rev-parse HEAD
```

macOS / Linux:
```sh
git fetch origin
git switch integration/slice1-pr74-rebased-20261201
git pull --ff-only origin integration/slice1-pr74-rebased-20261201
LOCAL_HEAD="$(git rev-parse HEAD)"
REMOTE_HEAD="$(git ls-remote origin refs/heads/integration/slice1-pr74-rebased-20261201 | awk '{print $1}')"
test "$LOCAL_HEAD" = "$REMOTE_HEAD" || { echo "Local HEAD does not match remote branch HEAD."; exit 1; }
git status --short --branch
git rev-parse HEAD
```

If the comparison fails, stop. Fetch/pull again or report the mismatch; do not proceed with a stale checkout.

From the repository root, install dependencies if not already installed:

```sh
npm install
npm --prefix tools/slice1-firestore-demo install
```

## 3. Start isolated Demo services

### Terminal A — Auth and Firestore Emulator

```sh
cd tools/slice1-firestore-demo
npx firebase emulators:start --only auth,firestore --project demo-brewmap-next --config firebase.emulator.json
```

Keep this terminal open. The configured local ports are Auth `9099` and Firestore `8080`.

### Terminal B — Seed a disposable test identity

In the same `tools/slice1-firestore-demo` directory, use a new, disposable `.test` email address and a password that is used nowhere else.

PowerShell:

```powershell
$env:AUTH_EMULATOR_EMAIL = "bm-galaxy-smoke-<unique-suffix>@example.test"
$env:AUTH_EMULATOR_PASSWORD = "<disposable-local-test-password>"
npm run seed:demo-user
```

macOS / Linux:

```sh
AUTH_EMULATOR_EMAIL="bm-galaxy-smoke-<unique-suffix>@example.test" AUTH_EMULATOR_PASSWORD="<disposable-local-test-password>" npm run seed:demo-user
```

The seed operation creates or signs in to an Auth Emulator user, then seeds only that user's demo IdentityCrosswalk, ACTIVE USER_ACCOUNT, BeanMaster and CoffeeLot fixtures in Firestore Emulator. It does not provision a Production identity. Do not commit the test credentials or copy them into source files.

Use a new email for each fresh test run. Reusing an account does not clear its previous demo records.

### Terminal C — Vite Demo-only app

From the repository root:

PowerShell:

```powershell
$env:VITE_BREWMAP_DEMO_EMULATOR = "true"
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

macOS / Linux:

```sh
VITE_BREWMAP_DEMO_EMULATOR=true npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Keep the Vite server bound to `127.0.0.1`; do not change it to `0.0.0.0`.

## 4. Connect the Galaxy over USB only

Connect the Galaxy to the development PC and authorize USB debugging when prompted.

Run on the PC:

```sh
adb devices
adb reverse tcp:5173 tcp:5173
adb reverse tcp:9099 tcp:9099
adb reverse tcp:8080 tcp:8080
adb reverse --list
```

Confirm that the device is listed as `device` (not `unauthorized`) and that the three reverse mappings are present.

On the Galaxy, open the browser and navigate to:

```text
http://127.0.0.1:5173/brewmap-next/
```

The app and Emulator endpoints remain loopback-only. Do not use a public tunnel, router port-forwarding, or a Production URL.

## 5. Manual acceptance checklist

Record each item as PASS, FAIL, or NOT TESTED.

| ID | Check | PASS condition |
|---|---|---|
| G-01 | Initial load | App opens on the Galaxy without a blank screen or horizontal overflow |
| G-02 | Unauthenticated state | BeanMaster save is disabled before sign-in |
| G-03 | Emulator sign-in | Disposable test account signs in and the UI shows the Demo Emulator / Firestore save connection |
| G-04 | Touch navigation | Mobile menu opens, each target can be tapped, and the selected screen is displayed |
| G-05 | Seeded BeanMaster / CoffeeLot | Seeded BeanMaster and `E2E-LOT-001` can be selected |
| G-06 | PurchaseRecord | A demo PurchaseRecord can be saved against the selected CoffeeLot and the relationship is visible |
| G-07 | BeanMaster create | A uniquely named demo BeanMaster can be created and appears in the list |
| G-08 | Recipe v1 | A demo Recipe can be created and its first version is displayed |
| G-09 | Recipe v2 | A second version can be appended; version 1 remains visible and read-only |
| G-10 | Reload persistence | After browser reload, sign-in remains and BeanMaster, PurchaseRecord, Recipe and both RecipeVersions are re-read |
| G-11 | Keyboard and scrolling | The virtual keyboard does not make required fields or save actions unusable; forms can scroll |
| G-12 | Browser navigation | Back navigation and returning to the app do not create duplicate or lost records |
| G-13 | Layout | Text, controls and version history remain readable at the device's actual screen size |
| G-14 | Sign-out | Sign-out returns to the unauthenticated state and save actions are disabled again |

Use clearly synthetic names such as `Galaxy Smoke Bean 2026-11-30` and `Galaxy Smoke V60`; do not enter personal coffee logs during this test.

## 6. Stop and cleanup

1. Close the app tab on the Galaxy.
2. Remove the USB reverse mappings:

```sh
adb reverse --remove tcp:5173
adb reverse --remove tcp:9099
adb reverse --remove tcp:8080
adb reverse --list
```

3. Stop Vite and both Emulator services with Ctrl+C in their respective terminals.
4. Disable USB debugging after testing if it is not otherwise needed.
5. Keep the test email/password local; do not add them to GitHub, Notion, screenshots or test reports.

## 7. Report format

Return the following evidence to the project owner:

- Galaxy model and Android version
- Browser name and version
- Test date/time (KST)
- G-01 through G-14 results (PASS / FAIL / NOT TESTED)
- Exact failure message and screen/step for each FAIL
- Confirmation that the displayed storage connection was Demo Emulator
- Confirmation that no Production account or data was used

A successful Playwright Pixel 7 emulation run does not automatically pass this physical-device checklist. Physical Galaxy acceptance remains pending until the checklist is completed by the device operator.
