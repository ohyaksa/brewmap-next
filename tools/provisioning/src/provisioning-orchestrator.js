import { randomUUID } from "node:crypto";
import { normalizeUserId, createProvisioningRequestId } from "./identity.js";

const REQUEST_ID_PATTERN = /^prv_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SAFE_ERROR_CODE = /^[A-Z0-9_]{1,64}$/;
const TEMP_PASSWORD_LENGTH = 6;
const DEFAULT_LEASE_MS = 60_000;

function fail(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function requireFunction(target, method, label) {
  if (typeof target?.[method] !== "function") {
    throw fail("PROVISIONING_ADAPTER_REQUIRED:" + label + "." + method);
  }
}

function requireAuthUser(user, requestId) {
  if (!user || typeof user.uid !== "string" || !user.uid ||
      user.provisioningRequestId !== requestId) {
    throw fail("AUTH_PROVISIONING_MARKER_MISMATCH");
  }
  return Object.freeze({
    uid: user.uid,
    provisioningRequestId: user.provisioningRequestId,
    disabled: user.disabled
  });
}

function safeCode(error) {
  const value = typeof error?.code === "string" ? error.code : "";
  return SAFE_ERROR_CODE.test(value) ? value : "PROVISIONING_STEP_FAILED";
}

/**
 * New T0-T3 Orchestrator.
 *
 * All authority-bearing integrations are injected:
 * - ownerIdAllocator must implement the approved server-only HMAC allocator.
 * - aliasResolver must use an explicitly approved runtime Alias Domain.
 * - authAdmin must be a trusted Firebase Admin adapter.
 * - repository must be the transaction-backed Repository from the same server boundary.
 *
 * No browser, Production Firebase, secret provisioning, or alias-domain configuration
 * is created by this module. The D-05 provisionUser() entry point remains unchanged.
 */
export function createProvisioningOrchestrator({
  repository,
  ownerIdAllocator,
  aliasResolver,
  authAdmin,
  masterAuth,
  leaseMs = DEFAULT_LEASE_MS,
  createRequestId = createProvisioningRequestId,
  createLeaseOwnerId = randomUUID
} = {}) {
  const repositoryMethods = [
    "createOrReadRequest",
    "claim",
    "recordAuthCreated",
    "persistAuthUidAndCrosswalk",
    "transitionLifecycle",
    "completeProvisioning",
    "release"
  ];
  for (const method of repositoryMethods) requireFunction(repository, method, "repository");
  requireFunction(ownerIdAllocator, "allocate", "ownerIdAllocator");
  requireFunction(aliasResolver, "resolve", "aliasResolver");
  for (const method of ["findByEmail", "createUser", "getUserByUid", "setDisabled"]) {
    requireFunction(authAdmin, method, "authAdmin");
  }
  requireFunction(masterAuth, "assertMasterMfa", "masterAuth");
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 1) throw fail("PROVISIONING_LEASE_DURATION_INVALID");
  if (typeof createRequestId !== "function" || typeof createLeaseOwnerId !== "function") {
    throw fail("PROVISIONING_ID_GENERATOR_REQUIRED");
  }

  return Object.freeze({
    async provision(input = {}) {
      for (const key of [
        "ownerUserId", "owner_user_id", "authUid", "auth_uid",
        "internalAlias", "internal_alias", "virtualEmail", "email"
      ]) {
        if (Object.hasOwn(input, key)) throw fail("PROVISIONING_IDENTITY_INJECTION_REJECTED");
      }

      let canonicalUserId;
      try {
        canonicalUserId = normalizeUserId(input.userId);
      } catch {
        throw fail("CANONICAL_USER_ID_INVALID");
      }
      if (typeof input.actorId !== "string" || !input.actorId.trim() ||
          input.actorId !== input.actorId.trim()) {
        throw fail("MASTER_ACTOR_REQUIRED");
      }
      if (typeof input.temporaryPassword !== "string" ||
          input.temporaryPassword.length !== TEMP_PASSWORD_LENGTH) {
        throw fail("TEMPORARY_PASSWORD_EXACTLY_6_REQUIRED");
      }

      const requestId = input.requestId ?? createRequestId();
      if (typeof requestId !== "string" || !REQUEST_ID_PATTERN.test(requestId)) {
        throw fail("REQUEST_ID_FORMAT_INVALID");
      }

      // Verify the Master boundary once, before any repository transaction.
      try {
        await masterAuth.assertMasterMfa({
          actorId: input.actorId,
          proof: input.mfaProof
        });
      } catch {
        throw fail("MASTER_MFA_REQUIRED");
      }

      // These providers are server-only and must refuse to start until their
      // separately approved configuration is present. No random owner fallback.
      let ownerUserId;
      let internalAlias;
      try {
        ownerUserId = await ownerIdAllocator.allocate({ canonicalUserId });
        internalAlias = await aliasResolver.resolve({ canonicalUserId });
      } catch {
        throw fail("PROVISIONING_IDENTITY_CONFIGURATION_UNAVAILABLE");
      }
      if (typeof ownerUserId !== "string" || !ownerUserId ||
          typeof internalAlias !== "string" || !internalAlias) {
        throw fail("PROVISIONING_IDENTITY_CONFIGURATION_UNAVAILABLE");
      }

      // T0: create/read both Parent and REQUESTED child before claiming a lease.
      const initial = await repository.createOrReadRequest({
        ownerUserId,
        canonicalUserId,
        internalAlias,
        requestId
      });
      const initialRequest = initial?.request;
      if (!initialRequest || initialRequest.request_id !== requestId ||
          initialRequest.owner_user_id !== ownerUserId ||
          initialRequest.canonical_user_id !== canonicalUserId) {
        throw fail("PROVISIONING_T0_RESULT_UNVERIFIED");
      }
      if (initialRequest.status === "COMPLETED") {
        return Object.freeze({ status: "COMPLETED", requestId, replay: true });
      }
      if (initialRequest.status === "FAILED") {
        throw fail("PROVISIONING_REQUEST_TERMINAL_FAILED");
      }

      const leaseOwnerId = "worker-" + createLeaseOwnerId();
      if (typeof leaseOwnerId !== "string" || leaseOwnerId.length <= 7) {
        throw fail("PROVISIONING_LEASE_OWNER_INVALID");
      }

      let claim = null;
      let completed = false;
      try {
        // T1: acquire the fenced lease before any Auth side effect.
        claim = await repository.claim({
          ownerUserId,
          requestId,
          leaseOwnerId,
          leaseMs
        });
        if (!claim?.acquired || !Number.isSafeInteger(claim.generation) || claim.generation < 1) {
          throw fail(SAFE_ERROR_CODE.test(claim?.reasonCode || "")
            ? claim.reasonCode
            : "PROVISIONING_CLAIM_NOT_ACQUIRED");
        }
        const claimGeneration = claim.generation;

        // External Auth calls are deliberately outside every Firestore transaction.
        let authUser = await authAdmin.findByEmail(internalAlias);
        if (authUser) {
          authUser = requireAuthUser(authUser, requestId);
        } else {
          let createResult = null;
          let createError = null;
          try {
            createResult = await authAdmin.createUser({
              email: internalAlias,
              password: input.temporaryPassword,
              disabled: true,
              provisioningRequestId: requestId
            });
          } catch {
            // Creation response may be ambiguous. Reconcile by the same alias;
            // never blindly issue a second create operation.
            createError = true;
          }

          try {
            const reconciled = await authAdmin.findByEmail(internalAlias);
            if (!reconciled) {
              throw fail(createError ? "AUTH_CREATE_RESPONSE_UNKNOWN" : "AUTH_CREATE_READBACK_UNVERIFIED");
            }
            authUser = requireAuthUser(reconciled, requestId);
            if (createResult?.uid && createResult.uid !== authUser.uid) {
              throw fail("AUTH_CREATE_UID_RECONCILIATION_MISMATCH");
            }
          } catch (error) {
            if (["AUTH_PROVISIONING_MARKER_MISMATCH", "AUTH_CREATE_UID_RECONCILIATION_MISMATCH",
                 "AUTH_CREATE_RESPONSE_UNKNOWN", "AUTH_CREATE_READBACK_UNVERIFIED"].includes(error?.code)) {
              throw error;
            }
            throw fail(createError ? "AUTH_CREATE_RESPONSE_UNKNOWN" : "AUTH_CREATE_READBACK_UNVERIFIED");
          }
        }

        // AUTH_CREATED + UID: Repository performs a second trusted UID/request
        // provenance check before opening its transaction.
        await repository.recordAuthCreated({
          ownerUserId,
          requestId,
          leaseOwnerId,
          claimGeneration,
          authUid: authUser.uid
        });

        // T2: Crosswalk, Parent auth_uid and Request status commit atomically.
        await repository.persistAuthUidAndCrosswalk({
          ownerUserId,
          requestId,
          leaseOwnerId,
          claimGeneration,
          authUid: authUser.uid
        });

        // T3 preparation: only PENDING_ACTIVATION -> ACTIVATING is allowed here.
        await repository.transitionLifecycle({
          ownerUserId,
          requestId,
          leaseOwnerId,
          claimGeneration,
          expectedStatus: "PENDING_ACTIVATION",
          nextStatus: "ACTIVATING"
        });

        // Read/enable/readback is external Auth Admin I/O, never inside Firestore.
        let currentAuthUser;
        try {
          currentAuthUser = requireAuthUser(
            await authAdmin.getUserByUid(authUser.uid),
            requestId
          );
        } catch {
          throw fail("AUTH_ENABLE_STATE_UNVERIFIED");
        }
        if (typeof currentAuthUser.disabled !== "boolean") {
          throw fail("AUTH_ENABLE_STATE_UNVERIFIED");
        }
        if (currentAuthUser.disabled) {
          try {
            await authAdmin.setDisabled({ uid: authUser.uid, disabled: false });
          } catch {
            // Reconcile an ambiguous enable result before deciding whether to retry.
          }
        }

        let enabledUser;
        try {
          enabledUser = requireAuthUser(
            await authAdmin.getUserByUid(authUser.uid),
            requestId
          );
        } catch {
          throw fail("AUTH_ENABLE_RESULT_UNKNOWN");
        }
        if (enabledUser.disabled !== false) {
          throw fail("AUTH_ENABLE_NOT_CONFIRMED");
        }

        // T3 completion: Repository independently verifies enabled Auth state
        // outside its transaction, then atomically writes ACTIVE + COMPLETED
        // and clears the Parent request lock / lease.
        const result = await repository.completeProvisioning({
          ownerUserId,
          requestId,
          leaseOwnerId,
          claimGeneration,
          authUid: authUser.uid
        });
        if (!result || (result.completed !== true && result.replay !== true)) {
          throw fail("PROVISIONING_COMPLETION_UNVERIFIED");
        }
        completed = true;
        return Object.freeze({
          status: "COMPLETED",
          requestId,
          replay: result.replay === true
        });
      } catch (error) {
        if (claim?.acquired && !completed) {
          try {
            // Nonterminal release preserves active_provisioning_request_id and
            // state so the SAME request can be reconciled and safely resumed.
            await repository.release({
              ownerUserId,
              requestId,
              leaseOwnerId,
              claimGeneration: claim.generation
            });
          } catch {
            // A stale/expired lease or ambiguous transaction must not be
            // overwritten by cleanup. The lease expires and a new worker reconciles.
          }
        }
        throw fail(safeCode(error));
      }
    }
  });
}
