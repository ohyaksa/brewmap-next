import { normalizeUserId, createVirtualEmailAlias, createProvisioningRequestId } from "./identity.js";
import { ProvisioningStatus } from "./provisioning-state.js";

const TEMP_PASSWORD_LENGTH = 6;
const LEASE_MS = 60_000;
const SAFE_REASON = /^[A-Z0-9_]{1,64}$/;
const REQUEST_ID_PATTERN = /^prv_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function safeAuditRecord({
  requestId, event, actorId, uid = null, ownerUserId = null,
  processingStatus, lifecycleStatus = null, reasonCode = null,
  occurredAt = new Date().toISOString()
}) {
  if (!requestId || !event || !actorId || !processingStatus) {
    throw new Error("AUDIT_REQUIRED_FIELD_MISSING");
  }
  if (reasonCode !== null && !SAFE_REASON.test(reasonCode)) {
    reasonCode = "UNCLASSIFIED_FAILURE";
  }
  return Object.freeze({
    requestId, event, actorId, uid, ownerUserId,
    processingStatus, lifecycleStatus, reasonCode, occurredAt
  });
}

function requireAdapters(adapters) {
  const repositoryMethods = [
    "createOrReadRequest",
    "claim",
    "recordAuthCreated",
    "persistAuthUidAndCrosswalk",
    "recordRecoverableFailure",
    "transitionLifecycle",
    "release",
    "markFailed"
  ];
  for (const method of repositoryMethods) {
    if (typeof adapters?.repository?.[method] !== "function") {
      throw new Error("TRUSTED_ADAPTER_REQUIRED:repository." + method);
    }
  }
  for (const method of ["findByEmail", "createUser", "setDisabled"]) {
    if (typeof adapters?.auth?.[method] !== "function") {
      throw new Error("TRUSTED_ADAPTER_REQUIRED:auth." + method);
    }
  }
  for (const group of ["adminAuth", "audit"]) {
    const method = group === "adminAuth" ? "assertMasterMfa" : "append";
    if (typeof adapters?.[group]?.[method] !== "function") {
      throw new Error("TRUSTED_ADAPTER_REQUIRED:" + group + "." + method);
    }
  }
  if (typeof adapters?.config?.aliasDomain !== "string" ||
      !adapters.config.aliasDomain.trim()) {
    throw new Error("TRUSTED_ALIAS_DOMAIN_CONFIGURATION_REQUIRED");
  }
}

function safeErrorCode(error) {
  return typeof error?.code === "string" && SAFE_REASON.test(error.code)
    ? error.code
    : "PROVISIONING_STEP_FAILED";
}

function makeCodedError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function isUnknownExternalOutcome(error) {
  return error?.code === "AUTH_CREATE_RESPONSE_UNKNOWN" ||
    error?.code === "AUTH_ENABLE_RESPONSE_UNKNOWN" ||
    error?.code === "AUTH_PROVIDER_RESULT_UNKNOWN";
}

function toProvisioningResult({ requestId, canonicalUserId, ownerUserId, authUid, auditPending = false }) {
  return Object.freeze({
    requestId,
    canonicalUserId,
    ownerUserId,
    authUid,
    status: ProvisioningStatus.COMPLETED,
    lifecycleStatus: "ACTIVE",
    auditPending
  });
}

export async function provisionUser(input, adapters) {
  const canonicalUserId = normalizeUserId(input?.userId);
  requireAdapters(adapters);
  // Alias Domain is trusted server configuration, never a caller-supplied field.
  const internalAlias = createVirtualEmailAlias(
    canonicalUserId,
    adapters.config.aliasDomain
  );
  if (typeof input?.actorId !== "string" || !input.actorId.trim()) {
    throw new Error("ACTOR_ID_REQUIRED");
  }
  if (typeof input?.temporaryPassword !== "string" ||
      input.temporaryPassword.length !== TEMP_PASSWORD_LENGTH) {
    throw new Error("TEMPORARY_PASSWORD_EXACTLY_6_REQUIRED");
  }
  // Master authority is verified once before any repository transaction.
  await adapters.adminAuth.assertMasterMfa({
    actorId: input.actorId,
    proof: input.mfaProof
  });

  const requestId = input.requestId || createProvisioningRequestId();
  if (typeof requestId !== "string" || !REQUEST_ID_PATTERN.test(requestId)) {
    throw new Error("PROVISIONING_REQUEST_ID_INVALID");
  }
  // Lease owner is generated inside the trusted server boundary, never accepted
  // from the caller.
  const leaseOwnerId = createProvisioningRequestId();
  if (typeof leaseOwnerId !== "string" || !leaseOwnerId.trim() ||
      leaseOwnerId.trim() !== leaseOwnerId) {
    throw new Error("LEASE_OWNER_REQUIRED");
  }

  const repository = adapters.repository;

  // T0: create/read the Parent and Request together before taking a lease.
  const initial = await repository.createOrReadRequest({
    canonicalUserId,
    internalAlias,
    requestId
  });
  let request = initial.request;
  let account = initial.account;
  const ownerUserId = initial.ownerUserId;

  if (!request || request.ownerUserId !== ownerUserId ||
      request.canonicalUserId !== canonicalUserId ||
      request.requestId !== requestId) {
    throw new Error("PROVISIONING_REQUEST_IDENTITY_MISMATCH");
  }
  if (request.status === ProvisioningStatus.COMPLETED) {
    return toProvisioningResult({
      requestId, canonicalUserId, ownerUserId, authUid: request.authUid
    });
  }
  if (request.status === ProvisioningStatus.FAILED) {
    throw new Error("PROVISIONING_REQUEST_TERMINAL_FAILED");
  }

  // T1: claim returns the generation that fences all following writes.
  const claim = await repository.claim({
    ownerUserId,
    requestId,
    leaseOwnerId,
    leaseMs: LEASE_MS
  });
  if (!claim?.acquired || !Number.isSafeInteger(claim.generation)) {
    throw new Error(claim?.reasonCode || "PROVISIONING_REQUEST_ALREADY_CLAIMED");
  }
  const claimGeneration = claim.generation;

  let authUid = request.authUid || null;
  let authUser = null;
  let externalAuthOutcomeUnknown = false;
  let terminal = false;
  let completed = false;

  try {
    await adapters.audit.append(safeAuditRecord({
      requestId,
      event: "PROVISIONING_CLAIMED",
      actorId: input.actorId,
      uid: authUid,
      ownerUserId,
      processingStatus: request.status,
      lifecycleStatus: account?.accountLifecycleStatus || null
    }));

    // Auth provider calls are intentionally outside all Firestore callbacks.
    authUser = await adapters.auth.findByEmail(internalAlias);
    if (authUid) {
      if (!authUser || authUser.uid !== authUid ||
          authUser.provisioningRequestId !== requestId) {
        throw makeCodedError("AUTH_UID_RECONCILIATION_MISMATCH");
      }
    } else if (authUser) {
      if (authUser.provisioningRequestId !== requestId || !authUser.uid) {
        throw makeCodedError("AUTH_ALIAS_OWNED_BY_DIFFERENT_REQUEST");
      }
      authUid = authUser.uid;
    } else {
      try {
        const created = await adapters.auth.createUser({
          email: internalAlias,
          password: input.temporaryPassword,
          disabled: true,
          provisioningRequestId: requestId
        });
        authUid = created?.uid;
        if (!authUid) throw makeCodedError("AUTH_CREATE_RESPONSE_UNKNOWN");
        authUser = {
          uid: authUid,
          provisioningRequestId: requestId,
          disabled: created.disabled
        };
      } catch (createError) {
        externalAuthOutcomeUnknown = true;
        // A timeout may still have created the Auth principal. Reconcile only
        // through the immutable request marker; never create a second user.
        authUser = await adapters.auth.findByEmail(internalAlias);
        if (!authUser || authUser.provisioningRequestId !== requestId || !authUser.uid) {
          throw makeCodedError("AUTH_CREATE_RESPONSE_UNKNOWN");
        }
        authUid = authUser.uid;
        externalAuthOutcomeUnknown = false;
      }
    }

    // If Parent.auth_uid is already set to this exact UID, a prior T2 may
    // have committed before a later error. Do not re-run the A1 "unbound"
    // persistence path; ask T2 to verify/replay the immutable Crosswalk.
    if (account.authUid && account.authUid !== authUid) {
      throw makeCodedError("ACCOUNT_AUTH_UID_IMMUTABLE_CONFLICT");
    }
    if (request.status === ProvisioningStatus.CROSSWALK_CREATED &&
        account.authUid !== authUid) {
      throw makeCodedError("CROSSWALK_ACCOUNT_POINTER_MISMATCH");
    }
    const crosswalkAlreadyBound = account.authUid === authUid;
    
    // A1: persist AUTH_CREATED + UID only while the Parent is not yet bound.
    if (!crosswalkAlreadyBound &&
        request.status !== ProvisioningStatus.CROSSWALK_CREATED) {
      request = await repository.recordAuthCreated({
        ownerUserId, requestId, leaseOwnerId, claimGeneration, authUid
      });
    }

    // T2: one atomic transaction creates or verifies the immutable Crosswalk
    // and sets the USER_ACCOUNT back-pointer plus Request CROSSWALK_CREATED.
    if (request.status !== ProvisioningStatus.CROSSWALK_CREATED || crosswalkAlreadyBound) {
      request = await repository.persistAuthUidAndCrosswalk({
        ownerUserId, requestId, leaseOwnerId, claimGeneration, authUid
      });
    }

    // T3a: account Lifecycle is separate from Request processing status.
    if (account.accountLifecycleStatus === "PENDING_ACTIVATION") {
      const transition = await repository.transitionLifecycle({
        ownerUserId, requestId, leaseOwnerId, claimGeneration,
        expectedStatus: "PENDING_ACTIVATION",
        nextStatus: "ACTIVATING"
      });
      account = { ...account, accountLifecycleStatus: transition.accountLifecycleStatus };
    } else if (account.accountLifecycleStatus !== "ACTIVATING") {
      throw makeCodedError("ACCOUNT_LIFECYCLE_NOT_ACTIVATABLE");
    }

    // Re-read before enabling so a stale or mismatched Auth principal is never
    // enabled on the strength of a locally cached UID alone.
    authUser = await adapters.auth.findByEmail(internalAlias);
    if (!authUser || authUser.uid !== authUid ||
        authUser.provisioningRequestId !== requestId) {
      throw makeCodedError("AUTH_UID_RECONCILIATION_MISMATCH");
    }
    if (authUser.disabled !== false) {
      try {
        await adapters.auth.setDisabled({ uid: authUid, disabled: false });
      } catch {
        externalAuthOutcomeUnknown = true;
        throw makeCodedError("AUTH_ENABLE_RESPONSE_UNKNOWN");
      }
    }

    // T3b: this one transaction marks ACTIVE + COMPLETED and releases the
    // Parent request lock and lease together.
    await repository.transitionLifecycle({
      ownerUserId, requestId, leaseOwnerId, claimGeneration,
      expectedStatus: "ACTIVATING",
      nextStatus: "ACTIVE"
    });
    completed = true;
    terminal = true;
  } catch (error) {
    if (!completed) {
      const code = safeErrorCode(error);
      try {
        // Re-read the persisted state through the same idempotent T0 operation.
        const latest = await repository.createOrReadRequest({
          canonicalUserId,
          internalAlias,
          requestId
        });
        request = latest.request;
        account = latest.account;

        // The final T3 transaction may have committed even if its response
        // was lost. Reconcile the committed terminal state instead of running
        // release() against an already-cleared lease or redoing Auth.
        if (request.status === ProvisioningStatus.COMPLETED &&
            account.accountLifecycleStatus === "ACTIVE" &&
            account.activeProvisioningRequestId === null) {
          completed = true;
          terminal = true;
        }

        // If Auth was confirmed but the A1 persistence response was ambiguous,
        // replay the fenced write before choosing a recoverable state.
        if (!completed && request.status === ProvisioningStatus.REQUESTED && authUid && !request.authUid) {
          try {
            request = await repository.recordAuthCreated({
              ownerUserId, requestId, leaseOwnerId, claimGeneration, authUid
            });
          } catch {
            externalAuthOutcomeUnknown = true;
          }
        }

        if (!completed &&
            request.status !== ProvisioningStatus.COMPLETED &&
            request.status !== ProvisioningStatus.FAILED) {
          // A definitive failure can become FAILED only when trusted server-side
          // reconciliation proves that no Auth/Crosswalk side effect remains.
          if (!externalAuthOutcomeUnknown && !authUid &&
              request.status === ProvisioningStatus.REQUESTED) {
            try {
              await repository.markFailed({
                ownerUserId, requestId, leaseOwnerId,
                expectedGeneration: claimGeneration,
                safeErrorCode: code
              });
              terminal = true;
            } catch {
              // No trusted proof: retain a recoverable Request state instead.
            }
          }

          if (!terminal) {
            const nextStatus = externalAuthOutcomeUnknown
              ? ProvisioningStatus.RESPONSE_UNKNOWN
              : (authUid || request.authUid ||
                 request.status === ProvisioningStatus.AUTH_CREATED ||
                 request.status === ProvisioningStatus.CROSSWALK_CREATED)
                ? ProvisioningStatus.PARTIAL
                : ProvisioningStatus.RESPONSE_UNKNOWN;

            const allowedNext =
              (request.status === ProvisioningStatus.REQUESTED &&
                nextStatus === ProvisioningStatus.RESPONSE_UNKNOWN) ||
              (request.status === ProvisioningStatus.AUTH_CREATED &&
                (nextStatus === ProvisioningStatus.PARTIAL ||
                 nextStatus === ProvisioningStatus.RESPONSE_UNKNOWN)) ||
              (request.status === ProvisioningStatus.CROSSWALK_CREATED &&
                (nextStatus === ProvisioningStatus.PARTIAL ||
                 nextStatus === ProvisioningStatus.RESPONSE_UNKNOWN)) ||
              (request.status === ProvisioningStatus.PARTIAL &&
                nextStatus === ProvisioningStatus.RESPONSE_UNKNOWN) ||
              (request.status === ProvisioningStatus.RESPONSE_UNKNOWN &&
                nextStatus === ProvisioningStatus.PARTIAL);

            if (allowedNext) {
              await repository.recordRecoverableFailure({
                ownerUserId, requestId, leaseOwnerId, claimGeneration,
                expectedStatus: request.status,
                nextStatus,
                safeErrorCode: code
              });
            }
          }
        }
      } finally {
        if (!terminal) {
          await repository.release({
            ownerUserId, requestId, leaseOwnerId, claimGeneration
          });
        }
      }
    }
    if (!completed) throw error;
  }

  const result = toProvisioningResult({
    requestId, canonicalUserId, ownerUserId, authUid
  });
  try {
    await adapters.audit.append(safeAuditRecord({
      requestId,
      event: "PROVISIONING_COMPLETED",
      actorId: input.actorId,
      uid: authUid,
      ownerUserId,
      processingStatus: ProvisioningStatus.COMPLETED,
      lifecycleStatus: "ACTIVE"
    }));
    return result;
  } catch {
    // Credential/provisioning completion is already committed. Audit append
    // failure is reported separately and must never trigger Auth re-execution.
    return toProvisioningResult({
      requestId, canonicalUserId, ownerUserId, authUid, auditPending: true
    });
  }
}

export const auditRecordFactory = safeAuditRecord;
