# F01–F05 first account post-registration operation plan
2026-12-09 / 00_29 response 033 / preparation only
Main baseline b89f4a4ef11d6f2756e1aed9b0c1dfae6a475da4.

## Proven facts
E01 preflight READY; E02 owner user screen registration confirmed (CREATED or REPLAY); subsequent owner-only Runtime diagnostic PRESENT where MISSING previously. This establishes existence, not full record validity. E02 close run 48213860135 job 147996592194 succeeded: active Bootstrap 3d10efc9-81f1-4baa-9add-0092da2dfaf3, five flags false, both POSTs 503, secret name set preserved. Do not rerun successful suites or registration.

## F01 exact existing registration receipt readback (approval boundary)
Reuse Main google-adoption-transaction.mjs preflight and FirstAccountPanel, not a second writer or new diagnostic. Known candidate 439f713a-42f0-4a8c-ac27-0f10762493df passed E01 run 48147022643. Only after approval, recheck current fully disabled version, exact candidate variables and inherited secret lineage (no values logged), deploy candidate temporarily with registration false, preflight true, reviews true. Verify unauthenticated existing-google 503 / preflight 401. Same owner Google session, recent authentication <=600 sec, no body. UI must show '기존 동일 등록 문서 확인 · 데이터 변경 없음' (PREFLIGHT_EXISTING, writePerformed=false). Existing preflight checks HMAC-derived owner, crosswalk, account, completed receipt, provider, identity references, lifecycle, null alias/lease fields, timestamps and unique canonical/UID/owner mappings. READY instead of EXISTING is a conflict with prior evidence; do not register again. Immediately restore known disabled version, verify both gates and five flags. No new upload needed if exact version and binding evidence match. No operational data changes or IAM modifications.
 
## F02 continuity inventory
Current browser MISSING was reported earlier; cannot infer other devices or remote absence. Existing local_actor_id preserved, never replaced. Inventory actual PC/Galaxy browsers/backup snapshots and legacy people/userAccounts vs actors/user_accounts/identity_crosswalks; distinguish owner and Actor from Auth UID. D03 actual legacy CSV/localStorage/Coffee Notes backup incomplete. Use existing device local inspection and approved offline backup verification, not a new ID generator. Do not collect tokens, UID, HMAC or personal data in public repo. Evidence package should contain private inventory/ownership/restore review, redacted status only in report.
 
## F03 MASTER
master-first-actor-review and v2 member writer are demo-only; do not enable by removing guards. Need current physical mappings, approved status/role authority, trusted exact UID/live Google/recent auth/MFA, verified ownership and backup/restore evidence. Existing local Actor vs independently proven absence must be explicitly selected based on evidence. Reuse authoritative resolver and one-to-one writer, no new schema or production writes without approval. Existing Master read route uses separate configured UID, role/privacy/IAM flags and dedicated credentials; do not equate with Actor connection or member management. 
   
## F05 temporary credential retirement
After F01 and confirmation of no pending recovery operation, retire only Bootstrap-specific temporary service account key and create-only IAM assignment per approved scope, with exact identity checked in Firebase/GCP console; do not revoke shared Runtime credentials, delete HMAC backup or modify Rules. No direct GCP management access established. Do not expose private credentials. Actual revocation verification required before final completion.
 
No live gate change, writes, role grants, data migration, tests, or Main merge performed by this document.
