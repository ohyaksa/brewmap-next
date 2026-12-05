import test from "node:test";
import assert from "node:assert/strict";
import {createFirstAccountBootstrap} from "../src/first-account-bootstrap-worker.mjs";
const uid="synthetic_uid",canonicalUserId="커피",requestId="prv_12345678-1234-4123-8123-123456789abc",origin="https://ohyaksa.github.io";
const now=()=>1800000000000,auth_time=now()/1000-30;
const config={FIREBASE_PROJECT_ID:"brewmap-next",BREWMAP_ALLOWED_ORIGIN:origin,BM_BOOTSTRAP_ENABLED:"true",BM_BOOTSTRAP_CONTRACT_REVIEWED:"true",BM_BOOTSTRAP_IAM_REVIEWED:"true",BM_BOOTSTRAP_KEY_RECOVERY_REVIEWED:"true",BM_BOOTSTRAP_SERVICE_ACCOUNT_EMAIL:"synthetic@example.invalid",BM_BOOTSTRAP_SERVICE_ACCOUNT_PRIVATE_KEY:"synthetic",FIREBASE_WEB_API_KEY:"synthetic",BM_BOOTSTRAP_OPERATOR_INTENT:JSON.stringify({uid,canonicalUserId,requestId}),BM_BOOTSTRAP_HMAC_KEY:Buffer.alloc(32,7).toString("base64url")};
const req=(options={})=>new Request("https://example.invalid/v1/bootstrap/existing-google",{method:"POST",headers:{origin,authorization:"Bearer test.token"},...options});
function fixture({verified={uid,claims:{auth_time,firebase:{sign_in_provider:"google.com"}}},account={localId:uid,validSince:String(auth_time-1),providerUserInfo:[{providerId:"google.com"}]},outcome="CREATED"}={}){
 let authCalls=0,writes=0,seen;
 const handler=createFirstAccountBootstrap({now,createAuth:()=>{authCalls++;return {verifyFirebaseIdToken:async()=>verified,getFirestoreAccessToken:async()=>"synthetic"};},fetchImpl:async(url,init)=>{assert.match(url,/^https:\/\/identitytoolkit.googleapis.com\/v1\/accounts:lookup/);assert.equal(init.redirect,"error");return Response.json({users:[account]});},createTransaction:()=>({async adopt(args){writes++;seen=args;return {status:outcome};}})});
 return {handler,get authCalls(){return authCalls;},get writes(){return writes;},get seen(){return seen;}};
}
test("disabled and unconfigured requests never enter auth or transaction",async()=>{
 const f=fixture();
 for(const [key,value] of [["BM_BOOTSTRAP_ENABLED","false"],["BM_BOOTSTRAP_IAM_REVIEWED","false"],["BM_BOOTSTRAP_CONTRACT_REVIEWED","false"],["BM_BOOTSTRAP_KEY_RECOVERY_REVIEWED","false"],["BM_BOOTSTRAP_HMAC_KEY","bad"],["BM_BOOTSTRAP_OPERATOR_INTENT","{}"],["FIREBASE_PROJECT_ID","other"]])assert.equal((await f.handler(req(),{...config,[key]:value})).status,503);
 assert.equal((await f.handler(req({body:"{}"}),config)).status,400);
 assert.equal(f.authCalls,0);assert.equal(f.writes,0);
});
test("must be recent live Google principal matching fixed operator intent",async()=>{
 for(const opts of [{verified:{uid:"other",claims:{auth_time,firebase:{sign_in_provider:"google.com"}}}},{verified:{uid,claims:{auth_time:auth_time-1000,firebase:{sign_in_provider:"google.com"}}}},{verified:{uid,claims:{auth_time,firebase:{sign_in_provider:"password"}}}},{account:{localId:uid,validSince:String(auth_time+1),providerUserInfo:[{providerId:"google.com"}]}},{account:{localId:uid,validSince:String(auth_time-1),disabled:true,providerUserInfo:[{providerId:"google.com"}]}}]){
  const f=fixture(opts);assert.equal((await f.handler(req(),config)).status,403);assert.equal(f.writes,0);
 }
});
test("only fixed server intent can reach transaction; no private IDs returned",async()=>{
 for(const outcome of ["CREATED","REPLAY"]){
  const f=fixture({outcome}),res=await f.handler(req(),config);
  assert.equal(res.status,200);assert.deepEqual(await res.json(),{status:outcome,actorProofRequired:true});
  assert.equal(f.writes,1);assert.deepEqual(f.seen.adminIntent,{uid,canonicalUserId,requestId,authorized:true});
 }
});
