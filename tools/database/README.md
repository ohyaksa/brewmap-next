# BrewMap Database Safety Core — v0.1.0

Provider-independent safeguards for BrewMap Next DB work. This package implements logical contracts only; it does not invent Firestore paths, persisted field names, or lifecycle enums.

## Implemented
- Resolve an owner context from a trusted Auth UID through a bidirectionally unique IdentityCrosswalk adapter and account-state reader.
- Owner-scoped CRUD wrapper: assign owner from trusted context, reject owner overrides, conceal foreign reads, verify list results, protect immutable records, and deny deletion by default.
- Logical reference checks for BeanMaster/CoffeeLot, PurchaseRecord/CoffeeLot, and BrewSession relationships.
- Pure migration preflight with injected mapping and validation functions; no writer is available and `writeCount` is always 0.
- Injectable immutability policy for RecipeVersion and committed BrewInputSnapshot without assuming persisted status fields.

## Adapter boundary
All objects are canonical in-memory DTOs, not Firestore declarations:
- Crosswalk reader: `listByAuthUid(authUid)` and `listByOwnerUserId(ownerUserId)` return arrays of `{ authUid, ownerUserId }`.
- Account reader: `getByOwnerUserId(ownerUserId)` returns `{ ownerUserId, lifecycleStatus }`.
- Repository adapter: `create`, `getById`, `listByOwnerUserId`, `updateById`, `deleteById`; returned records use `id` and `ownerUserId`.

Protected data access is ACTIVE-only. PENDING_ACTIVATION, missing, unreadable, conflicting, and unknown account states fail closed. An explicit 00_9 decision is required to relax this policy. A physical Firebase adapter must independently enforce access server-side / through Security Rules.

## Not implemented
No Firebase SDK adapter, Firestore repository, USER_ACCOUNT or Crosswalk physical locator, Audit writer, Security Rules, Indexes, Emulator integration, CSV/localStorage parser, data migration, or production operation. No full BM-SDB v1.1.0 JSON Schema conformance claim: the complete schema artifact and validator dependency must be made available before implementing that check. DB v2.4's nine logical areas and BM-SDB v1.1.0 remain distinct and preserved.

## Test
Node.js 20 or later; no third-party dependencies:
```sh
npm test
```

## Next integration gates
1. Obtain authoritative USER_ACCOUNT, IdentityCrosswalk, Audit Event and owner-enforcement physical mappings from 20_3 / 00_9.
2. Add Firebase Auth and Firestore adapters without trusting client-supplied owners.
3. Add Rules and index drafts after physical structure approval.
4. Integrate the complete approved Schema v1.1.0 into a Draft 2020-12 validator.
5. Inventory legacy localStorage / CSV exports before defining migration mappings; first execution remains dry-run.
6. Run Firebase Emulator and 06_3 independent tests before asking for production approval.
