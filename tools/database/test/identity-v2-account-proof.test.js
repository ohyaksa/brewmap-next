import test from "node:test";
import assert from "node:assert/strict";
import {deriveStoredOwnerId,inspectCandidateIdentity} from "../src/identity-v2-account-proof.mjs";
const keyBytes=Uint8Array.from({length:32},(_,i)=>i),verifiedUid="test_uid",documentsRoot="projects/demo-brewmap-next/databases/(default)/documents";
const requestId="prv_12345678-1234-4123-8123-123456789abc";
function fixture(id){
 const owner=deriveStoredOwnerId({canonicalUserId:id,keyBytes}),name=documentsRoot+"/user_accounts/"+owner;
 const doc=(name,fields)=>({name,fields:Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,{stringValue:v}]))});
 const common={auth_uid:verifiedUid,owner_user_id:owner};
 const account=doc(name,{...common,canonical_user_id:id,account_lifecycle_status:"ACTIVE"});
 return {account,crosswalk:doc(documentsRoot+"/identity_crosswalks/"+verifiedUid,{...common,provisioning_request_id:requestId}),request:doc(name+"/provisioning_requests/"+requestId,{...common,canonical_user_id:id,request_id:requestId,status:"COMPLETED"}),canonicalMatches:[account],uidMatches:[account]};
}
const inspect=snapshot=>inspectCandidateIdentity({verifiedUid,keyBytes,documentsRoot,snapshot});
test("legacy and new identity candidates both require separate Actor proof",()=>{
 for(const id of ["a".repeat(24),"testuser","커피","ab","12"]){
  const r=inspect(fixture(id));assert.equal(r.ownerUserId,deriveStoredOwnerId({canonicalUserId:id,keyBytes}));assert.equal(r.actorProofRequired,true);assert.equal(r.writeAuthorized,false);
 }
});
test("duplicate, unknown lookup, wrong UID and request mismatch fail closed",()=>{
 for(const mutate of [s=>s.canonicalMatches.push(s.account),s=>s.uidMatches=[],s=>delete s.canonicalMatches,s=>s.crosswalk.fields.auth_uid.stringValue="other",s=>s.request.fields.canonical_user_id.stringValue="other",s=>s.account.fields.account_lifecycle_status.stringValue="PENDING_ACTIVATION",s=>s.account.name=s.account.name.replace("demo-brewmap-next","other")]){
  const s=fixture("커피");mutate(s);assert.throws(()=>inspect(s));
 }
});
test("stored ID must be exactly canonical and legacy namespace remains stable",()=>{
 for(const id of ["Coffee","커피".normalize("NFD"),"a","가".repeat(9),"abcd\n"])assert.throws(()=>deriveStoredOwnerId({canonicalUserId:id,keyBytes}));
 assert.match(deriveStoredOwnerId({canonicalUserId:"testuser",keyBytes}),/^usr1_/);
 assert.match(deriveStoredOwnerId({canonicalUserId:"커피",keyBytes}),/^usr2_/);
});
