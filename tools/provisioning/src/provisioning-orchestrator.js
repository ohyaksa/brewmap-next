import {masterManagementAuthorized} from "../../database/src/master-management-authorization.mjs";
import {normalizeNewLoginId,validateNewPassword,deriveCandidateOwnerId} from "../../database/src/identity-credential-policy-v2.mjs";
import { randomUUID } from "node:crypto";
import { normalizeUserId, createProvisioningRequestId, deriveProvisioningAuthUid } from "./identity.js";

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

function requireAuthUser(user, expectedAuthUid, internalAlias) {
  if (!user || user.uid !== expectedAuthUid ||
      user.email !== internalAlias || typeof user.disabled !== "boolean") {
    throw fail("AUTH_UID_EMAIL_READBACK_MISMATCH");
  }
  return Object.freeze({
    uid: user.uid,
    email: user.email,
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
  createLeaseOwnerId = randomUUID,
  isolatedV2,
  googleMaster
} = {}) {
  let v2Key=null;
  if(isolatedV2!==undefined){
    if(isolatedV2?.mode!=="isolated_test"||process.env.GCLOUD_PROJECT!=="demo-brewmap-next"||!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIREBASE_AUTH_EMULATOR_HOST??"")||!(isolatedV2.keyBytes instanceof Uint8Array)||isolatedV2.keyBytes.byteLength!==32)throw Error("V2_PROVISIONING_EMULATOR_ONLY");
    v2Key=Uint8Array.from(isolatedV2.keyBytes);
  }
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
  const accountNative=googleMaster!==undefined;
  if(accountNative){
    if(!v2Key||googleMaster?.mode!=="isolated_test"||
       !/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST??"")||
       typeof googleMaster.masterUid!=="string"||!googleMaster.masterUid||
       typeof googleMaster.getVerifiedMaster!=="function")throw fail("GOOGLE_MASTER_ISSUANCE_EMULATOR_ONLY");
  }else requireFunction(masterAuth, "assertMasterMfa", "masterAuth");
  async function verifyGoogleMaster(){
    if(!accountNative)return;
    if(!masterManagementAuthorized(await googleMaster.getVerifiedMaster(),googleMaster.masterUid,{sensitive:true}))throw fail("MASTER_VERIFICATION_REQUIRED");
  }
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 1) throw fail("PROVISIONING_LEASE_DURATION_INVALID");
  if (typeof createRequestId !== "function" || typeof createLeaseOwnerId !== "function") {
    throw fail("PROVISIONING_ID_GENERATOR_REQUIRED");
  }

  return Object.freeze({
    async provision(input = {}) {
      if(accountNative&&(!input||Object.getPrototypeOf(input)!==Object.prototype||Object.keys(input).some(k=>!["userId","temporaryPassword","requestId","confirmed"].includes(k))||input.confirmed!==true))throw fail("MASTER_ISSUANCE_CONFIRMATION_REQUIRED");
      for (const key of [
        "ownerUserId", "owner_user_id", "authUid", "auth_uid",
        "internalAlias", "internal_alias", "virtualEmail", "email"
      ]) {
        if (Object.hasOwn(input, key)) throw fail("PROVISIONING_IDENTITY_INJECTION_REJECTED");
      }

      let canonicalUserId;
      try {
        canonicalUserId = v2Key?normalizeNewLoginId(input.userId):normalizeUserId(input.userId);
      } catch {
        throw fail("CANONICAL_USER_ID_INVALID");
      }
      if (!accountNative&&(typeof input.actorId !== "string" || !input.actorId.trim() ||
          input.actorId !== input.actorId.trim())) {
        throw fail("MASTER_ACTOR_REQUIRED");
      }
      if(v2Key){
        try{validateNewPassword(input.temporaryPassword);}catch{throw fail("PASSWORD_POLICY_INVALID");}
      }else if(typeof input.temporaryPassword !== "string" || input.temporaryPassword.length !== TEMP_PASSWORD_LENGTH){
        throw fail("TEMPORARY_PASSWORD_EXACTLY_6_REQUIRED");
      }
      const requestId = input.requestId ?? createRequestId();
      let expectedAuthUid;
      try {
        expectedAuthUid = deriveProvisioningAuthUid(requestId);
      } catch {
        throw fail("REQUEST_ID_FORMAT_INVALID");
      }

      // Account-native path uses a trusted server principal, not client
      // Actor/MFA fields. The legacy contract remains unchanged.
      if(accountNative)await verifyGoogleMaster();
      else try {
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

      if(v2Key&&(ownerUserId!==deriveCandidateOwnerId({loginId:canonicalUserId,keyBytes:v2Key})||internalAlias!=="id-"+Buffer.from(canonicalUserId,"utf8").toString("hex")+"@brewmap.local"))throw fail("V2_IDENTITY_CONFIGURATION_MISMATCH");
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
        // The deterministic UID is the retry identity; email is a second conflict check.
        let authUser;
        try {
          authUser = await authAdmin.getUserByUid(expectedAuthUid);
        } catch {
          throw fail("AUTH_UID_LOOKUP_UNAVAILABLE");
        }

        if (authUser) {
          authUser = requireAuthUser(authUser, expectedAuthUid, internalAlias);
        } else {
          let aliasOwner;
          try {
            aliasOwner = await authAdmin.findByEmail(internalAlias);
          } catch {
            throw fail("AUTH_ALIAS_LOOKUP_UNAVAILABLE");
          }
          if (aliasOwner) {
            throw fail(aliasOwner.uid === expectedAuthUid
              ? "AUTH_UID_READBACK_INCONSISTENT"
              : "AUTH_ALIAS_UID_CONFLICT");
          }

          await verifyGoogleMaster();
          let createResult = null;
          let createError = false;
          try {
            createResult = await authAdmin.createUser({
              uid: expectedAuthUid,
              email: internalAlias,
              password: input.temporaryPassword,
              disabled: true
            });
          } catch {
            // Creation response may be ambiguous. Read the same expected UID;
            // never issue a second create for this request.
            createError = true;
          }

          if (createResult?.uid && createResult.uid !== expectedAuthUid) {
            throw fail("AUTH_CREATE_UID_RECONCILIATION_MISMATCH");
          }

          let reconciled;
          try {
            reconciled = await authAdmin.getUserByUid(expectedAuthUid);
          } catch {
            throw fail("AUTH_CREATE_READBACK_UNKNOWN");
          }
          if (!reconciled) {
            let aliasAfterCreate;
            try {
              aliasAfterCreate = await authAdmin.findByEmail(internalAlias);
            } catch {
              throw fail("AUTH_CREATE_READBACK_UNKNOWN");
            }
            if (aliasAfterCreate) throw fail("AUTH_ALIAS_UID_CONFLICT");
            throw fail(createError ? "AUTH_CREATE_RESPONSE_UNKNOWN" : "AUTH_CREATE_READBACK_UNVERIFIED");
          }
          authUser = requireAuthUser(reconciled, expectedAuthUid, internalAlias);
        }

        // Repository independently checks the UID derivation and performs a trusted
        // Auth readback verification before its transaction starts.
        await repository.recordAuthCreated({
          ownerUserId,
          requestId,
          leaseOwnerId,
          claimGeneration,
          authUid: authUser.uid,
          internalAlias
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
            await authAdmin.getUserByUid(expectedAuthUid),
            expectedAuthUid,
            internalAlias
          );
        } catch {
          throw fail("AUTH_ENABLE_STATE_UNVERIFIED");
        }
        if (typeof currentAuthUser.disabled !== "boolean") {
          throw fail("AUTH_ENABLE_STATE_UNVERIFIED");
        }
        if (currentAuthUser.disabled) {
          await verifyGoogleMaster();
          try {
            await authAdmin.setDisabled({ uid: authUser.uid, disabled: false });
          } catch {
            // Reconcile an ambiguous enable result before deciding whether to retry.
          }
        }

        let enabledUser;
        try {
          enabledUser = requireAuthUser(
            await authAdmin.getUserByUid(expectedAuthUid),
            expectedAuthUid,
            internalAlias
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
        await verifyGoogleMaster();
        const result = await repository.completeProvisioning({
          ownerUserId,
          requestId,
          leaseOwnerId,
          claimGeneration,
          authUid: authUser.uid,
          internalAlias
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
