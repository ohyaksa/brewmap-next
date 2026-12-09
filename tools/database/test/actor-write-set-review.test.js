import test from "node:test";
import assert from "node:assert/strict";
import {createUserAccountActorBindingAdapter} from "../src/user-account-actor-binding.mjs";
const uid="synthetic_owner", owner="usr1_"+Buffer.alloc(32,3).toString("base64url");
const root="projects/brewmap-next/databases/(default)/documents/";
const actor="local_synthetic";
const s=stringValue=>({stringValue});
function fixture({bound=false,foreign=false,extraField=false,changedUid=false}={}){
 const docs=new Map();
 const account={name:root+"user_accounts/"+owner,fields:{owner_user_id:s(owner),auth_uid:s(uid),canonical_user_id:s("testuser"),account_lifecycle_status:s("ACTIVE"),actor_id:bound?s(actor):{nullValue:null}}};
 docs.set(account.name,account);
 docs.set(root+"identity_crosswalks/"+uid,{name:root+"identity_crosswalks/"+uid,fields:{auth_uid:s(uid),owner_user_id:s(owner),provisioning_request_id:s("prv_12345678-1234-4123-8123-123456789abc"),created_at:{timestampValue:"2026-12-09T00:00:00Z"}}});
 if(bound||foreign)docs.set(root+"actors/"+actor,{name:root+"actors/"+actor,fields:{actor_id:s(actor),actor_type:s("person"),status:s("active")}});
 let calls=0,attemptedWrites=0;
 const client={async runTransaction(work){return {result:await work({
  async getDocument({documentPath}){return structuredClone(docs.get(root+documentPath)??null);},
  async runQuery(){return bound?[structuredClone(account)]:[];},
  stageWrite(){attemptedWrites++;throw Error("ACTUAL_WRITE_FORBIDDEN");}
 }),commit:null};}};
 const adapter=createUserAccountActorBindingAdapter({transactionClient:client,writeMode:"disabled",getAuthenticatedUid:async()=>changedUid&&++calls>1?"foreign":uid,
  locators:{userAccountsByActorIdQuery:()=>({collectionId:"user_accounts",structuredQuery:{from:[{collectionId:"user_accounts"}]}})},
  mappers:{userAccountFromDocument:d=>({ownerUserId:d.fields.owner_user_id?.stringValue,authUid:d.fields.auth_uid?.stringValue,canonicalUserId:d.fields.canonical_user_id?.stringValue,actorId:d.fields.actor_id?.stringValue??null,lifecycleStatus:d.fields.account_lifecycle_status?.stringValue}),
  actorMasterFromDocument:d=>({actorId:d.fields.actor_id?.stringValue,actorType:d.fields.actor_type?.stringValue,status:d.fields.status?.stringValue}),
  mapActorBindingUpdate:({accountDocumentName,actorId})=>({update:{name:accountDocumentName,fields:{actor_id:s(actorId),...(extraField?{unexpected:s("bad")}: {})}},updateMask:{fieldPaths:["actor_id"]}})}
 });
 return {adapter,docs,writes:()=>attemptedWrites};
}
const input={expectedAuthUid:uid,expectedOwnerUserId:owner,localActorId:actor,displayName:"Synthetic"};
const status=(status,plannedWriteCount=0)=>({status,writeCount:0,plannedWriteCount,executionEligible:false});
test("same existing binding logic reviews two exact documents with zero actual writes",async()=>{
 const f=fixture(),before=structuredClone(f.docs);
 assert.deepEqual(await f.adapter.reviewLocalActorBindingWriteSet(input),status("TWO_DOCUMENT_PLAN_REVIEW",2));
 await assert.rejects(f.adapter.ensureAndBindLocalActor(input),/LOCAL_ACTOR_CLOUD_CREATE_DISABLED/);
 assert.equal(f.writes(),0);assert.deepEqual(f.docs,before);
});
test("existing matching binding replay produces zero planned writes; orphan is blocked",async()=>{
 const f=fixture({bound:true});
 assert.deepEqual(await f.adapter.reviewLocalActorBindingWriteSet(input),status("ALREADY_BOUND_REVIEW"));
 const orphan=fixture({foreign:true});
 assert.deepEqual(await orphan.adapter.reviewLocalActorBindingWriteSet(input),status("BLOCKED"));
 assert.equal(f.writes()+orphan.writes(),0);
});
test("review rejects foreign owner, extra write fields and changed authenticated principal",async()=>{
 for(const [f,args] of [[fixture(),{...input,expectedOwnerUserId:"usr1_"+Buffer.alloc(32,8).toString("base64url")}],[fixture({extraField:true}),input],[fixture({changedUid:true}),input]]){
  const before=structuredClone(f.docs);assert.deepEqual(await f.adapter.reviewLocalActorBindingWriteSet(args),status("BLOCKED"));assert.equal(f.writes(),0);assert.deepEqual(f.docs,before);
 }
});
