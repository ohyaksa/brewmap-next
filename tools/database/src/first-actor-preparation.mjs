// G01-G03: offline preparation only. Not an HTTP route, issuer, role grant,
// proof of authority, or production writer. All review inputs must be supplied
// by a trusted operator outside the browser. Never return real identifiers.
import {prepareLocalActorRestore} from "./local-actor-backup-adapter.mjs";
import {assertFirebaseAuthUidDocumentId,assertCanonicalOwnerUserId} from "./user-account-actor-binding.mjs";
const report=status=>Object.freeze({status,writeCount:0,executionEligible:false});
const localId=id=>typeof id==="string"&&/^local_[A-Za-z0-9_-]{1,144}$/.test(id);

export function reviewFirstActorPreparation({expectedAuthUid,expectedOwnerUserId,
  identity,reviewedIntent,principal,backupPackage,currentSnapshot,validateRecord}={}){
  try{
    const uid=assertFirebaseAuthUidDocumentId(expectedAuthUid);
    const owner=assertCanonicalOwnerUserId(expectedOwnerUserId);
    if(principal?.uid!==uid||principal.signInProvider!=="google.com"||
      principal.liveAccountVerified!==true||principal.disabled!==false||
      principal.masterEnrollmentAuthorized!==true||principal.mfaVerified!==true||
      principal.recentAuthenticationVerified!==true)return report("AUTHORITY_EVIDENCE_REQUIRED");
    if(identity?.authUid!==uid||identity.ownerUserId!==owner||
      identity.identityMappingVerified!==true||identity.accountLifecycleStatus!=="ACTIVE")
      return report("IDENTITY_EVIDENCE_REQUIRED");
    if(identity.actorIdCandidate!==null)return report("EXISTING_BINDING_REVIEW_REQUIRED");
    const e=reviewedIntent;
    if(e?.approved!==true||e.authUid!==uid||e.ownerUserId!==owner||
      e.provider!=="google.com"||e.kind!=="EXISTING_GOOGLE"||
      e.inventoryReviewed!==true||e.ownershipVerified!==true)
      return report("INVENTORY_EVIDENCE_REQUIRED");
    // Read-only store façade: no restore, ID issuance or storage access.
    const snapshot=structuredClone(currentSnapshot);
    const plan=prepareLocalActorRestore({backupPackage,
      localActorStore:{exportSnapshot:()=>structuredClone(snapshot),
        restoreSnapshot:()=>{throw Error("PREPARATION_RESTORE_FORBIDDEN");}},
      validateRecord});
    if(plan.status!=="READY_FOR_REVIEW"||plan.writeCount!==0)
      return report("BACKUP_REVIEW_REQUIRED");
    if(e.actorKind==="EXISTING_LOCAL"&&localId(e.localActorId)&&
      plan.localActorId===e.localActorId)
      return report("PRESERVE_LOCAL_ACTOR_CANDIDATE");
    if(e.actorKind==="NEW_ACTOR"&&e.noExistingActorVerified===true&&
      e.localActorId===null&&plan.localActorId===null&&snapshot.actor===null)
      return report("FIRST_ACTOR_ISSUANCE_CANDIDATE");
    return report("ACTOR_EVIDENCE_REQUIRED");
  }catch{return report("BLOCKED");}
}
