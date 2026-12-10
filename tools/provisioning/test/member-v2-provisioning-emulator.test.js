import {createIsolatedMasterHttpBoundary} from "../src/master-http-boundary-emulator.js";
import {createIsolatedMasterManagementPort} from "../src/master-management-port-emulator.js";
import {createIsolatedV2MemberActorConnection} from "../../database/src/user-account-actor-binding.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID,randomBytes} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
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
 const account=firestore.doc("user_accounts/"+owner),receipt=account.collection("provisioning_requests").doc(requestId),cross=firestore.doc("identity_crosswalks/"+uid),actorId="local_member_"+requestId.slice(4),actor=firestore.doc("actors/"+actorId);
 const adapter=createFirebaseAdminAuthProvisioningAdapter({auth});
 const verify=async({authUid,internalAlias})=>{
  const u=await adapter.getUserByUid(authUid);
  return {verified:u?.uid===authUid&&u?.email===internalAlias,authUid:u?.uid,email:u?.email,disabled:u?.disabled,enabled:u?.disabled===false};
 };
 const repo=createFirestoreProvisioningRepository({firestore,isolatedV2,timestampFromMillis:ms=>Timestamp.fromMillis(ms),serverTimestamp:()=>FieldValue.serverTimestamp(),now:()=>Date.now(),verifyAuthUidForRequest:verify,verifyAuthEnabled:verify});
 let creates=0,issuanceEnabled=true,issuanceAge=0;
 const issuanceUid="synthetic-issuer-"+randomUUID();
 const googleMaster={mode:"isolated_test",masterUid:issuanceUid,getVerifiedMaster:async()=>({uid:issuanceUid,signInProvider:"google.com",emailVerified:true,liveAccountVerified:true,disabled:false,masterRoleVerified:issuanceEnabled,identityMappingVerified:true,authTime:Math.floor(Date.now()/1000)-issuanceAge})};
 const makeOrch=getVerifiedMaster=>createProvisioningOrchestrator({repository:repo,isolatedV2,ownerIdAllocator:{allocate:({canonicalUserId})=>deriveCandidateOwnerId({loginId:canonicalUserId,keyBytes})},aliasResolver:{resolve:({canonicalUserId})=>"id-"+Buffer.from(canonicalUserId,"utf8").toString("hex")+"@brewmap.local"},authAdmin:{...adapter,async createUser(input){creates++;const result=await adapter.createUser(input);throw Error("synthetic lost create response");}},googleMaster:{...googleMaster,getVerifiedMaster}});
 const orch=makeOrch(googleMaster.getVerifiedMaster);
 const input={userId:canonical.normalize("NFD").toUpperCase(),confirmed:true,temporaryPassword:"123456789012",requestId};
 try{
  await assert.rejects(repo.createOrReadRequest({ownerUserId:"usr2_"+"A".repeat(43),canonicalUserId:canonical,internalAlias:alias,requestId}),/V2_OWNER_HMAC_MISMATCH/);
  await assert.rejects(orch.provision({...input,mfaProof:"forged"}),/MASTER_ISSUANCE_CONFIRMATION_REQUIRED/);
  await assert.rejects(orch.provision({...input,actorId:"forged"}),/MASTER_ISSUANCE_CONFIRMATION_REQUIRED/);
  await assert.rejects(orch.provision({...input,confirmed:false}),/MASTER_ISSUANCE_CONFIRMATION_REQUIRED/);
  issuanceEnabled=false;await assert.rejects(orch.provision(input),/MASTER_VERIFICATION_REQUIRED/);issuanceEnabled=true;
  issuanceAge=601;await assert.rejects(orch.provision(input),/MASTER_VERIFICATION_REQUIRED/);issuanceAge=0;
  assert.equal((await account.get()).exists,false);
  for(const temporaryPassword of ["12345","1234567890123"])await assert.rejects(orch.provision({...input,temporaryPassword}),/PASSWORD_POLICY_INVALID/);
  assert.equal((await account.get()).exists,false);
  const issueHttp=createIsolatedMasterHttpBoundary({mode:"isolated_test",auth,masterUid:issuanceUid,keyBytes,verifyRequestMaster:async token=>{if(token!=="synthetic-issuer-token")throw Error("DENIED");return googleMaster.getVerifiedMaster();},createIssuance:({getVerifiedMaster})=>makeOrch(getVerifiedMaster)});
  const issue=body=>issueHttp.handle(new Request("http://127.0.0.1:4173/__isolated/master-management",{method:"POST",headers:{"content-type":"application/json",origin:"http://127.0.0.1:4173",authorization:"Bearer synthetic-issuer-token"},body:JSON.stringify(body)}));
  issuanceAge=601;assert.equal((await issue({action:"ISSUE",...input})).status,403);issuanceAge=0;
  assert.equal((await issue({action:"ISSUE",...input,confirmed:false})).status,400);
  assert.equal((await account.get()).exists,false);
  const first=await issue({action:"ISSUE",...input});assert.equal(first.status,200);assert.deepEqual(await first.json(),{status:"MEMBER_ISSUED"});
  assert.equal(creates,1);
  assert.deepEqual(await adapter.getUserByUid(uid),{uid,email:alias,disabled:false});
  const a=(await account.get()).data(),c=(await cross.get()).data(),r=(await receipt.get()).data();
  assert.equal(a.owner_user_id,owner);assert.match(owner,/^usr2_/);assert.equal(a.canonical_user_id,canonical);assert.equal(a.auth_uid,uid);assert.equal(a.actor_id,null);assert.equal(a.account_lifecycle_status,"ACTIVE");
  assert.equal(c.owner_user_id,owner);assert.equal(c.provisioning_request_id,requestId);assert.equal(r.status,"COMPLETED");assert.equal((await actor.get()).exists,false);
  console.log("GOOGLE_MASTER_ISSUANCE recent_auth=PASS actor_not_required=PASS confirmed=PASS lost_response_reconciled=PASS");
  assert.equal((await orch.provision(input)).replay,true);
  await assert.rejects(orch.provision({...input,requestId:otherRequest}),/ACCOUNT_ALREADY_LINKED/);
  assert.equal(creates,1);assert.equal(await adapter.getUserByUid(otherUid),null);
  assert.deepEqual((await account.get()).data(),a);
  // Real password sign-in against the Auth Emulator; verified token and live
  // account readback. The administrator intent is synthetic approved evidence.
  const authOrigin="http://"+process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const login=await fetch(authOrigin+"/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:alias,password:"123456789012",returnSecureToken:true}),redirect:"error"});
  assert.ok(login.ok);const token=(await login.json()).idToken;
  const getVerifiedMember=async()=>{const decoded=await auth.verifyIdToken(token,true),live=await adapter.getUserByUid(decoded.uid);return {uid:decoded.uid,email:live?.email,signInProvider:decoded.firebase.sign_in_provider,liveAccountVerified:live?.uid===decoded.uid,disabled:live?.disabled};};
  const approved={approved:true,kind:"ADMIN_ISSUED_NEW_MEMBER",authUid:uid,ownerUserId:owner,canonicalUserId:canonical,requestId,noExistingActorVerified:true,inventoryReviewed:true,ownershipVerified:true,backupVerified:true};
  const config={mode:"isolated_test",projectId:project,emulatorOrigin:"http://"+process.env.FIRESTORE_EMULATOR_HOST,keyBytes,getVerifiedMember,readApprovedIntent:async()=>approved};
  assert.throws(()=>createIsolatedV2MemberActorConnection({...config,projectId:"brewmap-next"}),/V2_ACTOR_EMULATOR_ONLY/);
  await assert.rejects(createIsolatedV2MemberActorConnection({...config,readApprovedIntent:async()=>({...approved,ownershipVerified:false})}).connect(),/V2_ACTOR_CONTINUITY_UNVERIFIED/);
  assert.equal((await actor.get()).exists,false);
  const service=createIsolatedV2MemberActorConnection(config);
  await assert.rejects(service.connect({actorId:"local_forged"}),/V2_ACTOR_NO_CLIENT_IDENTITY/);
  assert.deepEqual(await service.connect(),{status:"LINK_VERIFIED",replayed:false});
  const savedActor=(await actor.get()).data(),savedAccount=(await account.get()).data();
  assert.equal(savedActor.actor_id,actorId);assert.equal(savedActor.status,"active");
  assert.equal(savedAccount.actor_id,actorId);
  assert.deepEqual({...savedAccount,actor_id:null},a);
  assert.deepEqual((await receipt.get()).data(),r);assert.deepEqual((await cross.get()).data(),c);
  assert.deepEqual(await service.connect(),{status:"LINK_VERIFIED",replayed:true});
  assert.deepEqual((await actor.get()).data(),savedActor);
  console.log("MEMBER_V2_ACTOR real_password_auth=PASS actor_bind_atomic=PASS exact_replay=PASS prior_identity_immutable=PASS missing_evidence=BLOCKED client_injection=BLOCKED");
  // Compose actual directory proof with lifecycle writer instead of a mocked
  // target. The Master authority remains a synthetic verified test fixture.
  const masterUid="synthetic_master_"+randomUUID();
  const master={uid:masterUid,signInProvider:"google.com",liveAccountVerified:true,disabled:false,masterRoleVerified:true,emailVerified:true,authTime:Math.floor(Date.now()/1000),identityMappingVerified:true};
  let masterEnabled=true;
  const masterConfig={mode:"isolated_test",auth,masterUid,keyBytes,getVerifiedMaster:async()=>({...master,masterRoleVerified:masterEnabled})};
  const port=createIsolatedMasterManagementPort(masterConfig);
  assert.throws(()=>createIsolatedMasterManagementPort({...masterConfig,mode:"production"}),/MANAGEMENT_PORT_EMULATOR_ONLY/);
  const endpoint="http://127.0.0.1:4173/__isolated/master-management";
  let trustedCalls=0;
  const http=createIsolatedMasterHttpBoundary({...masterConfig,verifyRequestMaster:async token=>{trustedCalls++;if(token!=="synthetic-test-token")throw Error("DENIED");return {...master,masterRoleVerified:masterEnabled};}});
  const send=(body,overrides={})=>http.handle(new Request(endpoint,{method:"POST",headers:{"content-type":"application/json",origin:"http://127.0.0.1:4173",authorization:"Bearer synthetic-test-token"},body:JSON.stringify(body),...overrides}));
  assert.throws(()=>createIsolatedMasterHttpBoundary({...masterConfig,mode:"production"}),/MASTER_HTTP_EMULATOR_ONLY/);
  assert.equal((await send({action:"LIST"},{headers:{"content-type":"application/json",origin:"https://foreign.invalid",authorization:"Bearer synthetic-test-token"}})).status,403);
  assert.equal(trustedCalls,0);
  assert.equal((await send({action:"LIST"},{headers:{"content-type":"application/json",origin:"http://127.0.0.1:4173",authorization:"Bearer invalid"}})).status,401);
  assert.equal((await send({action:"LIST",role:"MASTER"})).status,400);
  assert.equal((await send({action:"LIST",extra:"x".repeat(4096)})).status,400);
  masterEnabled=false;
  assert.equal((await send({action:"SUSPEND",userId:canonical})).status,403);
  assert.equal((await auth.getUser(uid)).disabled,false);
  masterEnabled=true;
  const httpList=await send({action:"LIST"});
  assert.equal(httpList.status,200);assert.equal(httpList.headers.get("cache-control"),"no-store");
  assert.deepEqual((await httpList.json()).members.find(m=>m.userId===canonical),{userId:canonical,status:"ACTIVE"});
  const row=async()=>{const result=await port.dispatch({action:"LIST"});assert.equal(result.status,"DIRECTORY_READY");assert.ok(result.members.every(m=>Object.keys(m).sort().join(",")==="status,userId"));return result.members.find(m=>m.userId===canonical);};
  assert.equal((await port.dispatch({action:"LIST",uid:uid})).status,"INVALID_REQUEST");
  assert.equal((await port.dispatch({action:"SUSPEND",userId:canonical,actorId:actorId})).status,"INVALID_REQUEST");
  masterEnabled=false;
  assert.equal((await port.dispatch({action:"LIST"})).status,"REQUEST_UNVERIFIED");
  assert.equal((await port.dispatch({action:"SUSPEND",userId:canonical})).status,"MASTER_VERIFICATION_REQUIRED");
  assert.equal((await auth.getUser(uid)).disabled,false);
  masterEnabled=true;
  const signin=pwd=>fetch(authOrigin+"/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:alias,password:pwd,returnSecureToken:true}),redirect:"error"});
  assert.deepEqual(await row(),{userId:canonical,status:"ACTIVE"});
  for(const temporaryPassword of ["12345","1234567890123"])assert.equal((await port.dispatch({action:"RESET_PASSWORD",userId:canonical,temporaryPassword})).status,"INVALID_CREDENTIAL_POLICY");
  // Ensure distinct provider seconds. This tests real emulator revocation,
  // not the unresolved same-second production boundary.
  const beforeReset=await auth.verifyIdToken(token,true);
  async function afterTokenSecond(decoded){
   assert.ok(Number.isSafeInteger(decoded.auth_time));
   await delay(Math.max(0,(decoded.auth_time+1)*1000-Date.now()+100));
   assert.ok(Math.floor(Date.now()/1000)>decoded.auth_time);
  }
  await afterTokenSecond(beforeReset);
  const resetResponse=await send({action:"RESET_PASSWORD",userId:canonical,temporaryPassword:"987654321012"});assert.equal(resetResponse.status,200);assert.deepEqual(await resetResponse.json(),{status:"PASSWORD_RESET"});
  assert.equal((await signin("123456789012")).ok,false);
  await assert.rejects(auth.verifyIdToken(token,true),{code:"auth/id-token-revoked"});
  await assert.rejects(service.connect());
  const signed=await signin("987654321012");assert.ok(signed.ok);const fresh=await signed.json();assert.equal(fresh.localId,uid);
  const beforeSuspend=await auth.verifyIdToken(fresh.idToken,true);
  assert.equal(beforeSuspend.uid,uid);
  await afterTokenSecond(beforeSuspend);
  assert.equal((await port.dispatch({action:"SUSPEND",userId:canonical})).status,"ACCOUNT_SUSPENDED");
  assert.deepEqual(await row(),{userId:canonical,status:"SUSPENDED"});
  assert.equal((await signin("987654321012")).ok,false);
  // A previously issued token must not authorize another Actor operation
  // while the account is disabled: verifyIdToken(checkRevoked) plus live read.
  const suspendedConnection=createIsolatedV2MemberActorConnection({...config,getVerifiedMember:async()=>{const decoded=await auth.verifyIdToken(fresh.idToken,true),live=await adapter.getUserByUid(decoded.uid);return {uid:decoded.uid,email:live?.email,signInProvider:decoded.firebase.sign_in_provider,liveAccountVerified:live?.uid===decoded.uid,disabled:live?.disabled};}});
  await assert.rejects(suspendedConnection.connect());
  const reactivated=await send({action:"REACTIVATE",userId:canonical});assert.equal(reactivated.status,200);assert.deepEqual(await reactivated.json(),{status:"ACCOUNT_REACTIVATED"});
  assert.deepEqual(await row(),{userId:canonical,status:"ACTIVE"});
  assert.equal((await auth.getUser(uid)).disabled,false);
  await assert.rejects(auth.verifyIdToken(fresh.idToken,true),{code:"auth/id-token-revoked"});
  await assert.rejects(suspendedConnection.connect());
  const restored=await signin("987654321012");assert.ok(restored.ok);const current=await restored.json();assert.equal(current.localId,uid);
  const restoredConnection=createIsolatedV2MemberActorConnection({...config,getVerifiedMember:async()=>{const decoded=await auth.verifyIdToken(current.idToken,true),live=await adapter.getUserByUid(decoded.uid);return {uid:decoded.uid,email:live?.email,signInProvider:decoded.firebase.sign_in_provider,liveAccountVerified:live?.uid===decoded.uid,disabled:live?.disabled};}});
  assert.deepEqual(await restoredConnection.connect(),{status:"LINK_VERIFIED",replayed:true});
  assert.deepEqual((await account.get()).data(),savedAccount);assert.deepEqual((await actor.get()).data(),savedActor);assert.deepEqual((await receipt.get()).data(),r);assert.deepEqual((await cross.get()).data(),c);
  console.log("MEMBER_MANAGEMENT_CHAIN isolated_port=PASS forged_request=BLOCKED unverified_master_role=BLOCKED real_directory_target=PASS reset=PASS suspended_prior_token_actor_call=BLOCKED reactivated_same_actor=PASS reset_prior_token=BLOCKED reactivated_prior_token=BLOCKED distinct_provider_seconds=PASS identity_immutable=PASS");
 }finally{
  for(const id of [uid,otherUid])try{await auth.deleteUser(id);}catch(e){if(e?.code!=="auth/user-not-found")throw e;}
  await actor.delete();await firestore.recursiveDelete(account);await cross.delete();await firestore.doc("identity_crosswalks/"+otherUid).delete();await firestore.terminate();await deleteApp(app);
 }
});
