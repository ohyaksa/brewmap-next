import test from "node:test";
import assert from "node:assert/strict";
import {createServerCalculatedHostResolver,isServerCalculatedHostResolver} from "../src/calculated-host-session-resolver.mjs";
import {createFirestoreRestHostSessionPersistence} from "../../timer-authority/src/firestore-rest-host-session-persistence.mjs";
import {createCalculatedHostServerWorker} from "../../timer-authority/src/calculated-host-server-worker.mjs";
const approval={projectId:"brewmap-next",rootMappingReviewed:true,iamReviewed:true,rulesReviewed:true,recoveryReviewed:true,hostGateReviewed:true};
const config={projectId:"brewmap-next",enabled:true,approval,validateItem:()=>true};
test("server resolver remains disabled unless the root mapping and reviews are configured",()=>{
 for(const patch of [{enabled:false},{projectId:"demo-brewmap-next"},{approval:{...approval,hostGateReviewed:false}}])assert.throws(()=>createServerCalculatedHostResolver({...config,...patch}),/CALCULATED_HOST_SERVER_DISABLED/);
 const resolver=createServerCalculatedHostResolver(config);
 assert.equal(isServerCalculatedHostResolver(resolver),true);
 assert.equal(isServerCalculatedHostResolver(()=>{}),false);
 const opts={client:{runTransaction(){}},projectId:"brewmap-next",getAuthenticatedUid:async()=>"synthetic-uid",resolveOwnerActorInTransaction:async()=>{}};
 assert.throws(()=>createFirestoreRestHostSessionPersistence({...opts,resolveCalculatedSessionRecord:()=>{}}),/CALCULATED_HOST_ISOLATED_ONLY/);
 assert.doesNotThrow(()=>createFirestoreRestHostSessionPersistence({...opts,resolveCalculatedSessionRecord:resolver}));
 assert.throws(()=>createFirestoreRestHostSessionPersistence({...opts,databaseId:"alternate",resolveCalculatedSessionRecord:resolver}),/CALCULATED_HOST_ISOLATED_ONLY/);
});
test("root resolver rejects missing or foreign records and forged request fields before mapping",async()=>{
 const resolver=createServerCalculatedHostResolver(config),reads=[];
 const args={sessionId:"session1",ownerActorId:"actor1",sessionDraft:{calculation_request_id:"request1"},existingRecord:null};
 const missing={getDocument:async ({documentPath})=>{reads.push(documentPath);return null;}};
 await assert.rejects(resolver({...args,transaction:missing}),/CALCULATED_HOST_REQUEST_FORBIDDEN/);
 assert.deepEqual(reads,["brewiq_calculation_requests/request1"]);
 await assert.rejects(resolver({...args,transaction:missing,sessionDraft:{...args.sessionDraft,plan_snapshot:{}}}),/CALCULATED_HOST_INPUT_INVALID/);
 assert.equal(reads.length,1);
 const root="projects/brewmap-next/databases/(default)/documents/brewiq_calculation_requests/request1";
 const row={name:root,fields:{request_id:{stringValue:"request1"},owner_actor_id:{stringValue:"other"}}};
 await assert.rejects(resolver({...args,transaction:{getDocument:async()=>row}}),/CALCULATED_HOST_OWNER_MISMATCH/);
 await assert.rejects(resolver({...args,transaction:{getDocument:async()=>({...row,name:"wrong"})}}),/CALCULATED_HOST_DOCUMENT_MISMATCH/);
});
test("disabled Worker rejects all Host and Timer routes without contacting any service",async()=>{
 let calls=0;
 const handle=createCalculatedHostServerWorker({validateDefinition:()=>true,fetchImpl:async()=>{calls++;throw Error("unexpected transport");}});
 for(const [path,method] of [["/v1/brew-sessions","POST"],["/v1/brew-sessions/s1/timer","GET"],["/v1/brew-sessions/s1/timer","POST"],["/v1/brew-sessions/s1/cancel","POST"]]){
  const result=await handle(new Request("https://example.invalid"+path,{method}),{FIREBASE_PROJECT_ID:"brewmap-next"});
  assert.equal(result.status,503);
  assert.equal((await result.json()).error,"HOST_SERVER_DISABLED");
 }
 assert.equal(calls,0);
});
