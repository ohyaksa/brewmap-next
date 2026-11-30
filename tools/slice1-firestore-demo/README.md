# BrewMap Next — Slice 1 Firestore Emulator Persistence

Status: **Demo implementation / Draft integration only**

## Scope
This package exercises the first storage slice for:
- BeanMaster
- CoffeeLot
- PurchaseRecord
- Recipe
- append-only RecipeVersion

It uses Firebase Firestore SDK transactions against the local Firestore Emulator only. The emulator project ID is hard-coded in the script as `demo-brewmap-next`.

## Critical boundary
All `demoUsers/*` paths and field mappings in this package are **test fixtures**, not approved production Firestore paths, collections, fields, or Security Rules. They must not be copied into the production adapter. Production physical locators, owner mapping, IdentityCrosswalk/USER_ACCOUNT resolution and Rules remain governed by the existing DB v2.4 / BM-SDB v1.1.0 contracts and the pending DB/Domain PRs.

This package does not connect to the live `brewmap-next` Firebase project, does not deploy Rules, and does not read or modify BrewMap v1.655 / Coffee Notes 1.0 data.

## Emulator
From this directory:
```sh
npm install
npm run test:emulator
```

The test runner starts only the Firestore Emulator under project ID `demo-brewmap-next`. Rules are loaded from this directory and are demo-only. The test suite uses synthetic authenticated contexts; it does not create or modify real Firebase Auth users.

## Implemented semantics
- Owner-scoped read/list/create using synthetic Auth UID.
- BeanMaster → CoffeeLot and BeanMaster/CoffeeLot → PurchaseRecord reference checks.
- Idempotent same-ID/same-payload create replay; same-ID/different-payload conflict.
- Atomic Recipe + first RecipeVersion creation.
- Append-only RecipeVersion writes.

## Not yet connected
- Existing React Bean/Recipe screens.
- Real Firebase Authentication sign-in flow.
- Production IdentityCrosswalk and USER_ACCOUNT mapping.
- Official Schema v1.1.0 full-record validation.
- BrewSession/BrewInputSnapshot/Timer Core, CoffeeNote/SensoryResult.
- Backup/restore end-to-end.

This is a testable persistence vertical slice, not a release-ready user feature.
