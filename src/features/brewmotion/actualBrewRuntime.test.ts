// @vitest-environment jsdom
import {afterEach,beforeEach,describe,it,expect,vi} from "vitest";
import type {Auth} from "firebase/auth";
import {browserStart,manualRuntimeRequest,restoreRuntimePlan} from "./actualBrewRuntime";
import {buildFullPlanReview} from "../brewiq/fullPlanReview";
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

const planFixture=()=>buildFullPlanReview({values:{brewMethod:"POUR_OVER",doseG:"20",contactWaterG:"300",bypassWaterG:"",waterTempC:"93",brewTimeSeconds:"150",grinderSetting:"14",grinderScale:"standard_d",equipmentNote:""},source:{kind:"manual"},grinderChoice:"standard_d",stages:[{amountG:"40",pourS:"10",waitS:"20"},{amountG:"260",pourS:"60",waitS:"60"}]});
describe("reload plan restoration is local draft only",()=>{
 it("rebuilds exact plan and original bean/device without changing journal or making network requests",async()=>{
  const plan=planFixture(),raw=manualRuntimeRequest(plan,"DEV-KALITA-WAVE-155","bean1");
  const j=JSON.parse(localStorage.getItem(startKey)!);j.calculation.request=raw;localStorage.setItem(startKey,JSON.stringify(j));
  const previous=localStorage.getItem(startKey),send=vi.fn<typeof fetch>();vi.stubGlobal("fetch",send);
  const draft=await browserStart(auth,uid,"https://runtime.example").restorePlan(target);
  expect(draft.plan).toEqual(plan);expect(draft.plan.executionEligible).toBe(false);
  expect(draft.selection).toEqual({deviceId:"DEV-KALITA-WAVE-155",beanId:"bean1"});
  expect(localStorage.getItem(startKey)).toBe(previous);expect(send).not.toHaveBeenCalled();
  await expect(browserStart(auth,uid,"https://runtime.example").restorePlan({...target,inputHash:"b".repeat(64)})).rejects.toThrow("RESTORE_UNVERIFIED");
  expect(localStorage.getItem(otherKey)).toBe("other-sentinel");expect(localStorage.getItem(legacyKey)).toBe("legacy-sentinel");
 });
 it("rejects tampered plan stages, dose, device, owner injection and invalid draft rather than guessing",()=>{
  const original=manualRuntimeRequest(planFixture(),"DEV-HARIO-V60-CLASSIC","bean1");
  expect(restoreRuntimePlan(JSON.parse(JSON.stringify(original))).plan).toEqual(planFixture());
  const variants=[(x:any)=>x.plan.stages[0].cumulativeG=41,(x:any)=>x.selection.totalDoseG=21,(x:any)=>x.deviceId="invalid",(x:any)=>x.owner_actor_id="other",(x:any)=>x.plan.executionEligible=true];
  for(const mutate of variants){const x=JSON.parse(JSON.stringify(original));mutate(x);expect(()=>restoreRuntimePlan(x)).toThrow();}
  expect(()=>restoreRuntimePlan(null)).toThrow();
 });
 it("restores pending cancel draft before confirmed release without mutating old record or unrelated keys",async()=>{
  const j=JSON.parse(localStorage.getItem(startKey)!);j.calculation.request=manualRuntimeRequest(planFixture(),"DEV-KALITA-WAVE-185","bean2");j.cancel={sessionId,operationId:"existing_cancel",reason:"USER_CANCELLED"};localStorage.setItem(startKey,JSON.stringify(j));
  const send=vi.fn<typeof fetch>(async(_url,init)=>{const q=JSON.parse(String(init?.body));expect(q.operationId).toBe("existing_cancel");return new Response(JSON.stringify({status:"CANCELLED",sessionId,operationId:q.operationId,reason:q.reason,committedAtMs:1,replay:true}));});vi.stubGlobal("fetch",send);
  const flow=browserStart(auth,uid,"https://runtime.example"),draft=await flow.restorePlan(target);
  expect(draft.selection.beanId).toBe("bean2");expect(draft.plan.analysis.waterTempC).toBe(93);
  expect((await flow.cancel(target)).replay).toBe(true);expect(localStorage.getItem(startKey)).toBeNull();expect(localStorage.getItem(resultKey)).toBe("result-sentinel");
 });
});
