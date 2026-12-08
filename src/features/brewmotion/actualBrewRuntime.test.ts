// @vitest-environment jsdom
import {afterEach,beforeEach,describe,it,expect,vi} from "vitest";
import type {Auth} from "firebase/auth";
import {browserStart,manualRuntimeRequest,restoreRuntimePlan,runtimeDevicesForReview,reviewedManualRuntimeRequest,reviewedPurchasedRuntimeRequest} from "./actualBrewRuntime";
import {buildFullPlanReview,confirmStandardD} from "../brewiq/fullPlanReview";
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

describe("other-device cancel verification",()=>{
 it("reads exact GET Gate and releases only matching start journal after cancellation",async()=>{
  const j=JSON.parse(localStorage.getItem(startKey)!);j.cancel={sessionId,operationId:"local_cancel",reason:"USER_CANCELLED"};localStorage.setItem(startKey,JSON.stringify(j));
  const send=vi.fn<typeof fetch>(async()=>new Response(JSON.stringify({status:"VERIFIED",sessionId,inputHash,gateStatus:"CANCEL_COMMITTED"})));vi.stubGlobal("fetch",send);
  const flow=browserStart(auth,uid,"https://runtime.example");expect(await flow.pendingGateTarget()).toEqual(target);
  expect(await flow.verifyRemoteCancellation(target)).toEqual({...target,gateStatus:"CANCEL_COMMITTED",released:true});
  expect(send).toHaveBeenCalledTimes(1);expect(send.mock.calls[0][0]).toBe("https://runtime.example/v1/brew-sessions/"+sessionId+"/gate");expect(send.mock.calls[0][1]?.method).toBe("GET");expect(send.mock.calls[0][1]?.body).toBeUndefined();
  expect(localStorage.getItem(startKey)).toBeNull();expect(localStorage.getItem(otherKey)).toBe("other-sentinel");expect(localStorage.getItem(resultKey)).toBe("result-sentinel");expect(localStorage.getItem(legacyKey)).toBe("legacy-sentinel");
 });
 it("preserves journal on OPEN, START, foreign/hash mismatch, HTTP error and unresolved Timer",async()=>{
  const before=localStorage.getItem(startKey);
  for(const gateStatus of ["OPEN","START_COMMITTED"]){
   vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({status:"VERIFIED",sessionId,inputHash,gateStatus}))));
   expect((await browserStart(auth,uid,"https://runtime.example").verifyRemoteCancellation(target)).released).toBe(false);expect(localStorage.getItem(startKey)).toBe(before);
  }
  for(const payload of [{sessionId:"other",inputHash},{sessionId,inputHash:"b".repeat(64)}]){
   vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({status:"VERIFIED",gateStatus:"CANCEL_COMMITTED",...payload}))));
   await expect(browserStart(auth,uid,"https://runtime.example").verifyRemoteCancellation(target)).rejects.toThrow("BREW_GATE_UNVERIFIED");expect(localStorage.getItem(startKey)).toBe(before);
  }
  const send=vi.fn(async()=>new Response(null,{status:503}));vi.stubGlobal("fetch",send);
  await expect(browserStart(auth,uid,"https://runtime.example").verifyRemoteCancellation(target)).rejects.toThrow();expect(localStorage.getItem(startKey)).toBe(before);
  const timer=JSON.stringify({sessionId,command:"START",operationId:"pending",expectedSequence:0});
  localStorage.setItem(timerKey,timer);
  await expect(browserStart(auth,uid,"https://runtime.example").verifyRemoteCancellation(target)).rejects.toThrow("BREW_GATE_UNVERIFIED");expect(send).toHaveBeenCalledTimes(2);expect(localStorage.getItem(timerKey)).toBe(timer);expect(localStorage.getItem(startKey)).toBe(before);
  // A corrupt journal is also fail-closed, not silently discarded.
  localStorage.setItem(timerKey,"pending-timer");
  await expect(browserStart(auth,uid,"https://runtime.example").verifyRemoteCancellation(target)).rejects.toThrow(SyntaxError);
  expect(send).toHaveBeenCalledTimes(2);expect(localStorage.getItem(timerKey)).toBe("pending-timer");expect(localStorage.getItem(startKey)).toBe(before);
 });
 it("retains exact journal on account change during remote verification",async()=>{
  const account={currentUser:{uid,getIdToken:async()=>"fixture-token"}},auth2=account as unknown as Auth;
  const before=localStorage.getItem(startKey);
  vi.stubGlobal("fetch",vi.fn(async()=>{account.currentUser={uid:"other",getIdToken:async()=>"fixture-token"};return new Response(JSON.stringify({status:"VERIFIED",sessionId,inputHash,gateStatus:"CANCEL_COMMITTED"}));}));
  await expect(browserStart(auth2,uid,"https://runtime.example").verifyRemoteCancellation(target)).rejects.toThrow("SCOPE_CHANGED");
  expect(localStorage.getItem(startKey)).toBe(before);expect(localStorage.getItem(otherKey)).toBe("other-sentinel");
 });
});

const pendingStart=()=>({sessionId,command:"START",operationId:"pending-start",expectedSequence:0});
const gateReply=(gateStatus="CANCEL_COMMITTED")=>({status:"VERIFIED",sessionId,inputHash,gateStatus});
const emptyLifecycle=()=>({verification:"SERVER_CONFIRMED",sessionId,serverNowUtcMs:100,authoritativeLastSequence:0,events:[]});
describe("losing first START after confirmed remote cancellation",()=>{
 it("uses only authenticated GET proofs and clears exact Timer then start journal",async()=>{
  localStorage.setItem(timerKey,JSON.stringify(pendingStart()));
  const send=vi.fn<typeof fetch>(async(url)=>new Response(JSON.stringify(String(url).endsWith("/gate")?gateReply():emptyLifecycle())));
  vi.stubGlobal("fetch",send);
  const result=await browserStart(auth,uid,"https://runtime.example").verifyRemoteCancellation(target);
  expect(result.released).toBe(true);expect(send.mock.calls.map(([url,init])=>[String(url).split("/").at(-1),init?.method])).toEqual([["gate","GET"],["timer","GET"]]);
  expect(localStorage.getItem(timerKey)).toBeNull();expect(localStorage.getItem(startKey)).toBeNull();
  expect(localStorage.getItem(otherKey)).toBe("other-sentinel");expect(localStorage.getItem(resultKey)).toBe("result-sentinel");expect(localStorage.getItem(legacyKey)).toBe("legacy-sentinel");
 });
 it("preserves both journals for OPEN or START winner and all missing/conflicting lifecycle proofs",async()=>{
  const timer=JSON.stringify(pendingStart()),before=localStorage.getItem(startKey);localStorage.setItem(timerKey,timer);
  for(const state of ["OPEN","START_COMMITTED"]){
   const send=vi.fn<typeof fetch>(async()=>new Response(JSON.stringify(gateReply(state))));vi.stubGlobal("fetch",send);
   expect((await browserStart(auth,uid,"https://runtime.example").verifyRemoteCancellation(target)).released).toBe(false);expect(send).toHaveBeenCalledTimes(1);
   expect(localStorage.getItem(timerKey)).toBe(timer);expect(localStorage.getItem(startKey)).toBe(before);
  }
  for(const proof of [{...emptyLifecycle(),authoritativeLastSequence:1},{...emptyLifecycle(),events:[{type:"START"}]},{...emptyLifecycle(),sessionId:"other"},{...emptyLifecycle(),verification:"UNVERIFIED"},{...emptyLifecycle(),serverNowUtcMs:null}]){
   vi.stubGlobal("fetch",vi.fn(async(url)=>new Response(JSON.stringify(String(url).endsWith("/gate")?gateReply():proof))));
   await expect(browserStart(auth,uid,"https://runtime.example").verifyRemoteCancellation(target)).rejects.toThrow("BREW_GATE_TIMER_UNVERIFIED");
   expect(localStorage.getItem(timerKey)).toBe(timer);expect(localStorage.getItem(startKey)).toBe(before);
  }
 });
 it("never clears noninitial or malformed commands even if server cancellation exists",async()=>{
  const send=vi.fn<typeof fetch>();vi.stubGlobal("fetch",send);
  const before=localStorage.getItem(startKey);
  for(const q of [{...pendingStart(),command:"PAUSE"},{...pendingStart(),command:"RESUME"},{...pendingStart(),command:"STOP"},{...pendingStart(),expectedSequence:1},{...pendingStart(),sessionId:"other"},{...pendingStart(),operationId:""},{...pendingStart(),extra:true}]){
   const timer=JSON.stringify(q);localStorage.setItem(timerKey,timer);
   await expect(browserStart(auth,uid,"https://runtime.example").verifyRemoteCancellation(target)).rejects.toThrow("이전 Timer 명령");expect(localStorage.getItem(timerKey)).toBe(timer);expect(localStorage.getItem(startKey)).toBe(before);
  }
  expect(send).not.toHaveBeenCalled();
 });
 it("keeps start journal retryable if release fails after Timer clear",async()=>{
  const timer=JSON.stringify(pendingStart());localStorage.setItem(timerKey,timer);const before=localStorage.getItem(startKey);
  const send=vi.fn<typeof fetch>(async(url)=>new Response(JSON.stringify(String(url).endsWith("/gate")?gateReply():emptyLifecycle())));vi.stubGlobal("fetch",send);
  const remove=Storage.prototype.removeItem;
  const spy=vi.spyOn(Storage.prototype,"removeItem").mockImplementation(function(this:Storage,k:string){if(k===startKey)throw Error("fixture release failure");remove.call(this,k);});
  try{await expect(browserStart(auth,uid,"https://runtime.example").verifyRemoteCancellation(target)).rejects.toThrow("fixture release failure");expect(localStorage.getItem(timerKey)).toBeNull();expect(localStorage.getItem(startKey)).toBe(before);}
  finally{spy.mockRestore();}
  expect((await browserStart(auth,uid,"https://runtime.example").verifyRemoteCancellation(target)).released).toBe(true);expect(localStorage.getItem(startKey)).toBeNull();expect(send).toHaveBeenCalledTimes(3);
 });
 it("preserves both journals when account changes during lifecycle proof",async()=>{
  const account={currentUser:{uid,getIdToken:async()=>"fixture-token"}},auth2=account as unknown as Auth,timer=JSON.stringify(pendingStart()),before=localStorage.getItem(startKey);localStorage.setItem(timerKey,timer);
  vi.stubGlobal("fetch",vi.fn(async(url)=>{if(String(url).endsWith("/gate"))return new Response(JSON.stringify(gateReply()));account.currentUser={uid:"other",getIdToken:async()=>"fixture-token"};return new Response(JSON.stringify(emptyLifecycle()));}));
  await expect(browserStart(auth2,uid,"https://runtime.example").verifyRemoteCancellation(target)).rejects.toThrow("SCOPE_CHANGED");expect(localStorage.getItem(startKey)).toBe(before);expect(localStorage.getItem(timerKey)).toBe(timer);
 });
});

describe("actual dripper matches reviewed prediction family",()=>{
 it("allows only compatible physical devices without changing the existing request or recovery contract",()=>{
  const plan=planFixture();
  expect(runtimeDevicesForReview("bluebottle").map(d=>d.id)).toEqual(["DEV-BLUE-BOTTLE-DRIPPER"]);
  expect(runtimeDevicesForReview("hario").map(d=>d.id)).toEqual(["DEV-HARIO-V60-CLASSIC"]);
  expect(runtimeDevicesForReview("kalita").map(d=>d.id)).toEqual(["DEV-KALITA-WAVE-155","DEV-KALITA-WAVE-185"]);
  expect(runtimeDevicesForReview("")).toEqual([]);
  for(const [family,device] of [["bluebottle","DEV-BLUE-BOTTLE-DRIPPER"],["hario","DEV-HARIO-V60-CLASSIC"],["kalita","DEV-KALITA-WAVE-155"],["kalita","DEV-KALITA-WAVE-185"]]){
   const request=reviewedManualRuntimeRequest(plan,family,device,"bean1");
   expect(request).toEqual(manualRuntimeRequest(plan,device,"bean1"));
   expect(restoreRuntimePlan(request).selection.deviceId).toBe(device);
  }
  for(const family of ["","hario","kalita","unknown"])expect(()=>reviewedManualRuntimeRequest(plan,family,"DEV-BLUE-BOTTLE-DRIPPER","bean1")).toThrow("예측한 드리퍼");
 });
});

describe("purchase-linked actual request and recovery",()=>{
 it("keeps single and blend purchase/LOT references through exact restore",()=>{
  const plan=planFixture();
  const a={componentId:"purchase-1",beanId:"bean-a",purchaseRecordId:"p1",lotId:"lot1",ratioBp:7500,doseG:15};
  const b={componentId:"purchase-2",beanId:"bean-b",purchaseRecordId:"p2",lotId:null,ratioBp:2500,doseG:5};
  for(const selection of [{brewType:"blend" as const,totalDoseG:20,components:[a,b]},{brewType:"single" as const,totalDoseG:20,components:[{...a,ratioBp:10000,doseG:20}]}]){
   const request=reviewedPurchasedRuntimeRequest(plan,"hario","DEV-HARIO-V60-CLASSIC",selection);
   expect(request.selection).toEqual(selection);
   expect(restoreRuntimePlan(JSON.parse(JSON.stringify(request))).selection.purchased).toEqual(selection);
   expect(()=>reviewedPurchasedRuntimeRequest(plan,"bluebottle","DEV-HARIO-V60-CLASSIC",selection)).toThrow();
   expect(()=>restoreRuntimePlan({...request,selection:{...selection,totalDoseG:19}})).toThrow();
   expect(()=>restoreRuntimePlan({...request,selection:{...selection,components:selection.components.map(c=>({...c,purchaseRecordId:null}))}})).toThrow();
  }
 });
});

it("connects a saved immutable version as an explicit recipe request and restores it without losing source",()=>{
 const original=planFixture();const source={kind:"saved_recipe" as const,recipeId:"recipe1",recipeVersionId:"version1",versionNo:1,name:"Saved"};
 const plan={...original,analysis:{...original.analysis,source}};
 const raw=reviewedManualRuntimeRequest(plan,"hario","DEV-HARIO-V60-CLASSIC","bean1");
 expect(raw.confirmation).toBe("CONFIRMED_RECIPE_INPUT");expect(raw.plan.analysis.source).toEqual(source);
 expect(restoreRuntimePlan(JSON.parse(JSON.stringify(raw))).plan).toEqual(plan);
 expect(()=>restoreRuntimePlan({...raw,confirmation:"CONFIRMED_MANUAL_INPUT"})).toThrow();
 expect(()=>manualRuntimeRequest({...plan,analysis:{...plan.analysis,source:{kind:"catalog_reference",candidateId:"public",name:"Public"}}},"DEV-HARIO-V60-CLASSIC","bean1")).toThrow();
});

it("preserves native grinder conversion and saved source across exact start recovery",()=>{
 const source={kind:"saved_recipe" as const,recipeId:"recipe1",recipeVersionId:"version1",versionNo:1,name:"Saved"};
 const plan=confirmStandardD(buildFullPlanReview({values:{brewMethod:"POUR_OVER",doseG:"20",contactWaterG:"300",bypassWaterG:"",waterTempC:"93",brewTimeSeconds:"150",grinderSetting:"4.5",grinderScale:"feima_600n",equipmentNote:""},source,grinderChoice:"feima_600n",captureRaw:true,stages:[{amountG:"40",pourS:"10",waitS:"20"},{amountG:"260",pourS:"60",waitS:"60"}]}));
 expect(plan.grind.standardD).toBe(16);const r=reviewedManualRuntimeRequest(plan,"hario","DEV-HARIO-V60-CLASSIC","bean1");expect(r.confirmation).toBe("CONFIRMED_RECIPE_INPUT");expect(restoreRuntimePlan(JSON.parse(JSON.stringify(r))).plan).toEqual(plan);
 expect(()=>reviewedManualRuntimeRequest({...plan,grind:{...plan.grind,standardD:17}},"hario","DEV-HARIO-V60-CLASSIC","bean1")).toThrow();
});
