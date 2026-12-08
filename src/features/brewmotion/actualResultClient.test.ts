// @vitest-environment jsdom
import {afterEach,beforeEach,describe,it,expect,vi} from "vitest";
import type {Auth} from "firebase/auth";
import {emptyActualInput} from "./actualResultDraft";
import {saveActualResultDraft,submitActualResult,resultPayload,verifyResultReceipt,type ResultReceipt} from "./actualResultClient";
import type {StartReceipt} from "./actualBrewRuntime";
const uid="test-uid",sessionId="bs_123",inputHash="a".repeat(64);
const start:StartReceipt={receipt:{status:"COMMITTED",sessionId,gateStatus:"OPEN",replay:false},requestId:"r1",inputHash};
const key="brewmap.runtime.v1:"+uid+":result:"+sessionId;
const startKey="brewmap.runtime.v1:"+uid+":start";
const auth={currentUser:{uid,getIdToken:async()=>"fixture-token"}} as unknown as Auth;
const base="https://runtime.example";
const input=emptyActualInput();input.doseG="20";input.tdsPercent="1.5";input.beverageG="260";
const receipt:ResultReceipt={status:"RESULT_COMMITTED",sessionId,inputHash,measurementId:"BM-MEAS-"+"b".repeat(64),evaluationId:null,replay:false,comparison:[{key:"EY",unit:"%",actual:19.5,predicted:20,difference:-0.5},{key:"TDS",unit:"%",actual:1.5,predicted:null,difference:null},{key:"BEVERAGE",unit:"g",actual:260,predicted:270,difference:-10}]};
const journal=()=>JSON.parse(localStorage.getItem(key)??"null");
beforeEach(()=>{vi.stubGlobal("navigator",{locks:{request:async(_key:string,fn:()=>Promise<unknown>)=>fn()}});vi.stubGlobal("crypto",{randomUUID:()=>"00000000-0000-4000-8000-000000000001"});});
afterEach(()=>{localStorage.clear();vi.unstubAllGlobals();});
describe("actual result local recovery",()=>{
 it("keeps unsent draft independent of network; never replaces pending request",async()=>{
  await saveActualResultDraft({auth,uid,start,input});
  expect(journal().input).toEqual(input);expect(journal().submission).toBeUndefined();
  localStorage.setItem(key,JSON.stringify({input,submission:resultPayload(input,inputHash)}));
  await expect(saveActualResultDraft({auth,uid,start,input:{...input,tdsPercent:"1.6"}})).rejects.toThrow();
  expect(journal().input.tdsPercent).toBe("1.5");
 });
 it("replays identical request after failure and releases only the matching start journal",async()=>{
  localStorage.setItem(startKey,JSON.stringify({uid,phase:"COMMITTED",ids:{sessionId,operationId:"op1"},calculation:{operationId:"calc1"},ref:{input_hash:inputHash}}));
  const fetchImpl=vi.fn<typeof fetch>().mockRejectedValueOnce(Error("lost")).mockResolvedValueOnce(new Response(JSON.stringify(receipt)));
  const args={auth,uid,base,start,input,fetchImpl};
  await expect(submitActualResult(args)).rejects.toThrow("lost");
  expect(localStorage.getItem(startKey)).not.toBeNull();expect(journal().submission).toEqual(resultPayload(input,inputHash));
  await expect(submitActualResult({...args,input:{...input,tdsPercent:"1.6"}})).rejects.toThrow();
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(await submitActualResult(args)).toEqual(receipt);
  expect(fetchImpl.mock.calls[0][1]?.body).toBe(fetchImpl.mock.calls[1][1]?.body);
  expect(localStorage.getItem(startKey)).toBeNull();expect(journal().receipt).toEqual(receipt);
 });
 it("retains previous receipt if a recheck fails",async()=>{
  localStorage.setItem(key,JSON.stringify({input,submission:resultPayload(input,inputHash),receipt}));
  await expect(submitActualResult({auth,uid,base,start,input,fetchImpl:vi.fn(async()=>new Response(null,{status:503}))})).rejects.toThrow();
  expect(journal().receipt).toEqual(receipt);
 });
});

describe("measurement and tasting receipt binding",()=>{
 it("rejects missing or unrelated evaluation receipts for submitted sensory data",()=>{
  const scored={...input,memo:"coffee evaluation"};
  const identity={sessionId,inputHash};
  expect(()=>verifyResultReceipt(receipt,identity,scored)).toThrow();
  expect(()=>verifyResultReceipt({...receipt,evaluationId:"BM-EVAL-"+"c".repeat(64)},identity,scored)).toThrow();
  expect(verifyResultReceipt({...receipt,evaluationId:"BM-EVAL-"+"b".repeat(64)},identity,scored).evaluationId).toBe("BM-EVAL-"+"b".repeat(64));
  expect(()=>verifyResultReceipt({...receipt,evaluationId:"BM-EVAL-"+"b".repeat(64)},identity,input)).toThrow();
 });
 it("retains exact pending submission and start journal after incomplete receipt",async()=>{
  const scored={...input,memo:"coffee evaluation"};
  const startJournal={uid,phase:"COMMITTED",ids:{sessionId,operationId:"op1"},calculation:{operationId:"calc1"},ref:{input_hash:inputHash}};
  localStorage.setItem(startKey,JSON.stringify(startJournal));
  const fetchImpl=vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(JSON.stringify(receipt))).mockResolvedValueOnce(new Response(JSON.stringify({...receipt,evaluationId:"BM-EVAL-"+"b".repeat(64)})));
  const args={auth,uid,base,start,input:scored,fetchImpl};
  await expect(submitActualResult(args)).rejects.toThrow();
  expect(JSON.parse(localStorage.getItem(startKey)!)).toEqual(startJournal);
  expect(journal().receipt).toBeUndefined();
  expect(journal().submission).toEqual(resultPayload(scored,inputHash));
  expect((await submitActualResult(args)).evaluationId).toBe("BM-EVAL-"+"b".repeat(64));
  expect(localStorage.getItem(startKey)).toBeNull();
 });
});

it("keeps legacy payload identical and binds optional measured Brix to the receipt",()=>{
 const {brixDegrees:_,...legacy}=input;
 expect(resultPayload(legacy,inputHash)).toEqual(resultPayload(input,inputHash));
 expect(resultPayload(input,inputHash).input).not.toHaveProperty("brixDegrees");
 const measured={...input,brixDegrees:"1.8"};
 expect(resultPayload(measured,inputHash).input).toHaveProperty("brixDegrees",1.8);
 const identity={sessionId,inputHash};
 expect(()=>verifyResultReceipt(receipt,identity,measured)).toThrow();
 expect(verifyResultReceipt({...receipt,brixDegrees:1.8},identity,measured).brixDegrees).toBe(1.8);
 expect(()=>verifyResultReceipt({...receipt,brixDegrees:1.7},identity,measured)).toThrow();
});
