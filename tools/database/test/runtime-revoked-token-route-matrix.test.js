import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createOwnerLibraryWorker} from "../src/owner-library-worker.mjs";
import {createCalculationServerWorker} from "../src/calculation-server-worker.mjs";
import {createCalculatedHostServerWorker} from "../../timer-authority/src/calculated-host-server-worker.mjs";
import {createCommittedMotionReadWorker} from "../../timer-authority/src/committed-motion-read-worker.mjs";
import {createActualResultWorker} from "../src/actual-result-worker.mjs";
import {createMasterBrewRecordsWorker} from "../src/master-brew-records-worker.mjs";
import {createRuntimeDiagnostic} from "../src/runtime-diagnostic.mjs";

// Synthetic provider and local Request/Response only. Never acquire an access
// token or contact an actual backend. Test-only flags do not change deployment.
const uid="synthetic-runtime-user",origin="https://ohyaksa.github.io";
const env={FIREBASE_PROJECT_ID:"brewmap-next",BREWMAP_ALLOWED_ORIGIN:origin,
 FIRESTORE_SERVICE_ACCOUNT_EMAIL:"synthetic@example.invalid",FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY:"synthetic",
 FIREBASE_WEB_API_KEY:"synthetic",BM_MASTER_AUTH_UID:uid,BM_DIAGNOSTIC_OWNER_UID:uid,
 BM_MASTER_READ_SERVICE_ACCOUNT_EMAIL:"synthetic-master@example.invalid",BM_MASTER_READ_SERVICE_ACCOUNT_PRIVATE_KEY:"synthetic",
 ...Object.fromEntries([
 "BM_LIBRARY_ENABLED","BM_LIBRARY_ROOT_MAPPING_REVIEWED","BM_LIBRARY_IAM_REVIEWED","BM_LIBRARY_RECOVERY_REVIEWED",
 ...["BEAN","PURCHASE","RECIPE","PRODUCT","SELECTED_PURCHASE","PROFILE","LOT"].map(k=>"BM_LIBRARY_"+k+"_WRITE_ENABLED"),
 "BM_CALC_ENABLED","BM_CALC_ROOT_MAPPING_REVIEWED","BM_CALC_IAM_REVIEWED","BM_CALC_RULES_REVIEWED","BM_CALC_RECOVERY_REVIEWED","BM_CALC_HISTORY_ENABLED","BM_CALC_HISTORY_REVIEWED",
 "BM_HOST_ENABLED","BM_HOST_ROOT_MAPPING_REVIEWED","BM_HOST_IAM_REVIEWED","BM_HOST_RULES_REVIEWED","BM_HOST_RECOVERY_REVIEWED","BM_HOST_CANCEL_GATE_INTEGRATION_VERIFIED",
 "BM_MOTION_READ_ENABLED","BM_MOTION_ROOT_MAPPING_REVIEWED","BM_MOTION_SERVER_REVIEWED","BM_GATE_READ_ENABLED","BM_GATE_READ_REVIEWED",
 "BM_RESULT_ENABLED","BM_RESULT_ROOT_MAPPING_REVIEWED","BM_RESULT_IAM_REVIEWED","BM_RESULT_RULES_REVIEWED","BM_RESULT_RECOVERY_REVIEWED",
 "BM_MASTER_READ_ENABLED","BM_MASTER_ROLE_REVIEWED","BM_MASTER_PRIVACY_REVIEWED","BM_MASTER_READ_IAM_REVIEWED"
 ].map(k=>[k,"true"]))};
const groups=[
 [createOwnerLibraryWorker,[["GET","/v1/library"],...["beans","purchases","recipes","products","selected-purchases","product-profiles","lots"].map(k=>["POST","/v1/library/"+k])]],
 [createCalculationServerWorker,[["POST","/v1/brewiq/calculations"],["GET","/v1/brewiq/calculations/history"]]],
 [createCalculatedHostServerWorker,[["POST","/v1/brew-sessions"],["GET","/v1/brew-sessions/session1/timer"],["POST","/v1/brew-sessions/session1/timer"],["POST","/v1/brew-sessions/session1/cancel"]]],
 [createCommittedMotionReadWorker,[["GET","/v1/brew-sessions/session1/motion"],["GET","/v1/brew-sessions/session1/gate"]]],
 [createActualResultWorker,[["POST","/v1/brew-sessions/session1/results"]]],
 [createMasterBrewRecordsWorker,[["GET","/v1/master/access"],["GET","/v1/master/brew-records"]]],
 [createRuntimeDiagnostic,[["GET","/v1/diagnostics/read-only"]]]
];
for(const [factory,routes] of groups){
 test(factory.name+" denies suspended and reactivated-but-revoked token on every route before database access",async()=>{
  let mode="suspended",lookups=0,db=0,verified=0;
  const denyBackend=()=>{db++;throw Error("DATABASE_MUST_NOT_BE_REACHED");};
  const handler=factory({accountNativeLibrary:true,accountNativeCalculations:true,accountNativeSessions:true,accountNativeMotion:true,accountNativeResults:true,validateDefinition:()=>true,recommendationReview:()=>{},predictionReview:()=>{},
   cryptoImpl:{randomUUID},createClient:denyBackend,createService:denyBackend,createWriter:denyBackend,
   createLibrary:denyBackend,listRecords:denyBackend,
   createAuth:()=>({verifyFirebaseIdToken:async token=>{verified++;assert.equal(token,"synthetic-old-token");return {uid,claims:{auth_time:100}};},getFirestoreAccessToken:denyBackend}),
   fetchImpl:async url=>{
    if(!String(url).startsWith("https://identitytoolkit.googleapis.com/v1/accounts:lookup?"))return denyBackend();
    lookups++;
    return Response.json({users:[{localId:uid,disabled:mode==="suspended",validSince:mode==="suspended"?"100":"101"}]});
   }});
  for(const [method,path] of routes){
   for(mode of ["suspended","reactivated"]){
    const prev=lookups;
    const r=await handler(new Request("https://synthetic.invalid"+path,{method,headers:{origin,authorization:"Bearer synthetic-old-token",...(method==="POST"?{"content-type":"application/json"}:{})},...(method==="POST"?{body:"{}"}:{})}),env);
    assert.equal(r.status,401,method+" "+path+" "+mode);
    assert.equal(lookups,prev+1,method+" "+path+" must check current provider state");
    assert.equal(db,0,"no service token, client, or database operation");
   }
  }
  assert.equal(verified,routes.length*2);
 });
}

test("account-native core constructors preserve independent disabled route gates",async()=>{
 const forbidden=()=>{throw Error("DISABLED_BACKEND_MUST_NOT_BE_REACHED");};
 const options={accountNativeLibrary:true,accountNativeCalculations:true,accountNativeSessions:true,accountNativeMotion:true,accountNativeResults:true,validateDefinition:()=>true,recommendationReview:()=>{},predictionReview:()=>{},cryptoImpl:{randomUUID},createAuth:forbidden,fetchImpl:forbidden,createClient:forbidden,createService:forbidden,createWriter:forbidden,createLibrary:forbidden};
 for(const [factory,routes] of groups.slice(0,5)){
  const handler=factory(options);
  for(const [method,path] of routes){const res=await handler(new Request("https://synthetic.invalid"+path,{method,headers:{origin,authorization:"Bearer token",...(method==="POST"?{"content-type":"application/json"}:{})},...(method==="POST"?{body:"{}"}:{})}),{FIREBASE_PROJECT_ID:"brewmap-next",BREWMAP_ALLOWED_ORIGIN:origin});assert.equal(res.status,503,method+" "+path);}
 }
});
