import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createFirestoreRestTransactionClient} from "../src/firestore-rest-transaction-client.mjs";
import {createGoogleAdoptionTransaction} from "../src/google-adoption-transaction.mjs";
import {createUserAccountActorBindingAdapter} from "../src/user-account-actor-binding.mjs";
import {createCommitProbe} from "./commit-probe.mjs";

const projectId="demo-brewmap-next";
const root="projects/"+projectId+"/databases/(default)/documents/";
const s=stringValue=>({stringValue});
const keyBytes=Uint8Array.from({length:32},(_,i)=>i);
const stamp="2026-12-08T00:00:00.000Z";
function fixture(){
 const origin=new URL("http://"+process.env.FIRESTORE_EMULATOR_HOST);
 assert.ok(["127.0.0.1","localhost","[::1]"].includes(origin.hostname)&&origin.port&&origin.pathname==="/"&&!origin.search&&!origin.hash&&!origin.username&&!origin.password);
 const parent="identity_adoption_emulator_runs/"+randomUUID();
 const prefix=root+parent+"/",probe=createCommitProbe();
 const client=createFirestoreRestTransactionClient({projectId,apiRoot:origin.origin+"/v1",getAccessToken:async()=>"owner",fetchImpl:async(url,init)=>{
  const u=new URL(url);assert.equal(u.origin,origin.origin);assert.ok(u.pathname.startsWith("/v1/projects/"+projectId+"/databases/"));
  return probe.fetch(url,{...init,redirect:"error"});
 }});
 const paths=new Set();
 const adoption=createGoogleAdoptionTransaction({client,projectId,parent,keyBytes,now:()=>new Date(stamp)});
 const pathOk=p=>/^(?:identity_crosswalks|user_accounts|actors)\/[-A-Za-z0-9_]{1,150}$/.test(p);
 const logical=d=>{if(!d)return null;assert.ok(d.name.startsWith(prefix));return {...d,name:root+d.name.slice(prefix.length)};};
 const scopedClient={runTransaction:work=>client.runTransaction(async tx=>{
   const scoped=Object.freeze({
    getDocument:async({documentPath})=>{assert.ok(pathOk(documentPath));return logical(await tx.getDocument({documentPath:parent+"/"+documentPath}));},
    runQuery:async({collectionId,structuredQuery})=>{assert.equal(collectionId,"user_accounts");assert.equal(structuredQuery.where.fieldFilter.field.fieldPath,"actor_id");return (await tx.runQuery({parentDocumentPath:parent,collectionId,structuredQuery})).map(logical);},
    stageWrite:w=>{const logicalPath=w.update.name.slice(root.length);assert.ok(w.update.name.startsWith(root)&&pathOk(logicalPath));assert.ok(logicalPath.startsWith("actors/")||logicalPath.startsWith("user_accounts/"));paths.add(logicalPath);tx.stageWrite({...w,update:{...w.update,name:prefix+logicalPath}});}
   });return work(scoped);
 })};
 const binding=uid=>createUserAccountActorBindingAdapter({transactionClient:scopedClient,writeMode:"emulator-only",assertEmulatorTarget:async()=>true,getAuthenticatedUid:async()=>uid,now:()=>new Date(stamp),
  locators:{userAccountsByActorIdQuery:({actorId})=>({collectionId:"user_accounts",structuredQuery:{from:[{collectionId:"user_accounts"}],where:{fieldFilter:{field:{fieldPath:"actor_id"},op:"EQUAL",value:s(actorId)}}}})},
  mappers:{userAccountFromDocument:d=>({ownerUserId:d.fields.owner_user_id?.stringValue,canonicalUserId:d.fields.canonical_user_id?.stringValue,authUid:d.fields.auth_uid?.stringValue,actorId:d.fields.actor_id?.stringValue??null,lifecycleStatus:d.fields.account_lifecycle_status?.stringValue}),actorMasterFromDocument:d=>({actorId:d.fields.actor_id?.stringValue,actorType:d.fields.actor_type?.stringValue,status:d.fields.status?.stringValue}),mapActorBindingUpdate:({accountDocumentName,actorId})=>({update:{name:accountDocumentName,fields:{actor_id:s(actorId)}},updateMask:{fieldPaths:["actor_id"]}})}
 });
 async function register(uid,canonicalUserId){
  const requestId="prv_"+randomUUID(),input={principal:{uid,signInProvider:"google.com",liveAccountVerified:true,disabled:false},adminIntent:{uid,canonicalUserId,requestId,authorized:true}};
  // Synthetic verified principal; this test is not a live Google token verifier.
  const result=await adoption.adopt(input);
  paths.add("identity_crosswalks/"+uid);paths.add("user_accounts/"+result.ownerUserId);paths.add("user_accounts/"+result.ownerUserId+"/provisioning_requests/"+requestId);
  return {input,owner:result.ownerUserId,uid};
 }
 const read=p=>client.runTransaction(tx=>tx.getDocument({documentPath:parent+"/"+p})).then(r=>r.result);
 async function cleanup(){for(const p of [...paths].reverse()){
  const r=await fetch(origin.origin+"/v1/"+prefix+p,{method:"DELETE",headers:{authorization:"Bearer owner"},redirect:"error"});
  assert.ok(r.ok||r.status===404);
 }}
 return {register,read,cleanup,probe,binding,adoption};
}

test("B continuity: Google adoption then existing Local Actor binding, lost response recovery, exact replay, second owner blocked",async()=>{
 const f=fixture();
 try{
  const a=await f.register("synthetic_a","testuser"),b=await f.register("synthetic_b","testtwo");
  const pathA="user_accounts/"+a.owner,pathB="user_accounts/"+b.owner,actorId="local_preserved_"+randomUUID(),actorPath="actors/"+actorId;
  const before=await f.read(pathA),foreign=await f.read(pathB);
  assert.ok(Object.hasOwn(before.fields.actor_id,"nullValue"));
  await assert.rejects(f.binding(a.uid).resolveByAuthenticatedUid({authUid:a.uid}),/USER_ACCOUNT_ACTOR_BINDING_MISSING/);
  const original=(await f.adoption.inspect({uid:a.uid,canonicalUserId:a.input.adminIntent.canonicalUserId,requestId:a.input.adminIntent.requestId}));
  const approvedFixture={localActorId:actorId,displayName:"Synthetic preserved profile"};
  // The ID originates from an approved synthetic continuity fixture, not an
  // arbitrary browser claim. Production evidence source remains unimplemented.
  f.probe.loseResponseAt(f.probe.commits+1);
  await assert.rejects(f.binding(a.uid).ensureAndBindLocalActor(approvedFixture),/SIMULATED_LOST_COMMIT_RESPONSE/);
  const after=await f.read(pathA),actor=await f.read(actorPath);
  assert.equal(after.fields.actor_id.stringValue,actorId);
  assert.equal(actor.fields.actor_id.stringValue,actorId);
  assert.equal(actor.fields.status.stringValue,"active");
  assert.deepEqual({...after.fields,actor_id:before.fields.actor_id},before.fields);
  const commits=f.probe.commits;
  const same=await f.binding(a.uid).ensureAndBindLocalActor(approvedFixture);
  assert.equal(same.result.replayed,true);assert.equal(same.commit,null);
  assert.equal(f.probe.commits,commits);
  const proof=(await f.binding(a.uid).resolveByAuthenticatedUid({authUid:a.uid})).result;
  assert.equal(proof.ownerActorId,actorId);assert.equal(proof.oneToOneVerified,true);
  await assert.rejects(f.binding(b.uid).ensureAndBindLocalActor(approvedFixture),/LOCAL_ACTOR_REMOTE_EXISTS_WITHOUT_MATCHING_BINDING/);
  await assert.rejects(f.binding(a.uid).ensureAndBindLocalActor({...approvedFixture,localActorId:"local_replacement"}),/USER_ACCOUNT_ALREADY_BOUND_TO_DIFFERENT_ACTOR/);
  assert.deepEqual(await f.read(pathB),foreign);assert.deepEqual(await f.read(actorPath),actor);
  assert.equal(f.probe.commits,commits);
  const final=await f.adoption.inspect({uid:a.uid,canonicalUserId:a.input.adminIntent.canonicalUserId,requestId:a.input.adminIntent.requestId});
  assert.deepEqual(final[0],original[0]);assert.deepEqual(final[2],original[2]);
  assert.equal((await f.adoption.adopt(a.input)).status,"REPLAY");
  console.log("B_ACTOR_LINK firestore_atomic=PASS local_id_preserved=PASS lost_response_recovery=PASS replay=PASS cross_owner=BLOCKED replacement=BLOCKED");
 }finally{await f.cleanup();}
});
