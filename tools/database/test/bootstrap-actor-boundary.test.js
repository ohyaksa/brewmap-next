import test from "node:test";
import assert from "node:assert/strict";
import {createGoogleAdoptionTransaction} from "../src/google-adoption-transaction.mjs";
import {createUserAccountActorBindingAdapter} from "../src/user-account-actor-binding.mjs";
const projectId="brewmap-next",root="projects/"+projectId+"/databases/(default)/documents/";
const uid="synthetic_auth_uid",canonicalUserId="testuser",requestId="prv_12345678-1234-4123-8123-123456789abc";
const keyBytes=Uint8Array.from({length:32},(_,i)=>i);
const input={principal:{uid,signInProvider:"google.com",liveAccountVerified:true,disabled:false},adminIntent:{uid,canonicalUserId,requestId,authorized:true}};
const s=stringValue=>({stringValue});
function fixture(){
 const documents=new Map(),commits=[];
 const client={async runTransaction(work){
  const pending=[];
  const tx={
   async getDocument({documentPath}){return structuredClone(documents.get(root+documentPath)??null);},
   async runQuery({collectionId,structuredQuery}){
    const filter=structuredQuery.where.fieldFilter;
    return structuredClone([...documents.values()].filter(d=>d.name.slice(root.length).split("/").length===2&&d.name.slice(root.length).split("/")[0]===collectionId&&d.fields[filter.field.fieldPath]?.stringValue===filter.value.stringValue));
   },
   stageWrite(w){pending.push(structuredClone(w));}
  };
  const result=await work(tx);
  for(const w of pending){assert.equal(w.currentDocument?.exists,false);assert.ok(!documents.has(w.update.name));}
  for(const w of pending)documents.set(w.update.name,w.update);
  if(pending.length)commits.push(pending);
  return {result,commit:pending.length?{}:null};
 }};
 const adoption=createGoogleAdoptionTransaction({client,projectId,keyBytes,now:()=>new Date("2026-12-06T00:00:00Z")});
 const binding=createUserAccountActorBindingAdapter({transactionClient:client,writeMode:"disabled",getAuthenticatedUid:async()=>uid,
  locators:{userAccountsByActorIdQuery:({actorId})=>({collectionId:"user_accounts",structuredQuery:{from:[{collectionId:"user_accounts"}],where:{fieldFilter:{field:{fieldPath:"actor_id"},op:"EQUAL",value:s(actorId)}}}})},
  mappers:{userAccountFromDocument:d=>({ownerUserId:d.fields.owner_user_id?.stringValue,canonicalUserId:d.fields.canonical_user_id?.stringValue,authUid:d.fields.auth_uid?.stringValue,actorId:d.fields.actor_id?.stringValue??null,lifecycleStatus:d.fields.account_lifecycle_status?.stringValue}),actorMasterFromDocument:d=>({actorId:d.fields.actor_id?.stringValue,actorType:d.fields.actor_type?.stringValue,status:d.fields.status?.stringValue}),mapActorBindingUpdate:()=>{throw Error("UNEXPECTED_WRITE");}}
 });
 return {documents,commits,client,adoption,binding};
}
test("fresh Google registration proves identity only, never ownership or Actor creation",async()=>{
 const f=fixture(),created=await f.adoption.adopt(input);
 assert.equal(created.status,"CREATED");assert.equal(f.documents.size,3);assert.equal(f.commits.length,1);
 const identity=(await f.client.runTransaction(tx=>f.binding.resolveIdentityMappingInTransaction({tx,authUid:uid}))).result;
 assert.equal(identity.identityMappingVerified,true);assert.equal(identity.actorIdCandidate,null);
 await assert.rejects(f.binding.resolveByAuthenticatedUid({authUid:uid}),/USER_ACCOUNT_ACTOR_BINDING_MISSING/);
 await assert.rejects(f.binding.ensureAndBindLocalActor({localActorId:"local_synthetic",displayName:"Synthetic"}),/LOCAL_ACTOR_CLOUD_CREATE_DISABLED/);
 await assert.rejects(f.binding.bindActorToUserAccount({ownerUserId:created.ownerUserId,actorId:"local_synthetic"}),/USER_ACCOUNT_ACTOR_WRITE_DISABLED/);
 const preflight=await f.adoption.preflight(input);assert.equal(preflight.status,"REPLAY");assert.equal(preflight.committed,false);
 assert.equal((await f.adoption.adopt(input)).status,"REPLAY");
 assert.equal(f.documents.size,3);assert.equal(f.commits.length,1);
});
test("Actor resolution rejects missing, inactive and duplicate bindings; only exact active unique person passes",async()=>{
 const f=fixture(),r=await f.adoption.adopt(input),account=f.documents.get(root+"user_accounts/"+r.ownerUserId);
 const actor="local_synthetic";account.fields.actor_id=s(actor);
 await assert.rejects(f.binding.resolveByAuthenticatedUid({authUid:uid}),/ACTOR_MASTER_NOT_FOUND/);
 const actorDoc={name:root+"actors/"+actor,fields:{actor_id:s(actor),actor_type:s("person"),status:s("inactive")}};
 f.documents.set(actorDoc.name,actorDoc);
 await assert.rejects(f.binding.resolveByAuthenticatedUid({authUid:uid}),/ACTOR_STATUS_UNVERIFIED/);
 actorDoc.fields.status=s("active");
 const other=structuredClone(account),otherId="usr1_"+Buffer.alloc(32,9).toString("base64url");other.name=root+"user_accounts/"+otherId;other.fields.owner_user_id=s(otherId);
 f.documents.set(other.name,other);
 await assert.rejects(f.binding.resolveByAuthenticatedUid({authUid:uid}),/USER_ACCOUNT_ACTOR_BINDING_NOT_UNIQUE/);
 f.documents.delete(other.name);
 const result=(await f.binding.resolveByAuthenticatedUid({authUid:uid})).result;
 assert.equal(result.ownerActorId,actor);assert.equal(result.oneToOneVerified,true);assert.equal(result.actorOwnershipVerified,true);
 assert.equal(f.commits.length,1);
});

import {createIsolatedActorAutoLinkReview} from "../src/actor-auto-link-review.mjs";
function reviewFixture(f,opts={}){
 const readPrincipal=opts.getVerifiedPrincipal??(async()=>({...input.principal}));
 const intent=opts.intent??null;
 return createIsolatedActorAutoLinkReview({mode:"isolated_test",projectId:"demo-brewmap-next",transactionClient:f.client,binding:f.binding,getVerifiedPrincipal:readPrincipal,readApprovedIntent:async()=>intent,...opts.overrides});
}
const masterIntent=ownerUserId=>({approved:true,authUid:uid,provider:"google.com",kind:"EXISTING_GOOGLE",ownerUserId});
const evidence=ownerUserId=>({authUid:uid,ownerUserId,inventoryReviewed:true,backupVerified:true,ownershipVerified:true,kind:"EXISTING_LOCAL",localActorId:"local_existing_001"});
test("B auto-link review never creates an account on Google login; only approved preflight is offered",async()=>{
 const f=fixture();
 assert.equal((await reviewFixture(f).review()).status,"BLOCKED");
 assert.equal((await reviewFixture(f,{intent:masterIntent(null)}).review()).status,"ACCOUNT_PREFLIGHT_REQUIRED");
 assert.equal((await reviewFixture(f,{intent:{...masterIntent(null),authUid:"foreign"}}).review()).status,"BLOCKED");
 await assert.rejects(reviewFixture(f).review({actorId:"local_forged"}),/AUTO_LINK_REVIEW_NO_CLIENT_INPUT/);
 assert.throws(()=>reviewFixture(f,{overrides:{projectId:"brewmap-next"}}),/AUTO_LINK_REVIEW_DISABLED/);
 assert.equal(f.documents.size,0);assert.equal(f.commits.length,0);
});
test("B auto-link review requires actual approved continuity evidence, not just an account or an empty browser",async()=>{
 const f=fixture(),r=await f.adoption.adopt(input),before=structuredClone(f.documents);
 const intent=masterIntent(r.ownerUserId);
 assert.equal((await reviewFixture(f,{intent}).review()).status,"ACTOR_EVIDENCE_REQUIRED");
 assert.equal((await reviewFixture(f,{intent:{...intent,actorEvidence:{...evidence(r.ownerUserId),ownershipVerified:false}}}).review()).status,"ACTOR_EVIDENCE_REQUIRED");
 assert.equal((await reviewFixture(f,{intent:{...intent,actorEvidence:evidence(r.ownerUserId)}}).review()).status,"PRESERVE_LOCAL_ACTOR_LINK_REVIEW");
 assert.equal((await reviewFixture(f,{intent:{...intent,actorEvidence:{...evidence(r.ownerUserId),kind:"NEW_ACTOR",localActorId:null,noExistingActorVerified:false}}}).review()).status,"ACTOR_EVIDENCE_REQUIRED");
 assert.equal((await reviewFixture(f,{intent:{...intent,actorEvidence:{...evidence(r.ownerUserId),kind:"NEW_ACTOR",localActorId:null,noExistingActorVerified:true}}}).review()).status,"FIRST_ACTOR_ISSUANCE_REVIEW");
 assert.deepEqual(f.documents,before);assert.equal(f.commits.length,1);
});
test("B auto-link review preserves existing verified Actor on repeated login, blocks orphan, duplicates and changed Auth scope",async()=>{
 const f=fixture(),r=await f.adoption.adopt(input),a=f.documents.get(root+"user_accounts/"+r.ownerUserId);
 const actor="local_existing_001",intent={...masterIntent(r.ownerUserId),actorEvidence:evidence(r.ownerUserId)};
 const doc={name:root+"actors/"+actor,fields:{actor_id:s(actor),actor_type:s("person"),status:s("active")}};
 f.documents.set(doc.name,doc);
 assert.equal((await reviewFixture(f,{intent}).review()).status,"BLOCKED");
 a.fields.actor_id=s(actor);
 assert.equal((await reviewFixture(f).review()).status,"LINK_VERIFIED");
 assert.equal((await reviewFixture(f).review()).status,"LINK_VERIFIED");
 let count=0;
 assert.equal((await reviewFixture(f,{getVerifiedPrincipal:async()=>({...input.principal,uid:++count===1?uid:"foreign"})}).review()).status,"BLOCKED");
 doc.fields.status=s("inactive");
 assert.equal((await reviewFixture(f).review()).status,"BLOCKED");
 doc.fields.status=s("active");
 a.fields.account_lifecycle_status=s("SUSPENDED");
 assert.equal((await reviewFixture(f).review()).status,"BLOCKED");
 assert.equal(f.commits.length,1);
});
test("B review keeps password enrollment behind administrator approval, never treats Google intent as password authority",async()=>{
 const f=fixture(),principal=async()=>({...input.principal,signInProvider:"password"});
 assert.equal((await reviewFixture(f,{getVerifiedPrincipal:principal,intent:masterIntent(null)}).review()).status,"BLOCKED");
 assert.equal((await reviewFixture(f,{getVerifiedPrincipal:principal,intent:{approved:true,authUid:uid,provider:"password",kind:"ADMIN_ISSUED"}}).review()).status,"ACCOUNT_PREFLIGHT_REQUIRED");
 assert.equal(f.documents.size,0);assert.equal(f.commits.length,0);
});

import {createIsolatedMasterFirstActorReview} from "../src/master-first-actor-review.mjs";
import {createLocalActorBackupPackage} from "../src/local-actor-backup-adapter.mjs";
test("first Master read-only review verifies exact enrollment proof, backup integrity and continuity without writes",async()=>{
 const f=fixture(),r=await f.adoption.adopt(input),before=structuredClone(f.documents);
 const master={...input.principal,masterEnrollmentAuthorized:true,mfaVerified:true,recentAuthenticationVerified:true};
 const snapshot={schema_version:1,actor:{local_actor_id:"local_existing_001",display_name:"Synthetic Master",created_at:"2026-12-08T00:00:00.000Z"}};
 const backupPackage=createLocalActorBackupPackage({localActorStore:{exportSnapshot:()=>snapshot,restoreSnapshot:()=>{throw Error("UNEXPECTED_RESTORE");}},createdAt:"2026-12-08T00:00:00.000Z",backupId:"synthetic-master-review"});
 const actorEvidence={...evidence(r.ownerUserId),restoreDryRunVerified:true,backupPackage};
 const intent={...masterIntent(r.ownerUserId),actorEvidence};
 const config={mode:"isolated_test",projectId:"demo-brewmap-next",expectedMasterUid:uid,transactionClient:f.client,binding:f.binding,getVerifiedMasterPrincipal:async()=>master,readReviewedIntent:async()=>intent};
 const review=createIsolatedMasterFirstActorReview(config);
 assert.deepEqual(await review.review(),{status:"PRESERVE_LOCAL_ACTOR_LINK_REVIEW",writeCount:0,executionEligible:false});
 assert.equal((await review.review({actorId:"local_injected"})).status,"BLOCKED");
 for(const altered of [{...master,uid:"foreign"},{...master,mfaVerified:false},{...master,masterEnrollmentAuthorized:false},{...master,recentAuthenticationVerified:false}])assert.equal((await createIsolatedMasterFirstActorReview({...config,getVerifiedMasterPrincipal:async()=>altered}).review()).status,"BLOCKED");
 for(const changed of [{...actorEvidence,ownershipVerified:false},{...actorEvidence,restoreDryRunVerified:false},{...actorEvidence,localActorId:"local_wrong"},{...actorEvidence,backupPackage:{...backupPackage,payload:{}}},{...actorEvidence,kind:"NEW_ACTOR",localActorId:null,noExistingActorVerified:true}]){
  assert.equal((await createIsolatedMasterFirstActorReview({...config,readReviewedIntent:async()=>({...intent,actorEvidence:changed})}).review()).status,"ACTOR_EVIDENCE_REQUIRED");
 }
 let reads=0;
 assert.equal((await createIsolatedMasterFirstActorReview({...config,getVerifiedMasterPrincipal:async()=>({...master,mfaVerified:++reads===1})}).review()).status,"BLOCKED");
 assert.throws(()=>createIsolatedMasterFirstActorReview({...config,projectId:"brewmap-next"}),/MASTER_FIRST_ACTOR_REVIEW_DISABLED/);
 assert.deepEqual(f.documents,before);assert.equal(f.commits.length,1);
});
