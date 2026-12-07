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

function cancellationFixture(){
 const journal=store(),calls=[],sessions=new Map();let uid="u1",behavior="ok",tail=Promise.resolve(),failSave=false;
 const durable={load:journal.load,async save(x){if(failSave)throw Error("fixture save failed");await journal.save(x);}};
 const options={baseUrl:"https://runtime.example",authUid:"u1",getCurrentUid:()=>uid,getIdToken:async()=>"fixture",store:durable,withLock:fn=>{const p=tail.then(fn);tail=p.catch(()=>{});return p;},fetchImpl:async(url,init)=>{
  const body=JSON.parse(init.body);calls.push({url,body});
  if(url.endsWith("/calculations"))return new Response(JSON.stringify({status:"COMMITTED_SERVER_CANDIDATE",executionEligible:false,calculationResultRef:ref,prediction:{...ref,prediction_status:"uncalibrated_research",predicted_outputs:{temporal_research:{executionEligible:false}}}}));
  if(url.endsWith("/cancel")){
   const sessionId=url.split("/").at(-2),session=sessions.get(sessionId);
   assert.ok(session);
   if(behavior==="before")throw Error("lost before commit");
   if(behavior==="start-won")return new Response(JSON.stringify({error:"TIMER_START_WON"}),{status:409});
   if(behavior==="other-cancel")return new Response(JSON.stringify({error:"HOST_CANCEL_ALREADY_COMMITTED"}),{status:409});
   if(behavior==="wrong")return new Response(JSON.stringify({status:"CANCELLED",sessionId,operationId:"wrong",reason:body.reason,committedAtMs:1,replay:false}));
   const replay=!!session.cancel;if(replay)assert.deepEqual(session.cancel,body);else session.cancel=structuredClone(body);
   if(behavior==="after")throw Error("lost after commit");
   if(behavior==="scope")uid="u2";
   if(behavior==="clear-fails")failSave=true;
   return new Response(JSON.stringify({status:"CANCELLED",sessionId,operationId:body.operationId,reason:body.reason,committedAtMs:1,replay}));
  }
  if(!sessions.has(body.sessionId))sessions.set(body.sessionId,{original:structuredClone(body),cancel:null});
  return new Response(JSON.stringify({status:"COMMITTED",sessionId:body.sessionId,gateStatus:"OPEN",replay:false}));
 }};
 const flow=()=>createCalculatedBrewStart(options);
 return {flow,journal,calls,sessions,setBehavior:v=>{behavior=v;},setUid:v=>{uid=v;},setFailSave:v=>{failSave=v;}};
}
const target=r=>({sessionId:r.receipt.sessionId,inputHash:r.inputHash});
test("verified pre-start cancel releases only its journal and permits a distinct new session",async()=>{
 const f=cancellationFixture(),a=await f.flow().start({plan:"original"}),old=structuredClone(f.sessions.get(a.receipt.sessionId).original);
 assert.equal(await f.flow().pendingCancellation(),null);
 const result=await f.flow().cancel(target(a));assert.equal(result.status,"CANCELLED");assert.equal(await f.journal.load(),null);
 const b=await f.flow().start({plan:"revised"});assert.notEqual(b.receipt.sessionId,a.receipt.sessionId);
 assert.deepEqual(f.sessions.get(a.receipt.sessionId).original,old);assert.ok(f.sessions.get(a.receipt.sessionId).cancel);
});
test("cancel lost before or after commit retains exact request and blocks resume/new start",async()=>{
 for(const behavior of ["before","after"]){
  const f=cancellationFixture(),a=await f.flow().start({plan:"original"});
  f.setBehavior(behavior);await assert.rejects(f.flow().cancel(target(a)),/lost/);
  const j=await f.journal.load();assert.equal(j.cancel.sessionId,a.receipt.sessionId);
  assert.deepEqual(await f.flow().pendingCancellation(),target(a));
  await assert.rejects(f.flow().resume(),/CANCEL_RECOVERY_REQUIRED/);
  await assert.rejects(f.flow().start({plan:"new"}),/RECOVERY_REQUIRED/);
  f.setBehavior("ok");const r=await f.flow().cancel(target(a));
  assert.equal(r.replay,behavior==="after");assert.deepEqual(f.calls.at(-1),f.calls.at(-2));assert.equal(await f.journal.load(),null);
 }
});
test("wrong receipt and other cancellation retain journal; exact START winner permits recovery",async()=>{
 for(const behavior of ["wrong","other-cancel","start-won"]){
  const f=cancellationFixture(),a=await f.flow().start({plan:"original"});
  f.setBehavior(behavior);await assert.rejects(f.flow().cancel(target(a)));
  const j=await f.journal.load();assert.equal(j.ids.sessionId,a.receipt.sessionId);
  if(behavior==="start-won"){assert.equal(j.cancel,undefined);assert.equal((await f.flow().resume()).receipt.sessionId,a.receipt.sessionId);}
  else {assert.ok(j.cancel);await assert.rejects(f.flow().resume(),/CANCEL_RECOVERY_REQUIRED/);}
 }
});
test("account switch or failed local release preserves exact cancellation for same-account replay",async()=>{
 for(const behavior of ["scope","clear-fails"]){
  const f=cancellationFixture(),a=await f.flow().start({plan:"original"});
  f.setBehavior(behavior);await assert.rejects(f.flow().cancel(target(a)));
  assert.ok((await f.journal.load()).cancel);
  if(behavior==="scope"){await assert.rejects(f.flow().cancel(target(a)),/SCOPE_CHANGED/);f.setUid("u1");}
  f.setFailSave(false);f.setBehavior("ok");const r=await f.flow().cancel(target(a));assert.equal(r.replay,true);assert.equal(await f.journal.load(),null);
 }
});
test("cancel rejects mismatched session/hash, failed durable write and concurrent duplicate",async()=>{
 const f=cancellationFixture(),a=await f.flow().start({plan:"original"}),n=f.calls.length;
 await assert.rejects(f.flow().cancel({...target(a),sessionId:"wrong"}),/SESSION_UNVERIFIED/);
 await assert.rejects(f.flow().cancel({...target(a),inputHash:"b".repeat(64)}),/SESSION_UNVERIFIED/);
 f.setFailSave(true);await assert.rejects(f.flow().cancel(target(a)),/save failed/);assert.equal(f.calls.length,n);
 f.setFailSave(false);
 const outcomes=await Promise.allSettled([f.flow().cancel(target(a)),f.flow().cancel(target(a))]);
 assert.equal(outcomes.filter(x=>x.status==="fulfilled").length,1);assert.equal(f.calls.length,n+1);assert.equal(await f.journal.load(),null);
});
