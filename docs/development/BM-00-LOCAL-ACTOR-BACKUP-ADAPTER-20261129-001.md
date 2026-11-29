# BM-00 Local Actor Backup Adapter — Draft

- Date: 2026-11-29
- Status: Draft implementation contract / Node tests
- Uses existing JSON backup package: `BREWMAP_JSON_BACKUP_V1`
- Local Actor key: `brewmap_local_actors_v1`
- Does not add Firestore Collection, BM-SDB entity, field, or DB Design area.

## 1. Backup representation

The generic backup package already accepts named record groups under `records_by_collection`, computes SHA-256 over the canonical payload, and records group counts. This adapter adds one reserved group name:

`client_local_state`

This is a **backup package section**, not a Firestore collection or BM-SDB collection. Its single record contains:
- record_type: `BREWMAP_LOCAL_ACTOR_STORE_V1`
- storage_key: `brewmap_local_actors_v1`
- snapshot: the Local Actor Store export snapshot (schema_version 1 + actor/null)

Existing database groups (for example bean_masters, recipes, brew_sessions) are preserved as passed by the caller. Collision with a pre-existing `client_local_state` group is rejected rather than silently replaced.

## 2. Restore sequence

1. Verify the existing backup envelope, checksum, manifest, and record counts.
2. Verify exactly one Local Actor section and the strict Local Actor snapshot shape.
3. Run the existing `restoreBackupDryRun()` validator across every record group. The application supplies its existing validator for non-local groups.
4. Compare the incoming Local Actor ID with the current local profile. Empty store or exact same snapshot is reviewable; a different existing Local Actor ID is rejected.
5. Only after a separate restore action, `applyLocalActorRestore()` re-verifies the original checksum and the snapshot from the plan, then calls the store's conflict-safe `restoreSnapshot()`.

This adapter never silently replaces a different local identity. Corrupt or unsupported Local Actor snapshots are rejected before writes.

## 3. Integration interface

The adapter expects the PR #32 Local Actor Store interface:
- `exportSnapshot()`
- `restoreSnapshot(snapshot)`

The tests in this Draft use a contract-compatible in-memory test port. The PR #32 browser/localStorage module has separate Node tests. Actual UI wiring, browser localStorage integration, and Galaxy restore testing remain outstanding.

## 4. Constraints

- No Firestore writes or account linking occur during local backup/restore.
- Auth credentials, tokens, owner IDs, and Cloud Actor status are not included.
- Local Actor ID remains unchanged after restore.
- The `client_local_state` group is not a database collection and must not be used as a Firestore query/write target.
- No production migration, Rules/index deployment, merge or deployment.
