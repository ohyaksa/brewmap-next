// Candidate trusted-server preflight, never mounted in Runtime.
 // No credentials obtained, no writes, no lifecycle transitions or alias allocation.
import {assertFirebaseAuthUidDocumentId,assertProvisioningRequestId} from "./user-account-actor-binding.mjs";
import {deriveOwnerUserIdV1,normalizeCanonicalUserId} from "./owner-id-allocator-v1.mjs";

const fail=code=>{throw new Error(code);};
const keys=(v,expected)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join("|")===expected.slice().sort().join("|");
const str=(d,k)=>d?.fields?.[k]?.stringValue;
const time=(d,k)=>typeof d?.fields?.[k]?.timestampValue==="string"&&Number.isFinite(Date.parse(d.fields[k].timestampValue));
const nil=(d,k)=>Object.hasOwn(d?.fields?.[k]??{},"nullValue")&&d.fields[k].nullValue===null;
const matches=(d,path,root)=>d?.name===root+"/"+path;

/**
 * Both inputs are trusted server results, not request JSON.
 * The caller must verify Google token, live account state/revocation,
 * and separate administrator authorization BEFORE calling this function.
 * No public route or adapter is provided by this module.
 */
export function prepareExistingGoogleIntent({principal,adminIntent,keyBytes}={}){
 if(!keys(principal,["uid","signInProvider","liveAccountVerified","disabled"])||
    principal.signInProvider!=="google.com"||principal.liveAccountVerified!==true||principal.disabled!==false)fail("GOOGLE_PRINCIPAL_UNVERIFIED");
 const uid=assertFirebaseAuthUidDocumentId(principal.uid);
 if(!keys(adminIntent,["uid","canonicalUserId","requestId","authorized"])||adminIntent.authorized!==true||adminIntent.uid!==uid)fail("ADMIN_INTENT_UNVERIFIED");
 const canonicalUserId=normalizeCanonicalUserId(adminIntent.canonicalUserId);
 const requestId=assertProvisioningRequestId(adminIntent.requestId);
 const ownerUserId=deriveOwnerUserIdV1({canonicalUserId,keyBytes});
 return Object.freeze({uid,canonicalUserId,requestId,ownerUserId});
}

/**
 * Pure inspection of a single transaction-consistent snapshot.
 * The document paths must come from the verified intent, not user-provided
 * document IDs. A null record denotes an actual confirmed missing read;
 * read errors/undefined are never treated as missing.
 * This is a preflight classification only, not an ownership/permission proof.
 */
export function inspectExistingGoogleSnapshot({intent,documentsRoot,snapshot}={}){
 if(!intent||!keys(snapshot,["crosswalk","account","request"])||
    typeof documentsRoot!=="string"||!/^projects\/[^/]+\/databases\/\(default\)\/documents$/.test(documentsRoot))fail("SNAPSHOT_UNVERIFIED");
 const {uid,canonicalUserId,requestId,ownerUserId}=intent;
 assertFirebaseAuthUidDocumentId(uid);assertProvisioningRequestId(requestId);
 if(!/^usr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(ownerUserId)||canonicalUserId!==normalizeCanonicalUserId(canonicalUserId))fail("INTENT_INVALID");
 const {crosswalk,account,request}=snapshot;
 if([crosswalk,account,request].some(x=>x!==null&&(!x||typeof x!=="object"||Array.isArray(x))))fail("SNAPSHOT_UNVERIFIED");
 if(crosswalk===null&&account===null&&request===null)return Object.freeze({status:"TARGET_RECORDS_MISSING",writeAuthorized:false});
 if(crosswalk===null||account===null||request===null)return Object.freeze({status:"PARTIAL_OR_CONFLICT",writeAuthorized:false});
 const accountPath="user_accounts/"+ownerUserId;
 const exact=matches(crosswalk,"identity_crosswalks/"+uid,documentsRoot)&&matches(account,accountPath,documentsRoot)&&matches(request,accountPath+"/provisioning_requests/"+requestId,documentsRoot)&&
 str(crosswalk,"auth_uid")===uid&&str(crosswalk,"owner_user_id")===ownerUserId&&str(crosswalk,"provisioning_request_id")===requestId&&time(crosswalk,"created_at")&&
 str(account,"owner_user_id")===ownerUserId&&str(account,"canonical_user_id")===canonicalUserId&&str(account,"auth_uid")===uid&&time(account,"created_at")&&time(account,"updated_at")&&
 str(request,"request_id")===requestId&&str(request,"owner_user_id")===ownerUserId&&str(request,"canonical_user_id")===canonicalUserId&&str(request,"auth_uid")===uid&&time(request,"created_at")&&time(request,"updated_at");
 if(!exact)return Object.freeze({status:"PARTIAL_OR_CONFLICT",writeAuthorized:false});
 if(str(account,"account_lifecycle_status")!=="ACTIVE"||str(request,"status")!=="COMPLETED"||!time(request,"completed_at")||!nil(account,"active_provisioning_request_id")||!nil(account,"provisioning_lease_owner_id")||!nil(account,"provisioning_lease_expires_at"))return Object.freeze({status:"ACCOUNT_RECONCILIATION_REQUIRED",writeAuthorized:false});
 // Do not infer ownership from actor_id alone. The existing composite
 // resolveOwnerActorInTransaction must verify it independently.
 const actor=str(account,"actor_id");
 if(!nil(account,"actor_id")&&(typeof actor!=="string"||!/^local_[A-Za-z0-9_-]+$/.test(actor)))return Object.freeze({status:"PARTIAL_OR_CONFLICT",writeAuthorized:false});
 return Object.freeze({status:"IDENTITY_RECORDS_MATCH",actorCheck:actor?"SEPARATE_PROOF_REQUIRED":"NOT_BOUND",writeAuthorized:false});
}
