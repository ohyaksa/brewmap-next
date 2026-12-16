# BM-0032-WORK-006 — isolated integration / operational approval pack (2026-12-16 KST)

Base: PR #211 exact 0843af0c634b2abaf1208be97ae6987219f07b8f; Main reference ea8d53b4c786a1f1118b4f61ecedd658314d3d4f. Existing design and DEC-06: [status v1.177](https://app.notion.com/p/41be5a4ced8981e1aeb2d24175f35df1), [master](https://app.notion.com/p/41be5a4ced8981588502f965aa7b055d), [58 tests](https://app.notion.com/p/41be5a4ced89819c9c51e8e3d08bb5e8). All #206–211 retained. This is a stacked, isolated candidate; no actual owner data, credentials, production binding, deploy config, Rules, IAM, schema, Main merge, export, initialization or release.

## Compatibility and focused evidence map

| Existing path | Integrated candidate behavior | Evidence / boundary |
|---|---|---|
| Bean Master list, edit, stock classification | Same scoped mixed purchase/usage view as history; inventory filters retained. Edit uses prior session, ID unchanged. Unknown usage suppresses estimate. | App integration; prior #208 bean-edit tests. Live data/authoritative stock not verified. |
| Purchase history, correction, 100g price | One validated generation-scoped snapshot shared by consumers. Original distinct from effective view; stale/unknown/pending read fails closed. | App integration, mixed snapshot and B tests; no raw fallback. |
| Dashboard / Quick Brew | Purchase date and effective mass/price; strict stock; catalog/reference is not purchase evidence. | App integration visits corrected history/dashboard/BrewIQ and failed read. |
| Recipe and BrewIQ | Existing recipe and prediction contracts; select effective form, reverify fresh immediately before real start. | App integration + actual App browser journey specified with real demo Auth/Firestore, existing timer/WebGL/evaluation; CI must confirm. No new formula. |
| Direct + existing LOT | Original purchase plus genesis in one atomic batch; exact retry; original never mutated. | Prior #211 App tests retained. |
| Selected product, packaging, direct weight, existing LOT | Existing FORM-2 contract; exact selected product/profile/package/roast proof; correction-excluded. | App tests; combined selected-roast test. |
| New/existing roast | Existing mapper and account scope, independently recomputed roast and purchase; 2 create-only docs or 1 purchase only, exact retry. Disabled unless prior roast capability true. | App integration tests new/reuse/lost receipt, commit wire tests. |
| Product, Profile, LOT | Existing RegisteredProductsPanel management mode, production repository contract over injected synthetic transport, old standard journal, no raw purchase path. | App management integration: new product, LOT and profile, immediate coherent options, old originals intact. Actual capabilities gated separately. |
| Owner authentication | Existing UID/owner, account lifecycle, token validity/revocation, request-scoped transaction and explicit network/commit guard. | Prior #211/runtime tests; new composition defaults closed and blocks raw reads/writes during latched rollback. No new Actor auth. |
| Backup / A baseline / B integrity | Reuse previous custody and cutover modules, same approvals and no history reset. | Prior #206–211 tests; no real backup or restore. |
| Legacy v1.655/Coffee Notes/localStorage/CSV/catalog/recipes | No changes to legacy source/data/catalog/engine files in this diff; original test contracts preserved. | Source diff is not evidence of actual external repository/data or device preservation. |

## Root mapping for review (not a production schema decision)

Existing logical root: projects/brewmap-next/databases/(default)/documents. Confirm actual deployed mapping using explicit read-only approval; do not assume fixture / candidate collections are approved production physical names.

| Resource | Scope | Candidate access |
|---|---|---|
| identity_crosswalks, user_accounts; existing actors for legacy compatibility only | UID → active owner_user_id + verified legacy references | Read only, no provisioning, no IAM change |
| bean_masters | Owned profile or catalog read | Explicit allowed field updateMask only; optional sources + source_evidence create pair, no identity/ID update |
| vendors, vendor_products, vendor_product_profile_versions, coffee_lots | Account-owned / verified catalog or legacy refs | Existing management gates / append-only profile; direct purchase batch includes create-only vendor + product |
| roast_batches | Account-owned existing product+LOT | Selected product new roast create-only in same transaction as FORM-2 purchase; existing roast read-only |
| purchase_records | Original private record, native or legacy | Read only for existing; create only, native eligible direct + genesis; FORM-2/legacy excluded from correction |
| audit_events | Account, purchase, operationId | Correction create-only (no mutate/delete) |
| isolated_correction_heads | Candidate-only name, one owner/purchase | Direct genesis create-only, revision updateTime precondition on correction; mapping/IAM not approved |
| isolated_correction_cutovers | Candidate-only name, provenance | A first-introduction baseline source + atomic head creation; existing record blocks |
| recipes, recipe_versions, brew_sessions, extraction_measurements, tasting_evaluations | Existing owner and link contracts | Existing approved endpoints; coherent inventory reads verified usage, no planned consumption |

Default-off gates: root/IAM/recovery/cutover reviewed, correction read/write, effective-view-required latch, bean read/write; existing roast/product/profile/LOT flags separately reviewed. Guard old raw GET purchase/usage/inventory and POST purchase/selected routes whenever effective read or latch enabled. Candidate bundle-only entry rejects all network and delegates unaffected routes to a rejecting rehearsal handler; existing production entry is untouched. A real mounted App adapter and physical mapping must be approved, reviewed and configured in a future production integration. Browser route injection is dev loopback/demo only. No new permissions requested by this PR.

## Ordered approvals (do not execute here)

1. Review stacked integration and exact CI; reconcile existing #206–211 branches, no duplicate code. Approve read-only owner census (deployed SHA and runtime version, existing 10 true/36 false, 8 secret **names** only; no values), and complete scoped read of original/related records + heads/history + usage.
2. Confirm independent complete personal backup of native Firestore types, original and correction history + source/provenance, prior good backups retained, SHA-256 separate trusted receipt, owner match, private custody and isolated verification. No public data/IDs/receipts. Real export/retention and actual restore each require approval.
3. Review physical collection and access map; confirm service account required permissions (read/list exact owner and references, transaction commit only approved write set, no blanket expansion). Any IAM/Rules/schema modification separately approved. A first-introduction baseline: compare complete read snapshot and verified backup, re-read exact snapshot atomically; reject duplicate heads/history/unknown owner/incomplete references; historicalAbsence NOT_ESTABLISHED, never initialize over history. No actual 10,000g edit, decrease blocked until complete usage verification. Actual baseline creation separate approval.
4. Approve Main integration and **disabled** deployment; retain previous Runtime/flags/secrets and compatible client, dry-run only until authorized. Verify preflight and login/legacy reads before feature latch. Review and mount actual adapter through the existing approved auth and endpoint only; originating Work code is unmounted.
5. Approve scoped read connection and effective-view latch first; compare all surfaces, no raw fallback. Only once proven, separately approve writes for bean edit/direct+selected purchase/correction under independent gates (including roast). Verify existing product/profile/LOT capabilities preserved. Fail closed on unauthorized, stale, partial, mismatched receipt or unreadable data.
6. Approve actual Galaxy test and synthetic-designated/owner-approved real record, never 10,000g record: login, list/filter/price/stock, direct & LOT, selected packaging/direct weight & existing/new roast, edit, correct increase, interrupted save retry, refresh and switch account, recipe/BrewIQ prediction, Host Timer 3D start/cancel/complete, evaluation/memo/readback, prior records. Test portrait/touch, keyboard, orientation, return/back, connectivity, duplicate taps. Predicted vs measured distinct; normal result/evaluation without TDS hardware. Real TDS/EY and TIMEMORE remain 2027.
7. Approve release only after DEC-06 acceptance, operational evidence and unresolved defects reviewed. Existing 58 codes E34/P21/B3 unchanged; individual isolated evidence supplements, never operational PASS. Existing old code/data and previous decisions retained.

## Rollback / recovery

Before commit, atomic abort; preserve exact pending request. After ambiguous response, same operationId + immutable payload only; validate receipt, original and current snapshot before removing journal. Stop new writes first. After any correction keep effective-view-required latch and corrected reader; if reader cannot be verified suppress quantities/price/stock, never restore raw-only old reader. Do not remove heads/audits/originals or reset baseline. Maintain backup, prior worker/config and compatible reader. An actual recovery or restore requires explicit approval and validated private custody. No change to Main, origin, production flags, credentials or actual records in this work.
