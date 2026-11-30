# Slice 1 — UI / Domain / Firestore Demo Persistence Contract

- Document ID: BM-SLICE1-UI-PERSISTENCE-CONTRACT-20261130-001
- Status: **Demo Emulator implementation contract; Production physical mapping NOT approved**
- Integration branch: `feat/slice1-ui-emulator-integration-20261130`
- Dependencies: PR #3 DB Safety Core, PR #19 Domain Repository Ports, PR #72 Slice 1 Firestore Emulator fixture
- Protected baselines: DB Design v2.4 / BM-SDB Schema v1.1.0 / existing BrewMap v1.655 and Coffee Notes 1.0

## 1. Contract composition and responsibility

### Authentication and owner resolution — PR #3
- UI uses Firebase Auth UID as the only authentication input.
- Auth UID is never treated as `owner_user_id`.
- `resolveOwnerContext({ authUid, crosswalkReader, accountReader })` performs:
  1. Unique IdentityCrosswalk lookup by Auth UID.
  2. Unique reverse lookup by resolved owner_user_id.
  3. USER_ACCOUNT lookup.
  4. ACTIVE lifecycle validation for protected data.
- Missing, duplicate, mismatched, inactive, unknown or unresolvable identity fails closed.

### Domain API — PR #19
- PR #19 expects `resolveOwnerContext(authUid)`.
- The integration adapts PR #3 with a closure:
  ```js
  const resolve = (authUid) => resolveOwnerContext({
    authUid, crosswalkReader, accountReader
  });
  ```
- PR #19 owns domain entity dispatch, caller input validation, owner-result validation, relationship pre-validation, immutable-version API and service orchestration.
- PR #3's generic `createOwnerScopedRepository` is NOT nested around PR #19 ports. Doing so would duplicate the owner resolution and pre/post CRUD guard. PR #3's relationship helpers are reused through PR #19's `assertEntityReferences` hook.
- The Firestore adapter re-reads owner/reference documents and checks relationships inside the transaction.

## 2. UI-facing Slice 1 repository contract

Defined in `src/features/slice1/slice1Types.ts` as `Slice1ScreenRepository`.

| Method | Input | Result / rule |
|---|---|---|
| `listBeans()` | none | Authenticated owner-scoped BeanMaster list |
| `createBean(input)` | BeanMaster fields, no caller owner ID | Server/client-generated stable ID; owner injected from resolved context |
| `listLots(beanId)` | BeanMaster ID | Only CoffeeLot records owned by the current user and linked to that BeanMaster |
| `listPurchases(beanId)` | BeanMaster ID | PurchaseRecord list scoped to BeanMaster and owner |
| `createPurchase(input)` | PurchaseRecord fields; optional CoffeeLot ID | Transaction rechecks BeanMaster and optional CoffeeLot ownership and bean link |
| `listRecipes()` | none | Recipe parents plus ordered immutable versions |
| `createRecipe(input)` | complete RecipeInput | One atomic parent + first RecipeVersion operation |
| `appendRecipeVersion(recipeId,input)` | parent ID + new version input | Append-only immutable version; existing versions remain unchanged |

## 3. Relationship invariants

- CoffeeLot must reference an existing BeanMaster owned by the same resolved owner.
- PurchaseRecord must reference an existing BeanMaster owned by the same resolved owner.
- When PurchaseRecord includes `coffeeLotId`, that CoffeeLot must exist, have the same owner, and point to the same BeanMaster as the PurchaseRecord.
- Cross-owner and cross-BeanMaster references are rejected before commit and rechecked transactionally.
- Current Bean UI reads/selects existing CoffeeLot records and persists a chosen CoffeeLot relationship with PurchaseRecord. Creating new CoffeeLot records remains outside this screen change.
- Existing bean and purchase input validation helpers remain in use.

## 4. Recipe / RecipeVersion invariants

- A Recipe parent and RecipeVersion 1 are created atomically.
- Each later version is appended with a monotonically increasing sequence under a transactionally maintained parent counter in the Demo fixture.
- Published RecipeVersion records cannot be updated or deleted.
- The previous version remains readable and visible in version history.
- Existing Recipe input validation remains in use.
- Manual Recipe stays a non-persistent, one-off preview; it does not create Recipe or RecipeVersion.

## 5. Fail-closed access behavior

- No signed-in Auth UID: do not construct the domain repository; UI save controls stay disabled.
- Missing/duplicate/reverse-mismatched IdentityCrosswalk: repository initialization fails; no write.
- Missing USER_ACCOUNT, non-ACTIVE lifecycle, or unknown lifecycle: repository initialization fails; no protected read/write.
- Firestore Rules independently enforce Auth UID ↔ demo identity owner mapping and ACTIVE account state for protected BeanMaster, CoffeeLot, PurchaseRecord, Recipe and RecipeVersion reads/writes.
- IdentityCrosswalk / USER_ACCOUNT fixture records are seeded only through the local Emulator administrator script; browser clients cannot create or edit identity mappings.
- A raw Auth UID is not an owner ID and may not be supplied by UI input.

## 6. Demo-only physical fixture boundary

The following are implementation/test fixtures only:
- Project ID: `demo-brewmap-next`
- Identity fixture collections: `demoIdentityCrosswalk`, `demoUserAccounts`
- Owner data root: `demoUsers/{authUid}`
- Demo collections: `beanMasters`, `coffeeLots`, `purchaseRecords`, `recipes`, `recipeVersions`
- Demo fields such as `ownerUserId`, `nextVersionNumber`, and `isImmutable`

None of these locators, collection names, field mappings, DTO shapes or Rules are approved Production mappings. The app can only activate the demo adapter in Vite development mode with `VITE_BREWMAP_DEMO_EMULATOR=true`. The Production build cannot activate this switch.

## 7. Test obligations

- Existing bean validation, recipe validation, recipe lifecycle and navigation regression tests.
- BeanMaster screen write, list/reload state, unauthenticated block.
- PurchaseRecord screen validation and persisted CoffeeLot relationship selection.
- Recipe parent + first version UI action.
- RecipeVersion append UI action with previous version preserved.
- Auth Emulator and Firestore Emulator: identity mapping, ACTIVE account, owner isolation, invalid cross references, immutable version, atomic parent/version create and fresh runtime re-query after simulated reload.

## 8. Explicit exclusions

- Production Firestore locators/collections/fields/Rules/Indexes.
- Production data or Security Rules modifications.
- Legacy data migration or access to v1.655 localStorage/CSV.
- Coffee Notes 1.0 import/migration.
- New CoffeeLot create form.
- BrewSession, BrewInputSnapshot, Timer Core, BrewMotion, BrewLog and Backup/Restore.

**No merge or deployment is implied by this contract.**
