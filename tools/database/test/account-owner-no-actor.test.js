import test from "node:test";
import assert from "node:assert/strict";
import {createUserAccountActorBindingAdapter} from "../src/user-account-actor-binding.mjs";

const uid="test-account-uid";
const owner="usr1_"+"A".repeat(43);
const root="projects/demo-brewmap-next/databases/(default)/documents/";
function fixture({actorId=null,status="ACTIVE",accountUid=uid,omitCrosswalk=false,omitAccount=false,allowLegacyQuery=false,duplicate=false}={}){
 const docs={
  ["identity_crosswalks/"+uid]:omitCrosswalk?null:{name:root+"identity_crosswalks/"+uid,fields:{
   auth_uid:{stringValue:uid},owner_user_id:{stringValue:owner},
   provisioning_request_id:{stringValue:"prv_12345678-1234-4234-8234-123456789abc"},
   created_at:{timestampValue:"2026-12-10T00:00:00Z"}
  }},
  ["user_accounts/"+owner]:omitAccount?null:{name:root+"user_accounts/"+owner,fields:{
   auth_uid:{stringValue:accountUid},owner_user_id:{stringValue:owner},canonical_user_id:{stringValue:"member1"},
   account_lifecycle_status:{stringValue:status},actor_id:actorId===null?{nullValue:null}:{stringValue:actorId}
  }}
 };
 const calls=[];
 const forbidden=()=>{throw Error("ACTOR_ACCESS_OR_WRITE_FORBIDDEN");};
 const account=docs["user_accounts/"+owner];
 const tx={async getDocument({documentPath}){calls.push(documentPath);assert.ok(Object.hasOwn(docs,documentPath));return docs[documentPath];},
  runQuery:async q=>{if(!allowLegacyQuery)forbidden();assert.equal(q.collectionId,"user_accounts");assert.equal(q.structuredQuery.where.fieldFilter.value.stringValue,actorId);calls.push("legacy-account-query");return duplicate?[account,{...account,name:root+"user_accounts/other"}]:[account];},
  stageWrite:forbidden};
 const str=(d,k)=>d.fields[k]?.stringValue;
 const adapter=createUserAccountActorBindingAdapter({transactionClient:{runTransaction:forbidden},locators:{userAccountsByActorIdQuery:({actorId})=>{if(!allowLegacyQuery)forbidden();return {collectionId:"user_accounts",structuredQuery:{from:[{collectionId:"user_accounts"}],where:{fieldFilter:{field:{fieldPath:"actor_id"},op:"EQUAL",value:{stringValue:actorId}}}}};}},mappers:{
   userAccountFromDocument:d=>({ownerUserId:str(d,"owner_user_id"),authUid:str(d,"auth_uid"),canonicalUserId:str(d,"canonical_user_id"),lifecycleStatus:str(d,"account_lifecycle_status"),actorId:str(d,"actor_id")??null}),
   actorMasterFromDocument:forbidden,mapActorBindingUpdate:forbidden
 }});
 return {resolve:()=>adapter.resolveAccountOwnerInTransaction({tx,authUid:uid}),legacy:()=>adapter.resolveLegacyRecordOwnerInTransaction({tx,authUid:uid}),scope:()=>adapter.resolveAccountRecordScopeInTransaction({tx,authUid:uid}),calls};
}

test("active member without Actor receives verified account owner; only two reads",async()=>{
 const f=fixture();
 assert.deepEqual(await f.resolve(),{authUid:uid,ownerUserId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true});
 assert.deepEqual(f.calls,["identity_crosswalks/"+uid,"user_accounts/"+owner]);
});

test("existing legacy Actor binding does not change new owner proof or require Actor lookup",async()=>{
 const f=fixture({actorId:"legacy-actor"});
 assert.deepEqual(await f.resolve(),{authUid:uid,ownerUserId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true});
 assert.equal(f.calls.length,2);
});

test("account owner resolver rejects inactive accounts and mismatched UID",async()=>{
 await assert.rejects(fixture({status:"DISABLED"}).resolve(),/USER_ACCOUNT_NOT_ACTIVE/);
 await assert.rejects(fixture({accountUid:"other-uid"}).resolve(),/USER_ACCOUNT_AUTH_UID_MISMATCH/);
});

test("account owner resolver rejects missing crosswalk or account",async()=>{
 await assert.rejects(fixture({omitCrosswalk:true}).resolve(),/IDENTITY_CROSSWALK_NOT_FOUND/);
 await assert.rejects(fixture({omitAccount:true}).resolve(),/USER_ACCOUNT_NOT_FOUND/);
});

test("legacy read reference uses only the existing active account, not an Actor document or fabricated proof",async()=>{
 const f=fixture({actorId:"legacy-actor",allowLegacyQuery:true});
 assert.deepEqual(await f.legacy(),{authUid:uid,ownerUserId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true,legacyRecordOwnerId:"legacy-actor",legacyRecordReferenceVerified:true});
 assert.deepEqual(f.calls,["identity_crosswalks/"+uid,"user_accounts/"+owner,"legacy-account-query"]);
});
test("legacy read reference rejects missing, duplicate or inactive binding without Actor access",async()=>{
 await assert.rejects(fixture().legacy(),/LEGACY_RECORD_REFERENCE_UNAVAILABLE/);
 await assert.rejects(fixture({actorId:"legacy-actor",allowLegacyQuery:true,duplicate:true}).legacy(),/LEGACY_RECORD_REFERENCE_UNVERIFIED/);
 await assert.rejects(fixture({actorId:"legacy-actor",status:"DISABLED"}).legacy(),/USER_ACCOUNT_NOT_ACTIVE/);
 await assert.rejects(fixture({actorId:"legacy-actor",accountUid:"other"}).legacy(),/USER_ACCOUNT_AUTH_UID_MISMATCH/);
});

test("combined account scope has a null legacy reference for new users and verifies an existing reference only once",async()=>{
 const f=fixture();const p=await f.scope();assert.equal(p.ownerUserId,owner);assert.equal(p.legacyRecordOwnerId,null);assert.equal(p.legacyRecordReferenceVerified,false);assert.equal(f.calls.length,2);
 const g=fixture({actorId:"legacy-actor",allowLegacyQuery:true});const q=await g.scope();assert.equal(q.legacyRecordOwnerId,"legacy-actor");assert.equal(q.legacyRecordReferenceVerified,true);assert.equal(g.calls.length,3);
 await assert.rejects(fixture({actorId:"legacy-actor",allowLegacyQuery:true,duplicate:true}).scope(),/LEGACY_RECORD_REFERENCE_UNVERIFIED/);
});
