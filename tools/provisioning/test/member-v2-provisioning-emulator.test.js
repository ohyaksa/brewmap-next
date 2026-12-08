import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID,randomBytes} from "node:crypto";
import {Firestore,FieldValue,Timestamp} from "@google-cloud/firestore";
import {initializeApp,deleteApp} from "firebase-admin/app";
import {getAuth} from "firebase-admin/auth";
import {createFirestoreProvisioningRepository} from "../src/firestore-provisioning-repository.js";
import {createProvisioningOrchestrator} from "../src/provisioning-orchestrator.js";
import {createFirebaseAdminAuthProvisioningAdapter} from "../src/firebase-admin-auth-adapter.js";
import {deriveProvisioningAuthUid} from "../src/identity.js";
import {deriveCandidateOwnerId} from "../../database/src/identity-credential-policy-v2.mjs";

test("isolated Hangul member T0–T3 issuance uses real Auth and Firestore, preserves UID, rejects duplicate",async()=>{
 const project="demo-brewmap-next",local=/^(127\.0\.0\.1|localhost):\d+$/;
 assert.equal(process.env.GCLOUD_PROJECT,project);
 assert.ok(local.test(process.env.FIRESTORE_EMULATOR_HOST??"")&&local.test(process.env.FIREBASE_AUTH_EMULATOR_HOST??""));
 const app=initializeApp({projectId:project},"member-v2-"+randomUUID());
 const auth=getAuth(app),firestore=new Firestore({projectId:project,ssl:false});
 const keyBytes=Uint8Array.from({length:32},(_,i)=>i),isolatedV2={mode:"isolated_test",keyBytes};
 const canonical="커피"+randomBytes(3).toString("hex"),owner=deriveCandidateOwnerId({loginId:canonical,keyBytes});
 const alias="id-"+Buffer.from(canonical,"utf8").toString("hex")+"@brewmap.local";
 const requestId="prv_"+randomUUID(),uid=deriveProvisioningAuthUid(requestId),otherRequest="prv_"+randomUUID(),otherUid=deriveProvisioningAuthUid(otherRequest);
 const account=firestore.doc("user_accounts/"+owner),receipt=account.collection("provisioning_requests").doc(requestId),cross=firestore.doc("identity_crosswalks/"+uid);
 const adapter=createFirebaseAdminAuthProvisioningAdapter({auth});
 const verify=async({authUid,internalAlias})=>{
  const u=await adapter.getUserByUid(authUid);
  return {verified:u?.uid===authUid&&u?.email===internalAlias,authUid:u?.uid,email:u?.email,disabled:u?.disabled,enabled:u?.disabled===false};
 };
 const repo=createFirestoreProvisioningRepository({firestore,isolatedV2,timestampFromMillis:ms=>Timestamp.fromMillis(ms),serverTimestamp:()=>FieldValue.serverTimestamp(),now:()=>Date.now(),verifyAuthUidForRequest:verify,verifyAuthEnabled:verify});
 let creates=0;
 const orch=createProvisioningOrchestrator({repository:repo,isolatedV2,ownerIdAllocator:{allocate:({canonicalUserId})=>deriveCandidateOwnerId({loginId:canonicalUserId,keyBytes})},aliasResolver:{resolve:({canonicalUserId})=>"id-"+Buffer.from(canonicalUserId,"utf8").toString("hex")+"@brewmap.local"},authAdmin:{...adapter,async createUser(input){creates++;const result=await adapter.createUser(input);throw Error("synthetic lost create response");}},masterAuth:{async assertMasterMfa({actorId,proof}){assert.equal(actorId,"synthetic-master");assert.equal(proof,"emulator-only");}}});
 const input={userId:canonical.normalize("NFD").toUpperCase(),actorId:"synthetic-master",mfaProof:"emulator-only",temporaryPassword:"123456",requestId};
 try{
  await assert.rejects(repo.createOrReadRequest({ownerUserId:"usr2_"+"A".repeat(43),canonicalUserId:canonical,internalAlias:alias,requestId}),/V2_OWNER_HMAC_MISMATCH/);
  await assert.rejects(orch.provision({...input,mfaProof:"wrong"}),/MASTER_MFA_REQUIRED/);
  assert.equal((await account.get()).exists,false);
  const first=await orch.provision(input);assert.equal(first.status,"COMPLETED");assert.equal(first.replay,false);
  assert.equal(creates,1);
  assert.deepEqual(await adapter.getUserByUid(uid),{uid,email:alias,disabled:false});
  const a=(await account.get()).data(),c=(await cross.get()).data(),r=(await receipt.get()).data();
  assert.equal(a.owner_user_id,owner);assert.match(owner,/^usr2_/);assert.equal(a.canonical_user_id,canonical);assert.equal(a.auth_uid,uid);assert.equal(a.actor_id,null);assert.equal(a.account_lifecycle_status,"ACTIVE");
  assert.equal(c.owner_user_id,owner);assert.equal(c.provisioning_request_id,requestId);assert.equal(r.status,"COMPLETED");
  assert.equal((await orch.provision(input)).replay,true);
  await assert.rejects(orch.provision({...input,requestId:otherRequest}),/ACCOUNT_ALREADY_LINKED/);
  assert.equal(creates,1);assert.equal(await adapter.getUserByUid(otherUid),null);
  assert.deepEqual((await account.get()).data(),a);
  console.log("MEMBER_V2_ISSUANCE real_auth=PASS firestore=PASS hmac=PASS replay=PASS lost_auth_create=PASS duplicate=BLOCKED actor_pending=PASS");
 }finally{
  for(const id of [uid,otherUid])try{await auth.deleteUser(id);}catch(e){if(e?.code!=="auth/user-not-found")throw e;}
  await firestore.recursiveDelete(account);await cross.delete();await firestore.doc("identity_crosswalks/"+otherUid).delete();await firestore.terminate();await deleteApp(app);
 }
});
