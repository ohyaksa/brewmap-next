import test from "node:test";
import assert from "node:assert/strict";
import {reviewFirstActorPreparation as review} from "../src/first-actor-preparation.mjs";
import {createLocalActorBackupPackage} from "../src/local-actor-backup-adapter.mjs";
const uid="synthetic_master",owner="usr1_"+Buffer.alloc(32,3).toString("base64url");
const empty={schema_version:1,actor:null};
const existing={schema_version:1,actor:{local_actor_id:"local_synthetic",display_name:"Synthetic",created_at:"2026-12-09T00:00:00.000Z"}};
function fixture(snapshot=empty){
 const backupPackage=createLocalActorBackupPackage({localActorStore:{exportSnapshot:()=>snapshot,restoreSnapshot:()=>{throw Error("UNEXPECTED_WRITE");}}});
 return {expectedAuthUid:uid,expectedOwnerUserId:owner,identity:{authUid:uid,ownerUserId:owner,identityMappingVerified:true,accountLifecycleStatus:"ACTIVE",actorIdCandidate:null},
 principal:{uid,signInProvider:"google.com",liveAccountVerified:true,disabled:false,masterEnrollmentAuthorized:true,mfaVerified:true,recentAuthenticationVerified:true},
 reviewedIntent:{approved:true,authUid:uid,ownerUserId:owner,provider:"google.com",kind:"EXISTING_GOOGLE",inventoryReviewed:true,ownershipVerified:true,actorKind:"NEW_ACTOR",noExistingActorVerified:true,localActorId:null},
 backupPackage,currentSnapshot:snapshot,validateRecord:()=>[{code:"UNREVIEWED_COLLECTION"}]};
}
function check(input,status){assert.deepEqual(review(input),{status,writeCount:0,executionEligible:false});}
test("preparation reports only candidate and never grants authority or exposes identities",()=>{
 const f=fixture(),before=structuredClone(f.currentSnapshot);
 check(f,"FIRST_ACTOR_ISSUANCE_CANDIDATE");assert.deepEqual(f.currentSnapshot,before);
 check({...f,principal:{...f.principal,mfaVerified:false}},"AUTHORITY_EVIDENCE_REQUIRED");
 check({...f,principal:{...f.principal,uid:"foreign"}},"AUTHORITY_EVIDENCE_REQUIRED");
 check({...f,identity:{...f.identity,ownerUserId:"foreign"}},"IDENTITY_EVIDENCE_REQUIRED");
 check({...f,identity:{...f.identity,actorIdCandidate:"local_other"}},"EXISTING_BINDING_REVIEW_REQUIRED");
});
test("missing inventory and backup cannot be replaced by empty browser",()=>{
 const f=fixture();
 check({...f,reviewedIntent:{...f.reviewedIntent,inventoryReviewed:false}},"INVENTORY_EVIDENCE_REQUIRED");
 check({...f,reviewedIntent:{...f.reviewedIntent,noExistingActorVerified:false}},"ACTOR_EVIDENCE_REQUIRED");
 check({...f,backupPackage:null},"BACKUP_REVIEW_REQUIRED");
 const tampered=structuredClone(f.backupPackage);tampered.payload.created_at="2026-01-01T00:00:00Z";
 check({...f,backupPackage:tampered},"BACKUP_REVIEW_REQUIRED");
});
test("existing actor identity must be preserved and conflict dry run rejects replacement",()=>{
 const f=fixture(existing);
 const intent={...f.reviewedIntent,actorKind:"EXISTING_LOCAL",localActorId:"local_synthetic"};
 check({...f,reviewedIntent:intent},"PRESERVE_LOCAL_ACTOR_CANDIDATE");
 check({...f,reviewedIntent:{...intent,localActorId:"local_wrong"}},"ACTOR_EVIDENCE_REQUIRED");
 check(f,"ACTOR_EVIDENCE_REQUIRED");
 check({...f,currentSnapshot:{...existing,actor:{...existing.actor,local_actor_id:"local_other"}},reviewedIntent:intent},"BACKUP_REVIEW_REQUIRED");
});
