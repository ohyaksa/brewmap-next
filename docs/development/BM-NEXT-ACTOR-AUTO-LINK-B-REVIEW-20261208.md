# BM Next B-option automatic identity connection review (2026-12-08)
User decision 00_27/044: preserve USER_ACCOUNT, Actor and existing ownership; automate approved account linking. This B UX decision does not supersede the 2026-11-29 A logical relation.
- Current Google adoption writes three identity/receipt documents, with actor_id null. Do not treat that receipt as Actor proof.
- Normal login uses the composite owner resolver and is read-only; no re-enrollment.
- Missing crosswalk: only approved exact-UID/provider intent permits account preflight. Never infer absence from missing mapping.
- Missing Actor: require separately verified ownership/inventory/backup evidence, exact UID and owner. Preserve existing local ID; existing remote unbound Actor or conflicting binding requires manual reconciliation, never automatic adoption. First issuance review only if absence verified. No new ID generated here.
- Inactive/invalid/partial/conflicting identity, wrong role/provider intent, changed Auth scope: blocked.
- Candidate internal status only, no private data, IDs, or execution permission returned. No HTTP endpoint or production writer.
- Existing password login policy and administrator enrollment remain unchanged; actual alias, rate-limit, recovery and Master MFA review necessary. Normal authenticated user does not gain Master role.
- Reuse existing authoritative resolver and transaction read-only facade. Unit tests use synthetic fixture; no live data. Next: prove trusted server intent and legacy ownership evidence source, isolated automatic binding and recovery under exact existing writer contract, only then review operational mapping/IAM/Rules/backup. Current v2 owner verifier is read-only; V2 binding write requires separate candidate review. Production registration/Actor changes and deployment require explicit approval.
