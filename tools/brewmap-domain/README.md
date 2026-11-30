# BrewMap Domain Repository Ports

**Owner:** 03 domain services  
**Status:** provider-neutral contracts and unit tests only  
**Persistence owner:** 02 DB / Firebase

This package provides a logical repository boundary for BrewMap domain services. It intentionally contains no Firebase SDK, Firestore REST/SDK calls, collection paths, physical field locators, indexes, Security Rules or data migration.

## Supported logical entity types

- BeanMaster
- CoffeeLot
- VendorProduct
- PurchaseRecord
- RoastBatch
- BlendProfileFamily
- BlendProfileVersion
- BlendComponent
- Recipe
- RecipeVersion
- BrewSession
- BrewInputSnapshot
- CoffeeNote

These are names for domain adapter dispatch. This list does not claim that they are 13 top-level DB areas or 13 Firestore collections. DB v2.4 and BM-SDB Schema v1.1.0 remain authoritative for the approved logical/physical relationship.

## Capabilities

\`createBrewMapRepositoryPorts({ resolveOwnerContext, adapter, validators, isImmutable, assertCoffeeNoteSessionLink })\`

The returned service exposes:
- \`get({ entity, id, authUid })\`
- \`list({ entity, criteria, authUid })\`
- \`create({ entity, record, operationId, authUid })\`
- \`update({ entity, id, patch, authUid })\`
- \`appendVersion({ entity, parentId, snapshot, operationId, provenance, authUid })\`
- CoffeeNote ↔ BrewSession link / unlink and both-direction read operations

## Ownership

The caller supplies Auth UID, never ownerUserId or owner_actor_id.

The injected \`resolveOwnerContext(authUid)\` must implement the approved 02 identity chain and return a canonical owner context. The 03 layer passes that context to the adapter. The 02 adapter must re-check ownership within every write transaction; a 03 pre-read is not a replacement for transaction-time authorization.

Read results and list rows must include canonical \`ownerUserId\` so the 03 boundary can detect an adapter scope leak. Physical owner fields remain mapped by 02.

## Write and immutability rules

- Every write requires a registered entity validator. Missing validators fail closed.
- Generic create/update rejects BrewSession and BrewInputSnapshot. Their writes belong to the approved Host committed-start boundary.
- RecipeVersion and BlendProfileVersion are append-only. They cannot use generic create/update; they use \`appendVersion\`.
- Version parent mapping at the logical port is RecipeVersion → Recipe and BlendProfileVersion → BlendProfileFamily. 02 decides the physical locator and relationship representation.
- No generic delete API is exposed.
- Recipe and BlendProfile immutable-version semantics are not translated into physical field names here.
- CoffeeNote ↔ BrewSession remains a many-to-many logical relationship. Its physical representation is injected by 02; the adapter must implement each link/unlink atomically and idempotently.

## Adapter contract

Required:
- \`get({ entity, id, ownerContext })\`
- \`list({ entity, criteria, ownerContext })\`
- \`create({ entity, operationId, record, ownerContext })\`
- \`update({ entity, id, patch, ownerContext, assertMutable })\`
- \`appendVersion({ entity, parentEntity, parentId, operationId, snapshot, provenance, ownerContext })\`

Optional many-to-many methods:
- \`linkCoffeeNoteToBrewSession({ coffeeNoteId, brewSessionId, operationId, ownerContext })\`
- \`unlinkCoffeeNoteFromBrewSession({ coffeeNoteId, brewSessionId, operationId, ownerContext })\`
- \`listCoffeeNoteBrewSessions({ coffeeNoteId, ownerContext })\`
- \`listBrewSessionCoffeeNotes({ brewSessionId, ownerContext })\`

For writes, 02's adapter must provide:
- transaction-time Owner and parent re-check;
- idempotent operation replay and changed-payload conflict;
- atomic parent/version allocation and immutable version creation;
- canonical DTO mapping without modifying the approved schema;
- exact same-owner checks for linked records.

The module's write validators and relationship predicates are injected. It does not duplicate 02's JSON Schema or reference-integrity validators.

## Data-safety handling

\`domain-value.mjs\` makes a detached JSON-safe copy and rejects cycles, accessors, symbols, sparse/extended arrays, Date/Timestamp/provider objects, functions, undefined, BigInt and non-finite numbers. Provider-specific values require an explicit mapper in the DB adapter.

## Run tests

Node.js 20+:

\`\`\`sh
node --test tools/brewmap-domain/test/*.test.mjs
\`\`\`

The in-memory adapter test suite proves the 03 port contract only. It is not Firestore Emulator evidence and does not replace 02's owner-isolation / transaction integration tests.
