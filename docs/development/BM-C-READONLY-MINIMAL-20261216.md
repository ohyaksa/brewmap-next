# BM-DEC-READONLY-OPERATIONAL-PATH-001 C — minimal read-only integration

Base Main ea8d53b4c786a1f1118b4f61ecedd658314d3d4f. Source #221 94fb2cfb9db9927754eed3270d176cbdb8b176d8 (3/3 CI). Full development stack #206–221 remains untouched.

## Change scope
Read-only preflight extracted from the verified candidate; existing identity, schema and form mapper dependencies are unchanged. No original purchase mutations, initialization, backup export, write route, new IAM, Rules, secret, billing, runtime configuration, UI or deployment change. No runtime entry import yet. Endpoint candidate GET /v1/diagnostics/purchase-preflight, default closed. Only verified owner and active account, counts only; historical absence NOT_ESTABLISHED, initializationEligible false. No client-provided deployment metadata.

## Operational stop conditions
1. Verify current actual Cloudflare active and staged version, existing flags and secret names using existing independent operator inspection (historical Release032 is not current evidence); do not copy the token to Worker, log it, or add permissions.
2. Verify actual Firestore physical collection mapping and existing read permissions; unknown or missing evidence stops the action. Candidate history names are not assumed approved production names.
3. Wire an independently verified deployment inspector to the existing account-authenticated read-only endpoint. No invented server proof or static SHA/version as current state. Review request budget and single transaction; no write RPC, no retry storm.
4. Exact CI PASS and minimum diff review; merge/deploy only under approved C conditions with existing operational bindings retained. If any precondition is absent, do not merge or deploy; report blocker.
5. Once actual owner count-only census is obtained, freeze and document evidence; full backup, initialization, write flags, real tests and release require separate approval. Other improvements are one integrated candidate, no individual deployment. Prior #206–221 remain source of truth; compare and reconcile this extraction once, not duplicate development.

## Operational connection addition — 2026-12-16
External operator metadata inspection reuses existing approved Actions workflow (run 49766351967). No Cloudflare administrative credential is available to, or required by, the Worker. Therefore the mounted-but-default-off endpoint deliberately reports existing purchase data only, not verified deployment or historical absence. Its strict isolated preflight remains separate. No queries to candidate head/provenance/audit collections in this operational mode. Runtime requires existing library gates AND new BM_PURCHASE_PREFLIGHT_READ_ENABLED exactly true; config defaults false. Existing diagnostics preserved; additional authenticated UI button is manual, no automatic reads. Independent before/after operator checks and mapping verification remain prerequisites to release/acceptance. Free Worker external requests max 50: operational budget 45 total attempts and 40 Firestore RPC plus reserved rollback; on failure return no partial counts, no paid upgrade. No actual deployment or owner data access.
