import test from "node:test";
import assert from "node:assert/strict";
import {masterManagementAuthorized} from "../src/master-management-authorization.mjs";
test("Google MASTER recent-auth threshold, list privilege and fail-closed identity checks",()=>{
 const nowMs=1800000000000,authTime=nowMs/1000,uid="synthetic-master";
 const p={uid,signInProvider:"google.com",emailVerified:true,liveAccountVerified:true,disabled:false,masterRoleVerified:true,identityMappingVerified:true,authTime,mfaVerified:false};
 const sensitive={sensitive:true,nowMs};
 assert.equal(masterManagementAuthorized(p,uid,sensitive),true);
 assert.equal(masterManagementAuthorized({...p,authTime:authTime-600},uid,sensitive),true);
 for(const time of [authTime-601,authTime+1,undefined,null,NaN,""+authTime])assert.equal(masterManagementAuthorized({...p,authTime:time},uid,sensitive),false);
 assert.equal(masterManagementAuthorized({...p,authTime:authTime-86400},uid,{nowMs}),true);
 for(const change of [{uid:"other"},{signInProvider:"password"},{emailVerified:false},{liveAccountVerified:false},{disabled:true},{masterRoleVerified:false},{identityMappingVerified:false}]){
  assert.equal(masterManagementAuthorized({...p,...change},uid,{nowMs}),false);
  assert.equal(masterManagementAuthorized({...p,...change},uid,sensitive),false);
 }
});
