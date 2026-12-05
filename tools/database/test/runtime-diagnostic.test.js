import test from "node:test";
import assert from "node:assert/strict";
import {createRuntimeDiagnostic} from "../src/runtime-diagnostic.mjs";
const origin="https://ohyaksa.github.io",uid="test_owner",name="projects/brewmap-next/databases/(default)/documents/identity_crosswalks/"+uid;
const env={FIREBASE_PROJECT_ID:"brewmap-next",BREWMAP_ALLOWED_ORIGIN:origin,BM_DIAGNOSTIC_OWNER_UID:uid,FIRESTORE_SERVICE_ACCOUNT_EMAIL:"synthetic@example.test",FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY:"synthetic",FIREBASE_WEB_API_KEY:"synthetic"};
const request=(options={})=>new Request("https://runtime.example.test/v1/diagnostics/read-only"+(options.search??""),{method:options.method??"GET",headers:{origin:options.origin??origin,authorization:options.token??"Bearer synthetic"}});
function fixture({actualUid=uid,disabled=false,revoked=false,serviceFail=false,readFail=false,found=false,wrongName=false,lookupFail=false,tokenFail=false,checkTrim=false}={}){
 const calls=[];
 const h=createRuntimeDiagnostic({createAuth:(config)=>({verifyFirebaseIdToken:async()=>{if(checkTrim)assert.equal(config.serviceAccountPrivateKey,"synthetic");if(tokenFail)throw Error("synthetic token error");return {uid:actualUid,claims:{auth_time:100}};},getFirestoreAccessToken:async()=>{if(serviceFail)throw Error("synthetic secret");calls.push("oauth");return "synthetic access token";}}),fetchImpl:async(url,init)=>{
  if(url.startsWith("https://identitytoolkit.googleapis.com/")){calls.push("lookup");if(lookupFail)return new Response("synthetic confidential error",{status:403});return Response.json({users:[{localId:actualUid,disabled,validSince:revoked?"101":"99"}]});}
  assert.equal(url,"https://firestore.googleapis.com/v1/projects/brewmap-next/databases/(default)/documents:batchGet");assert.equal(init.method,"POST");assert.deepEqual(JSON.parse(init.body).documents,[name]);assert.ok(JSON.parse(init.body).mask);
  calls.push("read");return readFail?new Response("synthetic confidential error",{status:403}):Response.json([{readTime:"2026-12-05T00:00:00Z",...(found?{found:{name:wrongName?name+"x":name,fields:{private:{stringValue:"never return"}}}}:{missing:wrongName?name+"x":name})}]);
 }});
 return {h,calls};
}
test("disabled, wrong origin, non-GET and missing authorization perform no upstream operations",async()=>{
 const {h,calls}=fixture();
 for(const [req,e,status] of [[request(),{...env,BM_DIAGNOSTIC_OWNER_UID:""},503],[request({origin:"https://other.example.test"}),env,403],[request({method:"POST"}),env,405],[request({token:""}),env,401],[request({search:"?uid=other"}),env,404]])assert.equal((await h(req,e)).status,status);
 assert.deepEqual(calls,[]);
});
test("different UID, disabled account and revoked sign-in never acquire service token",async()=>{
 for(const opts of [{actualUid:"other"},{disabled:true},{revoked:true}]){const {h,calls}=fixture(opts);assert.ok([401,403].includes((await h(request(),env)).status));assert.ok(!calls.includes("oauth"));assert.ok(!calls.includes("read"));}
});
test("valid owner reads only exact crosswalk and reports existence without fields",async()=>{
 for(const found of [false,true]){const {h,calls}=fixture({found});const res=await h(request(),env);assert.equal(res.status,200);assert.deepEqual(await res.json(),{status:"READ_VERIFIED",identityRecord:found?"PRESENT":"MISSING"});assert.deepEqual(calls,["lookup","oauth","read"]);assert.equal(res.headers.get("cache-control"),"no-store");}
});
test("service token, Firestore errors and mismatched reply fail closed without revealing upstream data",async()=>{
 for(const [opts,status] of [[{serviceFail:true},"SERVICE_AUTH_UNVERIFIED"],[{readFail:true},"FIRESTORE_READ_UNVERIFIED"],[{wrongName:true},"FIRESTORE_READ_UNVERIFIED"]]){const {h}=fixture(opts);const res=await h(request(),env);assert.equal(res.status,503);assert.deepEqual(await res.json(),{status});}
});

test("failure stages remain distinct and never grant read on failed authentication",async()=>{
 for(const [opts,status,http] of [[{tokenFail:true},"AUTH_UNVERIFIED",401],[{lookupFail:true},"ACCOUNT_LOOKUP_UNVERIFIED",503],[{revoked:true},"ACCOUNT_STATE_UNVERIFIED",401],[{disabled:true},"ACCOUNT_STATE_UNVERIFIED",401]]){const {h,calls}=fixture(opts);const res=await h(request(),env);assert.equal(res.status,http);assert.deepEqual(await res.json(),{status});assert.ok(!calls.includes("oauth"));assert.ok(!calls.includes("read"));}
 const {h}=fixture({checkTrim:true});const res=await h(request(),{...env,FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY:"synthetic\n"});assert.equal(res.status,200);
});

test("lookup reports only allowlisted categories and preserves denial",async()=>{
 for(const [error,status] of [[{details:[{reason:"API_KEY_INVALID",metadata:{key:"secret"}}]},"LOOKUP_KEY_INVALID"],[{details:[{reason:"API_KEY_SERVICE_BLOCKED"}]},"LOOKUP_KEY_RESTRICTED"],[{message:"INVALID_ID_TOKEN"},"LOOKUP_TOKEN_REJECTED"],[{message:"private unexpected response"},"ACCOUNT_LOOKUP_UNVERIFIED"]]){
  let oauth=false;
  const h=createRuntimeDiagnostic({createAuth:()=>({verifyFirebaseIdToken:async()=>({uid,claims:{auth_time:100}}),getFirestoreAccessToken:async()=>{oauth=true;throw Error("must not run");}}),fetchImpl:async(url)=>{assert.equal(url,"https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=synthetic");return Response.json({error},{status:400});}});
  const res=await h(request(),{...env,FIREBASE_WEB_API_KEY:" synthetic\n"});assert.equal(res.status,503);assert.deepEqual(await res.json(),{status});assert.equal(oauth,false);
 }
});
