# BrewMap Next — Slice 1 Firestore Emulator UI Integration

Status: **Draft / Demo Emulator integration only**

## Scope
This isolated integration combines the exact contracts from PR #3 (owner resolution), PR #19 (domain repository ports) and PR #72 (Slice 1 Firestore demo fixture) without merging or modifying those PRs.

- BeanMaster create/list and reload.
- CoffeeLot list and reference-bound create support for test fixtures.
- PurchaseRecord create with required BeanMaster and optional CoffeeLot relationship.
- Recipe + immutable RecipeVersion 1 atomic create.
- Immutable, append-only RecipeVersion history.
- Firebase Auth Emulator sign-in and Firestore Emulator persistence.
- Auth UID → bidirectional demo IdentityCrosswalk → demo USER_ACCOUNT ACTIVE-only owner resolution.
- Unauthenticated, unmapped, duplicate, reverse-mismatched and non-ACTIVE users fail closed.

## Explicit demo-only boundary
All physical paths, collection names, locators, mappers, rules and DTO field names in this package are test fixtures only. They are not approved Production mappings and must not be copied into a Production adapter. In particular:
- `demoIdentityCrosswalk`, `demoUserAccounts`, and `demoUsers/*` are emulator fixtures.
- Auth UID and `ownerUserId` are deliberately different in the integrated tests.
- Identity fixtures are seeded with Emulator test/admin context; browser clients cannot create or edit them.
- The adapter never connects to `brewmap-next` Production.
- Existing v1.655 localStorage / CSV and Coffee Notes 1.0 are not read, modified or migrated.

## Contract composition
- PR #3 `resolveOwnerContext({ authUid, crosswalkReader, accountReader })` is the single owner resolver.
- A one-line closure adapts the PR #3 object input to PR #19's injected `resolveOwnerContext(authUid)` callback.
- PR #19 domain ports own input validation, owner-result checks, relationship pre-validation, append-only API restrictions and UI-facing domain dispatch.
- The Demo Firestore adapter owns transactional owner/reference re-checks, stable-ID replay/conflict checks, atomic parent/version writes and immutable version storage.
- PR #3 `createOwnerScopedRepository` is intentionally not wrapped around PR #19 ports. Using both would duplicate owner resolution and pre/post CRUD checks. Its generic CRUD API also differs from PR #19's entity-dispatch adapter contract.
- PR #3 reference-integrity helpers are reused by the PR #19 `assertEntityReferences` hook; the Demo adapter rechecks references again inside the write transaction.

## Run
From this directory:
```sh
npm install
npm test
```

The test command starts only Auth and Firestore Emulator services with project ID `demo-brewmap-next`. It does not deploy rules or contact Production Firebase.

## Run the local React screen preview
From repository root, provide the emulator-only Vite flag:
```sh
VITE_BREWMAP_DEMO_EMULATOR=true npm run dev
```

Start the Emulator services separately:
```sh
cd tools/slice1-firestore-demo
npx firebase emulators:start --only auth,firestore --project demo-brewmap-next --config firebase.emulator.json
```

The browser Auth controls can create/sign in an Auth Emulator user. The user's IdentityCrosswalk and USER_ACCOUNT must then be provisioned by the local demo-only seed script; client-side provisioning is deliberately denied:
```sh
AUTH_EMULATOR_EMAIL=demo@example.test AUTH_EMULATOR_PASSWORD='choose-a-local-password' npm run seed:demo-user
```
This script creates a user only in the Auth Emulator and seeds only the two demo identity fixture documents in the Firestore Emulator. Never point it at a Production project.

## Limits
- No official BM-SDB Schema v1.1.0 physical mapping is inferred.
- The screen adapter validates the UI's current domain fields; this is not a full official JSON Schema validation.
- CoffeeLot is currently selectable/readable and created by test fixture workflows; the existing Bean screen does not add a new LOT creation form.
- Manual Recipe remains a non-persistent preview.
- BrewSession / BrewInputSnapshot / BrewMotion / Timer Core / CoffeeNote remain outside Slice 1.
- No merge, deployment, Production Rules/data/Indexes, migration or live account operation.
