const ACTOR_TYPES = new Set(["person", "organization", "system"]);

function requiredText(value, code) {
  if (typeof value !== "string" || !value.trim() || value.trim() !== value) {
    throw new TypeError(code);
  }
  return value;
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
      typeof document?.name !== "string" || !document.name) {
    throw new Error("USER_ACCOUNT_ACTOR_MAPPER_INVALID");
  }
  return Object.freeze({
    ownerUserId: value.ownerUserId,
    actorId: value.actorId || null,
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

  return Object.freeze({
    async resolveByOwnerUserId({ ownerUserId } = {}) {
      requiredText(ownerUserId, "OWNER_USER_ID_REQUIRED");
      return transactionClient.runTransaction(async tx => {
        const account = await readAccount(tx, ownerUserId);
        if (!account.actorId) throw new Error("USER_ACCOUNT_ACTOR_BINDING_MISSING");
        const bindings = await readActorBindings(tx, account.actorId);
        if (bindings.length !== 1 || bindings[0].ownerUserId !== ownerUserId) {
          throw new Error("USER_ACCOUNT_ACTOR_BINDING_NOT_UNIQUE");
        }
        await readActor(tx, account.actorId);
        return Object.freeze({
          ownerUserId,
          actorId: account.actorId,
          accountDocumentName: account.documentName
        });
      });
    },

    async bindActorToUserAccount({ ownerUserId, actorId } = {}) {
      requiredText(ownerUserId, "OWNER_USER_ID_REQUIRED");
      requiredText(actorId, "LOCAL_ACTOR_ID_REQUIRED");
      if (writeMode !== "emulator-only") {
        throw new Error("USER_ACCOUNT_ACTOR_WRITE_DISABLED_PENDING_SCHEMA_APPROVAL");
      }
      const attested = await assertEmulatorTarget();
      if (attested !== true) throw new Error("NON_DEMO_EMULATOR_TARGET_REJECTED");

      return transactionClient.runTransaction(async tx => {
        const account = await readAccount(tx, ownerUserId);
        if (account.actorId && account.actorId !== actorId) {
          throw new Error("USER_ACCOUNT_ALREADY_BOUND_TO_DIFFERENT_ACTOR");
        }
        await readActor(tx, actorId);
        const bindings = await readActorBindings(tx, actorId);
        if (bindings.some(binding => binding.ownerUserId !== ownerUserId)) {
          throw new Error("ACTOR_ALREADY_BOUND_TO_DIFFERENT_USER_ACCOUNT");
        }
        if (account.actorId === actorId) {
          if (bindings.length !== 1) throw new Error("USER_ACCOUNT_ACTOR_BINDING_NOT_UNIQUE");
          return Object.freeze({ ownerUserId, actorId, replayed: true });
        }
        if (bindings.length !== 0) throw new Error("USER_ACCOUNT_ACTOR_BINDING_NOT_UNIQUE");

        const write = requireActorBindingWrite(
          mappers.mapActorBindingUpdate({ accountDocumentName: account.documentName, actorId }),
          account.documentName,
          actorId
        );
        tx.stageWrite(write);
        return Object.freeze({ ownerUserId, actorId, replayed: false });
      });
    }
  });
}
