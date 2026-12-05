// Candidate server-side verifier, no runtime route or write authority.
import {deriveOwnerUserIdV1,normalizeCanonicalUserId} from "./owner-id-allocator-v1.mjs";
import {deriveCandidateOwnerId,normalizeNewLoginId} from "./identity-credential-policy-v2.mjs";
import {assertFirebaseAuthUidDocumentId,assertProvisioningRequestId} from "./user-account-actor-binding.mjs";
const fail=()=>{throw new Error("IDENTITY_V2_UNVERIFIED");};
export function deriveStoredOwnerId({canonicalUserId,keyBytes}={}){
 if(typeof canonicalUserId!=="string")fail();
 if(/^[a-z0-9]{4,24}$/.test(canonicalUserId)&&canonicalUserId===normalizeCanonicalUserId(canonicalUserId))return deriveOwnerUserIdV1({canonicalUserId,keyBytes});
 if(canonicalUserId!==normalizeNewLoginId(canonicalUserId))fail();
 return deriveCandidateOwnerId({loginId:canonicalUserId,keyBytes});
}
// Trusted transaction snapshot only. Query result sets must be acquired in same
// transaction by the eventual server adapter, never supplied by the browser.
// No Actor proof, token verification, or registration authority is inferred.
export function inspectCandidateIdentity({verifiedUid,keyBytes,documentsRoot,snapshot}={}){
 const uid=assertFirebaseAuthUidDocumentId(verifiedUid);
 if(typeof documentsRoot!=="string"||!/^projects\/[^/]+\/databases\/\(default\)\/documents$/.test(documentsRoot)||!snapshot)fail();
 const {account,crosswalk,request,canonicalMatches,uidMatches}=snapshot;
 const str=(d,k)=>d?.fields?.[k]?.stringValue;
 const id=str(account,"canonical_user_id");
 const owner=deriveStoredOwnerId({canonicalUserId:id,keyBytes});
 const accountName=documentsRoot+"/user_accounts/"+owner;
 const requestId=assertProvisioningRequestId(str(crosswalk,"provisioning_request_id"));
 if(account?.name!==accountName||crosswalk?.name!==documentsRoot+"/identity_crosswalks/"+uid||request?.name!==accountName+"/provisioning_requests/"+requestId)fail();
 if(str(account,"auth_uid")!==uid||str(crosswalk,"auth_uid")!==uid||str(request,"auth_uid")!==uid||
 [account,crosswalk,request].some(d=>str(d,"owner_user_id")!==owner)||
 str(request,"canonical_user_id")!==id||str(request,"request_id")!==requestId||
 str(account,"account_lifecycle_status")!=="ACTIVE"||str(request,"status")!=="COMPLETED")fail();
 if([canonicalMatches,uidMatches].some(list=>!Array.isArray(list)||list.length!==1||list[0]?.name!==accountName||
 str(list[0],"canonical_user_id")!==id||str(list[0],"auth_uid")!==uid||str(list[0],"owner_user_id")!==owner))fail();
 return Object.freeze({status:"IDENTITY_CANDIDATE_MATCH",ownerUserId:owner,actorProofRequired:true,writeAuthorized:false});
}
