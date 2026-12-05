import test from "node:test";
import assert from "node:assert/strict";
import {prepareExistingGoogleIntent,inspectExistingGoogleSnapshot} from "../src/existing-google-bootstrap-preflight.mjs";

const principal={uid:"synthetic_google_uid",signInProvider:"google.com",liveAccountVerified:true,disabled:false};
const adminIntent={uid:principal.uid,canonicalUserId:"TestUser",requestId:"prv_12345678-1234-4123-8123-123456789abc",authorized:true};
const keyBytes=Uint8Array.from({length:32},(_,i)=>i);
const input={principal,adminIntent,keyBytes};
const intent=prepareExistingGoogleIntent(input);
const documentsRoot="projects/demo-brewmap-next/databases/(default)/documents";
const tstamp={timestampValue:"2026-12-05T00:00:00Z"};
const s=stringValue=>({stringValue}),n={nullValue:null};
const path="user_accounts/"+intent.ownerUserId;
const doc=(p,fields)=>({name:documentsRoot+"/"+p,fields});
const assess=snapshot=>inspectExistingGoogleSnapshot({intent,documentsRoot,snapshot});
function fixture(){
 return {
 crosswalk:doc("identity_crosswalks/"+intent.uid,{auth_uid:s(intent.uid),owner_user_id:s(intent.ownerUserId),provisioning_request_id:s(intent.requestId),created_at:tstamp}),
 account:doc(path,{owner_user_id:s(intent.ownerUserId),canonical_user_id:s(intent.canonicalUserId),auth_uid:s(intent.uid),account_lifecycle_status:s("ACTIVE"),created_at:tstamp,updated_at:tstamp,actor_id:n,active_provisioning_request_id:n,provisioning_lease_owner_id:n,provisioning_lease_expires_at:n}),
 request:doc(path+"/provisioning_requests/"+intent.requestId,{request_id:s(intent.requestId),owner_user_id:s(intent.ownerUserId),canonical_user_id:s(intent.canonicalUserId),auth_uid:s(intent.uid),status:s("COMPLETED"),created_at:tstamp,updated_at:tstamp,completed_at:tstamp})
 };
}
test("verified existing Google principal and separate exact admin intent required",()=>{
 assert.equal(intent.canonicalUserId,"testuser");
 assert.equal(intent.uid,principal.uid);
 assert.equal(intent.ownerUserId,"usr1_4OOVjVGrn7wa6w93pgMQOYSPPR1fSJMRnh2ueiBpkdg");
 for(const p of [{...principal,disabled:true},{...principal,liveAccountVerified:false},{...principal,signInProvider:"password"},{...principal,uid:"bad/path"}])assert.throws(()=>prepareExistingGoogleIntent({...input,principal:p}));
 for(const a of [{...adminIntent,authorized:false},{...adminIntent,uid:"other"},{...adminIntent,requestId:"bad"},{...adminIntent,canonicalUserId:"x"}])assert.throws(()=>prepareExistingGoogleIntent({...input,adminIntent:a}));
});
test("confirmed missing records do not grant write authorization; unknown reads are rejected",()=>{
 assert.deepEqual(assess({crosswalk:null,account:null,request:null}),{status:"TARGET_RECORDS_MISSING",writeAuthorized:false});
 assert.throws(()=>assess({crosswalk:undefined,account:null,request:null}),/SNAPSHOT_UNVERIFIED/);
 for(const k of ["crosswalk","account","request"]){const f=fixture();f[k]=null;assert.equal(assess(f).status,"PARTIAL_OR_CONFLICT");}
});
test("exact existing identity preserves local Actor but does not certify ownership",()=>{
 const f=fixture();
 assert.deepEqual(assess(f),{status:"IDENTITY_RECORDS_MATCH",actorCheck:"NOT_BOUND",writeAuthorized:false});
 f.account.fields.actor_id=s("local_existing");
 assert.deepEqual(assess(f),{status:"IDENTITY_RECORDS_MATCH",actorCheck:"SEPARATE_PROOF_REQUIRED",writeAuthorized:false});
});
test("crosswalk, reverse UID, request identity, root, timestamp and Actor mismatch all fail closed",()=>{
 for(const mutate of [
 f=>f.crosswalk.fields.auth_uid=s("other"),f=>f.account.fields.auth_uid=s("other"),
 f=>f.request.fields.owner_user_id=s("other"),f=>f.request.fields.request_id=s("other"),
 f=>f.account.name=f.account.name.replace("demo-brewmap-next","different-project"),
 f=>f.crosswalk.fields.created_at=s("2026-12-05T00:00:00Z"),
 f=>f.account.fields.actor_id=s("unexpected")]){
  const f=fixture();mutate(f);assert.deepEqual(assess(f),{status:"PARTIAL_OR_CONFLICT",writeAuthorized:false});
 }
});
test("unresolved state or lock requires reconciliation even with exact identity",()=>{
 for(const mutate of [f=>f.account.fields.account_lifecycle_status=s("ACTIVATING"),f=>f.request.fields.status=s("RESPONSE_UNKNOWN"),f=>f.account.fields.active_provisioning_request_id=s(intent.requestId),f=>delete f.account.fields.provisioning_lease_expires_at]){
  const f=fixture();mutate(f);assert.deepEqual(assess(f),{status:"ACCOUNT_RECONCILIATION_REQUIRED",writeAuthorized:false});
 }
});
