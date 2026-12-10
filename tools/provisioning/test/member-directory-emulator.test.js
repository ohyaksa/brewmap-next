import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID,randomBytes} from "node:crypto";
import {Firestore,Timestamp} from "@google-cloud/firestore";
import {initializeApp,deleteApp} from "firebase-admin/app";
import {getAuth} from "firebase-admin/auth";
import {deriveCandidateOwnerId} from "../../database/src/identity-credential-policy-v2.mjs";
import {createIsolatedMemberDirectory} from "../src/member-directory-emulator.js";
import {createIsolatedMemberLifecycle} from "../src/member-lifecycle-emulator.js";
test("isolated member directory reads real Firestore and Auth, exposes only member ID/status and manages accounts without Actor",async()=>{
 const project="demo-brewmap-next",local=/^(127\.0\.0\.1|localhost):\d+$/;
 assert.equal(process.env.GCLOUD_PROJECT,project);assert.ok(local.test(process.env.FIRESTORE_EMULATOR_HOST??"")&&local.test(process.env.FIREBASE_AUTH_EMULATOR_HOST??""));
 const app=initializeApp({projectId:project},"directory-"+randomUUID()),auth=getAuth(app),db=new Firestore({projectId:project,ssl:false});
 const keyBytes=Uint8Array.from({length:32},(_,i)=>255-i),masterUid="synthetic_master_"+randomUUID(),master={uid:masterUid,signInProvider:"google.com",liveAccountVerified:true,disabled:false,masterRoleVerified:true,emailVerified:true,authTime:Math.floor(Date.now()/1000),identityMappingVerified:true};
 const ids=["목록"+randomBytes(3).toString("hex"),"대기"+randomBytes(3).toString("hex")],fixtures=[];
 const config={mode:"isolated_test",auth,masterUid,keyBytes,getVerifiedMaster:async()=>master};
 const directory=createIsolatedMemberDirectory(config);
 try{
  for(const [index,id] of ids.entries()){
   const owner=deriveCandidateOwnerId({loginId:id,keyBytes}),requestId="prv_"+randomUUID(),uid="bma1_"+requestId.slice(4),alias="id-"+Buffer.from(id,"utf8").toString("hex")+"@brewmap.local",actorId="local_directory_"+randomUUID(),stamp=Timestamp.now();
   const account=db.doc("user_accounts/"+owner),request=account.collection("provisioning_requests").doc(requestId),cross=db.doc("identity_crosswalks/"+uid),actor=db.doc("actors/"+actorId);
   fixtures.push({id,owner,uid,account,request,cross,actor});
   await auth.createUser({uid,email:alias,password:"123456",disabled:index===0});
   await account.create({owner_user_id:owner,canonical_user_id:id,internal_alias:alias,auth_uid:uid,actor_id:index===0?actorId:null,account_lifecycle_status:"ACTIVE",active_provisioning_request_id:null,provisioning_lease_owner_id:null,provisioning_lease_expires_at:null,provisioning_lease_generation:1,created_at:stamp,updated_at:stamp});
   await request.create({request_id:requestId,owner_user_id:owner,canonical_user_id:id,status:"COMPLETED",auth_uid:uid,attempt_count:1,claim_generation:1,last_error_code:null,created_at:stamp,updated_at:stamp,completed_at:stamp});
   await cross.create({auth_uid:uid,owner_user_id:owner,provisioning_request_id:requestId,created_at:stamp});
   if(index===0)await actor.create({actor_id:actorId,actor_type:"person",display_name:id,status:"active",created_at:stamp});
  }
  const before=await Promise.all(fixtures.map(async f=>(await f.account.get()).data()));
  const list=await directory.list();
  assert.deepEqual(list.members.find(x=>x.userId===ids[0]),{userId:ids[0],status:"SUSPENDED"});
  assert.deepEqual(list.members.find(x=>x.userId===ids[1]),{userId:ids[1],status:"ACTIVE"});
  assert.ok(list.members.every(x=>Object.keys(x).sort().join(",")==="status,userId"));
  const p=await directory.resolveVerifiedTarget({canonicalUserId:ids[0],ownerUserId:fixtures[0].owner});
  assert.equal(p.authUid,fixtures[0].uid);assert.equal(p.accountUniquenessVerified,true);
  const unlinked=await directory.resolveVerifiedTarget({canonicalUserId:ids[1],ownerUserId:fixtures[1].owner});
  assert.equal(unlinked.authUid,fixtures[1].uid);assert.equal(unlinked.accountUniquenessVerified,true);
  const lifecycle=createIsolatedMemberLifecycle({...config,resolveVerifiedTarget:directory.resolveVerifiedTarget});
  assert.equal((await lifecycle.apply({action:"RESET_PASSWORD",userId:ids[1],temporaryPassword:"654321"})).status,"PASSWORD_RESET");
  assert.equal((await lifecycle.apply({action:"SUSPEND",userId:ids[1]})).status,"ACCOUNT_SUSPENDED");
  assert.equal((await auth.getUser(fixtures[1].uid)).disabled,true);
  assert.equal((await lifecycle.apply({action:"REACTIVATE",userId:ids[1]})).status,"ACCOUNT_REACTIVATED");
  assert.equal((await auth.getUser(fixtures[1].uid)).disabled,false);
  assert.equal((await fixtures[1].actor.get()).exists,false);
  const stale=createIsolatedMemberDirectory({...config,getVerifiedMaster:async()=>({...master,authTime:Math.floor(Date.now()/1000)-601,mfaVerified:false})});
  assert.deepEqual((await stale.list()).members,(await directory.list()).members);
  await assert.rejects(stale.resolveVerifiedTarget({canonicalUserId:ids[0],ownerUserId:fixtures[0].owner}),/MEMBER_DIRECTORY_UNVERIFIED/);
  await assert.rejects(createIsolatedMemberDirectory({...config,getVerifiedMaster:async()=>({...master,masterRoleVerified:false})}).list(),/MEMBER_DIRECTORY_UNVERIFIED/);
  await assert.rejects(directory.list({uid:"foreign"}),/DIRECTORY_NO_CLIENT_QUERY/);
  assert.deepEqual(await Promise.all(fixtures.map(async f=>(await f.account.get()).data())),before);
  console.log("MEMBER_DIRECTORY real_auth=PASS real_firestore=PASS limited_projection=PASS unlinked_target_management=PASS master_gate=PASS read_only=PASS");
 }finally{
  for(const f of fixtures){try{await auth.deleteUser(f.uid);}catch(e){if(e?.code!=="auth/user-not-found")throw e;}await f.actor.delete();await db.recursiveDelete(f.account);await f.cross.delete();}
  await db.terminate();await deleteApp(app);
 }
});
