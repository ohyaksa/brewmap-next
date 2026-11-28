# BM-03 BrewMap Domain Repository Port Contract

- Document ID: BM-03-DOC-20261128-DOMAIN-REPOSITORY-PORTS-001
- Owner: 03 domain services
- Implementation branch: \`feat/03-domain-repository-ports-20261128\`
- Persistence implementation owner: 02 DB / Firebase
- Protected baseline: DB Design v2.4 / BM-SDB Schema v1.1.0 / DEC-07~DEC-11
- Status: provider-neutral domain contract implementation / 02 adapter review required

## 1. Responsibility split

03 owns:
- logical domain repository interfaces;
- Recipe / BrewIQ domain services;
- immutable candidate and version semantics;
- domain-level input validation and cross-entity service orchestration;
- mock/in-memory contract tests independent of a persistence provider.

02 owns:
- approved physical entity mapping;
- Firebase/Firestore and server adapter implementation;
- Authentication / IdentityCrosswalk / USER_ACCOUNT / Actor resolution;
- transaction-time Owner and relationship enforcement;
- idempotency storage, version sequence allocation and immutable writes;
- Security Rules / indexes / Emulator and operational persistence tests.

The 03 package does not copy or replace \`tools/database/src/owner-scoped-repository.js\`, \`reference-integrity.js\`, \`schema-validator.js\`, or Firebase adapters.

## 2. Logical domain dispatch

The repository contract recognizes the logical domain labels:
BeanMaster, CoffeeLot, VendorProduct, PurchaseRecord, RoastBatch, BlendProfileFamily, BlendProfileVersion, BlendComponent, Recipe, RecipeVersion, BrewSession, BrewInputSnapshot, and CoffeeNote.

This is a service dispatch list only. It does not claim each item is a top-level logical data area or physical collection. DB Design v2.4's nine logical areas and BM-SDB Schema v1.1.0 remain unchanged and authoritative.

No field name, collection name, document path, index, enum or physical relationship is introduced.

## 3. Read/write operations

### Read
\`get\` and \`list\` take Auth UID and resolve Owner through the injected 02 context resolver. Callers cannot select or override owner identity. Adapter results use canonical ownerUserId to allow the domain layer to detect scope leakage.

### Generic create/update
Every write requires an injected entity validator. No permissive default validator exists.

For records with cross-entity references, `createRelated` accepts explicit referenced entity IDs and role labels. 03 resolves the referenced records under the same Owner and invokes an injected logical relationship validator. The 02 adapter must re-read/revalidate those references and their Owner scope inside the same transaction as the create. 03 pre-reads are not a transaction authorization substitute. No physical foreign-key field or join layout is prescribed.

BrewSession and BrewInputSnapshot are not generically created or updated:
- BrewSession is committed only through the approved Host/Manual Start authority.
- BrewInputSnapshot is committed only as the final confirmed execution input in that flow.

RecipeVersion and BlendProfileVersion are not generically created or updated. They must use append-only version operations.

No generic delete method is exposed by the 03 repository layer.

### Atomic parent + first version
`createWithInitialVersion` creates a new versioned parent together with version 1 in a single adapter transaction:
- Recipe + RecipeVersion;
- BlendProfileFamily + BlendProfileVersion.

The port requires both results under the same owner, with a non-empty parent ID, a non-empty version ID, `version.parentId` exactly equal to the new parent ID, and `version.versionNumber` exactly `1`. Missing parent/version identity is a contract failure. The adapter must guarantee all-or-nothing behavior and same Operation replay. A partial parent-only or version-only write is forbidden.

### Version reads and history
`getVersion`, `listVersions` and `appendVersion` are owner-scoped and require an accessible parent. Every `appendVersion` result must include a non-empty version ID, exactly the requested `parentId`, and a positive safe-integer logical `versionNumber`. A returned version must identify the requested parent and have a positive safe-integer logical `versionNumber`. The list adapter must return strictly increasing version order; 03 rejects duplicate, descending or cross-parent results rather than silently sorting or repairing the history.

### Append-only version operations
Logical parent rules:
- RecipeVersion → Recipe
- BlendProfileVersion → BlendProfileFamily

The 02 adapter must atomically re-check parent ownership, allocate the next version, create the immutable version and save the idempotent operation outcome. It must not update an existing version.

### CoffeeNote / BrewSession relationship
The logical relationship is many-to-many. The 03 API supports link, unlink, and read in both directions. 02 decides the physical relationship representation and must enforce same-owner authorization and idempotent atomic link operations. 03 does not prescribe a join collection or embedded array field.

## 4. Domain payload safety

\`domain-value.mjs\` provides strict detached JSON cloning and deep freezing. It rejects non-JSON values instead of coercing provider types or silently losing data.

Provider values such as Firestore Timestamp must be converted using explicit 02-owned serializers/mappers before crossing this port.

## 5. Required 02 adapter behavior

02 should review and implement the injected persistence contract:
- \`get\`, \`list\`, \`create\`, \`update\`, \`appendVersion\`;
- optional CoffeeNote / BrewSession relationship methods.

Required adapter invariants:
1. Re-resolve or validate trusted owner context; never trust caller owner aliases.
2. Re-check parent/record Owner inside write transactions to prevent TOCTOU.
3. Same Owner + Operation + same canonical request returns the exact prior result.
4. Same idempotency identity with different content returns a conflict and performs no write.
5. RecipeVersion / BlendProfileVersion allocation is atomic and strictly monotonic per parent.
6. Parent + initial version creation is one all-or-nothing transaction; version 1 cannot exist without its parent.
7. Version records are immutable.
8. BrewSession and BrewInputSnapshot remain on the Host committed-start path.
9. Relationship links require both records to be accessible under the same Owner.
10. No new physical Schema property/collection is assumed; incompatible mapping is returned as a change proposal for 00_10.

## 6. Verification scope

The 03 unit tests use an in-memory adapter to verify the logical contract:
- owner resolution and owner-scope isolation;
- generic write restrictions;
- mandatory validators and safe payloads;
- append-only version operations;
- idempotency delegation and conflict semantics;
- CoffeeNote / BrewSession many-to-many service boundary;
- no delete path.

This does not prove Firestore transaction behavior, Security Rules, physical mappings, or production identity. 02 must add its own Emulator tests with the actual approved adapter.

## 7. Handoff and versioning

This contract is a starting port for 02 review, not a replacement for DB v2.4 or Schema v1.1.0. Any required physical fields, collections, document locators, indexes, API/DTO, or schema evolution must be proposed by 02 and follow 00_10 decision control.
