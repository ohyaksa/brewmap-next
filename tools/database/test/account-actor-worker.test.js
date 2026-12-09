import test from "node:test";
import assert from "node:assert/strict";
import {createAccountActorWorker,createAccountActorFirestoreGuard} from "../src/account-actor-worker.mjs";
const origin="https://ohyaksa.github.io",url="https://synthetic.invalid/v1/account/actor",uid="synthetic-master",email="synthetic@gmail.com",owner="usr1_"+Buffer.alloc(32,4).toString("base64url"),intent={uid,email,ownerUserId:owner,canonicalUserId:"testuser",requestId:"prv_12345678-1234-4123-8123-123456789abc"},now=()=>Date.parse("2026-12-09T00:00:00Z"),authTime=now()/1000;
const env={FIREBASE_PROJECT_ID:"brewmap-next",BREWMAP_ALLOWED_ORIGIN:origin,BM_MASTER_AUTH_UID:uid,BM_ACCOUNT_ACTOR_OPERATOR_INTENT:JSON.stringify(intent),BM_ACCOUNT_ACTOR_SERVICE_ACCOUNT_EMAIL:"synthetic@example.invalid",BM_ACCOUNT_ACTOR_SERVICE_ACCOUNT_PRIVATE_KEY:"synthetic",FIREBASE_WEB_API_KEY:"synthetic",...Object.fromEntries(["ENABLED","CONTRACT_REVIEWED","IAM_REVIEWED","RECOVERY_REVIEWED"].map(k=>["BM_ACCOUNT_ACTOR_"+k,"true"]))};
const req=(method="POST",body,extra={})=>new Request(url,{method,headers:{origin,authorization:"Bearer synthetic.token.value",...extra},...(body!==undefined?{body}:{})});
function fixture({claims={},user={}}={}){
 let calls=0,connections=0;
 const handler=createAccountActorWorker({now,createAuth:()=>({verifyFirebaseIdToken:async()=>({uid,claims:{sub:uid,email,email_verified:true,auth_time:authTime,firebase:{sign_in_provider:"google.com"},...claims}}),getFirestoreAccessToken:()=>{throw Error("LIVE_FORBIDDEN");}}),
 fetchImpl:async u=>{assert.match(String(u),/^https:\/\/identitytoolkit.googleapis.com\/v1\/accounts:lookup\?/);calls++;return Response.json({users:[{localId:uid,email,emailVerified:true,validSince:String(authTime),providerUserInfo:[{providerId:"google.com",email}],...user}]});},
 createClient:()=>({synthetic:true}),createConnection:opts=>{connections++;assert.deepEqual(opts.operatorIntent,intent);assert.equal(opts.mode,opts.readOnly?"production_read":"production");return {connect:async(...args)=>{assert.equal(args.length,0);return {status:"LINK_VERIFIED",replayed:true};}};}});
 return {handler,calls:()=>calls,connections:()=>connections};
}
test("disabled gates and malformed request prevent any provider or database access",async()=>{
 const f=fixture();
 assert.equal((await f.handler(req("OPTIONS"),env)).status,204);
 for(const k of ["ENABLED","CONTRACT_REVIEWED","IAM_REVIEWED","RECOVERY_REVIEWED"])assert.equal((await f.handler(req(),{...env,["BM_ACCOUNT_ACTOR_"+k]:"false"})).status,503);
 assert.equal((await f.handler(req("POST","{}"),env)).status,400);
 assert.equal((await f.handler(req("GET"),env)).status,503);
 assert.equal((await f.handler(req("PUT"),env)).status,405);
 assert.equal((await f.handler(req("POST",undefined,{origin:"https://other.invalid"}),env)).status,403);
 assert.equal(f.calls(),0);assert.equal(f.connections(),0);
});
test("only verified designated Google account reaches fixed connection; no role or ID leaks",async()=>{
 for(const options of [{claims:{firebase:{sign_in_provider:"password"}}},{user:{disabled:true}},{user:{validSince:String(authTime+1)}},{claims:{email_verified:false}}]){
  const f=fixture(options);assert.equal((await f.handler(req(),env)).status,401);assert.equal(f.connections(),0);
 }
 const f=fixture();
 assert.equal((await f.handler(req(),{...env,BM_ACCOUNT_ACTOR_OPERATOR_INTENT:JSON.stringify({...intent,email:"other@gmail.com"})})).status,403);
 assert.equal(f.connections(),0);
 const r=await f.handler(req(),env);assert.equal(r.status,200);assert.deepEqual(await r.json(),{status:"LINK_VERIFIED",replayed:true});assert.equal(f.connections(),1);
});
test("commit guard allows exactly actor create plus version-guarded account binding; rejects all other targets",async()=>{
 const root="projects/brewmap-next/databases/(default)/documents/",base="https://firestore.googleapis.com/v1/"+root.slice(0,-1),id="actor_"+owner,t=new Date(now()).toISOString(),S=stringValue=>({stringValue});
 const fields={actor_id:S(id),actor_type:S("person"),display_name:S(intent.canonicalUserId),status:S("active"),created_at:{timestampValue:t}};
 const b={transaction:"synthetic",writes:[{update:{name:root+"actors/"+id,fields},updateMask:{fieldPaths:Object.keys(fields)},currentDocument:{exists:false}},{update:{name:root+"user_accounts/"+owner,fields:{actor_id:S(id)}},updateMask:{fieldPaths:["actor_id"]},currentDocument:{updateTime:t}}]};
 let calls=0;const guard=createAccountActorFirestoreGuard({intent,fetchImpl:async()=>{calls++;return Response.json({});}});
 const run=(body=b,target=base+":commit")=>guard(target,{method:"POST",body:JSON.stringify(body)});
 await run();assert.equal(calls,1);
 for(const mutate of [v=>v.writes.push(v.writes[0]),v=>v.writes[0].currentDocument.exists=true,v=>v.writes[1].update.fields.role=S("MASTER"),v=>v.writes[1].update.name=root+"user_accounts/other",v=>delete v.writes[1].currentDocument,v=>v.writes[0].update.fields.display_name=S("other")]){
  const v=structuredClone(b);mutate(v);await assert.rejects(run(v),/COMMIT_SCOPE/);
 }
 await assert.rejects(run(b,base+":batchWrite"),/FIRESTORE_SCOPE/);
 await assert.rejects(run(b,"https://other.invalid/v1/"+root+":commit"),/FIRESTORE_SCOPE/);
 assert.equal(calls,1);
});

test("returning GET does not need a writer credential; read guard never commits",async()=>{
 const f=fixture(),readEnv={...env,BM_ACCOUNT_ACTOR_ENABLED:"false",BM_ACCOUNT_ACTOR_SERVICE_ACCOUNT_EMAIL:"",BM_ACCOUNT_ACTOR_SERVICE_ACCOUNT_PRIVATE_KEY:"",BM_ACCOUNT_ACTOR_READ_ENABLED:"true",BM_ACCOUNT_ACTOR_READ_IAM_REVIEWED:"true",FIRESTORE_SERVICE_ACCOUNT_EMAIL:"synthetic-viewer@example.invalid",FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY:"synthetic"};
 const r=await f.handler(req("GET"),readEnv);assert.equal(r.status,200);assert.deepEqual(await r.json(),{status:"LINK_VERIFIED",replayed:true});
 assert.equal((await f.handler(req(),readEnv)).status,503);
 const guard=createAccountActorFirestoreGuard({intent,readOnly:true,fetchImpl:async()=>{throw Error("MUST_NOT_CALL");}});
 await assert.rejects(guard("https://firestore.googleapis.com/v1/projects/brewmap-next/databases/(default)/documents:commit",{method:"POST",body:"{}"}),/READ_ONLY_COMMIT_FORBIDDEN/);
});
