# BM-00 Firebase Auth Provisioning Idempotency / Marker Design

- Report ID: BM-00-FIREBASE-AUTH-PROVISIONING-IDEMPOTENCY-20261130-001
- Date: 2026-11-30 (Asia/Seoul)
- Reviewer: BrewMap 00 총괄
- Scope: PR #46 Orchestrator / PR #45 Repository / Firebase Admin Auth API
- Status: **SOURCE AUDIT COMPLETE / DESIGN DECISION REQUIRED / NO AUTH ADAPTER IMPLEMENTED**
- Safety: Documentation-only. No Firebase Auth account, Production project, service credential, secret, or Firebase configuration was accessed or modified.

## 1. Executive finding

The current Orchestrator calls:

- findByEmail(internalAlias)
- createUser({ email, password, disabled: true, provisioningRequestId: requestId })
- getUserByUid(uid)
- and then expects a returned user object with user.provisioningRequestId === requestId.

The official Firebase Admin Node.js documentation does not define provisioningRequestId as a CreateRequest property or UserRecord property. The documented CreateRequest supports uid, email, emailVerified, phoneNumber, password, displayName, photoURL and disabled. The documented UserRecord includes customClaims and standard user properties, but no arbitrary provisioningRequestId property.

Therefore the current marker is an Orchestrator test-adapter convention, not a proven Firebase Auth persistence mechanism. A real Firebase Admin adapter cannot safely rely on the extra property being persisted or returned.

## 2. Official API facts reviewed

### CreateRequest

Firebase Admin Node.js CreateRequest documents the supported user-creation properties:
uid, email, emailVerified, phoneNumber, password, displayName, photoURL and disabled.

It supports a server-specified UID. The UID must be 1–128 characters. If no UID is supplied, Firebase Auth generates a random UID.

Official references:
- https://firebase.google.com/docs/reference/admin/node/firebase-admin.auth.createrequest
- https://firebase.google.com/docs/auth/admin/manage-users

### UserRecord

The documented UserRecord contains the Auth UID, email, disabled state, metadata and customClaims. It does not expose an arbitrary provisioningRequestId property.

Official reference:
- https://firebase.google.com/docs/reference/admin/node/firebase-admin.auth.userrecord

### Custom claims

Firebase Admin exposes setCustomUserClaims(uid, object), and UserRecord.customClaims can be read by a trusted server through getUser(). However Firebase explicitly states that custom claims are for access-control data only; other user attributes should be stored separately. The custom claims payload is limited to 1000 bytes and is propagated through ID tokens on sign-in or token refresh.

Official references:
- https://firebase.google.com/docs/auth/admin/custom-claims
- https://firebase.google.com/docs/reference/admin/node/firebase-admin.auth.baseauth

This makes a provisioning correlation marker in custom claims technically possible as a server-managed value, but semantically unsuitable as the preferred storage for operational workflow metadata. It would also place the marker in ID tokens.

## 3. Candidate designs

### Option A — Put provisioningRequestId in customClaims

Flow:
1. Create the Auth user disabled.
2. Read the UserRecord.
3. Merge a provisioningRequestId custom claim without deleting any other claims.
4. Read the UserRecord again and verify the exact value.
5. During retry, use getUser(uid) and verify customClaims.provisioningRequestId.

Advantages:
- Server can read the value from UserRecord.customClaims.
- Marker can be verified after a create response timeout.

Disadvantages:
- Custom claims are explicitly intended for access-control values, not general operational metadata.
- The marker is also propagated into ID tokens.
- setCustomUserClaims replaces the custom-claims object; existing claims must be preserved deliberately.
- Marker installation is a second external operation after createUser, leaving another ambiguous step.

00 assessment: **Not recommended as the primary design.** Do not implement without an explicit policy exception and review.

### Option B — Derive a stable Auth UID from the immutable Request ID

Candidate, subject to 00 approval:

    expectedAuthUid = "bma1_" + UUID_PART(requestId)

For example, a canonical Request ID of the form prv_<UUIDv4> produces a distinct, namespaced Auth UID bma1_<same UUIDv4>. It is not the same string as request_id and remains a separate identifier namespace.

Flow:
1. Validate requestId before any external operation.
2. Derive expectedAuthUid deterministically from the same immutable requestId.
3. Call Firebase Admin createUser({
     uid: expectedAuthUid,
     email: internalAlias,
     password: temporaryPassword,
     disabled: true
   }).
4. Always read back with getUser(expectedAuthUid) after create or ambiguous response.
5. Verify UserRecord.uid === expectedAuthUid, email === internalAlias and disabled === true before recording AUTH_CREATED.
6. If expectedAuthUid already exists, read it and verify the exact alias and safe lifecycle expectations. Do not create another user.
7. If the email alias exists under a different UID, fail closed; do not adopt or reassign it.
8. If readback is unavailable or contradictory, retain the same requestId, release only the current fenced nonterminal lease, and reconcile again later.

Advantages:
- Uses a documented CreateRequest.uid field.
- Repeated attempts for the same requestId target the same Firebase Auth principal.
- Ambiguous create can be reconciled by getUser(expectedAuthUid), without relying on an undocumented metadata property.
- No custom claims or additional Firestore field/collection is needed.
- The candidate UID is 41 characters, path-safe and within Firebase's documented 1–128-character UID limit.

Risks / decisions:
- This changes the Auth UID allocation policy from provider-generated UID to server-specified UID.
- The UUID-derived UID format must be explicitly versioned and approved.
- Existing Auth accounts with random provider-generated UIDs are not automatically compatible; this design is for new provisioning requests only unless a separate migration is approved.
- Auth UID and Request ID remain distinct namespaces, even though the Auth UID is deterministically derived from the Request ID.

00 assessment: **Preferred candidate for approval.** It directly uses a documented Firebase Admin field and provides stable retry identity without repurposing custom claims.

### Option C — Use internal_alias only, without a persisted marker

Flow:
- On retry, find the Auth user by the same internal alias and continue if the user exists.

Advantages:
- No extra custom metadata operation.
- The alias is already deterministic and reserved within the account flow.

Disadvantages:
- Alias match alone does not prove that the existing Auth user belongs to the same provisioning request.
- If an alias is pre-existing, externally created, or belongs to a conflicting account, the Orchestrator cannot prove request provenance from email alone.
- Safe adoption depends on an approved exclusive Alias Domain and a verified rule that only this provisioning boundary can create users in that namespace. That domain is currently unapproved.

00 assessment: **Insufficient evidence today.** Revisit only after the Alias Domain and exclusive ownership model are approved and tested.

### Option D — Put the marker in displayName or photoURL

00 assessment: **Reject.** These are user profile fields, not immutable workflow metadata. They may be edited or cleared and must not be used as the security/idempotency authority.

## 4. Recommended decision

00 recommends Option B: versioned deterministic Auth UID derived from requestId, using the documented Firebase Admin CreateRequest.uid field, then verifying the exact Auth UserRecord by UID and email before persisting AUTH_CREATED.

No implementation is made in this PR because Auth UID issuance policy is an important identity design choice and must be explicitly approved before changing the Orchestrator contract.

## 5. Required implementation tests after approval

All tests are to use Firebase Auth Emulator only, with synthetic IDs and no Production credentials.

1. Same Request ID always derives the same expected Auth UID.
2. Different Request IDs derive different candidate Auth UIDs.
3. Derived UID satisfies Firebase UID length and Firestore document ID constraints.
4. createUser receives the exact expected UID and disabled=true.
5. Successful create is read back by expected UID and exact email.
6. Timeout after user creation is reconciled by getUser(expectedAuthUid); no second UID is created.
7. UID-already-exists is accepted only when the existing record's email matches the immutable internal alias and lifecycle is compatible.
8. Email-already-exists under a different UID fails closed.
9. Existing expected UID with mismatched email fails closed.
10. Unknown readback leaves the same requestId recoverable and never marks FAILED.
11. Repository recordAuthCreated verifies that the UID matches the versioned derivation.
12. T2 Crosswalk and T3 completion still store the exact verified Firebase UID in all approved Sidecar locations.

## 6. Protected boundaries

- No new Entity, Collection, field, status, or physical path.
- BM-SDB Schema v1.1.0 and DB Design v2.4 unchanged.
- No custom-claims marker implemented.
- No HMAC secret or alias domain configured.
- No real Firebase Auth account created.
- No Production Firebase, Rules, Indexes, IAM, migration, merge or deployment.
- PR #45 / #46 / #48 remain Draft/Open/Unmerged.
