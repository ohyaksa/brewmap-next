const ACTOR_TYPES = new Set(["person", "organization", "system"]);
const LOCAL_ACTOR_ID_PATTERN = /^local_[A-Za-z0-9_-]+$/;
const OWNER_USER_ID_PATTERN = /^usr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
const CANONICAL_USER_ID_PATTERN = /^[a-z0-9]{4,24}$/;
const REQUEST_ID_PATTERN = /^prv_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SAFE_ERROR_CODE_PATTERN = /^[A-Z0-9_]{1,64}$/;

function isWellFormedUtf16(value) {
  for (let index = 0; index < value.length; index += 1) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      index += 1;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      return false;
    }
  }
  return true;
}

function utf8ByteLength(value) {
  let bytes = 0;
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint <= 0x7f) bytes += 1;
    else if (codePoint <= 0x7ff) bytes += 2;
    else if (codePoint <= 0xffff) bytes += 3;
    else bytes += 4;
  }
  return bytes;
}

export function assertFirestoreDocumentIdSegment(value, code = "FIRESTORE_DOCUMENT_ID_SEGMENT_INVALID") {
  if (typeof value !== "string" || value.length === 0 || !isWellFormedUtf16(value)) {
    throw new TypeError(code);
  }
  const codePointCount = Array.from(value).length;
  const reserved = value.length >= 4 && value.startsWith("__") && value.endsWith("__");
  if (codePointCount > 1500 || utf8ByteLength(value) > 1500 ||
      value.includes("/") || value === "." || value === ".." || reserved) {
    throw new TypeError(code);
  }
  return value;
}

export function assertFirebaseAuthUidDocumentId(value, code = "AUTHENTICATED_UID_INVALID") {
  const uid = assertFirestoreDocumentIdSegment(value, code);
  if (Array.from(uid).length > 128) throw new TypeError(code);
  return uid;
}

export function assertCanonicalOwnerUserId(value, code = "OWNER_USER_ID_FORMAT_INVALID") {
  if (typeof value !== "string" || value.length !== 48 || !OWNER_USER_ID_PATTERN.test(value)) {
    throw new TypeError(code);
  }
  return value;
}

export function assertProvisioningRequestId(value, code = "PROVISIONING_REQUEST_ID_INVALID") {
  if (typeof value !== "string" || value.length !== 40 || !REQUEST_ID_PATTERN.test(value)) {
    throw new TypeError(code);
  }
  return value;
}

export function assertSafeErrorCode(value, code = "SAFE_ERROR_CODE_INVALID") {
  if (typeof value !== "string" || value.length < 1 || value.length > 64 ||
      !SAFE_ERROR_CODE_PATTERN.test(value)) {
    throw new TypeError(code);
  }
  return value;
}

export function assertProvisioningRequestIdentity({ requestId, ownerUserId, lastErrorCode = null } = {}) {
  const result = {
    requestId: assertProvisioningRequestId(requestId),
    ownerUserId: assertCanonicalOwnerUserId(ownerUserId)
  };
  if (lastErrorCode !== null) result.lastErrorCode = assertSafeErrorCode(lastErrorCode);
  return Object.freeze(result);
}

function requiredText(value, code) {
  if (typeof value !== "string" || !value.trim() || value.trim() !== value) {
    throw new TypeError(code);
  }
  return value;
}

function requiredDocumentId(value, code) {
  const id = requiredText(value, code);
  if (id === "." || id === ".." || id.includes("/")) throw new TypeError(code);
  return id;
}

function assertDocumentNameMatches(document, documentPath, code) {
  const suffix = "/documents/" + documentPath;
  if (!document || typeof document.name !== "string" || !document.name.endsWith(suffix)) {
    throw new Error(code);
  }
}

function requireIdentityCrosswalkDocument(document, expectedAuthUid) {
  const fields = document?.fields;
  const authUid = fields?.auth_uid?.stringValue;
  if (authUid !== expectedAuthUid) {
    throw new Error("IDENTITY_CROSSWALK_AUTH_UID_MISMATCH");
  }

  const ownerUserId = assertCanonicalOwnerUserId(
    fields?.owner_user_id?.stringValue,
    "IDENTITY_CROSSWALK_OWNER_USER_ID_FORMAT_INVALID"
  );
  assertProvisioningRequestId(
    fields?.provisioning_request_id?.stringValue,
    "IDENTITY_CROSSWALK_PROVISIONING_REQUEST_ID_INVALID"
  );

  // Firestore REST represents native Timestamp values with timestampValue.
  // A stringValue containing an ISO date is not an acceptable substitute.
  const createdAt = fields?.created_at?.timestampValue;
  if (typeof createdAt !== "string" || !createdAt.trim() ||
      !Number.isFinite(Date.parse(createdAt))) {
    throw new Error("IDENTITY_CROSSWALK_CREATED_AT_INVALID");
  }

  return Object.freeze({ authUid, ownerUserId, createdAt });
}

function requireQuerySpec(value, label) {
  if (!value || typeof value !== "object" ||
      (value.parentDocumentPath !== undefined && typeof value.parentDocumentPath !== "string") ||
      typeof value.collectionId !== "string" || !value.collectionId ||
      !value.structuredQuery || typeof value.structuredQuery !== "object") {
    throw new TypeError(label + "_LOCATOR_INVALID");
  }
  return value;
}

function requireMappedAccount(value, document) {
  if (!value || typeof value !== "object" ||
      typeof value.ownerUserId !== "string" || !value.ownerUserId ||
      (value.actorId !== null && value.actorId !== undefined &&
       (typeof value.actorId !== "string" || !value.actorId)) ||
      typeof value.lifecycleStatus !== "string" || !value.lifecycleStatus ||
      typeof document?.name !== "string" || !document.name) {
    throw new Error("USER_ACCOUNT_ACTOR_MAPPER_INVALID");
  }
  const ownerUserId = assertCanonicalOwnerUserId(
    value.ownerUserId,
    "USER_ACCOUNT_ACTOR_MAPPER_INVALID"
  );
  return Object.freeze({
    ownerUserId,
    actorId: value.actorId || null,
    lifecycleStatus: value.lifecycleStatus,
    documentName: document.name
  });
}

function requireMappedActor(value, actorId) {
  if (!value || value.actorId !== actorId ||
      !ACTOR_TYPES.has(value.actorType) ||
      typeof value.status !== "string" || !value.status) {
    throw new Error("ACTOR_MASTER_MAPPER_INVALID");
  }
  return value;
}

function requireActorBindingWrite(write, accountDocumentName, actorId) {
  if (!write || typeof write !== "object" || Array.isArray(write) ||
      write.update?.name !== accountDocumentName ||
      !Array.isArray(write.updateMask?.fieldPaths) ||
      write.updateMask.fieldPaths.length !== 1 ||
      write.updateMask.fieldPaths[0] !== "actor_id" ||
      write.update?.fields?.actor_id?.stringValue !== actorId ||
      Object.keys(write).some(key => !["update", "updateMask"].includes(key))) {
    throw new Error("USER_ACCOUNT_ACTOR_WRITE_MAPPER_INVALID");
  }
  return write;
}

/**
 * Candidate A mapping adapter.
 *
 * Logical proposal: USER_ACCOUNT.actor_id -> Actor.actor_id.
 * The official BM-SDB Schema v1.1.0 does not currently approve this field.
 * Consequently writes are disabled by default and can only be enabled for an
 * explicitly attested demo Firestore Emulator. No physical path is guessed:
 * every locator and mapper is injected by the physical-schema owner.
 *
 * Local Actor ID continuity follows DEC-D: the actorId passed here must be the
 * exact pre-existing Local Actor ID obtained by the trusted account-link flow.
 * It is only an identity handle, never proof of owner scope. Do not mint a
 * replacement Cloud Actor ID; ownerUserId must come from trusted UID mapping.
 */
export function createUserAccountActorBindingAdapter({
  transactionClient,
  locators,
  mappers,
  verifyActorStatus,
  assertEmulatorTarget,
  getAuthenticatedUid,
  getInitialActorStatus,
  now = () => new Date(),
  writeMode = "disabled"
} = {}) {
  if (typeof transactionClient?.runTransaction !== "function") {
    throw new TypeError("FIRESTORE_TRANSACTION_CLIENT_REQUIRED");
  }
  for (const name of [
    "userAccountsByOwnerUserIdQuery",
    "userAccountsByActorIdQuery",
    "actorMasterDocument"
  ]) {
    if (typeof locators?.[name] !== "function") {
      throw new TypeError("USER_ACCOUNT_ACTOR_LOCATOR_REQUIRED:" + name);
    }
  }
  for (const name of [
    "userAccountFromDocument",
    "actorMasterFromDocument",
    "mapActorBindingUpdate"
  ]) {
    if (typeof mappers?.[name] !== "function") {
      throw new TypeError("USER_ACCOUNT_ACTOR_MAPPER_REQUIRED:" + name);
    }
  }
  if (typeof verifyActorStatus !== "function") {
    throw new TypeError("APPROVED_ACTOR_STATUS_VERIFIER_REQUIRED");
  }
  if (!["disabled", "emulator-only"].includes(writeMode)) {
    throw new TypeError("USER_ACCOUNT_ACTOR_WRITE_MODE_INVALID");
  }
  if (writeMode === "emulator-only" && typeof assertEmulatorTarget !== "function") {
    throw new TypeError("EMULATOR_TARGET_ATTESTATION_REQUIRED");
  }

  async function readAccount(tx, ownerUserId) {
    assertCanonicalOwnerUserId(ownerUserId);
    const spec = requireQuerySpec(
      locators.userAccountsByOwnerUserIdQuery({ ownerUserId }),
      "USER_ACCOUNT_OWNER"
    );
    const docs = await tx.runQuery(spec);
    if (!Array.isArray(docs) || docs.length !== 1) {
      throw new Error("USER_ACCOUNT_OWNER_NOT_UNIQUE");
    }
    const account = requireMappedAccount(mappers.userAccountFromDocument(docs[0]), docs[0]);
    if (account.ownerUserId !== ownerUserId) {
      throw new Error("USER_ACCOUNT_OWNER_MISMATCH");
    }
    return account;
  }

  async function readActor(tx, actorId) {
    const documentPath = locators.actorMasterDocument({ actorId });
    requiredText(documentPath, "ACTOR_MASTER_DOCUMENT_PATH_REQUIRED");
    const document = await tx.getDocument({ documentPath });
    if (!document) throw new Error("ACTOR_MASTER_NOT_FOUND");
    const actor = requireMappedActor(mappers.actorMasterFromDocument(document), actorId);
    let approved = false;
    try {
      approved = (await verifyActorStatus({ actorId, status: actor.status })) === true;
    } catch {
      approved = false;
    }
    if (!approved) throw new Error("ACTOR_STATUS_UNVERIFIED");
    return actor;
  }

  async function readActorBindings(tx, actorId) {
    const spec = requireQuerySpec(
      locators.userAccountsByActorIdQuery({ actorId }),
      "USER_ACCOUNT_ACTOR"
    );
    const docs = await tx.runQuery(spec);
    if (!Array.isArray(docs)) throw new Error("USER_ACCOUNT_ACTOR_QUERY_INVALID");
    return docs.map(document => {
      const account = requireMappedAccount(mappers.userAccountFromDocument(document), document);
      if (account.actorId !== actorId) throw new Error("USER_ACCOUNT_ACTOR_QUERY_MISMATCH");
      return account;
    });
  }

  async function ensureAndBindLocalActor({ localActorId, displayName } = {}) {
    requiredText(localActorId, "LOCAL_ACTOR_ID_REQUIRED");
    if (!LOCAL_ACTOR_ID_PATTERN.test(localActorId)) {
      throw new Error("LOCAL_ACTOR_ID_FORMAT_INVALID");
    }
    requiredText(displayName, "LOCAL_ACTOR_DISPLAY_NAME_REQUIRED");
    if (typeof getAuthenticatedUid !== "function") {
      throw new TypeError("VERIFIED_AUTHENTICATED_UID_PROVIDER_REQUIRED");
    }
    if (typeof locators?.identityCrosswalkByAuthUidQuery !== "function" ||
        typeof locators?.identityCrosswalkByOwnerUserIdQuery !== "function" ||
        typeof mappers?.identityCrosswalkFromDocument !== "function") {
      throw new TypeError("IDENTITY_CROSSWALK_PHYSICAL_ADAPTER_REQUIRED");
    }
    if (typeof getInitialActorStatus !== "function") {
      throw new TypeError("APPROVED_ACTOR_STATUS_PROVIDER_REQUIRED");
    }
    if (typeof now !== "function") throw new TypeError("SERVER_CLOCK_REQUIRED");
    if (typeof locators.actorMasterDocumentName !== "function") {
      throw new TypeError("ACTOR_MASTER_DOCUMENT_NAME_LOCATOR_REQUIRED");
    }
    if (writeMode !== "emulator-only") {
      throw new Error("LOCAL_ACTOR_CLOUD_CREATE_DISABLED_PENDING_PHYSICAL_AND_STATUS_APPROVAL");
    }
    const attested = await assertEmulatorTarget();
    if (attested !== true) throw new Error("NON_DEMO_EMULATOR_TARGET_REJECTED");

    // Acquire and validate the verified UID once, before a retryable callback
    // can run. Transaction retries reuse this immutable exact value.
    const authUid = assertFirebaseAuthUidDocumentId(await getAuthenticatedUid());
    return transactionClient.runTransaction(async tx => {
      const ownerUserId = await resolveTrustedOwnerFromCrosswalk(tx, authUid);
      const account = await readAccount(tx, ownerUserId);
      if (account.lifecycleStatus !== "ACTIVE") {
        throw new Error("USER_ACCOUNT_NOT_ACTIVE");
      }
      if (account.actorId && account.actorId !== localActorId) {
        throw new Error("USER_ACCOUNT_ALREADY_BOUND_TO_DIFFERENT_ACTOR");
      }

      const bindings = await readActorBindings(tx, localActorId);
      const actorDocumentPath = requiredText(
        locators.actorMasterDocument({ actorId: localActorId }),
        "ACTOR_MASTER_DOCUMENT_PATH_REQUIRED"
      );
      const actorDocument = await tx.getDocument({ documentPath: actorDocumentPath });

      if (actorDocument) {
        const actor = requireMappedActor(
          mappers.actorMasterFromDocument(actorDocument),
          localActorId
        );
        if (actor.actorType !== "person") {
          throw new Error("LOCAL_ACTOR_REMOTE_TYPE_CONFLICT");
        }
        let approved = false;
        try {
          approved = (await verifyActorStatus({
            actorId: localActorId,
            status: actor.status
          })) === true;
        } catch {
          approved = false;
        }
        if (!approved) throw new Error("ACTOR_STATUS_UNVERIFIED");

        if (account.actorId === localActorId &&
            bindings.length === 1 &&
            bindings[0].ownerUserId === ownerUserId) {
          return Object.freeze({
            authUid, ownerUserId, actorId: localActorId,
            actorCreated: false, bindingCreated: false, replayed: true
          });
        }
        // An Actor already exists but is not verifiably bound to this exact
        // account. Never adopt, merge, or reassign an orphan/conflicting ID.
        throw new Error("LOCAL_ACTOR_REMOTE_EXISTS_WITHOUT_MATCHING_BINDING");
      }

      if (account.actorId || bindings.length !== 0) {
        throw new Error("LOCAL_ACTOR_BINDING_EXISTS_WITHOUT_ACTOR_MASTER");
      }

      const status = requiredText(
        await getInitialActorStatus({ authUid, ownerUserId, actorId: localActorId }),
        "ACTOR_INITIAL_STATUS_UNVERIFIED"
      );
      let statusApproved = false;
      try {
        statusApproved = (await verifyActorStatus({
          actorId: localActorId,
          status,
          creating: true
        })) === true;
      } catch {
        statusApproved = false;
      }
      if (!statusApproved) throw new Error("ACTOR_STATUS_UNVERIFIED");

      let createdAt;
      try {
        createdAt = new Date(now()).toISOString();
      } catch {
        throw new Error("ACTOR_CREATED_AT_INVALID");
      }

      const actorDocumentName = requiredText(
        locators.actorMasterDocumentName({ actorId: localActorId }),
        "ACTOR_MASTER_DOCUMENT_NAME_REQUIRED"
      );
      if (!actorDocumentName.endsWith("/documents/" + actorDocumentPath)) {
        throw new Error("ACTOR_MASTER_DOCUMENT_LOCATOR_MISMATCH");
      }

      const actorCreateWrite = {
        update: {
          name: actorDocumentName,
          fields: {
            actor_id: { stringValue: localActorId },
            actor_type: { stringValue: "person" },
            display_name: { stringValue: displayName },
            status: { stringValue: status },
            created_at: { timestampValue: createdAt }
          }
        },
        updateMask: {
          fieldPaths: ["actor_id", "actor_type", "display_name", "status", "created_at"]
        },
        currentDocument: { exists: false }
      };
      const accountWrite = requireActorBindingWrite(
        mappers.mapActorBindingUpdate({
          accountDocumentName: account.documentName,
          actorId: localActorId
        }),
        account.documentName,
        localActorId
      );

      // Both writes are committed atomically; a failed create cannot leave
      // USER_ACCOUNT bound without its Actor Master or vice versa.
      tx.stageWrite(actorCreateWrite);
      tx.stageWrite(accountWrite);
      return Object.freeze({
        authUid, ownerUserId, actorId: localActorId,
        actorCreated: true, bindingCreated: true, replayed: false
      });
    });
  }

  async function resolveTrustedOwnerFromCrosswalk(tx, authUid) {
    const verifiedUid = assertFirebaseAuthUidDocumentId(authUid);
    for (const name of [
      "identityCrosswalkByAuthUidQuery",
      "identityCrosswalkByOwnerUserIdQuery"
    ]) {
      if (typeof locators?.[name] !== "function") {
        throw new TypeError("IDENTITY_CROSSWALK_LOCATOR_REQUIRED:" + name);
      }
    }
    if (typeof mappers?.identityCrosswalkFromDocument !== "function") {
      throw new TypeError("IDENTITY_CROSSWALK_MAPPER_REQUIRED");
    }

    const forwardSpec = requireQuerySpec(
      locators.identityCrosswalkByAuthUidQuery({ authUid: verifiedUid }),
      "IDENTITY_CROSSWALK_AUTH_UID"
    );
    const forwardDocs = await tx.runQuery(forwardSpec);
    if (!Array.isArray(forwardDocs) || forwardDocs.length !== 1) {
      throw new Error("IDENTITY_CROSSWALK_AUTH_UID_NOT_UNIQUE");
    }
    const forward = mappers.identityCrosswalkFromDocument(forwardDocs[0]);
    if (!forward || forward.authUid !== verifiedUid) {
      throw new Error("IDENTITY_CROSSWALK_AUTH_UID_MISMATCH");
    }
    const ownerUserId = assertCanonicalOwnerUserId(
      forward.ownerUserId,
      "IDENTITY_CROSSWALK_OWNER_USER_ID_FORMAT_INVALID"
    );

    const reverseSpec = requireQuerySpec(
      locators.identityCrosswalkByOwnerUserIdQuery({ ownerUserId }),
      "IDENTITY_CROSSWALK_OWNER_USER_ID"
    );
    const reverseDocs = await tx.runQuery(reverseSpec);
    if (!Array.isArray(reverseDocs) || reverseDocs.length !== 1) {
      throw new Error("IDENTITY_CROSSWALK_OWNER_USER_ID_NOT_UNIQUE");
    }
    const reverse = mappers.identityCrosswalkFromDocument(reverseDocs[0]);
    if (!reverse || reverse.ownerUserId !== ownerUserId || reverse.authUid !== verifiedUid) {
      throw new Error("IDENTITY_CROSSWALK_REVERSE_MISMATCH");
    }
    return ownerUserId;
  }

  async function resolveIdentityMappingInTransaction({ tx, authUid } = {}) {
    if (typeof tx?.getDocument !== "function") {
      throw new TypeError("CALLER_OWNED_FIRESTORE_TRANSACTION_REQUIRED");
    }
    const verifiedUid = assertFirebaseAuthUidDocumentId(authUid);

    // The approved Crosswalk document ID is the exact verified Auth UID.
    // Do not query by field or perform a reverse Crosswalk query: the
    // USER_ACCOUNT.auth_uid back-pointer is the owner -> UID proof.
    const crosswalkPath = "identity_crosswalks/" + verifiedUid;
    const crosswalkDocument = await tx.getDocument({ documentPath: crosswalkPath });
    if (!crosswalkDocument) throw new Error("IDENTITY_CROSSWALK_NOT_FOUND");
    assertDocumentNameMatches(
      crosswalkDocument,
      crosswalkPath,
      "IDENTITY_CROSSWALK_DOCUMENT_ID_MISMATCH"
    );

    const crosswalk = requireIdentityCrosswalkDocument(crosswalkDocument, verifiedUid);
    const ownerUserId = crosswalk.ownerUserId;

    // Read USER_ACCOUNT by its approved owner_user_id document ID in the
    // same caller-owned transaction, then verify the reverse auth_uid pointer.
    const accountPath = "user_accounts/" + ownerUserId;
    const accountDocument = await tx.getDocument({ documentPath: accountPath });
    if (!accountDocument) throw new Error("USER_ACCOUNT_NOT_FOUND");
    assertDocumentNameMatches(
      accountDocument,
      accountPath,
      "USER_ACCOUNT_DOCUMENT_ID_MISMATCH"
    );

    const accountDto = mappers.userAccountFromDocument(accountDocument);
    const account = requireMappedAccount(accountDto, accountDocument);
    if (account.ownerUserId !== ownerUserId) {
      throw new Error("USER_ACCOUNT_OWNER_MISMATCH");
    }
    if (accountDto.authUid !== verifiedUid) {
      throw new Error("USER_ACCOUNT_AUTH_UID_MISMATCH");
    }
    if (typeof accountDto.canonicalUserId !== "string" ||
        !CANONICAL_USER_ID_PATTERN.test(accountDto.canonicalUserId)) {
      throw new Error("USER_ACCOUNT_CANONICAL_USER_ID_INVALID");
    }

    return Object.freeze({
      authUid: verifiedUid,
      ownerUserId,
      canonicalUserId: accountDto.canonicalUserId,
      accountLifecycleStatus: account.lifecycleStatus,
      actorIdCandidate: account.actorId,
      accountDocumentName: account.documentName,
      identityMappingVerified: true
    });
  }

  async function resolveOwnerActorInTransaction({ tx, authUid } = {}) {
    assertFirebaseAuthUidDocumentId(authUid);
    if (typeof tx?.runQuery !== "function" || typeof tx?.getDocument !== "function") {
      throw new TypeError("CALLER_OWNED_FIRESTORE_TRANSACTION_REQUIRED");
    }

    // Identity mapping and Actor ownership are separate proofs. This method
    // returns the composite HostSession DTO only after both have passed.
    const identity = await resolveIdentityMappingInTransaction({ tx, authUid });
    if (identity.accountLifecycleStatus !== "ACTIVE") {
      throw new Error("USER_ACCOUNT_NOT_ACTIVE");
    }
    if (!identity.actorIdCandidate) throw new Error("USER_ACCOUNT_ACTOR_BINDING_MISSING");

    const bindings = await readActorBindings(tx, identity.actorIdCandidate);
    if (bindings.length !== 1 || bindings[0].ownerUserId !== identity.ownerUserId) {
      throw new Error("USER_ACCOUNT_ACTOR_BINDING_NOT_UNIQUE");
    }
    await readActor(tx, identity.actorIdCandidate);

    return Object.freeze({
      authUid: identity.authUid,
      ownerUserId: identity.ownerUserId,
      ownerActorId: identity.actorIdCandidate,
      lifecycleStatus: "ACTIVE",
      identityMappingVerified: true,
      actorOwnershipVerified: true,
      // Existing HostSessionAuthority proof flag is only produced by this
      // composite verifier, never by Sidecar mapping alone.
      oneToOneVerified: true
    });
  }

  return Object.freeze({
    ensureAndBindLocalActor,
    resolveIdentityMappingInTransaction,
    resolveOwnerActorInTransaction,
    async resolveByAuthenticatedUid({ authUid } = {}) {
      // Complete synchronous validation before runTransaction() and before
      // the Firestore REST client can issue :beginTransaction.
      const verifiedUid = assertFirebaseAuthUidDocumentId(authUid);
      return transactionClient.runTransaction(tx =>
        resolveOwnerActorInTransaction({ tx, authUid: verifiedUid })
      );
    },
    async resolveByOwnerUserId({ ownerUserId } = {}) {
      const verifiedOwnerUserId = assertCanonicalOwnerUserId(ownerUserId);
      return transactionClient.runTransaction(async tx => {
        const account = await readAccount(tx, verifiedOwnerUserId);
        if (account.lifecycleStatus !== "ACTIVE") throw new Error("USER_ACCOUNT_NOT_ACTIVE");
        if (!account.actorId) throw new Error("USER_ACCOUNT_ACTOR_BINDING_MISSING");
        const bindings = await readActorBindings(tx, account.actorId);
        if (bindings.length !== 1 || bindings[0].ownerUserId !== verifiedOwnerUserId) {
          throw new Error("USER_ACCOUNT_ACTOR_BINDING_NOT_UNIQUE");
        }
        await readActor(tx, account.actorId);
        return Object.freeze({
          ownerUserId: verifiedOwnerUserId,
          actorId: account.actorId,
          accountDocumentName: account.documentName
        });
      });
    },

    async bindActorToUserAccount({ ownerUserId, actorId } = {}) {
      const verifiedOwnerUserId = assertCanonicalOwnerUserId(ownerUserId);
      requiredText(actorId, "LOCAL_ACTOR_ID_REQUIRED");
      if (writeMode !== "emulator-only") {
        throw new Error("USER_ACCOUNT_ACTOR_WRITE_DISABLED_PENDING_SCHEMA_APPROVAL");
      }
      const attested = await assertEmulatorTarget();
      if (attested !== true) throw new Error("NON_DEMO_EMULATOR_TARGET_REJECTED");

      return transactionClient.runTransaction(async tx => {
        const account = await readAccount(tx, verifiedOwnerUserId);
        if (account.actorId && account.actorId !== actorId) {
          throw new Error("USER_ACCOUNT_ALREADY_BOUND_TO_DIFFERENT_ACTOR");
        }
        await readActor(tx, actorId);
        const bindings = await readActorBindings(tx, actorId);
        if (bindings.some(binding => binding.ownerUserId !== verifiedOwnerUserId)) {
          throw new Error("ACTOR_ALREADY_BOUND_TO_DIFFERENT_USER_ACCOUNT");
        }
        if (account.actorId === actorId) {
          if (bindings.length !== 1) throw new Error("USER_ACCOUNT_ACTOR_BINDING_NOT_UNIQUE");
          return Object.freeze({ ownerUserId: verifiedOwnerUserId, actorId, replayed: true });
        }
        if (bindings.length !== 0) throw new Error("USER_ACCOUNT_ACTOR_BINDING_NOT_UNIQUE");

        const write = requireActorBindingWrite(
          mappers.mapActorBindingUpdate({ accountDocumentName: account.documentName, actorId }),
          account.documentName,
          actorId
        );
        tx.stageWrite(write);
        return Object.freeze({ ownerUserId: verifiedOwnerUserId, actorId, replayed: false });
      });
    }
  });
}
