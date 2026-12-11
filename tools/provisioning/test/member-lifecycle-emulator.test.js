import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID,randomBytes} from "node:crypto";
import {initializeApp,deleteApp} from "firebase-admin/app";
import {getAuth} from "firebase-admin/auth";
import {createIsolatedMemberLifecycle} from "../src/member-lifecycle-emulator.js";
import {deriveCandidateOwnerId} from "../../database/src/identity-credential-policy-v2.mjs";

test("isolated Master lifecycle operations preserve member UID and deny old credentials or disabled login",async()=>{
 const project="demo-brewmap-next";
 assert.equal(process.env.GCLOUD_PROJECT,project);
 assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST??"",/^(127\.0\.0\.1|localhost):\d+$/);
 const app=initializeApp({projectId:project},"member-lifecycle-"+randomUUID()),auth=getAuth(app);
 const id="관리"+randomBytes(3).toString("hex"),keyBytes=Uint8Array.from({length:32},(_,i)=>i),owner=deriveCandidateOwnerId({loginId:id,keyBytes}),alias="id-"+Buffer.from(id,"utf8").toString("hex")+"@brewmap.local",uid="synthetic_"+randomUUID(),masterUid="synthetic_master_"+randomUUID();
 const master={uid:masterUid,signInProvider:"google.com",liveAccountVerified:true,disabled:false,masterRoleVerified:true,emailVerified:true,authTime:Math.floor(Date.now()/1000),identityMappingVerified:true};
 const target=Object.freeze({canonicalUserId:id,ownerUserId:owner,internalAlias:alias,authUid:uid,lifecycleStatus:"ACTIVE",passwordAccountVerified:true,identityMappingVerified:true,accountUniquenessVerified:true,memberRoleVerified:true});
 const config={mode:"isolated_test",auth,masterUid,keyBytes,getVerifiedMaster:async()=>master,resolveVerifiedTarget:async v=>{assert.deepEqual(v,{canonicalUserId:id,ownerUserId:owner});return target;}};
 const api="http://"+process.env.FIREBASE_AUTH_EMULATOR_HOST+"/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key";
 const login=pwd=>fetch(api,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:alias,password:pwd,returnSecureToken:true}),redirect:"error"});
 const apply=(action,more={})=>service.apply({action,userId:id,...more});
 const service=createIsolatedMemberLifecycle(config);
 try{
  await auth.createUser({uid,email:alias,password:"123456",disabled:false});
  assert.ok((await login("123456")).ok);
  assert.equal((await createIsolatedMemberLifecycle({...config,getVerifiedMaster:async()=>({...master,authTime:Math.floor(Date.now()/1000)-601})}).apply({action:"SUSPEND",userId:id})).status,"MASTER_VERIFICATION_REQUIRED");
  assert.equal((await createIsolatedMemberLifecycle({...config,resolveVerifiedTarget:async()=>({...target,authUid:masterUid})}).apply({action:"SUSPEND",userId:id})).status,"TARGET_UNVERIFIED");
  assert.equal((await createIsolatedMemberLifecycle({...config,resolveVerifiedTarget:async()=>({...target,accountUniquenessVerified:false})}).apply({action:"RESET_PASSWORD",userId:id,temporaryPassword:"654321"})).status,"TARGET_UNVERIFIED");
  assert.equal((await apply("SUSPEND",{authUid:"other"})).status,"INVALID_REQUEST");
  assert.equal((await apply("RESET_PASSWORD",{temporaryPassword:"12345"})).status,"INVALID_CREDENTIAL_POLICY");
  assert.equal((await auth.getUser(uid)).disabled,false);
  assert.equal((await apply("RESET_PASSWORD",{temporaryPassword:"654321"})).status,"PASSWORD_RESET");
  assert.equal((await login("123456")).ok,false);
  const signed=await login("654321");assert.ok(signed.ok);assert.equal((await signed.json()).localId,uid);
  assert.equal((await apply("SUSPEND")).status,"ACCOUNT_SUSPENDED");
  assert.equal((await auth.getUser(uid)).disabled,true);
  assert.equal((await login("654321")).ok,false);
  assert.equal((await apply("RESET_PASSWORD",{temporaryPassword:"112233"})).status,"ACCOUNT_DISABLED");
  assert.equal((await apply("REACTIVATE")).status,"ACCOUNT_REACTIVATED");
  const restored=await login("654321");assert.ok(restored.ok);assert.equal((await restored.json()).localId,uid);
  assert.equal((await auth.getUser(uid)).email,alias);
  console.log("MEMBER_LIFECYCLE_EMULATOR reset=PASS old_password=BLOCKED suspended_login=BLOCKED reactivation=PASS uid_preserved=PASS unverified_master_target=BLOCKED");
 }finally{
  try{await auth.deleteUser(uid);}catch(e){if(e?.code!=="auth/user-not-found")throw e;}
  await deleteApp(app);
 }
});
