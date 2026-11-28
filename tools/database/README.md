# BrewMap Database Safety Core — v0.2.0

This package adds a provider-independent DB safety core plus Firebase adapter boundaries, schema validation, migration preflight, backup/restore utilities and a local Firebase Emulator safety baseline.

## Confirmed contracts and non-negotiable boundaries

- Preserve DB Design v2.4's existing 9 top-level logical data areas.
- Preserve BM-SDB Schema v1.1.0 as a separate approved schema artifact. It defines 25 required collection arrays and additional optional definitions; it is not the same taxonomy as the 9 logical areas.
- Auth UID and `owner_user_id` remain different identifiers. Resolve only through the existing IdentityCrosswalk and then the existing USER_ACCOUNT.
- The authoritative logical lifecycle field is `USER_ACCOUNT.account_lifecycle_status`. PENDING_ACTIVATION does not imply permission to access protected data; 00_9 must explicitly decide that scope.
- Existing physical collection/document paths, field locators, lifecycle enums, Audit mappings and Rules have not been confirmed. This package requires those locators/mappers as explicit injections and does not invent defaults.
- The BM-SDB JSON file is held in the personal Library. This repository contains a Draft 2020-12 validator, not a copied/modified schema artifact.

## Implemented

### Provider-independent core
- Fail-closed owner context resolution using a bidirectionally unique IdentityCrosswalk reader and USER_ACCOUNT state reader.
- Owner-scoped CRUD wrapper, owner injection, client owner-override rejection, foreign read concealment, immutable-record guard and deny-by-default deletion.
- Logical BeanMaster/CoffeeLot, PurchaseRecord/CoffeeLot and BrewSession relationship checks require explicit non-empty string IDs and owner identities; whitespace-only or whitespace-padded IDs/owner keys fail closed.
- Injected immutability policy for RecipeVersion and committed BrewInputSnapshot.

### Firebase adapters
- Firebase modular Auth adapter for Email/Password sign-in, current user, auth-state subscription, sign-out, reauthentication and password update.
- Firestore IdentityCrosswalk and USER_ACCOUNT read adapters.
- Firestore owner-scoped CRUD adapter requiring explicit collection/document locators, physical owner field and serializers.
- Create validates that the serializer maps canonical `ownerUserId` to the configured physical owner field before any write and verifies the returned owner.
- Update/delete require the trusted owner identity and re-check the persisted owner field inside a Firestore transaction; caller-supplied patches cannot modify the configured physical owner field. Immutable-record and delete-eligibility policies are re-evaluated against the transaction's current document before mutation.
- Idempotent create helper for an existing caller-approved document locator: stable ID plus canonical payload comparison; retries of the same payload are accepted, reused IDs with different payloads fail closed. It rejects lossy JSON serialization inputs (including sparse/extended arrays, accessors, non-enumerable/symbol properties, cycles and non-finite numbers) before starting a transaction. It creates no operation collection or extra field.
- Existing Schema v1.1.0 audit_events append adapter for PASSWORD_CHANGED. It requires a physical locator and a mapper that outputs only existing Schema fields. No actor/target namespace is inferred.
- These adapters are implemented as injectable modules; they are not yet connected to a confirmed production schema or Firebase project.

### Schema and legacy data
- Draft 2020-12 validator using Ajv 2020 and date-time formats.
- CSV parser preserving quoted fields. Domain mapping is always caller-supplied.
- localStorage export and CSV migration dry-run helpers requiring exact source key, selector, mapper and validator.
- Migration remains write-free: `writeCount=0`, and `READY_FOR_REVIEW` is not permission to import.

### Backup and restore
- JSON backup package with SHA-256 checksum and per-collection record counts.
- Backup input is copied into a deterministic JSON-safe snapshot and deeply frozen. Undefined values, non-finite numbers, functions, symbols, accessors, sparse arrays, circular references, Date/Timestamp or other non-plain objects are rejected rather than silently omitted or coerced by JSON serialization. Convert provider-specific values through an explicit, reviewed mapper before packaging.
- Backup timestamps must be ISO date-time strings with an explicit timezone.
- Local backup file writer uses restrictive permissions and refuses to overwrite an existing destination.
- Backup reader verifies the exact package envelope (`manifest` + `payload` only), exact payload/manifest shape, SHA-256 payload checksum, manifest metadata, and record counts before returning data. The checksum covers the canonical payload; manifest metadata is structurally validated but is not independently covered by a second signature.
- Restore dry-run requires an explicit caller-supplied record validator. Missing validators and non-array validator results fail closed; no implicit allow-all validator is used.
- A separate restore helper only accepts a `demo-*` project ID and an explicit emulator attestation callback. It cannot target `brewmap-next` production by design.
- The manifest shape follows the existing Schema v1.1.0 `backup_manifests` field names. `backup_status: DRY_RUN_ONLY` is a local tool marker and is not written as a DB lifecycle enum.

### Named schema-definition validation

- `createSchemaDefinitionValidator(schema, definitionName)` compiles an existing named definition from the supplied approved JSON Schema `$defs` (for example `PourEvent`) through its own `$id` and JSON Pointer reference.
- The validator does not copy, extend, rename, or normalize the source definition. It returns structural validation errors using the same result shape as the root-schema validator.
- This validates JSON Schema structure only. It does **not** define event ID uniqueness, sequence ordering across an array, whether an event is Candidate/Confirmed/Committed, Timer Core authority, or whether an event may be sent to a running Renderer.
- In particular, a structurally valid Unknown water fact remains Unknown with its original `value`, `status`, `unit`, and `raw_text`. This validator performs no mass estimation, zero substitution, scaling, or normalization.
- The actual PourEvent definition must be supplied from the approved BM-SDB Schema v1.1.0 source. A reduced unit-test schema is only a test fixture, not a substitute for the original schema.

## Firebase Emulator

The files in this directory are intentionally isolated from the root Hosting configuration:
- `firebase.emulator.json`
- `firestore.rules`
- `firestore.indexes.json`

The local Firestore rules are **deny-all** until 20_3/00_9 confirms the physical paths and 02/05 approve the real owner-isolation rules. They are not production rules and must not be deployed. The empty index file does not claim any production index requirement.

Run from this directory:

```sh
npm install
npm test
npm run test:emulator
```

The emulator command explicitly uses project ID `demo-brewmap-next`, never the `brewmap-next` production project ID. It starts Auth and Firestore emulators and verifies the deny-by-default Firestore baseline plus Firebase Auth adapter behavior.

## Full BM-SDB Schema validation

Use the original approved Library file; do not replace it with an abridged or regenerated copy:

```sh
npm run validate:schema -- --schema /absolute/path/BrewMap_Standard_DB_Schema_v1.1.0.json --data /absolute/path/export.json
```

This repository's unit tests validate the validator against a small Draft 2020-12 fixture. Full validation against the official 529,903-byte schema remains NOT RUN until the original file is available as a raw local file in the execution environment.

## Explicitly not implemented / not run

- No production Firebase SDK configuration, project connection, live Auth account, Firestore read/write, or production data change.
- No physical USER_ACCOUNT / IdentityCrosswalk locator or persisted field mapping.
- No Crosswalk privileged writer: its bidirectional uniqueness and atomicity must be proven in the trusted provisioning boundary.
- No Audit append retry queue/outbox; no new entity or collection.
- No owner-allowing Firestore Security Rules or production indexes. Emulator Rules are deny-all only.
- Update/delete owner checks are performed transactionally against the configured physical owner field; production Rules remain a separate mandatory defense-in-depth layer.
- Emulator integration coverage is committed; actual pass/fail status is determined only by the GitHub Actions run for the current commit. A rules-disabled synthetic adapter test does not establish production Rules or physical mapping correctness.
- No official BM-SDB full-file validation, actual legacy CSV/localStorage migration, or backup/restore against user data.
- No PR merge, deployment, live account/permission change or production migration.

## Next integration gates

1. Receive the physical USER_ACCOUNT, IdentityCrosswalk and Audit mappings from 20_3/00_9.
2. Approve PENDING_ACTIVATION protected-data access policy and actual lifecycle values.
3. Map the existing audit_events schema fields without adding fields or inventing actor/target IDs.
4. Implement and independently test trusted Crosswalk atomic writer and owner Security Rules.
5. Run Emulator owner-isolation tests, full BM-SDB validation, real export dry-run, and backup/restore recovery tests.
6. Request 00_9 approval before any production operation.
