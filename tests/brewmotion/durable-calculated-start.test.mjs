import test from "node:test";
import assert from "node:assert/strict";
import {createCalculatedBrewStart} from "../../tools/host-session-client/src/calculated-brew-start.mjs";
import {createDurableTimerAuthority} from "../../public/brewmotion/durable-timer-authority.mjs";
const lock=async fn=>fn();
function store(){let v=null;return {load:async()=>structuredClone(v),save:async x=>{v=structuredClone(x);}};}
const ref={request_id:"r1",calculation_input_snapshot_id:"i1",input_revision_no:1,input_hash:"a".repeat(64),calculation_run_id:"u1",recommendation_snapshot_id:"a1",prediction_snapshot_id:"p1"};
test("calculation and Host retries preserve exact request IDs after lost responses",async()=>{
 const journal=store(),calls=[];let failCalc=true,failHost=true;
 const options={baseUrl:"https://runtime.example",authUid:"u1",getCurrentUid:()=>"u1",getIdToken:async()=>"fixture",store:journal,withLock:lock,fetchImpl:async(url,init)=>{
  const body=JSON.parse(init.body);calls.push({url,body});
  if(url.endsWith("/calculations")){if(failCalc){failCalc=false;throw Error("lost");}return new Response(JSON.stringify({status:"COMMITTED_SERVER_CANDIDATE",executionEligible:false,calculationResultRef:ref,prediction:{...ref,prediction_status:"uncalibrated_research",predicted_outputs:{temporal_research:{executionEligible:false}}}}));}
  if(failHost){failHost=false;throw Error("lost");}return new Response(JSON.stringify({status:"COMMITTED",sessionId:body.sessionId,gateStatus:"OPEN",replay:true}));
 }};
 await assert.rejects(createCalculatedBrewStart(options).start({plan:"fixture"}),/lost/);
 await assert.rejects(createCalculatedBrewStart(options).resume(),/lost/);
 const result=await createCalculatedBrewStart(options).resume();
 assert.deepEqual(calls[0],calls[1]);assert.deepEqual(calls[2],calls[3]);
 assert.equal(result.requestId,"r1");assert.equal(result.receipt.sessionId,calls[2].body.sessionId);
 await assert.rejects(createCalculatedBrewStart(options).start({plan:"new"}),/RECOVERY_REQUIRED/);
 assert.equal((await createCalculatedBrewStart(options).resume()).receipt.sessionId,result.receipt.sessionId);assert.equal(calls.length,4);
});
test("Timer lost response is recovered from exact server event without duplicate command",async()=>{
 const journal=store();const events=[];let sends=0;
 const opts={sessionId:"s1",store:journal,withLock:lock,assertScope:()=>{},authority:{async readLifecycle(){return {sessionId:"s1",verification:"SERVER_CONFIRMED",authoritativeLastSequence:events.length,events};},async commitTransition(q){sends++;events.push({sessionId:q.sessionId,type:q.command,operationId:q.operationId,sequence:q.expectedSequence+1,authority:"SERVER_CONFIRMED"});throw Error("lost");}}};
 const q={sessionId:"s1",command:"START",operationId:"o1",expectedSequence:0};
 await assert.rejects(createDurableTimerAuthority(opts).commitTransition(q),/lost/);
 await assert.rejects(createDurableTimerAuthority(opts).commitTransition({...q,operationId:"o2"}),/RECOVERY_REQUIRED/);
 assert.equal(await createDurableTimerAuthority(opts).recover(),true);assert.equal(sends,1);assert.equal(await journal.load(),null);
});
