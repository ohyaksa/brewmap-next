# BM-00 Local Actor Store v1 — Implementation Note

- Date: 2026-11-29 (Asia/Seoul)
- Status: Draft implementation / isolated Node tests
- Authority: PR #24 Local Actor lifecycle decision
- Approved local key: `brewmap_local_actors_v1`
- Legacy keys: preserved and not accessed for writes
- This PR: local identity storage only; no Local BrewSession, cloud Actor creation, Auth linking, Firestore, Rules, migration or deployment.

## 1. Decision alignment

The recorded Local Actor lifecycle decision selects Local Actor first and postpones Local-only BrewSession / offline Timer. A Local Actor ID is retained for the local profile across app restarts and backup/restore. Cloud BrewSession creation remains gated on authenticated account linking and verified cloud ownership.

This implementation keeps Local Actor IDs in their own `local_` namespace. It does not treat them as Cloud Actor IDs, Firebase Auth UIDs, or `owner_user_id` values. It does not write a cloud-link claim or create a Cloud Actor.

## 2. Storage contract

Only the explicitly approved key is used:

`brewmap_local_actors_v1`

Version 1 payload:

```json
{
  "schema_version": 1,
  "actor": {
    "local_actor_id": "local_<uuid>",
    "display_name": "Home Profile",
    "created_at": "2026-11-29T10:00:00.000Z"
  }
}
```

The Storage API is injected. The module never reads or modifies the three known BrewMap v1.655 legacy keys:
- `ohBaristaCumulativeRecipesDB_v3`
- `brewmap_tasting_logs_v1652`
- `brewmap_master_session_v1651`

Corrupt or unsupported data fails closed and is not overwritten. A restore is accepted only into an empty store or as the identical existing record; a conflicting Local Actor ID is rejected. There is no delete/reset method, preserving identity continuity.

## 3. Deliberate scope limits

- No local BrewSession creation or Timer Core authority.
- This module does not perform account linking. DEC-D requires the exact persisted Local Actor ID to be used as the remote `actors/{actor_id}` key after verified account linking; never mint a replacement ID.
- No Firebase Auth UID / IdentityCrosswalk / USER_ACCOUNT access.
- No trusted Actor ID issuer or Actor Master Writer is included here.
- No status token or Account Lifecycle enum is invented.
- This is a storage module with an injected Storage port; the current repository has no application bootstrap that wires it to browser `window.localStorage`. That integration remains a distinct app-layer task.

## 4. Test plan

Unit tests cover:
- New local ID creation and preservation of the three legacy keys.
- Reuse of the exact same ID after reconstructing the store.
- Corrupt JSON and unsupported version fail-closed behavior.
- Local / Cloud Actor namespace separation.
- Storage write/quota failure.
- Backup snapshot export and safe restore conflict behavior.

Node unit tests do not prove an actual Galaxy browser/device localStorage integration. That needs app bootstrap integration and a later device test.

## 5. Recovery

The module does not silently repair or overwrite corrupt data. Export snapshots before restore. Restore never replaces a different existing identity. The app must include this key in a verified backup/restore workflow before Local Actor persistence is declared production-ready.
