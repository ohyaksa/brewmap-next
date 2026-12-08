// First Master Actor review only. No writer, production route or role grant.
import {createIsolatedActorAutoLinkReview} from "./actor-auto-link-review.mjs";
import {assertFirebaseAuthUidDocumentId} from "./user-account-actor-binding.mjs";
import {verifyLocalActorBackupPackage} from "./local-actor-backup-adapter.mjs";
const blocked=()=>Object.freeze({status:"BLOCKED",writeCount:0,executionEligible:false});
export function createIsolatedMasterFirstActorReview({mode,projectId,expectedMasterUid,transactionClient,binding,getVerifiedMasterPrincipal,readReviewedIntent}={}){
 if(mode!=="isolated_test"||projectId!=="demo-brewmap-next"||typeof getVerifiedMasterPrincipal!=="function"||typeof readReviewedIntent!=="function")throw Error("MASTER_FIRST_ACTOR_REVIEW_DISABLED");
 const expected=assertFirebaseAuthUidDocumentId(expectedMasterUid);
 // First binding cannot require an existing Actor role: separate trusted
 // enrollment authorization is mandatory and does not grant a runtime role.
 const principal=async()=>{
  const p=await getVerifiedMasterPrincipal();
  if(p?.uid!==expected||p.signInProvider!=="google.com"||p.liveAccountVerified!==true||p.disabled!==false||p.masterEnrollmentAuthorized!==true||p.mfaVerified!==true||p.recentAuthenticationVerified!==true)throw Error("MASTER_ENROLLMENT_UNVERIFIED");
  return {uid:p.uid,signInProvider:p.signInProvider,liveAccountVerified:true,disabled:false};
 };
 const review=createIsolatedActorAutoLinkReview({mode,projectId,transactionClient,binding,getVerifiedPrincipal:principal,readApprovedIntent:async({authUid,provider})=>{
  const i=await readReviewedIntent({authUid,provider});
  if(i?.approved!==true||i.authUid!==expected||i.provider!=="google.com"||i.kind!=="EXISTING_GOOGLE")return null;
  const intent={approved:true,authUid:expected,provider:"google.com",kind:"EXISTING_GOOGLE",ownerUserId:i.ownerUserId};
  const e=i.actorEvidence;
  if(e?.authUid!==expected||e.ownerUserId!==i.ownerUserId||e.inventoryReviewed!==true||e.ownershipVerified!==true||e.restoreDryRunVerified!==true)return intent;
  const proof=verifyLocalActorBackupPackage(e.backupPackage);
  if(!proof.valid)return intent;
  // Checksum validates package integrity, not ownership. The independent
  // trusted inventory/ownership/restore review above remains mandatory.
  if(e.kind==="EXISTING_LOCAL"&&typeof e.localActorId==="string"&&proof.localActorId===e.localActorId)intent.actorEvidence={authUid:expected,ownerUserId:i.ownerUserId,inventoryReviewed:true,ownershipVerified:true,backupVerified:true,kind:e.kind,localActorId:e.localActorId};
  if(e.kind==="NEW_ACTOR"&&e.noExistingActorVerified===true&&e.localActorId===null&&proof.localActorId===null)intent.actorEvidence={authUid:expected,ownerUserId:i.ownerUserId,inventoryReviewed:true,ownershipVerified:true,backupVerified:true,kind:e.kind,localActorId:null,noExistingActorVerified:true};
  return intent;
 }});
 return Object.freeze({async review(...args){if(args.length)return blocked();try{return await review.review();}catch{return blocked();}}});
}
