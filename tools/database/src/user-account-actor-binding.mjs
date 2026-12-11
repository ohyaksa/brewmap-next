import {createFirestoreRestTransactionClient} from "./firestore-rest-transaction-client.mjs";
import {deriveCandidateOwnerId} from "./identity-credential-policy-v2.mjs";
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

function requireIdentityCrosswalkDocument(document, expectedAuthUid, validateOwnerId = assertCanonicalOwnerUserId) {
  const fields = document?.fields;
  const authUid = fields?.auth_uid?.stringValue;
  if (authUid !== expectedAuthUid) {
    throw new Error("IDENTITY_CROSSWALK_AUTH_UID_MISMATCH");
  }

  const ownerUserId = validateOwnerId(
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

function requireMappedAccount(value, document, validateOwnerId = assertCanonicalOwnerUserId) {
  if (!value || typeof value !== "object" ||
      typeof value.ownerUserId !== "string" || !value.ownerUserId ||
      (value.actorId !== null && value.actorId !== undefined &&
       (typeof value.actorId !== "string" || !value.actorId)) ||
      typeof value.lifecycleStatus !== "string" || !value.lifecycleStatus ||
      typeof document?.name !== "string" || !document.name) {
    throw new Error("USER_ACCOUNT_ACTOR_MAPPER_INVALID");
  }
  const ownerUserId = validateOwnerId(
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
      !ACTOR_TYPES.has(value.actorType)) {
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
 * explicitly attested demo Firestore Emulator. Identity Sidecar reads use the
 * approved deterministic USER_ACCOUNT and Crosswalk paths. Actor Master physical
 * locator and status verification remain injected because their Production
 * contracts are not approved.
 *
 * Local Actor ID continuity follows DEC-D: the actorId passed here must be the
 * exact pre-existing Local Actor ID obtained by the trusted account-link flow.
 * It is only an identity handle, never proof of owner scope. Do not mint a
 * replacement Cloud Actor ID; ownerUserId must come from trusted UID mapping.
 */
export function createUserAccountActorBindingAdapter(options){return createBindingAdapter(options);}

function createBindingAdapter({
  transactionClient,
  locators,
  mappers,
  assertEmulatorTarget,
  getAuthenticatedUid,
  now = () => new Date(),
  writeMode = "disabled",
  verifyCandidateV2Identity
} = {}, isolatedV2Proof, serverActorScope) {
  if (typeof transactionClient?.runTransaction !== "function") {
    throw new TypeError("FIRESTORE_TRANSACTION_CLIENT_REQUIRED");
  }
  for (const name of [
    "userAccountsByActorIdQuery"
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
  if (!["disabled", "emulator-only"].includes(writeMode)) {
    throw new TypeError("USER_ACCOUNT_ACTOR_WRITE_MODE_INVALID");
  }
  if (writeMode === "emulator-only" && typeof assertEmulatorTarget !== "function") {
    throw new TypeError("EMULATOR_TARGET_ATTESTATION_REQUIRED");
  }

  // Optional candidate v2 read verification. All existing production callers
  // omit this port; v1-only validation and all writer behavior remain unchanged.
  if (verifyCandidateV2Identity !== undefined &&
      (typeof verifyCandidateV2Identity !== "function" || (writeMode !== "disabled" && !(writeMode==="emulator-only"&&typeof isolatedV2Proof==="function")))) {
    throw new Error("CANDIDATE_V2_READ_ONLY_REQUIRED");
  }
  function validateOwnerId(value, code) {
    if (verifyCandidateV2Identity && typeof value === "string" && value.length === 48 &&
        /^usr2_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(value)) return value;
    return assertCanonicalOwnerUserId(value, code);
  }

  async function readAccount(tx, ownerUserId) {
    const verifiedOwnerUserId = assertCanonicalOwnerUserId(ownerUserId);
    if (typeof tx?.getDocument !== "function") {
      throw new TypeError("CALLER_OWNED_FIRESTORE_TRANSACTION_REQUIRED");
    }
    const documentPath = "user_accounts/" + verifiedOwnerUserId;
    const document = await tx.getDocument({ documentPath });
    if (!document) throw new Error("USER_ACCOUNT_NOT_FOUND");
    assertDocumentNameMatches(document, documentPath, "USER_ACCOUNT_DOCUMENT_ID_MISMATCH");
    const account = requireMappedAccount(mappers.userAccountFromDocument(document), document);
    if (account.ownerUserId !== verifiedOwnerUserId) {
      throw new Error("USER_ACCOUNT_OWNER_MISMATCH");
    }
    return account;
  }

  async function readActor(tx, actorId) {
    const documentPath = "actors/" + requiredDocumentId(actorId, "ACTOR_ID_INVALID");
    const document = await tx.getDocument({ documentPath });
    if (!document) throw new Error("ACTOR_MASTER_NOT_FOUND");
    assertDocumentNameMatches(document, documentPath, "ACTOR_MASTER_DOCUMENT_ID_MISMATCH");
    const actor = requireMappedActor(mappers.actorMasterFromDocument(document), actorId);
    if (actor.status !== "active") throw new Error("ACTOR_STATUS_UNVERIFIED");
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
      const account = requireMappedAccount(mappers.userAccountFromDocument(document), document, validateOwnerId);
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
    if (typeof now !== "function") throw new TypeError("SERVER_CLOCK_REQUIRED");
    if (writeMode !== "emulator-only") {
      throw new Error("LOCAL_ACTOR_CLOUD_CREATE_DISABLED_PENDING_PHYSICAL_AND_STATUS_APPROVAL");
    }
    const attested = await assertEmulatorTarget();
    if (attested !== true) throw new Error("NON_DEMO_EMULATOR_TARGET_REJECTED");

    // Acquire and validate the verified UID once, before a retryable callback
    // can run. Transaction retries reuse this immutable exact value.
    const authUid = assertFirebaseAuthUidDocumentId(await getAuthenticatedUid());
    return transactionClient.runTransaction(tx =>
      prepareLocalActorBindingInTransaction({tx,authUid,localActorId,displayName}));
  }

  // Shared exact writer path; the review entry supplies a read-only façade
  // with an in-memory staging collector. Only the guarded emulator entry
  // receives the actual transaction's staging function.
  async function prepareLocalActorBindingInTransaction({tx,authUid,localActorId,displayName}) {
      // Reuse the one deterministic Sidecar resolver for every Auth-to-owner
      // path. No field query or reverse Crosswalk query is allowed here.
      const identity = await resolveIdentityMappingInTransaction({ tx, authUid });
      const ownerUserId = identity.ownerUserId;
      if(isolatedV2Proof)await isolatedV2Proof({tx,identity,localActorId,displayName});
      const account = Object.freeze({
        ownerUserId,
        actorId: identity.actorIdCandidate,
        lifecycleStatus: identity.accountLifecycleStatus,
        documentName: identity.accountDocumentName
      });
      if (account.lifecycleStatus !== "ACTIVE") {
        throw new Error("USER_ACCOUNT_NOT_ACTIVE");
      }
      if (account.actorId && account.actorId !== localActorId) {
        throw new Error("USER_ACCOUNT_ALREADY_BOUND_TO_DIFFERENT_ACTOR");
      }

      const bindings = await readActorBindings(tx, localActorId);
      const actorDocumentPath = "actors/" + requiredDocumentId(localActorId, "ACTOR_ID_INVALID");
      const actorDocument = await tx.getDocument({ documentPath: actorDocumentPath });

      if (actorDocument) {
        assertDocumentNameMatches(
          actorDocument,
          actorDocumentPath,
          "ACTOR_MASTER_DOCUMENT_ID_MISMATCH"
        );
        const actor = requireMappedActor(
          mappers.actorMasterFromDocument(actorDocument),
          localActorId
        );
        if (actor.actorType !== "person") {
          throw new Error("LOCAL_ACTOR_REMOTE_TYPE_CONFLICT");
        }
        if (actor.status !== "active") throw new Error("ACTOR_STATUS_UNVERIFIED");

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

      // BM-00-DEC-20261201-001: newly linked individual Actors start active.
      // Only a trusted server-side disable operation may later set inactive.
      const status = "active";

      let createdAt;
      try {
        createdAt = new Date(now()).toISOString();
      } catch {
        throw new Error("ACTOR_CREATED_AT_INVALID");
      }

      const accountPath = "user_accounts/" + ownerUserId;
      assertDocumentNameMatches(
        { name: account.documentName },
        accountPath,
        "USER_ACCOUNT_DOCUMENT_ID_MISMATCH"
      );
      const documentsRoot = account.documentName.slice(0, account.documentName.lastIndexOf("/user_accounts/"));
      const actorDocumentName = requiredText(
        documentsRoot + "/" + actorDocumentPath,
        "ACTOR_MASTER_DOCUMENT_NAME_REQUIRED"
      );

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
  }

  // Trusted server-side review seam only: not exposed by any HTTP route.
  // Does not authorize issuance, prove ownership or enable production writes.
  async function reviewLocalActorBindingWriteSet({expectedAuthUid,expectedOwnerUserId,localActorId,displayName}={}) {
    const blocked=()=>Object.freeze({status:"BLOCKED",writeCount:0,plannedWriteCount:0,executionEligible:false});
    try {
      if(writeMode!=="disabled"||isolatedV2Proof||typeof getAuthenticatedUid!=="function")return blocked();
      const uid=assertFirebaseAuthUidDocumentId(expectedAuthUid),owner=assertCanonicalOwnerUserId(expectedOwnerUserId);
      requiredText(localActorId,"LOCAL_ACTOR_ID_REQUIRED");
      if(!LOCAL_ACTOR_ID_PATTERN.test(localActorId))return blocked();
      requiredText(displayName,"LOCAL_ACTOR_DISPLAY_NAME_REQUIRED");
      if(await getAuthenticatedUid()!==uid)return blocked();
      const out=await transactionClient.runTransaction(async tx=>{
        const staged=[],root="projects/brewmap-next/databases/(default)/documents/";
        const facade=Object.freeze({
          async getDocument(q){
            const d=await tx.getDocument(q);
            if(d!==null&&d?.name!==root+q.documentPath)throw Error("REVIEW_DOCUMENT_SCOPE_MISMATCH");
            return d;
          },
          async runQuery(q){
            const docs=await tx.runQuery(q);
            if(!Array.isArray(docs)||q.collectionId!=="user_accounts"||docs.some(d=>typeof d?.name!=="string"||!d.name.startsWith(root+"user_accounts/")||d.name.slice((root+"user_accounts/").length).includes("/")))throw Error("REVIEW_QUERY_SCOPE_MISMATCH");
            return docs;
          },
          stageWrite:w=>{staged.push(structuredClone(w));return staged.length;}
        });
        const plan=await prepareLocalActorBindingInTransaction({tx:facade,authUid:uid,localActorId,displayName});
        if(plan.authUid!==uid||plan.ownerUserId!==owner||plan.actorId!==localActorId)return blocked();
        if(plan.replayed===true&&staged.length===0)return Object.freeze({status:"ALREADY_BOUND_REVIEW",writeCount:0,plannedWriteCount:0,executionEligible:false});
        if(plan.actorCreated!==true||plan.bindingCreated!==true||staged.length!==2)return blocked();
        const [actor,account]=staged;
        if(actor.update?.name!==root+"actors/"+localActorId||
           actor.currentDocument?.exists!==false||
           account.update?.name!==root+"user_accounts/"+owner||
           Object.keys(account.update?.fields??{}).join(",")!=="actor_id"||
           account.update?.fields?.actor_id?.stringValue!==localActorId||
           account.updateMask?.fieldPaths?.length!==1||
           account.updateMask.fieldPaths[0]!=="actor_id")return blocked();
        return Object.freeze({status:"TWO_DOCUMENT_PLAN_REVIEW",writeCount:0,plannedWriteCount:2,executionEligible:false});
      });
      if(out.commit!==null||await getAuthenticatedUid()!==uid)return blocked();
      return out.result;
    }catch{return blocked();}
  }

  // Account-centered Actor: a server-approved exact Google principal owns
  // one durable Actor regardless of browser. Existing bindings are immutable.
  // No Local Actor or device proof is used as a login prerequisite.
  async function connectAccountCenteredActor(...args) {
    if (!serverActorScope || args.length) throw Error("SERVER_ACTOR_CONNECTION_DISABLED");
    const {projectId,uid,owner,canonical,requestId,verifyPrincipal,readOnly,accountOnly}=serverActorScope;
    const root="projects/"+projectId+"/databases/(default)/documents/";
    const str=(d,k)=>d?.fields?.[k]?.stringValue;
    const nil=(d,k)=>Object.hasOwn(d?.fields?.[k]??{},"nullValue")&&[null,"NULL_VALUE"].includes(d.fields[k].nullValue);
    const timestamp=(d,k)=>typeof d?.fields?.[k]?.timestampValue==="string"&&Number.isFinite(Date.parse(d.fields[k].timestampValue));
    await verifyPrincipal(false);
    const written=await transactionClient.runTransaction(async tx=>{
      const staged=[];
      const read=async q=>{
        const d=await tx.getDocument(q);
        if(d!==null&&d?.name!==root+q.documentPath)throw Error("SERVER_ACTOR_DOCUMENT_SCOPE");
        return d;
      };
      const query=async q=>{
        const docs=await tx.runQuery(q);
        if(!Array.isArray(docs)||!["user_accounts","identity_crosswalks"].includes(q.collectionId)||
          docs.some(d=>!d?.name?.startsWith(root+q.collectionId+"/")||d.name.slice((root+q.collectionId+"/").length).includes("/")))throw Error("SERVER_ACTOR_QUERY_SCOPE");
        return docs;
      };
      const facade=Object.freeze({getDocument:read,runQuery:query,stageWrite:w=>{staged.push(structuredClone(w));return staged.length;}});
      const identity=await resolveIdentityMappingInTransaction({tx:facade,authUid:uid});
      if(identity.authUid!==uid||identity.ownerUserId!==owner||identity.canonicalUserId!==canonical||identity.accountLifecycleStatus!=="ACTIVE")throw Error("SERVER_ACTOR_ACCOUNT_SCOPE");
      const cp="identity_crosswalks/"+uid,ap="user_accounts/"+owner,rp=ap+"/provisioning_requests/"+requestId;
      const cross=await read({documentPath:cp}),account=await read({documentPath:ap}),receipt=await read({documentPath:rp});
      if(!cross||!account||!receipt||[cross,account,receipt].some(d=>str(d,"auth_uid")!==uid||str(d,"owner_user_id")!==owner)||
         str(cross,"provisioning_request_id")!==requestId||str(receipt,"request_id")!==requestId||
         str(receipt,"canonical_user_id")!==canonical||str(receipt,"provisioning_kind")!=="EXISTING_GOOGLE"||
         str(receipt,"status")!=="COMPLETED"||!timestamp(receipt,"completed_at")||!timestamp(account,"created_at")||!timestamp(account,"updated_at")||
         !["internal_alias","active_provisioning_request_id","provisioning_lease_owner_id","provisioning_lease_expires_at"].every(k=>nil(account,k))||
         !((accountOnly&&!Object.hasOwn(account.fields??{},"actor_id"))||nil(account,"actor_id")||str(account,"actor_id")===identity.actorIdCandidate&&typeof identity.actorIdCandidate==="string"))throw Error("SERVER_ACTOR_RECEIPT_UNVERIFIED");
      for(const [collectionId,field,value,path] of [["user_accounts","auth_uid",uid,ap],["user_accounts","canonical_user_id",canonical,ap],["identity_crosswalks","owner_user_id",owner,cp]]){
        const docs=await query({collectionId,structuredQuery:{from:[{collectionId}],where:{fieldFilter:{field:{fieldPath:field},op:"EQUAL",value:{stringValue:value}}}}});
        if(docs.length!==1||docs[0].name!==root+path||str(docs[0],field)!==value)throw Error("SERVER_ACTOR_IDENTITY_CONFLICT");
      }
      if(accountOnly){await verifyPrincipal(false);return {accountVerified:true};}
      if(identity.actorIdCandidate!==null){
        const p=await resolveOwnerActorInTransaction({tx:facade,authUid:uid,requirePersonActor:true});
        if(p.ownerUserId!==owner||p.ownerActorId!==identity.actorIdCandidate||p.oneToOneVerified!==true)throw Error("SERVER_ACTOR_LINK_UNVERIFIED");
        await verifyPrincipal(false);
        return {actorId:p.ownerActorId,replayed:true};
      }
      // Stable ID from the existing opaque owner key, not an email, UID or
      // device identifier. Same account/concurrent retries choose same ID.
      const actorId="actor_"+owner;
      const plan=await prepareLocalActorBindingInTransaction({tx:facade,authUid:uid,localActorId:actorId,displayName:canonical});
      if(plan.ownerUserId!==owner||plan.actorId!==actorId||plan.replayed!==false||staged.length!==2)throw Error("SERVER_ACTOR_PLAN_INVALID");
      const [actor,link]=staged;
      if(actor.update?.name!==root+"actors/"+actorId||actor.currentDocument?.exists!==false||
        link.update?.name!==root+ap||Object.keys(link.update?.fields??{}).join(",")!=="actor_id"||
        link.update.fields.actor_id?.stringValue!==actorId||link.updateMask?.fieldPaths?.join(",")!=="actor_id")throw Error("SERVER_ACTOR_PLAN_SCOPE");
      if(readOnly){await verifyPrincipal(false);return {actorId:null,replayed:false};}
      await verifyPrincipal(true);
      // Transaction reads plus update-time precondition prevent lost updates.
      if(!timestamp(account,"updated_at")||typeof account.updateTime!=="string"||!Number.isFinite(Date.parse(account.updateTime)))throw Error("SERVER_ACTOR_ACCOUNT_VERSION_MISSING");
      tx.stageWrite(actor);
      tx.stageWrite({...link,currentDocument:{updateTime:account.updateTime}});
      return {actorId,replayed:false};
    });
    await verifyPrincipal(false);
    if(readOnly){
      if(written.commit!==null)throw Error("SERVER_ACTOR_READ_ONLY_VIOLATION");
      if(accountOnly){if(written.result.accountVerified!==true)throw Error("MASTER_ACCOUNT_UNVERIFIED");return Object.freeze({status:"ACCOUNT_VERIFIED"});}
      return Object.freeze(written.result.actorId===null?{status:"ACTOR_LINK_REQUIRED",replayed:false}:{status:"LINK_VERIFIED",replayed:true});
    }
    const verified=(await transactionClient.runTransaction(tx=>resolveOwnerActorInTransaction({tx,authUid:uid,requirePersonActor:true}))).result;
    if(verified.ownerUserId!==owner||verified.ownerActorId!==written.result.actorId||verified.oneToOneVerified!==true)throw Error("SERVER_ACTOR_READBACK_FAILED");
    return Object.freeze({status:"LINK_VERIFIED",replayed:written.result.replayed});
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

    const crosswalk = requireIdentityCrosswalkDocument(crosswalkDocument, verifiedUid, validateOwnerId);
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
    const account = requireMappedAccount(accountDto, accountDocument, validateOwnerId);
    if (account.ownerUserId !== ownerUserId) {
      throw new Error("USER_ACCOUNT_OWNER_MISMATCH");
    }
    if (accountDto.authUid !== verifiedUid) {
      throw new Error("USER_ACCOUNT_AUTH_UID_MISMATCH");
    }
    if (ownerUserId.startsWith("usr2_")) {
      // The injected trusted verifier must recompute the exact v2 HMAC from
      // the stored canonical ID. No format-only ownership proof is sufficient.
      if (typeof accountDto.canonicalUserId !== "string" ||
          !/^[a-z0-9가-힣]{2,8}(?![\s\S])/.test(accountDto.canonicalUserId) ||
          accountDto.canonicalUserId !== accountDto.canonicalUserId.normalize("NFC") ||
          /^[a-z0-9]{4,8}$/.test(accountDto.canonicalUserId) ||
          await verifyCandidateV2Identity({canonicalUserId:accountDto.canonicalUserId,ownerUserId,authUid:verifiedUid}) !== true) {
        throw new Error("USER_ACCOUNT_V2_IDENTITY_UNVERIFIED");
      }
    } else if (typeof accountDto.canonicalUserId !== "string" ||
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

  // Account-only identity proof for the Actor removal path. This is NOT an
  // Actor proof and must never be supplied to legacy Actor-gated consumers.
  // Use only the verified account owner; never accept a client-selected owner.
  async function resolveAccountOwnerInTransaction({ tx, authUid } = {}) {
    const identity = await resolveIdentityMappingInTransaction({ tx, authUid });
    if (identity.accountLifecycleStatus !== "ACTIVE") {
      throw new Error("USER_ACCOUNT_NOT_ACTIVE");
    }
    return Object.freeze({
      authUid: identity.authUid,
      ownerUserId: identity.ownerUserId,
      lifecycleStatus: "ACTIVE",
      identityMappingVerified: true
    });
  }

  // Read-only compatibility for existing record IDs and hashes. The account
  // is authoritative; its historical reference is not an Actor identity proof.
  // Never create or infer a reference for a member without a legacy binding.
  async function resolveAccountRecordScopeInTransaction({ tx, authUid } = {}) {
    const identity = await resolveIdentityMappingInTransaction({ tx, authUid });
    if (identity.accountLifecycleStatus !== "ACTIVE") throw Error("USER_ACCOUNT_NOT_ACTIVE");
    if (identity.actorIdCandidate === null) return Object.freeze({authUid:identity.authUid,ownerUserId:identity.ownerUserId,lifecycleStatus:"ACTIVE",identityMappingVerified:true,legacyRecordOwnerId:null,legacyRecordReferenceVerified:false});
    const legacyRecordOwnerId = assertFirestoreDocumentIdSegment(identity.actorIdCandidate, "LEGACY_RECORD_REFERENCE_INVALID");
    if (typeof tx.runQuery !== "function") throw Error("LEGACY_RECORD_REFERENCE_UNVERIFIED");
    const bindings = await readActorBindings(tx, legacyRecordOwnerId);
    if (bindings.length !== 1 || bindings[0].ownerUserId !== identity.ownerUserId ||
        bindings[0].documentName !== identity.accountDocumentName ||
        bindings[0].lifecycleStatus !== "ACTIVE") throw Error("LEGACY_RECORD_REFERENCE_UNVERIFIED");
    return Object.freeze({authUid: identity.authUid, ownerUserId: identity.ownerUserId,
      lifecycleStatus: "ACTIVE", identityMappingVerified: true,
      legacyRecordOwnerId, legacyRecordReferenceVerified: true});
  }

  async function resolveLegacyRecordOwnerInTransaction(args={}) {
    const scope=await resolveAccountRecordScopeInTransaction(args);
    if(scope.legacyRecordOwnerId===null)throw Error("LEGACY_RECORD_REFERENCE_UNAVAILABLE");
    return scope;
  }

  async function resolveOwnerActorInTransaction({ tx, authUid, requirePersonActor = false } = {}) {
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
    // readActor() above verifies the canonical actors/{actor_id} document,
    // exact actor_id/type and the approved persisted status token "active".
    // Expose this proof so HostSession and Timer consumers do not repeat the read.
    const actor = await readActor(tx, identity.actorIdCandidate);
    if (requirePersonActor === true && actor.actorType !== "person") throw new Error("PERSON_ACTOR_REQUIRED");

    return Object.freeze({
      authUid: identity.authUid,
      ownerUserId: identity.ownerUserId,
      ownerActorId: identity.actorIdCandidate,
      lifecycleStatus: "ACTIVE",
      identityMappingVerified: true,
      actorOwnershipVerified: true,
      actorStatusVerified: true,
      // These proof flags are emitted only by this composite transaction resolver.
      oneToOneVerified: true
    });
  }

  return Object.freeze({
    ensureAndBindLocalActor,
    connectAccountCenteredActor,
    reviewLocalActorBindingWriteSet,
    resolveIdentityMappingInTransaction,
    resolveAccountOwnerInTransaction,
    resolveLegacyRecordOwnerInTransaction,
    resolveAccountRecordScopeInTransaction,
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

// Separate isolated candidate; default adapter remains v2 read-only. No HTTP
// route or production writer. Caller cannot submit actor, owner or UID values.
// Trusted synthetic fixture ports are not operational authorization.
export function createIsolatedV2MemberActorConnection({mode,projectId,emulatorOrigin,keyBytes,getVerifiedMember,readApprovedIntent,now=()=>new Date(),fetchImpl=globalThis.fetch}={}){
 const u=new URL(emulatorOrigin);
 if(mode!=="isolated_test"||projectId!=="demo-brewmap-next"||u.protocol!=="http:"||!["127.0.0.1","localhost","[::1]"].includes(u.hostname)||!u.port||u.pathname!=="/"||u.search||u.hash||u.username||u.password||!(keyBytes instanceof Uint8Array)||keyBytes.byteLength!==32||typeof getVerifiedMember!=="function"||typeof readApprovedIntent!=="function")throw Error("V2_ACTOR_EMULATOR_ONLY");
 const key=Uint8Array.from(keyBytes),root="projects/"+projectId+"/databases/(default)/documents/",str=(d,k)=>d?.fields?.[k]?.stringValue;
 const valid=p=>p?.signInProvider==="password"&&p.liveAccountVerified===true&&p.disabled===false;
 const client=createFirestoreRestTransactionClient({projectId,apiRoot:u.origin+"/v1",getAccessToken:async()=>"owner",fetchImpl:(url,init)=>{const target=new URL(url);if(target.origin!==u.origin||!target.pathname.startsWith("/v1/projects/"+projectId+"/databases/"))throw Error("V2_ACTOR_TARGET");return fetchImpl(url,{...init,redirect:"error"});}});
 async function connect(...args){
  if(args.length)throw Error("V2_ACTOR_NO_CLIENT_IDENTITY");
  const principal=await getVerifiedMember();
  if(!valid(principal))throw Error("V2_ACTOR_PRINCIPAL_UNVERIFIED");
  const uid=assertFirebaseAuthUidDocumentId(principal.uid);
  const intent=await readApprovedIntent({authUid:uid});
  if(intent?.approved!==true||intent.kind!=="ADMIN_ISSUED_NEW_MEMBER"||intent.authUid!==uid||intent.noExistingActorVerified!==true||intent.inventoryReviewed!==true||intent.ownershipVerified!==true||intent.backupVerified!==true)throw Error("V2_ACTOR_CONTINUITY_UNVERIFIED");
  const requestId=assertProvisioningRequestId(intent.requestId),actorId="local_member_"+requestId.slice(4);
  if(uid!=="bma1_"+requestId.slice(4))throw Error("V2_ACTOR_REQUEST_UID_MISMATCH");
  const canonical=requiredText(intent.canonicalUserId,"V2_ACTOR_CANONICAL_REQUIRED"),owner=deriveCandidateOwnerId({loginId:canonical,keyBytes:key});
  if(!owner.startsWith("usr2_")||owner!==intent.ownerUserId)throw Error("V2_ACTOR_OWNER_UNVERIFIED");
  const alias="id-"+Buffer.from(canonical,"utf8").toString("hex")+"@brewmap.local";
  if(principal.email!==alias)throw Error("V2_ACTOR_ALIAS_MISMATCH");
  const proof=async({tx,identity,localActorId,displayName})=>{
   const again=await getVerifiedMember();
   if(!valid(again)||again.uid!==uid||again.email!==alias||identity.authUid!==uid||identity.ownerUserId!==owner||identity.canonicalUserId!==canonical||identity.accountDocumentName!==root+"user_accounts/"+owner||identity.accountLifecycleStatus!=="ACTIVE"||localActorId!==actorId||displayName!==canonical)throw Error("V2_ACTOR_SCOPE_MISMATCH");
   const cross=await tx.getDocument({documentPath:"identity_crosswalks/"+uid}),account=await tx.getDocument({documentPath:"user_accounts/"+owner}),receipt=await tx.getDocument({documentPath:"user_accounts/"+owner+"/provisioning_requests/"+requestId});
   const isNull=(d,k)=>Object.hasOwn(d?.fields?.[k]??{},"nullValue")&&[null,"NULL_VALUE"].includes(d.fields[k].nullValue);
   if(cross?.name!==root+"identity_crosswalks/"+uid||str(cross,"auth_uid")!==uid||str(cross,"owner_user_id")!==owner||str(cross,"provisioning_request_id")!==requestId||
    account?.name!==root+"user_accounts/"+owner||str(account,"internal_alias")!==alias||!["active_provisioning_request_id","provisioning_lease_owner_id","provisioning_lease_expires_at"].every(k=>isNull(account,k))||
    !(isNull(account,"actor_id")||str(account,"actor_id")===actorId)||
    receipt?.name!==root+"user_accounts/"+owner+"/provisioning_requests/"+requestId||str(receipt,"request_id")!==requestId||str(receipt,"auth_uid")!==uid||str(receipt,"owner_user_id")!==owner||str(receipt,"canonical_user_id")!==canonical||str(receipt,"status")!=="COMPLETED"||Object.hasOwn(receipt.fields,"provisioning_kind")||!Number.isFinite(Date.parse(receipt.fields.completed_at?.timestampValue??"")))throw Error("V2_ACTOR_RECEIPT_UNVERIFIED");
  };
  const adapter=createBindingAdapter({transactionClient:client,writeMode:"emulator-only",assertEmulatorTarget:async()=>true,getAuthenticatedUid:async()=>uid,now,
   verifyCandidateV2Identity:async({canonicalUserId,ownerUserId,authUid})=>authUid===uid&&canonicalUserId===canonical&&ownerUserId===owner&&deriveCandidateOwnerId({loginId:canonicalUserId,keyBytes:key})===owner,
   locators:{userAccountsByActorIdQuery:({actorId})=>({collectionId:"user_accounts",structuredQuery:{from:[{collectionId:"user_accounts"}],where:{fieldFilter:{field:{fieldPath:"actor_id"},op:"EQUAL",value:{stringValue:actorId}}}}})},
   mappers:{userAccountFromDocument:d=>({ownerUserId:str(d,"owner_user_id"),canonicalUserId:str(d,"canonical_user_id"),authUid:str(d,"auth_uid"),actorId:str(d,"actor_id")??null,lifecycleStatus:str(d,"account_lifecycle_status")}),actorMasterFromDocument:d=>({actorId:str(d,"actor_id"),actorType:str(d,"actor_type"),status:str(d,"status")}),mapActorBindingUpdate:({accountDocumentName,actorId})=>({update:{name:accountDocumentName,fields:{actor_id:{stringValue:actorId}}},updateMask:{fieldPaths:["actor_id"]}})}
  },proof);
  const written=await adapter.ensureAndBindLocalActor({localActorId:actorId,displayName:canonical});
  const again=await getVerifiedMember();
  if(!valid(again)||again.uid!==uid||again.email!==alias)throw Error("V2_ACTOR_SCOPE_CHANGED_AFTER_COMMIT");
  const result=(await adapter.resolveByAuthenticatedUid({authUid:uid})).result;
  if(result.ownerActorId!==actorId||result.ownerUserId!==owner||result.oneToOneVerified!==true||result.actorOwnershipVerified!==true)throw Error("V2_ACTOR_LINK_UNVERIFIED");
  return Object.freeze({status:"LINK_VERIFIED",replayed:written.result.replayed});
 }
 return Object.freeze({connect});
}

// BM-DEC account-centered policy: dedicated first-Master connection service.
// Not mounted in any Worker or UI. Production requires separate activation
// approval and dedicated IAM/recovery review. All inputs are trusted server ports.
export function createAccountCenteredActorConnection({mode,projectId,enabled=false,approval,operatorIntent,transactionClient,getVerifiedGooglePrincipal,now=()=>new Date(),readOnly=false,accountOnly=false}={}){
 const isolated=mode==="isolated_test"&&projectId==="demo-brewmap-next";
 const production=mode==="production"&&projectId==="brewmap-next"&&approval?.operationApproved===true&&approval?.iamReviewed===true&&approval?.recoveryReviewed===true&&approval?.contractReviewed===true;
 const productionRead=mode==="production_read"&&projectId==="brewmap-next"&&readOnly===true&&approval?.readReviewed===true&&approval?.contractReviewed===true;
 if(enabled!==true||accountOnly&&readOnly!==true||(!isolated&&!production&&!productionRead)||typeof getVerifiedGooglePrincipal!=="function"||typeof now!=="function")throw Error("SERVER_ACTOR_CONNECTION_DISABLED");
 const uid=assertFirebaseAuthUidDocumentId(operatorIntent?.uid),owner=assertCanonicalOwnerUserId(operatorIntent?.ownerUserId),requestId=assertProvisioningRequestId(operatorIntent?.requestId),canonical=operatorIntent?.canonicalUserId,email=operatorIntent?.email;
 if(!CANONICAL_USER_ID_PATTERN.test(canonical??"")||typeof email!=="string"||email!==email.toLowerCase()||!email.endsWith("@gmail.com"))throw Error("SERVER_ACTOR_INTENT_INVALID");
 const verifyPrincipal=async fresh=>{
   const p=await getVerifiedGooglePrincipal();
   const clock=Math.floor(now().getTime()/1000);
   if(p?.uid!==uid||p.email!==email||p.emailVerified!==true||p.signInProvider!=="google.com"||p.liveAccountVerified!==true||p.disabled!==false||
      !Number.isSafeInteger(p.authTime)||!Number.isSafeInteger(clock)||p.authTime>clock+30||(fresh&&clock-p.authTime>600))throw Error("SERVER_ACTOR_GOOGLE_PRINCIPAL_UNVERIFIED");
 };
 const str=(d,k)=>d?.fields?.[k]?.stringValue;
 const adapter=createBindingAdapter({transactionClient,writeMode:"disabled",now,
  locators:{userAccountsByActorIdQuery:({actorId})=>({collectionId:"user_accounts",structuredQuery:{from:[{collectionId:"user_accounts"}],where:{fieldFilter:{field:{fieldPath:"actor_id"},op:"EQUAL",value:{stringValue:actorId}}}}})},
  mappers:{userAccountFromDocument:d=>({ownerUserId:str(d,"owner_user_id"),canonicalUserId:str(d,"canonical_user_id"),authUid:str(d,"auth_uid"),actorId:str(d,"actor_id")??null,lifecycleStatus:str(d,"account_lifecycle_status")}),
   actorMasterFromDocument:d=>({actorId:str(d,"actor_id"),actorType:str(d,"actor_type"),status:str(d,"status")}),
   mapActorBindingUpdate:({accountDocumentName,actorId})=>({update:{name:accountDocumentName,fields:{actor_id:{stringValue:actorId}}},updateMask:{fieldPaths:["actor_id"]}})}
 },undefined,Object.freeze({projectId,uid,owner,canonical,requestId,verifyPrincipal,readOnly:readOnly===true,accountOnly:accountOnly===true}));
 return Object.freeze({connect:adapter.connectAccountCenteredActor});
}

// Existing MASTER account proof only: no Actor lookup, plan, or write.
export function createExistingMasterAccountVerifier(config={}){
 const connection=createAccountCenteredActorConnection({...config,readOnly:true,accountOnly:true});
 return Object.freeze({verify:connection.connect});
}
