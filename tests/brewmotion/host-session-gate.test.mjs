import test from "node:test";
import assert from "node:assert/strict";
import {
  createOpenHostSessionGate,
  evaluateHostSessionGate
} from "../../tools/timer-authority/src/host-session-gate.mjs";

const ownerScopeId = "owner-1";
const sessionId = "session-1";
const startFingerprint = "a".repeat(64);
const cancelFingerprint = "b".repeat(64);
const startResult = Object.freeze({command:"START",operationId:"start-1",sequence:1});
const cancelResult = Object.freeze({command:"HOST_CANCEL",operationId:"cancel-1"});

function evaluate(gate,action,extra={}) {
  return evaluateHostSessionGate({
    gate,ownerScopeId,sessionId,action,
    operationId:action==="TIMER_START"?"start-1":"cancel-1",
    requestFingerprint:action==="TIMER_START"?startFingerprint:cancelFingerprint,
    committedAtMs:1000,
    result:action==="TIMER_START"?startResult:cancelResult,
    ...extra
  });
}

function startedGate() {
  return evaluate(createOpenHostSessionGate({ownerScopeId,sessionId}),"TIMER_START").nextGate;
}
function cancelledGate() {
  return evaluate(createOpenHostSessionGate({ownerScopeId,sessionId}),"HOST_CANCEL").nextGate;
}

test("creates a neutral OPEN Gate with no preselected winner",()=>{
  const gate=createOpenHostSessionGate({ownerScopeId,sessionId});
  assert.equal(gate.status,"OPEN");
  assert.equal(gate.winnerKind,null);
  assert.equal(gate.winningOperationId,null);
  assert.equal(Object.isFrozen(gate),true);
});

test("missing Gate fails closed and is not interpreted as OPEN",()=>{
  assert.throws(
    ()=>evaluateHostSessionGate({
      gate:null,ownerScopeId,sessionId,action:"TIMER_START",operationId:"start-1",
      requestFingerprint:startFingerprint,committedAtMs:1000,result:startResult
    }),
    (error)=>error.code==="HOST_SESSION_GATE_UNAVAILABLE"
  );
});

test("wrong Owner or Session cannot use another Gate",()=>{
  const gate=createOpenHostSessionGate({ownerScopeId,sessionId});
  assert.throws(
    ()=>evaluateHostSessionGate({
      gate,ownerScopeId:"owner-2",sessionId,action:"TIMER_START",operationId:"start-1",
      requestFingerprint:startFingerprint,committedAtMs:1000,result:startResult
    }),
    (error)=>error.code==="HOST_SESSION_GATE_SCOPE_MISMATCH"
  );
});

test("Timer START wins OPEN Gate and produces one immutable staged transition",()=>{
  const gate=createOpenHostSessionGate({ownerScopeId,sessionId});
  const decision=evaluate(gate,"TIMER_START");
  assert.equal(decision.allowed,true);
  assert.equal(decision.replay,false);
  assert.equal(decision.nextGate.status,"START_COMMITTED");
  assert.equal(decision.nextGate.winnerKind,"TIMER_START");
  assert.equal(decision.nextGate.winningOperationId,"start-1");
  assert.equal(decision.nextGate.committedAtMs,1000);
  assert.equal(Object.isFrozen(decision.nextGate),true);
  assert.equal(gate.status,"OPEN","input must not be mutated");
});

test("Host Cancel wins OPEN Gate and prevents Timer START",()=>{
  const gate=cancelledGate();
  assert.equal(gate.status,"CANCEL_COMMITTED");
  assert.throws(
    ()=>evaluate(gate,"TIMER_START"),
    (error)=>error.code==="HOST_CANCEL_WON"
  );
});

test("Timer START wins first and pre-start Host Cancel cannot override it",()=>{
  const gate=startedGate();
  assert.throws(
    ()=>evaluate(gate,"HOST_CANCEL"),
    (error)=>error.code==="TIMER_START_WON"
  );
  assert.equal(gate.status,"START_COMMITTED");
});

test("exact Timer START replay returns the previously committed result",()=>{
  const gate=startedGate();
  const replay=evaluate(gate,"TIMER_START");
  assert.equal(replay.allowed,true);
  assert.equal(replay.replay,true);
  assert.deepEqual(replay.result,startResult);
  assert.equal(replay.nextGate,null);
});

test("changed Timer request reusing the winning Operation ID conflicts",()=>{
  const gate=startedGate();
  assert.throws(
    ()=>evaluateHostSessionGate({
      gate,ownerScopeId,sessionId,action:"TIMER_START",operationId:"start-1",
      requestFingerprint:"c".repeat(64),committedAtMs:2000,result:{command:"START",operationId:"start-1"}
    }),
    (error)=>error.code==="OPERATION_ID_CONFLICT"
  );
});

test("different Timer START Operation cannot overwrite an existing winner",()=>{
  const gate=startedGate();
  assert.throws(
    ()=>evaluateHostSessionGate({
      gate,ownerScopeId,sessionId,action:"TIMER_START",operationId:"start-2",
      requestFingerprint:"c".repeat(64),committedAtMs:2000,result:{command:"START",operationId:"start-2"}
    }),
    (error)=>error.code==="HOST_START_ALREADY_COMMITTED"
  );
});

test("exact Host Cancel replay returns the previous result",()=>{
  const gate=cancelledGate();
  const replay=evaluate(gate,"HOST_CANCEL");
  assert.equal(replay.allowed,true);
  assert.equal(replay.replay,true);
  assert.deepEqual(replay.result,cancelResult);
});

test("PAUSE/RESUME/STOP require START_COMMITTED and do not mutate the Gate",()=>{
  const gate=startedGate();
  for (const command of ["PAUSE","RESUME","STOP"]) {
    const decision=evaluateHostSessionGate({
      gate,ownerScopeId,sessionId,action:"TIMER_TRANSITION",
      operationId:"transition-"+command,requestFingerprint:"d".repeat(64),
      result:{command}
    });
    assert.equal(decision.allowed,true);
    assert.equal(decision.nextGate,null);
    assert.equal(gate.status,"START_COMMITTED");
  }
});

test("Timer lifecycle transitions are blocked after Host Cancel or before Start",()=>{
  const open=createOpenHostSessionGate({ownerScopeId,sessionId});
  const cancelled=cancelledGate();
  for (const gate of [open,cancelled]) {
    assert.throws(
      ()=>evaluateHostSessionGate({
        gate,ownerScopeId,sessionId,action:"TIMER_TRANSITION",operationId:"p",
        requestFingerprint:"d".repeat(64),result:{command:"PAUSE"}
      }),
      (error)=>["HOST_START_NOT_COMMITTED","HOST_CANCEL_WON"].includes(error.code)
    );
  }
});

test("corrupt state, invalid winner tuple, unknown action and invalid time fail closed",()=>{
  const gate=createOpenHostSessionGate({ownerScopeId,sessionId});
  assert.throws(
    ()=>evaluateHostSessionGate({
      gate:{...gate,status:"START_COMMITTED"},ownerScopeId,sessionId,action:"TIMER_START",
      operationId:"start-1",requestFingerprint:startFingerprint,committedAtMs:1000,result:startResult
    }),
    (error)=>error.code==="HOST_SESSION_GATE_STATE_INVALID"
  );
  assert.throws(()=>evaluate(gate,"UNKNOWN"),(error)=>error.code==="HOST_SESSION_GATE_ACTION_INVALID");
  assert.throws(
    ()=>evaluateHostSessionGate({
      gate,ownerScopeId,sessionId,action:"TIMER_START",operationId:"start-1",
      requestFingerprint:startFingerprint,committedAtMs:-1,result:startResult
    }),
    (error)=>error.code==="HOST_SESSION_GATE_TIME_INVALID"
  );
});
