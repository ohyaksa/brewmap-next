import test from "node:test";
import assert from "node:assert/strict";
import {createIsolatedMemberIssuanceReview} from "../src/member-issuance-review.mjs";
import {deriveCandidateOwnerId} from "../src/identity-credential-policy-v2.mjs";
import {deriveOwnerUserIdV1} from "../src/owner-id-allocator-v1.mjs";
const master={uid:"synthetic_master",signInProvider:"google.com",liveAccountVerified:true,disabled:false,masterRoleVerified:true,emailVerified:true,authTime:Math.floor(Date.now()/1000),identityMappingVerified:true};
const keyBytes=Uint8Array.from({length:32},(_,i)=>i);
const absent={canonicalMatches:0,ownerMatches:0,aliasMatches:0,complete:true};
const input={userId:"커피AB",temporaryPassword:"123456"};
function fixture({principal=async()=>master,lookup=async()=>absent,...opts}={}){
 const calls=[];
 const service=createIsolatedMemberIssuanceReview({mode:"isolated_test",projectId:"demo-brewmap-next",masterUid:master.uid,keyBytes,getVerifiedMaster:principal,inspectIdentityConflicts:async v=>{calls.push(v);return lookup(v);},...opts});
 return {service,calls};
}
test("isolated issuance preflight maps new NFC Hangul ID to the same demo login alias without exposing password or internal identity",async()=>{
 const f=fixture(),r=await f.service.review({...input,userId:"커피".normalize("NFD")+"AB"});
 assert.deepEqual(r,{status:"READY_FOR_ISOLATED_ISSUANCE_REVIEW",writeAuthorized:false,writeCount:0});
 assert.deepEqual(f.calls,[{canonicalUserId:"커피ab",ownerUserId:deriveCandidateOwnerId({loginId:"커피ab",keyBytes}),internalAlias:"id-ecbba4ed94bc6162@brewmap.local"}]);
 assert.match(f.calls[0].ownerUserId,/^usr2_/);
 const g=fixture();await g.service.review({...input,userId:"TestUser"});
 assert.equal(g.calls[0].ownerUserId,deriveOwnerUserIdV1({canonicalUserId:"testuser",keyBytes}));
});
test("isolated issuance rejects non-Master, unverified email, stale authority and foreign UID before conflict scan",async()=>{
 for(const patch of [{uid:"other"},{signInProvider:"password"},{masterRoleVerified:false},{emailVerified:false},{authTime:Math.floor(Date.now()/1000)-601},{authTime:undefined},{authTime:Math.floor(Date.now()/1000)+1},{identityMappingVerified:false},{disabled:true}]){
  const f=fixture({principal:async()=>({...master,...patch})});
  assert.equal((await f.service.review(input)).status,"MASTER_VERIFICATION_REQUIRED");
  assert.equal(f.calls.length,0);
 }
 let n=0;const f=fixture({principal:async()=>++n===1?master:{...master,uid:"other"}});
 assert.equal((await f.service.review(input)).status,"MASTER_VERIFICATION_REQUIRED");
});
test("isolated issuance accepts approved six to twelve character password and ID policy, no caller identity injection",async()=>{
 const f=fixture();
 for(const p of ["12345","1234567890123","",null,"\uD800".repeat(6)])assert.equal((await f.service.review({...input,temporaryPassword:p})).status,"INVALID_CREDENTIAL_POLICY");
 for(const id of ["가","a".repeat(9),"커 피","ＡＢ","a@b","ㄱㅏ"])assert.equal((await f.service.review({...input,userId:id})).status,"INVALID_CREDENTIAL_POLICY");
 for(const extra of [{authUid:"other"},{ownerUserId:"fake"},{actorId:"fake"},{role:"MASTER"},{email:"fake"}])assert.equal((await f.service.review({...input,...extra})).status,"INVALID_REQUEST");
 assert.equal(f.calls.length,0);
 for(const pwd of ["123456","1234567","123456789012","Ab12!?","한글비밀번호","😀".repeat(6)])assert.equal((await f.service.review({...input,temporaryPassword:pwd})).status,"READY_FOR_ISOLATED_ISSUANCE_REVIEW");
});
test("isolated issuance never creates or adopts a duplicate or treats incomplete read as absence",async()=>{
 for(const patch of [{canonicalMatches:1},{ownerMatches:1},{aliasMatches:1}]){
  const f=fixture({lookup:async()=>({...absent,...patch})});assert.equal((await f.service.review(input)).status,"EXISTING_IDENTITY_REVIEW_REQUIRED");
 }
 for(const r of [{...absent,complete:false},{...absent,canonicalMatches:null},null]){
  const f=fixture({lookup:async()=>r});assert.equal((await f.service.review(input)).status,"IDENTITY_CHECK_UNVERIFIED");
 }
 assert.throws(()=>fixture({projectId:"brewmap-next"}),/MEMBER_ISSUANCE_REVIEW_DISABLED/);
});
