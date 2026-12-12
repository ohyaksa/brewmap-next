# BM-DEC-PURCHASE-CORRECTION-001 — design proposal only
2026-12-13 / 00_31 / Base bf5834d4ca0aade631b1d14f435290a178438059

## Existing contract and risk
The account-native first-save purchase path creates vendor, vendor product and purchase documents atomically (create-only); purchaseFormView checks the original form hash, bean/LOT/date, effective weight and price, currency and vendor/product labels. Exact original create replay compares canonical content. The first-write commit guard does not allow purchase or bean updates. The RC3 schema has AuditEvent, but its production ownership, read, retention and replay contract for correction is not approved. A direct console edit or merely changing effective weight breaks these checks. No such edit is authorized.

## Proposed first correction release (approval required)
- Keep the original purchase ID and references, original raw form and request hash, original creation time, and existing exact create replay behavior. Never create a second purchase to correct one.
- Restrict the first correction to account-owned private direct-form purchase records; only explicitly confirmed quantity/unit and amount/currency, with exact validated values. Date, bean, product, vendor, LOT, roast and other relationship changes are a separate review.
- Prefer a versioned correction representation retaining immutable original input and auditable before/after values; review existing AuditEvent or a bounded correction history against the current schema, backup/restore, list and stock contracts before selecting physical storage. Do not activate a new schema/route in this proposal.
- Verify current owner and record, expected revision/update time, exact field allowlist, idempotent correction operation ID and original create replay. Reject concurrent stale changes, foreign owner, catalog or unsupported legacy/v2 records. No delete or broad IAM grant.
- Apply correction atomically with audit history; stock, 100g price, personal lists, server lists and backup must read consistent effective values without duplicating purchases. Reject corrections below already-linked consumption until separately reviewed.
- Distinguish original from corrected values, display correction reason, and require explicit confirmation. On ambiguous response use the same operation ID, never submit twice. Actual DB correction only after separately approved implementation and user's confirmed real values.
- Bean metadata editing requires separate identity/references design; no automatic merge, no changing origin identity of purchases silently.

## This PR
Display-only purchase quantity and unit-price preview on existing direct-entry form. No save payload or behavior, server route, schema, correction endpoint, IAM, or production data change. New focused test only; existing suite not manually rerun.
