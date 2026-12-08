// Isolated member issuance preflight: no Auth or Firestore writer.
// Trusted server dependencies must provide exact principal verification and
// a read-only conflict scan. This is not a production enrollment endpoint.
import {normalizeNewLoginId,validateNewPassword,deriveCandidateOwnerId} from "./identity-credential-policy-v2.mjs";
import {assertFirebaseAuthUidDocumentId} from "./user-account-actor-binding.mjs";
const status=s=>Object.freeze({status:s,writeAuthorized:false,writeCount:0});
const keys=(v,w)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join(",")===w.sort().join(",");
export function createIsolatedMemberIssuanceReview({mode,projectId,masterUid,keyBytes,getVerifiedMaster,inspectIdentityConflicts}={}){
 if(mode!=="isolated_test"||projectId!=="demo-brewmap-next"||typeof getVerifiedMaster!=="function"||typeof inspectIdentityConflicts!=="function"||!(keyBytes instanceof Uint8Array)||keyBytes.byteLength!==32)throw Error("MEMBER_ISSUANCE_REVIEW_DISABLED");
 const uid=assertFirebaseAuthUidDocumentId(masterUid),key=Uint8Array.from(keyBytes);
 const trusted=p=>p?.uid===uid&&p.signInProvider==="google.com"&&p.liveAccountVerified===true&&p.disabled===false&&p.masterRoleVerified===true&&p.mfaVerified===true&&p.recentAuthenticationVerified===true&&p.actorOwnershipVerified===true;
 async function review(input){
  if(!keys(input,["userId","temporaryPassword"]))return status("INVALID_REQUEST");
  try{
   if(!trusted(await getVerifiedMaster()))return status("MASTER_VERIFICATION_REQUIRED");
   let canonicalUserId;
   try{
    canonicalUserId=normalizeNewLoginId(input.userId);
    validateNewPassword(input.temporaryPassword);
    // Current new-enrollment password policy counts Unicode code points.
    // The historical writer uses UTF-16 length; supplementary characters
    // therefore require separate alignment before issuance is wired.
    if(input.temporaryPassword.length!==6||Array.from(input.temporaryPassword).length!==6)throw Error("INITIAL_PASSWORD");
   }catch{return status("INVALID_CREDENTIAL_POLICY");}
   const ownerUserId=deriveCandidateOwnerId({loginId:canonicalUserId,keyBytes:key});
   const internalAlias="id-"+Buffer.from(canonicalUserId,"utf8").toString("hex")+"@brewmap.local";
   // No credentials go to the lookup port, and no internal alias/ID leaks to UI.
   const check=Object.freeze({canonicalUserId,ownerUserId,internalAlias});
   const r=await inspectIdentityConflicts(check);
   if(!trusted(await getVerifiedMaster()))return status("MASTER_VERIFICATION_REQUIRED");
   if(!keys(r,["canonicalMatches","ownerMatches","aliasMatches","complete"])||r.complete!==true||
      ![r.canonicalMatches,r.ownerMatches,r.aliasMatches].every(v=>Number.isSafeInteger(v)&&v>=0))return status("IDENTITY_CHECK_UNVERIFIED");
   if(r.canonicalMatches||r.ownerMatches||r.aliasMatches)return status("EXISTING_IDENTITY_REVIEW_REQUIRED");
   // A read-only preflight is advisory; final transaction must recheck
   // uniqueness, preserve an existing owner ID, and retain request fencing.
   return status("READY_FOR_ISOLATED_ISSUANCE_REVIEW");
  }catch{return status("IDENTITY_CHECK_UNVERIFIED");}
 }
 return Object.freeze({review});
}
