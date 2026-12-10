import {test} from "node:test";
import assert from "node:assert/strict";
import {attachCommittedMotionRuntime} from "../../public/brewmotion/committed-motion-runtime.mjs";

function fixture(){
 const ref={request_id:"r1",calculation_input_snapshot_id:"i1",input_revision_no:1,input_hash:"a".repeat(64),calculation_run_id:"u1",prediction_snapshot_id:"p1"};
 const pair={verifiedUid:"uid1",session:{brew_session_id:"s1",owner_actor_id:"a1",session_status:"committed",plan_snapshot:{calculation_result_ref:ref}},prediction:{...ref,owner_actor_id:"a1",prediction_status:"uncalibrated_research",predicted_outputs:{temporal_research:{executionEligible:false}}}};
 let uid="uid1",reads=0,writes=0,loadCalls=0,events=[],clock=1000;
 const options={receipt:{status:"COMMITTED",sessionId:"s1",gateStatus:"OPEN",replay:false},requestId:"r1",inputHash:ref.input_hash,authUid:uid,getCurrentUid:()=>uid,loadCommittedPair:async()=>{loadCalls++;return pair;},authority:{async readLifecycle(){reads++;return {sessionId:"s1",verification:"SERVER_CONFIRMED",serverNowUtcMs:clock,authoritativeLastSequence:events.length,events:[...events]};},async commitTransition(req){writes++;const event={sessionId:req.sessionId,type:req.command,eventId:"e"+(events.length+1),operationId:req.operationId,sequence:events.length+1,serverConfirmedAtMs:clock,authority:"SERVER_CONFIRMED"};events.push(event);return {...req,sequence:event.sequence,verification:"SERVER_CONFIRMED",serverNowUtcMs:clock,event};}}};
 return {options,pair,setUid:v=>{uid=v;},setClock:v=>{clock=v;},counts:()=>({reads,writes,loadCalls})};
}
test("committed pair and server reconcile are required before runtime attachment",async()=>{
 const f=fixture();
 const runtime=await attachCommittedMotionRuntime(f.options);
 try{
  assert.equal(runtime.sessionId,"s1");
  assert.equal(runtime.getProjection().status,"IDLE");
  assert.equal(runtime.getProjection().verification,"SERVER_CONFIRMED");
  assert.equal(Object.isFrozen(runtime.records.session.plan_snapshot.calculation_result_ref),true);
  assert.equal(f.counts().writes,0);
  assert.equal((await runtime.command("start","op1")).status,"CONFIRMED");
  f.setClock(21000);
  assert.equal((await runtime.reconcile()).status,"SERVER_CONFIRMED");
  assert.equal(runtime.getProjection().elapsedMs,20000);
  await runtime.command("pause","op2");f.setClock(31000);
  await runtime.reconcile();assert.equal(runtime.getProjection().elapsedMs,20000);
  await runtime.command("resume","op3");f.setClock(46000);
  await runtime.command("stop","op4");assert.equal(runtime.getProjection().status,"STOPPED");
  assert.equal(runtime.getProjection().elapsedMs,35000);
 }finally{runtime.dispose();}
 assert.equal(runtime.getProjection(),null);
});
test("preview, cancelled receipt and mismatched stored pair never open Timer",async()=>{
 for(const gateStatus of ["CANCEL_COMMITTED","UNVERIFIED"]){
  const f=fixture();f.options.receipt.gateStatus=gateStatus;
  await assert.rejects(attachCommittedMotionRuntime(f.options),/HOST_NOT_COMMITTED/);
  assert.deepEqual(f.counts(),{reads:0,writes:0,loadCalls:0});
 }
 const f=fixture();f.options.receipt.status="LOCAL_PLAN_PREVIEW";
 await assert.rejects(attachCommittedMotionRuntime(f.options),/HOST_NOT_COMMITTED/);
 for(const key of ["input_hash","request_id","calculation_run_id","owner_actor_id"]){
  const g=fixture();g.pair.prediction[key]="wrong";
  await assert.rejects(attachCommittedMotionRuntime(g.options),/PAIR_UNVERIFIED/);
  assert.equal(g.counts().reads,0);
 }
});
test("UID switch and unverified server lifecycle fail closed",async()=>{
 const f=fixture();f.options.loadCommittedPair=async()=>{f.setUid("uid2");return f.pair;};
 await assert.rejects(attachCommittedMotionRuntime(f.options),/SCOPE_CHANGED/);
 assert.equal(f.counts().reads,0);
 const g=fixture();g.options.authority.readLifecycle=async()=>({verification:"UNVERIFIED"});
 await assert.rejects(attachCommittedMotionRuntime(g.options),/TIMER_UNVERIFIED/);
 const h=fixture();const runtime=await attachCommittedMotionRuntime(h.options);
 try{h.setUid("uid2");assert.equal(runtime.getProjection(),null);await assert.rejects(runtime.command("start","op1"),/SCOPE_CHANGED/);assert.equal(h.counts().writes,0);}finally{runtime.dispose();}
});
test("failed refresh clears previously confirmed projection",async()=>{
 const f=fixture();const runtime=await attachCommittedMotionRuntime(f.options);
 try{f.options.authority.readLifecycle=async()=>{throw Error("offline");};assert.equal((await runtime.reconcile()).status,"UNVERIFIED");assert.equal(runtime.getProjection().elapsedMs,null);await assert.rejects(runtime.command("start","op1"),/TIMER_STATE_UNVERIFIED/);}finally{runtime.dispose();}
});

test("running Timer loses verified projection offline and resumes only from server history",async()=>{
 const f=fixture(),published=[];
 f.options.onProjection=p=>published.push(p);
 const runtime=await attachCommittedMotionRuntime(f.options);
 const read=f.options.authority.readLifecycle;
 try{
  assert.equal((await runtime.command("start","op1")).status,"CONFIRMED");
  f.setClock(21000);
  assert.equal((await runtime.reconcile()).status,"SERVER_CONFIRMED");
  assert.equal(runtime.getProjection().elapsedMs,20000);
  const writes=f.counts().writes;
  f.options.authority.readLifecycle=async()=>{throw Error("fixture offline");};
  assert.equal((await runtime.reconcile()).status,"UNVERIFIED");
  assert.equal(runtime.getProjection().elapsedMs,null);
  assert.equal(published.at(-1).elapsedMs,null);
  for(const [command,id] of [["pause","op2"],["resume","op3"],["stop","op4"]]){
   await assert.rejects(runtime.command(command,id),/TIMER_STATE_UNVERIFIED/);
  }
  assert.equal(f.counts().writes,writes);
  f.setClock(41000);
  f.options.authority.readLifecycle=read;
  assert.equal((await runtime.reconcile()).status,"SERVER_CONFIRMED");
  assert.equal(runtime.getProjection().status,"RUNNING");
  assert.equal(runtime.getProjection().elapsedMs,40000);
  assert.equal(f.counts().writes,writes);
  assert.equal((await runtime.command("stop","op5")).status,"CONFIRMED");
  assert.equal(runtime.getProjection().status,"STOPPED");
  assert.equal(f.counts().writes,writes+1);
 }finally{runtime.dispose();}
});

test("account-owned pair attaches and rejects mismatched or mixed owner fields before timer",async()=>{
 const f=fixture(),owner="usr1_"+"A".repeat(43);
 for(const r of [f.pair.session,f.pair.prediction]){delete r.owner_actor_id;r.owner_user_id=owner;}
 const runtime=await attachCommittedMotionRuntime(f.options);try{assert.equal((await runtime.command("start","op1")).status,"CONFIRMED");}finally{runtime.dispose();}
 const counts=f.counts();f.pair.prediction.owner_actor_id="foreign";await assert.rejects(attachCommittedMotionRuntime(f.options),/PAIR_UNVERIFIED/);
 assert.equal(f.counts().reads,counts.reads);assert.equal(f.counts().writes,counts.writes);
});