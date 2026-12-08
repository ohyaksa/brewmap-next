# BM-NEXT-MASTER-OPERATION-READINESS-20261208
Status: PROPOSED / PREPARATION ONLY. 00_28 continuation of approved #166–168 integration. Main baseline f498d0a602ac2513d2801a7328276b09d447fbe1. #169 reconciled candidate c82f156868fa99533f4f8850a2fa3ffe7dd692f3; fresh CI required, separate merge approval. No production accounts, database writes, IAM, Rules, secrets, or runtime routes changed.

## Existing implementation / gap
- #159: B automatic Actor read-only review, exact principal and approved intent, existing owner resolver; absence of crosswalk is not absence of identity.
- #163: member issuance preflight only, synthetic alias and trusted Master proof. Never treat READY_FOR_ISOLATED_ISSUANCE_REVIEW as permission to write.
- #164: isolated T0–T3 provisioning and lost-response recovery.
- #165: MasterMemberManagementCandidate unmounted, issue preflight only, scope revision/secret clearing and advisory status; no directory or lifecycle buttons.
- #166: isolated new password-member binding via existing writer; does not establish existing Google Master continuity.
- #167/#168: isolated lifecycle and verified directory target, first 50 only with truncated/unverified count, no operational route; reset/suspension policy remains candidate.
- #169: integrated Auth/Firestore emulator; prior token denied while disabled on Actor path only. Not evidence for all endpoints or post-reactivation revoked tokens.

## P0 first MASTER Actor preparation (read-only evidence before writes)
1. Confirm current production project, exact approved existing Google principal, enabled state, trusted role/MFA/recent authentication evidence. Do not infer Master from user ID, email or browser data.
2. Inventory deployed identity collections and resolver mapping against current schema (including historical people/userAccounts versus candidate actors/user_accounts/identity_crosswalks). Record actual physical mappings, no renaming/migration by assumption.
3. Reconcile existing owner account, crosswalk, receipt and existing local/remote Actor, including legacy ownership, prior extraction/notes and backup/restore evidence. Evidence must be operator reviewed and bound to exact verified UID/owner; absence of browser data is not absence of Actor.
4. Use existing B review and authoritative resolver read-only. LINK_VERIFIED -> no write; ACCOUNT_PREFLIGHT_REQUIRED -> inspect existing adoption before proceeding; PRESERVE_LOCAL_ACTOR_LINK_REVIEW -> preserve exact local ID only after confirmed ownership and conflict check; FIRST_ACTOR_ISSUANCE_REVIEW -> candidate only if independently verified no Actor; any ambiguity/partial/duplicate/inactive -> BLOCKED, manual reconciliation.
5. Produce redacted evidence report with backup references and exact intended write scope; never publish real UID, HMAC key, token or password to GitHub. Separate approval for actual operation; verify current live principal again and use existing single writer/transaction/idempotency contract only. Do not generate a new Actor merely because mapping is absent.

## P0 server/UI connection preparation (no live enablement)
- Maintain verified server-derived session scope; every server request independently checks exact principal, live enabled state, verified Master role, MFA/recent authentication and Actor ownership. Client role/UID/Actor/alias fields never authoritative.
- Define operation allowlist (conceptual, not public endpoints): issuance preflight; issue; directory list; password reset; suspend; reactivate; Actor connection review. Reuse existing provisioning orchestrator, directory target resolver and Actor writer; no parallel writer. Recheck authority immediately before mutation.
- UI: preserve isolated candidate; mount only after reviewed server integration. Directory projects ID/status/actorLinked only; truncated or unverified entries visibly flagged, no mutation on unresolved target. Require explicit target/action confirmation, clear secrets on scope changes/results, reject stale or malformed responses, do not show success before server readback. Initial/reset password length and supplementary Unicode policy need explicit reconciliation; no change here.
- Runtime prerequisites: production alias contract, trusted actual Master MFA and legacy ownership evidence, approved writer/IAM mapping, audited lifecycle and revocation strategy, rate limits, recovery, complete pagination, safe error mapping and secret-free logs, backup/rollback. No public self-registration or new hosting fees. Production gates stay disabled pending separate approval.
- Keep existing Google sign-in, current deployment and original data accessible; no service account key creation or permission escalation in this task.

## Acceptance matrix (all new operational tests NOT RUN)
| ID | Required test | Expected |
|---|---|---|
| OP01 | Non-Master, wrong UID, stale session, failed MFA, injected client role | Denied, zero writes |
| OP02 | Missing/duplicate/partial identity or legacy ambiguity | Blocked, no new Actor |
| OP03 | Verified existing Master Actor | Exact existing owner/Actor retained, zero writes |
| OP04 | Existing local Actor continuity / verified first issuance | Existing writer only, exact approved intent, atomic readback/replay in emulator |
| OP05 | Concurrent issue, lost response, duplicate ID/alias | One UID and receipt, safe replay |
| OP06 | Directory truncation, unverified target, scope change | No unsafe lifecycle action; no sensitive projection |
| OP07 | Reset / suspend / reactivate; revoked token before and after reactivation on every protected operation | Reject stale tokens; preserve UID/Actor; verified fresh login |
| OP08 | Browser/server contract integration, sign out/switch account/in-flight response | No stale UI or leaked secret; default deny |
| OP09 | Production gate false, regression Google login and historical data | No operational writes or access expansion |
| OP10 | Backup/restore, audit, rollback and approved release | Evidence reviewed before any real operation |

## Execution order
Fresh #169 integration CI -> review isolated server authority/transport and unmounted directory/lifecycle UI -> isolated tests OP01–09 -> read-only operational evidence and actual mapping review -> user approval for deployment/production authority and exact Master link -> approved operation/readback -> Galaxy acceptance. #169 and this preparation document require their own merge approvals. No actual production readiness claim.
