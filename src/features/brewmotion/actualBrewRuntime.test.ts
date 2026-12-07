// @vitest-environment jsdom
import {afterEach,beforeEach,describe,it,expect,vi} from "vitest";
import type {Auth} from "firebase/auth";
import {browserStart} from "./actualBrewRuntime";
const uid="test-uid",sessionId="bs_123",inputHash="a".repeat(64);
const prefix="brewmap.runtime.v1:"+uid+":",startKey=prefix+"start",timerKey=prefix+"timer:"+sessionId,resultKey=prefix+"result:"+sessionId;
const otherKey="brewmap.runtime.v1:another-uid:start",legacyKey="ohBaristaCumulativeRecipesDB_v3";
const auth={currentUser:{uid,getIdToken:async()=>"fixture-token"}} as unknown as Auth;
const target={sessionId,inputHash};
beforeEach(()=>{
 vi.stubGlobal("navigator",{locks:{request:async(_key:string,fn:()=>Promise<unknown>)=>fn()}});
 vi.stubGlobal("crypto",{randomUUID:()=>"00000000-0000-4000-8000-000000000001"});
 localStorage.setItem(startKey,JSON.stringify({uid,phase:"COMMITTED",ids:{sessionId,operationId:"op1"},calculation:{operationId:"calc1"},ref:{input_hash:inputHash},receipt:{status:"COMMITTED",sessionId,gateStatus:"OPEN",replay:false}}));
 localStorage.setItem(resultKey,"result-sentinel");localStorage.setItem(otherKey,"other-sentinel");localStorage.setItem(legacyKey,"legacy-sentinel");
});
afterEach(()=>{localStorage.clear();vi.unstubAllGlobals();});
describe("browser cancel journal safety",()=>{
 it("blocks cancellation while a Timer operation is unresolved and preserves unrelated storage",async()=>{
  const send=vi.fn<typeof fetch>(async(_url,init)=>{const q=JSON.parse(String(init?.body));return new Response(JSON.stringify({status:"CANCELLED",sessionId,operationId:q.operationId,reason:q.reason,committedAtMs:1,replay:false}));});
  vi.stubGlobal("fetch",send);
  const flow=browserStart(auth,uid,"https://runtime.example");
  localStorage.setItem(timerKey,JSON.stringify({sessionId,command:"START",operationId:"pending",expectedSequence:0}));
  const original=localStorage.getItem(startKey);
  await expect(flow.cancel(target)).rejects.toThrow("이전 Timer 명령");
  expect(send).not.toHaveBeenCalled();expect(localStorage.getItem(startKey)).toBe(original);
  localStorage.removeItem(timerKey);
  expect((await flow.cancel(target)).status).toBe("CANCELLED");
  expect(send).toHaveBeenCalledTimes(1);expect(localStorage.getItem(startKey)).toBeNull();
  expect(localStorage.getItem(resultKey)).toBe("result-sentinel");expect(localStorage.getItem(otherKey)).toBe("other-sentinel");expect(localStorage.getItem(legacyKey)).toBe("legacy-sentinel");
 });
});
