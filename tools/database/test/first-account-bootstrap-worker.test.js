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

const preflightReq=()=>new Request("https://example.invalid/v1/bootstrap/preflight",{method:"POST",headers:{origin,authorization:"Bearer test.token"}});
const readConfig={...config,BM_BOOTSTRAP_ENABLED:"false",BM_BOOTSTRAP_PREFLIGHT_ENABLED:"true"};
function actualCoreFixture({failAt="",oauthFailure=false,conflict=false}={}){
 const calls=[],writes=[],records=new Map();
 const handler=createFirstAccountBootstrap({now,createAuth:()=>({verifyFirebaseIdToken:async()=>({uid,claims:{auth_time,firebase:{sign_in_provider:"google.com"}}}),getFirestoreAccessToken:async()=>{if(oauthFailure)throw Object.assign(new Error("secret sentinel"),{code:"FIRESTORE_OAUTH_TOKEN_REQUEST_FAILED"});return "synthetic";}}),
 fetchImpl:async(url,init)=>{
  if(url.startsWith("https://identitytoolkit.googleapis.com/"))return Response.json({users:[{localId:uid,validSince:String(auth_time-1),providerUserInfo:[{providerId:"google.com"}]}]});
  const stage=url.split(":").at(-1),body=JSON.parse(init.body);calls.push(stage);
  if(stage===failAt)return Response.json({error:{status:"PERMISSION_DENIED",message:"secret sentinel"}},{status:403});
  if(stage==="beginTransaction")return Response.json({transaction:"synthetic-tx"});
  if(stage==="batchGet")return Response.json([records.has(body.documents[0])?{found:records.get(body.documents[0])}:{missing:body.documents[0]}]);
  if(stage==="runQuery"){
   const filter=body.structuredQuery.where.fieldFilter,collection=body.structuredQuery.from[0].collectionId;
   if(conflict&&filter.field.fieldPath==="canonical_user_id")return Response.json([{document:{name:"projects/brewmap-next/databases/(default)/documents/user_accounts/other",fields:{canonical_user_id:{stringValue:canonicalUserId}}}}]);
   const matches=[...records.values()].filter(d=>d.name.split("/").at(-2)===collection&&d.fields[filter.field.fieldPath]?.stringValue===filter.value.stringValue);
   return Response.json(matches.length?matches.map(document=>({document})):[{}]);
  }
  if(stage==="rollback")return Response.json({});
  if(stage==="commit"){writes.push(...body.writes);for(const w of body.writes)records.set(w.update.name,w.update);return Response.json({writeResults:[]});}
  throw Error("unexpected");
 }});
 return {handler,calls,writes};
}
test("preflight requires independent explicit enable and registration disabled",async()=>{
 const f=actualCoreFixture();
 for(const c of [config,{...readConfig,BM_BOOTSTRAP_PREFLIGHT_ENABLED:"false"},{...readConfig,BM_BOOTSTRAP_ENABLED:"true"},{...readConfig,BM_BOOTSTRAP_IAM_REVIEWED:"false"}])assert.equal((await f.handler(preflightReq(),c)).status,503);
 assert.equal((await f.handler(req(),readConfig)).status,503);
 assert.equal((await f.handler(req(),{...config,BM_BOOTSTRAP_PREFLIGHT_ENABLED:"true"})).status,503);
 assert.deepEqual(f.calls,[]);
});
test("preflight exercises all point reads and duplicate queries then rolls back without writes",async()=>{
 const f=actualCoreFixture(),res=await f.handler(preflightReq(),readConfig);
 assert.equal(res.status,200);assert.deepEqual(await res.json(),{status:"PREFLIGHT_READY",writePerformed:false,actorProofRequired:true});
 assert.deepEqual(f.calls,["beginTransaction","batchGet","batchGet","batchGet","runQuery","runQuery","runQuery","rollback"]);assert.deepEqual(f.writes,[]);
});
test("registration still uses three create-only writes",async()=>{
 const f=actualCoreFixture(),res=await f.handler(req(),config);assert.equal(res.status,200);assert.deepEqual(await res.json(),{status:"CREATED",actorProofRequired:true});
 assert.equal(f.writes.length,3);assert.ok(f.writes.every(w=>w.currentDocument.exists===false));assert.equal(f.writes[1].update.fields.actor_id.nullValue,null);
});
test("failures expose fixed stages and codes only to matching principal, never upstream content",async()=>{
 for(const [stage,phase] of [["beginTransaction","TRANSACTION_BEGIN"],["batchGet","DOCUMENT_READ"],["runQuery","DUPLICATE_QUERY"],["commit","TRANSACTION_COMMIT"],["rollback","TRANSACTION_ROLLBACK"]]){
  const f=actualCoreFixture({failAt:stage}),res=await f.handler(stage==="rollback"?preflightReq():req(),stage==="rollback"?readConfig:config);
  assert.equal(res.status,409);assert.deepEqual(await res.json(),{status:"REGISTRATION_UNVERIFIED_RETRY_SAME_REQUEST",phase,reason:"FIRESTORE_ACCESS_DENIED"});assert.deepEqual(f.writes,[]);
 }
 const f=actualCoreFixture({oauthFailure:true}),res=await f.handler(preflightReq(),readConfig);
 assert.equal(res.status,409);assert.deepEqual(await res.json(),{status:"REGISTRATION_UNVERIFIED_RETRY_SAME_REQUEST",phase:"SERVICE_ACCOUNT_OAUTH",reason:"FIRESTORE_OAUTH_TOKEN_REQUEST_FAILED"});
 const denied=await f.handler(new Request("https://example.invalid/v1/bootstrap/preflight",{method:"POST",headers:{origin,authorization:"Bearer invalid"},body:"{}"}),readConfig);assert.equal(denied.status,400);
});
test("preflight conflicting identity fails closed with no writes",async()=>{
 const f=actualCoreFixture({conflict:true}),res=await f.handler(preflightReq(),readConfig);assert.equal(res.status,409);assert.equal((await res.json()).reason,"IDENTITY_CONFLICT");assert.deepEqual(f.writes,[]);
});

test("preflight recognizes exact existing registration and never commits or replaces it",async()=>{
 const f=actualCoreFixture();
 assert.equal((await f.handler(req(),config)).status,200);
 assert.equal(f.writes.length,3);
 f.calls.length=0;
 const res=await f.handler(preflightReq(),readConfig);
 assert.equal(res.status,200);assert.deepEqual(await res.json(),{status:"PREFLIGHT_EXISTING",writePerformed:false,actorProofRequired:true});
 assert.equal(f.writes.length,3);assert.ok(!f.calls.includes("commit"));assert.equal(f.calls.at(-1),"rollback");
 const replay=await f.handler(req(),config);assert.deepEqual(await replay.json(),{status:"REPLAY",actorProofRequired:true});assert.equal(f.writes.length,3);
});
test("preflight rejects unauthorized origin, missing token, wrong principal and client-supplied body",async()=>{
 const f=fixture({verified:{uid:"other",claims:{auth_time,firebase:{sign_in_provider:"google.com"}}}});
 const url="https://example.invalid/v1/bootstrap/preflight";
 for(const [options,status] of [[{headers:{origin:"https://other.invalid",authorization:"Bearer test.token"}},403],[{headers:{origin}},401],[{headers:{origin,authorization:"Bearer test.token"},body:"{}"},400],[{headers:{origin,authorization:"Bearer test.token"}},403]]){
  const res=await f.handler(new Request(url,{method:"POST",...options}),readConfig);assert.equal(res.status,status);assert.ok(!Object.hasOwn(await res.json(),"phase"));
 }
 assert.equal(f.writes,0);
});

test("HTTP empty POST stream is accepted but any client bytes are rejected before authentication",async()=>{
 const f=fixture();
 const url="https://example.invalid/v1/bootstrap/existing-google";
 const empty=new Request(url,{method:"POST",headers:{origin,authorization:"Bearer test.token","content-length":"0"},body:""});
 assert.notEqual(empty.body,null);
 assert.equal((await f.handler(empty,config)).status,200);assert.equal(f.writes,1);
 for(const value of ["{}"," ","x"]){
  const nonempty=new Request(url,{method:"POST",headers:{origin,authorization:"Bearer test.token","content-length":"0"},body:value});
  assert.equal((await f.handler(nonempty,config)).status,400);
 }
 assert.equal(f.writes,1);assert.equal(f.authCalls,1);
});
