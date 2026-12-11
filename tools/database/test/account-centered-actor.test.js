import test from "node:test";
import assert from "node:assert/strict";
import {createAccountCenteredActorConnection,createExistingMasterAccountVerifier} from "../src/user-account-actor-binding.mjs";
import {createAccountCenteredGooglePrincipalVerifier} from "../src/account-centered-google-principal.mjs";
const root="projects/demo-brewmap-next/databases/(default)/documents/",uid="synthetic_google",email="synthetic@gmail.com",owner="usr1_"+Buffer.alloc(32,4).toString("base64url"),canonical="testuser",requestId="prv_12345678-1234-4123-8123-123456789abc",actorId="actor_"+owner;
const t="2026-12-09T00:00:00.000Z",now=()=>new Date(t),authTime=Date.parse(t)/1000;
const S=stringValue=>({stringValue}),N={nullValue:null},T={timestampValue:t};
const principal={uid,email,emailVerified:true,signInProvider:"google.com",liveAccountVerified:true,disabled:false,authTime};
const intent={uid,ownerUserId:owner,canonicalUserId:canonical,requestId,email};
function fixture({boundId=null,orphan=false,principalPort=async()=>principal}={}){
 const cp=root+"identity_crosswalks/"+uid,ap=root+"user_accounts/"+owner,rp=ap+"/provisioning_requests/"+requestId;
 const common={auth_uid:S(uid),owner_user_id:S(owner)},docs=new Map([
 [cp,{name:cp,fields:{...common,provisioning_request_id:S(requestId),created_at:T}}],
 [ap,{name:ap,updateTime:t,fields:{...common,canonical_user_id:S(canonical),account_lifecycle_status:S("ACTIVE"),actor_id:boundId?S(boundId):N,internal_alias:N,active_provisioning_request_id:N,provisioning_lease_owner_id:N,provisioning_lease_expires_at:N,created_at:T,updated_at:T}}],
 [rp,{name:rp,fields:{...common,canonical_user_id:S(canonical),request_id:S(requestId),provisioning_kind:S("EXISTING_GOOGLE"),status:S("COMPLETED"),completed_at:T}}]
 ]);
 const addActor=id=>docs.set(root+"actors/"+id,{name:root+"actors/"+id,fields:{actor_id:S(id),actor_type:S("person"),status:S("active")}});
 if(boundId)addActor(boundId);if(orphan)addActor(actorId);
 let commits=0,queue=Promise.resolve();
 const client={runTransaction(work){
  const result=queue.then(async()=>{
   const writes=[];
   const result=await work({getDocument:async({documentPath})=>structuredClone(docs.get(root+documentPath)??null),
    runQuery:async({collectionId,structuredQuery})=>{
     const f=structuredQuery.where.fieldFilter;
     return structuredClone([...docs.values()].filter(d=>d.name.startsWith(root+collectionId+"/")&&d.name.slice((root+collectionId+"/").length).indexOf("/")<0&&d.fields[f.field.fieldPath]?.stringValue===f.value.stringValue));
    },stageWrite:w=>writes.push(structuredClone(w))});
   for(const w of writes){if(w.currentDocument?.exists===false)assert.equal(docs.has(w.update.name),false);else assert.equal(w.currentDocument?.updateTime,docs.get(w.update.name).updateTime);}
   for(const w of writes){const before=docs.get(w.update.name);docs.set(w.update.name,{name:w.update.name,updateTime:t,fields:{...before?.fields,...w.update.fields}});}
   if(writes.length){assert.equal(writes.length,2);commits++;}
   return {result,commit:writes.length?{}:null};
  });queue=result.catch(()=>{});return result;
 }};
 const options={mode:"isolated_test",projectId:"demo-brewmap-next",enabled:true,operatorIntent:intent,transactionClient:client,getVerifiedGooglePrincipal:principalPort,now};
 return {docs,cp,ap,rp,options,connect:()=>createAccountCenteredActorConnection(options).connect(),commits:()=>commits};
}
test("two simultaneous device logins create one server Actor and preserve registration data",async()=>{
 const f=fixture(),before=structuredClone(f.docs),r=await Promise.all([f.connect(),f.connect()]);
 assert.deepEqual(r,[{status:"LINK_VERIFIED",replayed:false},{status:"LINK_VERIFIED",replayed:true}]);
 assert.equal(f.commits(),1);assert.equal(f.docs.size,4);
 assert.equal(f.docs.get(f.ap).fields.actor_id.stringValue,actorId);
 assert.deepEqual(f.docs.get(f.cp),before.get(f.cp));assert.deepEqual(f.docs.get(f.rp),before.get(f.rp));
 const a=structuredClone(f.docs.get(f.ap));a.fields.actor_id=N;assert.deepEqual(a,before.get(f.ap));
});
test("existing verified Actor is retained, orphan and partial receipt block without writes",async()=>{
 const f=fixture({boundId:"local_existing"});assert.deepEqual(await f.connect(),{status:"LINK_VERIFIED",replayed:true});assert.equal(f.commits(),0);
 const o=fixture({orphan:true});await assert.rejects(o.connect(),/LOCAL_ACTOR_REMOTE_EXISTS/);assert.equal(o.commits(),0);
 const p=fixture();p.docs.delete(p.rp);await assert.rejects(p.connect(),/SERVER_ACTOR_RECEIPT_UNVERIFIED/);assert.equal(p.commits(),0);
});
test("wrong account, stale initial authentication and disabled deployment fail closed",async()=>{
 for(const change of [{uid:"other"},{email:"other@gmail.com"},{emailVerified:false},{signInProvider:"password"},{disabled:true},{authTime:authTime-601}]){
  const f=fixture({principalPort:async()=>({...principal,...change})});await assert.rejects(f.connect(),/GOOGLE_PRINCIPAL_UNVERIFIED/);assert.equal(f.commits(),0);
 }
 const f=fixture();assert.throws(()=>createAccountCenteredActorConnection({...f.options,enabled:false}),/DISABLED/);
 assert.throws(()=>createAccountCenteredActorConnection({...f.options,mode:"production",projectId:"brewmap-next"}),/DISABLED/);
 await assert.rejects(createAccountCenteredActorConnection(f.options).connect({actorId:"injected"}),/DISABLED/);
});
test("normal returning user uses the same Actor without app OTP or fresh authentication",async()=>{
 const f=fixture({boundId:"local_existing",principalPort:async()=>({...principal,authTime:authTime-7200})});
 assert.deepEqual(await f.connect(),{status:"LINK_VERIFIED",replayed:true});assert.equal(f.commits(),0);
});
test("trusted Google verifier rejects revoked or wrong-provider credentials",async()=>{
 const claims={sub:uid,email,email_verified:true,auth_time:authTime,firebase:{sign_in_provider:"google.com"}};
 const user={localId:uid,email,emailVerified:true,validSince:String(authTime),providerUserInfo:[{providerId:"google.com",email}]};
 const verifier=(c=claims,u=user)=>createAccountCenteredGooglePrincipalVerifier({idToken:"synthetic.token.value",webApiKey:"synthetic",verifyFirebaseIdToken:async()=>({uid,claims:c}),fetchImpl:async()=>({ok:true,json:async()=>({users:[u]})})});
 assert.deepEqual(await verifier()(),principal);
 await assert.rejects(verifier({...claims,firebase:{sign_in_provider:"password"}})(),/GOOGLE_PRINCIPAL_INVALID/);
 await assert.rejects(verifier(claims,{...user,validSince:String(authTime+1)})(),/GOOGLE_LIVE_ACCOUNT_INVALID/);
 await assert.rejects(verifier(claims,{...user,emailVerified:false})(),/GOOGLE_LIVE_ACCOUNT_INVALID/);
});

test("read-only session inspection preserves missing and existing actor states without commit",async()=>{
 for(const boundId of [null,"local_existing"]){
  const f=fixture({boundId});
  const r=await createAccountCenteredActorConnection({...f.options,readOnly:true}).connect();
  assert.deepEqual(r,boundId?{status:"LINK_VERIFIED",replayed:true}:{status:"ACTOR_LINK_REQUIRED",replayed:false});
  assert.equal(f.commits(),0);
 }
});

test("existing MASTER verification never creates or reads an Actor, even when absent",async()=>{
 for(const boundId of [null,"local_existing"]){const f=fixture({boundId});if(boundId)f.docs.delete(root+"actors/"+boundId);const before=structuredClone(f.docs);const r=await createExistingMasterAccountVerifier(f.options).verify();assert.deepEqual(r,{status:"ACCOUNT_VERIFIED"});assert.deepEqual(f.docs,before);assert.equal(f.commits(),0);}
});
