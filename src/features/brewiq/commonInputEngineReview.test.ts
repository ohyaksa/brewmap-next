import {describe,it,expect} from "vitest";
import {createHash} from "node:crypto";
// @ts-expect-error Existing canonical JSON implementation.
import {canonicalJson} from "../../../tools/brewiq/recipe-value.js";
import {recommendCommonInput,predictCommonInput,projectConfirmedResearch,projectConfirmedRendererFrame,type CommonInputReview} from "./commonInputEngineReview";
import {buildFullPlanReview,confirmStandardD,type GrinderChoice} from "./fullPlanReview";
import {manualRuntimeRequest,restoreRuntimePlan} from "../brewmotion/actualBrewRuntime";
import {distinctHistory,historyDraft,verifiedHistoryPage} from "./CalculationHistoryPanel";
import {estimatePourReview} from "./pourResearchEstimate";
// @ts-expect-error Existing server-side JavaScript review module has no TS declarations.
import {createCalculationInputReview} from "../../../tools/database/src/calculation-input-review.mjs";
// @ts-expect-error Existing test-only JavaScript fixture.
import {fixture} from "../../../tests/host-session-client/plan-snapshot-review-fixture.mjs";
// @ts-expect-error Existing server-side JavaScript mapping module.
import {recipeRecords} from "../../../tools/database/src/owner-library-form-mapping.mjs";
const rows:Record<string,unknown>={"bean_masters/legacy_bean_geisha":{bean_id:"legacy_bean_geisha",access_scope:"catalog",owner_actor_id:null},"bean_masters/BM-CAND-BEAN-yirgacheffe_g2":{bean_id:"BM-CAND-BEAN-yirgacheffe_g2",access_scope:"catalog",owner_actor_id:null},"bean_masters/private-a":{bean_id:"private-a",access_scope:"private",owner_actor_id:"actor-a"},"brewing_devices/DEV-BLUE-BOTTLE-DRIPPER":{device_id:"DEV-BLUE-BOTTLE-DRIPPER",status:"pending_registration"}};
function request(beanId="legacy_bean_geisha"){
 const {confirmation,stageOrigin,plan,deviceId}=fixture();
 return {confirmation,stageOrigin,plan,deviceId,selection:{brewType:"single",totalDoseG:20,components:[{componentId:"c1",beanId,ratioBp:10000,doseG:20}]}};
}
function setup(){
 const tx={get:async(c:string,id:string)=>rows[c+"/"+id]??null};
 const received:CommonInputReview[]=[];
 const port={runTransaction:async(work:(t:typeof tx)=>Promise<unknown>)=>work(tx)};
 const authenticatedIdentity={verifiedUid:async()=>"fixture-uid",resolveInTransaction:async()=>({actorId:"actor-a",bindingVerified:true,lifecycleStatus:"ACTIVE"})};
 const calculator=createCalculationInputReview({mode:"isolated_test",port,authenticatedIdentity,recommendationReview:(input:CommonInputReview)=>{received.push(input);return recommendCommonInput(input);},predictionReview:(input:CommonInputReview)=>{received.push(input);return predictCommonInput(input);}});
 return {calculator,received};
}
describe("common input real review engine adapters",()=>{
 it("uses real catalog ranking and deployed prediction equations on the same immutable input",async()=>{
  const {calculator,received}=setup();const r=await calculator.review(request(),{inputRevisionNo:1});
  expect(received[0]).toBe(received[1]);expect(r.recommendation.input_hash).toBe(r.prediction.input_hash);
  expect(r.recommendation.result.ranked.length).toBeGreaterThan(0);
  expect(r.recommendation.result.ranked.some((x:{candidate:{id:string}})=>x.candidate.id==="derived:geisha__bluebottle")).toBe(true);
  const expected=estimatePourReview(buildFullPlanReview({values:{brewMethod:"POUR_OVER",doseG:"20",contactWaterG:"300",bypassWaterG:"",waterTempC:"93",brewTimeSeconds:"150",grinderSetting:"14",grinderScale:"",equipmentNote:""},source:{kind:"manual"},grinderChoice:"standard_d",stages:[]}),"bluebottle");
  expect(r.prediction.result.estimate).toEqual(expected);expect(r.prediction.result.temporal.points.at(-1).cupMassG).toBeCloseTo(expected!.beverageBeforeBypassG);
  expect(r.prediction.result.trend.length).toBe(r.prediction.result.temporal.points.length);expect(r.executionEligible).toBe(false);
 });
 it("uses actual engines on verified account-owned purchases and saved recipe, without Actor identity",async()=>{
  const owner="usr1_"+"A".repeat(43),uid="account-member";
  const {parent,version}=recipeRecords({owner,accountOwned:true,operationId:"saved",publishedAt:"2026-12-10T00:00:00Z",input:{name:"Account saved",brewMethod:"Pour-over",doseG:"18",contactWaterG:"270",bypassWaterG:"",waterTempC:"92",brewTimeSeconds:"150",grinderSetting:"14",grinderScale:"D",equipmentNote:""}});
  const records:Record<string,unknown>={...rows,"bean_masters/native-bean":{bean_id:"native-bean",access_scope:"private",owner_user_id:owner},"purchase_records/native-purchase":{purchase_record_id:"native-purchase",owner_user_id:owner,bean_id:"native-bean",coffee_lot_id:null},["recipes/"+parent.recipe_id]:parent,["recipe_versions/"+version.recipe_version_id]:version};
  const tx={get:async(c:string,id:string)=>records[c+"/"+id]??null};
  const port={runTransaction:async(work:(t:typeof tx)=>Promise<unknown>)=>work(tx)};
  const accountProof={authUid:uid,ownerUserId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true,legacyRecordOwnerId:null,legacyRecordReferenceVerified:false};
  const make=(proof=accountProof)=>createCalculationInputReview({mode:"isolated_test",port,authenticatedIdentity:{verifiedUid:async()=>uid,resolveInTransaction:async()=>{throw Error("ACTOR_ACCESS_FORBIDDEN");},resolveAccountRecordScopeInTransaction:async(t:typeof tx,u:string)=>{expect(t).toBe(tx);expect(u).toBe(uid);return proof;}},recommendationReview:recommendCommonInput,predictionReview:predictCommonInput});
  const q=request("native-bean");Object.assign(q.selection.components[0],{purchaseRecordId:"native-purchase"});
  q.confirmation="CONFIRMED_RECIPE_INPUT";q.plan.analysis.source={kind:"saved_recipe",recipeId:parent.recipe_id,recipeVersionId:version.recipe_version_id,versionNo:1,name:"Account saved"};
  const result=await make().review(q,{inputRevisionNo:1});
  expect(result.input.owner_user_id).toBe(owner);expect(result.prediction.owner_user_id).toBe(owner);expect(result.recommendation.owner_user_id).toBe(owner);expect(Object.hasOwn(result.input,"owner_actor_id")).toBe(false);
  expect(result.input.normalized_input.verified_lineage.purchase_record_id).toBe("native-purchase");expect(result.input.normalized_input.verified_recipe_source.recipe_version_id).toBe(version.recipe_version_id);
  expect(result.prediction.result.estimate).not.toBeNull();expect(result.executionEligible).toBe(false);
  await expect(make({...accountProof,ownerUserId:"usr1_"+"B".repeat(42)+"A"}).review(q,{inputRevisionNo:1})).rejects.toThrow("BREW_PURCHASE_BEAN_FORBIDDEN");
  await expect(make({...accountProof,lifecycleStatus:"DISABLED"}).review(q,{inputRevisionNo:1})).rejects.toThrow("ACCOUNT_RECORD_SCOPE_UNVERIFIED");
  await expect(make().review(request("private-a"),{inputRevisionNo:1})).rejects.toThrow("BREW_PURCHASE_BEAN_FORBIDDEN");
 });
 it("does not identify a private bean by name or map G2 to G1",async()=>{
  const {calculator}=setup();
  const p=await calculator.review(request("private-a"),{inputRevisionNo:1});expect(p.recommendation.result.unmappedBeanKeys).toEqual(["unmapped:private-a"]);
  const g=await calculator.review(request("BM-CAND-BEAN-yirgacheffe_g2"),{inputRevisionNo:1});
  expect(g.recommendation.result.ranked.some((x:{candidate:{id:string}})=>x.candidate.id==="derived:yirgacheffe_g2__bluebottle")).toBe(true);
  expect(g.recommendation.result.ranked.some((x:{candidate:{id:string}})=>x.candidate.id==="derived:yirgacheffe__bluebottle")).toBe(false);
 });
 it("recomputes when input changes and rejects incompatible mapping or altered ratio",async()=>{
  const {calculator,received}=setup();const a=await calculator.review(request(),{inputRevisionNo:1});
  const b=request();b.plan.analysis.waterTempC=94;const r=await calculator.review(b,{inputRevisionNo:2});
  expect(r.input.input_hash).not.toBe(a.input.input_hash);expect(r.prediction.result.estimate.eyPercent-a.prediction.result.estimate.eyPercent).toBeCloseTo(.06);
  const invalid=structuredClone(received[0]) as unknown as {normalized_input:{parameters:{brew_ratio:{effective:{value:number}}}}};
  invalid.normalized_input.parameters.brew_ratio.effective.value=10;
  expect(()=>predictCommonInput(invalid as unknown as CommonInputReview)).toThrow("ENGINE_REVIEW_PARAMETER_INVALID");
 });
});

// @ts-expect-error Server-side JS isolated persistence adapter.
import {createCalculationAdmissionWriter} from "../../../tools/database/src/calculation-admission-writer.mjs";
// @ts-expect-error Server-side JS isolated persistence adapter.
import {createCalculationResultWriter} from "../../../tools/database/src/calculation-result-writer.mjs";
// @ts-expect-error Server-side JS schema validator.
import {createSchemaDefinitionValidator} from "../../../tools/database/src/schema-validator.js";
import rc4 from "../../../tools/database/schema/BrewMap_Standard_DB_Schema_v1.2.0-RC4.json";
// @ts-expect-error Server-side JS calculated Host mapping.
import {createIsolatedCalculatedHostResolver} from "../../../tools/database/src/calculated-host-session-resolver.mjs";
const sharedValidators=new Map<string,ReturnType<typeof createSchemaDefinitionValidator>>();
function persistentSetup(onPredict?:(input:CommonInputReview)=>Promise<void>, beforeCommit?:()=>void){
 const db=new Map(Object.entries(rows));let commits=0,engineCalls=0;
 const port={async runTransaction(work:(tx:{get:(c:string,id:string)=>Promise<unknown>;create:(c:string,id:string,r:unknown)=>Promise<void>;listRequestIds:(cursor:string|null)=>Promise<string[]>})=>Promise<unknown>){
  const staged=new Map<string,unknown>();const result=await work({get:async(c,id)=>db.get(c+"/"+id)??null,listRequestIds:async cursor=>[...db.keys()].filter(k=>k.startsWith("brewiq_calculation_requests/")).map(k=>k.split("/")[1]).sort().filter(k=>cursor===null||k>cursor).slice(0,21),create:async(c,id,r)=>{const k=c+"/"+id;expect(db.has(k)).toBe(false);staged.set(k,structuredClone(r));}});
  if(staged.size){beforeCommit?.();commits++;for(const [k,v] of staged)db.set(k,v);}return result;
 }};
 const defs:Record<string,string>={brewiq_calculation_requests:"BrewIQCalculationRequest",brewiq_calculation_input_snapshots:"BrewIQCalculationInputSnapshot",brewiq_calculation_runs:"BrewIQCalculationRun",recommendation_snapshots:"RecommendationSnapshot",prediction_snapshots:"PredictionSnapshot"};
 const validators=sharedValidators;
 const validateItem=(c:string,r:unknown)=>{if(!validators.has(c))validators.set(c,createSchemaDefinitionValidator(rc4,defs[c]));return validators.get(c)!(r).valid===true;};
 const auth=(owner:string,legacy:string|null=null)=>owner.startsWith("usr1_")?{verifiedUid:async()=>owner,resolveAccountRecordScopeInTransaction:async()=>({authUid:owner,ownerUserId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true,legacyRecordOwnerId:legacy,legacyRecordReferenceVerified:legacy!==null})}:{verifiedUid:async()=>owner,resolveInTransaction:async()=>({actorId:owner,bindingVerified:true,lifecycleStatus:"ACTIVE"})};
 const options=(owner:string,legacy:string|null=null)=>({mode:"isolated_test",port,authenticatedIdentity:auth(owner,legacy),validateItem,now:()=>new Date("2026-12-04T00:00:00Z")});
 const admission=createCalculationAdmissionWriter(options("actor-a"));
 const writer=(owner="actor-a",legacy:string|null=null)=>createCalculationResultWriter({...options(owner,legacy),recommendationReview:(i:CommonInputReview)=>{engineCalls++;return recommendCommonInput(i);},predictionReview:async(i:CommonInputReview)=>{engineCalls++;await onPredict?.(i);return predictCommonInput(i);}});
 return {admission,admitFor:(owner:string,legacy:string|null=null)=>createCalculationAdmissionWriter(options(owner,legacy)),writer,db,validateItem,get commits(){return commits;},get engineCalls(){return engineCalls;}};
}
describe("request-first real engine result persistence",()=>{
 it("preserves legacy calculation replay and maps account-owned real engine output to a Host draft without Actor",async()=>{
  const p=persistentSetup(),owner="usr1_"+"A".repeat(43),legacy="actor-a";
  p.db.set("brewing_devices/DEV-BLUE-BOTTLE-DRIPPER",{device_id:"DEV-BLUE-BOTTLE-DRIPPER",status:"active"});
  const old=await p.admission.admit(request(),{operationId:"old"});
  const oldResult=await p.writer().execute(old.request.request_id);
  const unfinished=await p.admission.admit(request(),{operationId:"unfinished"});
  const before=structuredClone(p.db),calls=p.engineCalls,commits=p.commits;
  const accountAdmission=p.admitFor(owner,legacy),accountWriter=p.writer(owner,legacy);
  expect((await accountAdmission.admit(request(),{operationId:"old"})).request.request_id).toBe(old.request.request_id);
  expect((await accountWriter.execute(old.request.request_id)).calculationResultRef).toEqual(oldResult.calculationResultRef);
  await expect(accountWriter.execute(unfinished.request.request_id)).rejects.toThrow("CALC_LEGACY_REVISION_REQUIRED");
  expect(p.db).toEqual(before);expect(p.engineCalls).toBe(calls);expect(p.commits).toBe(commits);
  const next=await accountAdmission.admit(request(),{operationId:"continue",previousRequestId:unfinished.request.request_id});
  expect(next.input.input_revision_no).toBe(2);expect(next.request.owner_user_id).toBe(owner);expect(Object.hasOwn(next.request,"owner_actor_id")).toBe(false);
  await expect(accountWriter.execute(unfinished.request.request_id)).rejects.toThrow("CALC_RESULT_STALE_REVISION");
  const result=await accountWriter.execute(next.request.request_id);
  expect(result.prediction.predicted_outputs.research_estimate.eyPercent).toBeGreaterThan(0);expect(result.prediction.owner_user_id).toBe(owner);
  const accountOwner={authUid:owner,ownerUserId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true,legacyRecordOwnerId:legacy,legacyRecordReferenceVerified:true};
  const tx={get:async(c:string,id:string)=>p.db.get(c+"/"+id)??null};
  const sessionValidator=createSchemaDefinitionValidator(rc4,"BrewSession");
  const resolver=createIsolatedCalculatedHostResolver({mode:"isolated_test",accountNativeSessions:true,context:{readTransaction:(transaction:unknown)=>{expect(transaction).toBe(tx);return tx;}},validateItem:(c:string,r:unknown)=>c==="brew_sessions"?sessionValidator(r).valid:p.validateItem(c,r),now:()=>Date.parse("2026-12-10T00:00:00Z")});
  const params={transaction:tx,sessionId:"account-session",accountOwner,sessionDraft:{calculation_request_id:next.request.request_id}};
  const mapped=await resolver(params);
  expect(mapped.owner_user_id).toBe(owner);expect(Object.hasOwn(mapped,"owner_actor_id")).toBe(false);
  expect(mapped.plan_snapshot.calculation_result_ref).toEqual(result.calculationResultRef);
  expect(await resolver({...params,existingRecord:mapped})).toEqual(mapped);
  const runtime={sessionId:mapped.brew_session_id,status:"RUNNING",verification:"SERVER_CONFIRMED",elapsedMs:10000,runtimeToken:1,lastSequence:1};
  expect(projectConfirmedResearch(mapped,result.prediction,runtime)?.expected).toBeDefined();
  expect(projectConfirmedRendererFrame(mapped,result.prediction,runtime)?.enabled).toBe(true);
  expect(projectConfirmedResearch(mapped,{...result.prediction,owner_actor_id:"foreign"},runtime)).toBeNull();
  await expect(resolver({...params,accountOwner:{...accountOwner,ownerUserId:"usr1_"+"B".repeat(42)+"A",legacyRecordOwnerId:null,legacyRecordReferenceVerified:false}})).rejects.toThrow("CALCULATED_HOST_REQUEST_FORBIDDEN");
  await expect(resolver({...params,sessionDraft:{calculation_request_id:old.request.request_id}})).rejects.toThrow("CALCULATED_HOST_ACCOUNT_REVISION_REQUIRED");
  expect(p.db.has("brew_sessions/account-session")).toBe(false);
  expect(p.commits).toBe(commits+2);expect(p.engineCalls).toBe(calls+2);
  for(const [key,value] of before)expect(p.db.get(key)).toEqual(value);
 },20000);
 it("admits before computing, commits all results together and replays without recomputation",async()=>{
  const p=persistentSetup(),a=await p.admission.admit(request(),{operationId:"first"});expect(p.commits).toBe(1);expect(p.engineCalls).toBe(0);
  const result=await p.writer().execute(a.request.request_id);
  expect(p.commits).toBe(2);expect(p.engineCalls).toBe(2);expect(result.run.execution_status).toBe("completed");
  expect(result.prediction.predicted_outputs.metrics.find((x:{metric_id:string})=>x.metric_id==="estimated_tds_final").value).toBeNull();
  expect(result.prediction.predicted_outputs.metrics.find((x:{metric_id:string})=>x.metric_id==="estimated_ey").value_state).toBe("estimated");
  expect(result.calculationResultRef.input_hash).toBe(a.input.input_hash);expect(result.executionEligible).toBe(false);
  expect((await p.writer().execute(a.request.request_id)).replay).toBe(true);expect(p.commits).toBe(2);expect(p.engineCalls).toBe(2);
  await expect(p.writer("actor-b").execute(a.request.request_id)).rejects.toThrow("CALC_RESULT_REQUEST_FORBIDDEN");
 },20000);
 it("blocks a result when a new revision is admitted during computation",async()=>{
  let advance:()=>Promise<void>=async()=>{};
  const p=persistentSetup(()=>advance()),a=await p.admission.admit(request(),{operationId:"first"});
  advance=async()=>{const modified=request();modified.plan.analysis.waterTempC=94;await p.admission.admit(modified,{operationId:"next",previousRequestId:a.request.request_id});};
  await expect(p.writer().execute(a.request.request_id)).rejects.toThrow("CALC_RESULT_STALE_REVISION");
  expect(p.commits).toBe(2);expect([...p.db.keys()].some(k=>k.startsWith("prediction_snapshots/"))).toBe(false);
 });
});

describe("request-first calculation failure boundaries",()=>{
 it("keeps admitted input unchanged when prediction fails and retries without creating a session",async()=>{
  let fail=true;
  const p=persistentSetup(async()=>{if(fail)throw Error("fixture prediction failure");});
  const a=await p.admission.admit(request(),{operationId:"first"});
  const admitted=structuredClone(p.db);
  await expect(p.writer().execute(a.request.request_id)).rejects.toThrow("fixture prediction failure");
  expect(p.commits).toBe(1);expect(p.engineCalls).toBe(2);expect(p.db).toEqual(admitted);
  fail=false;
  const r=await p.writer().execute(a.request.request_id);
  expect(p.commits).toBe(2);expect(p.engineCalls).toBe(4);
  expect(r.prediction.brew_session_id).toBeNull();expect(r.executionEligible).toBe(false);
  expect(p.db.size).toBe(admitted.size+3);
  for(const [k,v] of admitted)expect(p.db.get(k)).toEqual(v);
  expect([...p.db.keys()].some(k=>k.startsWith("brew_sessions/"))).toBe(false);
 },20000);
 it("rolls back staged calculation results when commit fails and retries exactly once",async()=>{
  let fail=false;
  const p=persistentSetup(undefined,()=>{if(fail)throw Error("fixture commit failure");});
  const a=await p.admission.admit(request(),{operationId:"first"});
  const admitted=structuredClone(p.db);
  fail=true;
  await expect(p.writer().execute(a.request.request_id)).rejects.toThrow("fixture commit failure");
  expect(p.commits).toBe(1);expect(p.engineCalls).toBe(2);expect(p.db).toEqual(admitted);
  fail=false;
  const r=await p.writer().execute(a.request.request_id);
  expect(p.commits).toBe(2);expect(p.engineCalls).toBe(4);
  expect(p.db.size).toBe(admitted.size+3);
  expect(r.prediction.brew_session_id).toBeNull();
  const replay=await p.writer().execute(a.request.request_id);
  expect(replay.replay).toBe(true);expect(replay.calculationResultRef).toEqual(r.calculationResultRef);
  expect(p.commits).toBe(2);expect(p.engineCalls).toBe(4);
  for(const [k,v] of admitted)expect(p.db.get(k)).toEqual(v);
 },20000);
});

describe("read-only completed calculation history",()=>{
 it("compares completed distinct conditions, collapses identical hash, restores only editable plan and retains stale rejection",async()=>{
  const p=persistentSetup(),a=await p.admission.admit(request(),{operationId:"history-first"});
  await p.writer().execute(a.request.request_id);
  const same=await p.admission.admit(request(),{operationId:"history-same"});await p.writer().execute(same.request.request_id);
  const edited=request();edited.plan.analysis.waterTempC=94;const b=await p.admission.admit(edited,{operationId:"history-next",previousRequestId:a.request.request_id});await p.writer().execute(b.request.request_id);
  await p.admission.admit(request(),{operationId:"history-unfinished"});
  const before=structuredClone(p.db),calls=p.engineCalls,commits=p.commits;
  const history=await p.writer().history();
  expect(history.status).toBe("VERIFIED_HISTORY");expect(history.records).toHaveLength(3);expect(history.executionEligible).toBe(false);
  const distinct=distinctHistory(history.records);expect(distinct).toHaveLength(2);
  const old=history.records.find((r:{requestId:string})=>r.requestId===a.request.request_id);expect(old).toBeDefined();
  expect(old.prediction.ey).not.toBeNull();expect(old.prediction.tds).toBeNull();
  const draft=historyDraft(old);expect(draft.plan.executionEligible).toBe(false);expect(draft.plan.analysis.waterTempC).toBe(93);expect(draft.selection.beanId).toBe("legacy_bean_geisha");
  await expect(p.writer().execute(a.request.request_id)).rejects.toThrow("CALC_RESULT_STALE_REVISION");
  await expect(p.writer("actor-b").history()).rejects.toThrow("CALC_RESULT_REQUEST_FORBIDDEN");
  expect(()=>distinctHistory([old,{...old,prediction:{...old.prediction,ey:99}}])).toThrow();
  const envelope=(records:unknown[],nextCursor:string|null)=>({status:"VERIFIED_HISTORY",executionEligible:false,records,nextCursor});
  const firstPage=verifiedHistoryPage([],envelope([old],"page-1"),null);
  expect(firstPage.rows).toHaveLength(1);
  expect(verifiedHistoryPage(firstPage.rows,envelope([old],null),"page-1").rows).toHaveLength(1);
  expect(()=>verifiedHistoryPage(firstPage.rows,envelope([{...old,prediction:{...old.prediction,ey:99}}],null),"page-1")).toThrow("동일 입력의 예측 기록이 일치하지 않습니다.");
  expect(()=>verifiedHistoryPage(firstPage.rows,envelope([old],"page-1"),"page-1")).toThrow("계산 기록 검증 실패");
  expect(()=>verifiedHistoryPage([],envelope([{...old,parameters:null}],null),null)).toThrow("계산 기록 검증 실패");
  expect(()=>verifiedHistoryPage([],envelope([{...old,prediction:{...old.prediction,taste:{acidity:Infinity,sweetness:0,bitterness:0}}}],null),null)).toThrow("계산 기록 검증 실패");

  expect(p.db).toEqual(before);expect(p.commits).toBe(commits);expect(p.engineCalls).toBe(calls);
 },20000);
});
describe("source input provenance",()=>{
 it("preserves captured numeric strings, verified units, separate digest and old replay compatibility",async()=>{
  const p=persistentSetup(),q=request();
  const a=q.plan.analysis,g=q.plan.grind;
  const raw={doseG:"20.00",contactWaterG:"300.0",bypassWaterG:a.bypassWaterG===null?"":String(a.bypassWaterG),waterTempC:"93.0",brewTimeSeconds:String(a.brewTimeSeconds),grinderSetting:String(g.standardD)+".0",stages:q.plan.stages.map((s:{addedG:number;pourS:number;waitS:number})=>({amountG:String(s.addedG),pourS:String(s.pourS),waitS:String(s.waitS)}))};
  const captured={...q,plan:{...q.plan,rawInput:raw}};
  const first=await p.admission.admit(captured,{operationId:"source-first"});
  const prov=first.input.source_input.provenance;
  expect(prov.capture_status).toBe("captured_form_values");expect(prov.raw_values.doseG).toBe("20.00");expect(prov.raw_values.waterTempC).toBe("93.0");
  expect(prov.source_digest).toMatch(/^[a-f0-9]{64}$/);expect(prov.input_hash).toBe(first.input.input_hash);
  expect(prov.grinder).toMatchObject({choice:"standard_d",conversion_basis:"direct_standard",standard_d:g.standardD});
  const plain=await p.admission.admit(q,{operationId:"source-plain"});
  expect(plain.input.input_hash).toBe(first.input.input_hash);
  expect(plain.input.source_input.provenance.capture_status).toBe("reconstructed_normalized_values");
  expect(plain.input.source_input.provenance.source_digest).not.toBe(prov.source_digest);
  const old={...plain.input,source_input:{operation_id:"source-plain",previous_request_id:null}};
  p.db.set("brewiq_calculation_input_snapshots/"+plain.input.calculation_input_snapshot_id,old);
  expect((await p.admission.admit(q,{operationId:"source-plain"})).input).toEqual(old);
  expect((await p.admission.admit(captured,{operationId:"source-first"})).replay).toBe(true);
  const changed={...captured,plan:{...captured.plan,rawInput:{...raw,doseG:"20.0"}}};
  await expect(p.admission.admit(changed,{operationId:"source-first"})).rejects.toThrow("CALC_ADMISSION_REPLAY_CONFLICT");
  const before=structuredClone(p.db);
  await expect(p.admission.admit({...captured,plan:{...captured.plan,rawInput:{...raw,doseG:"21"}}},{operationId:"mismatch"})).rejects.toThrow("CALC_SOURCE_INPUT_MISMATCH");
  await expect(p.admission.admit({...captured,plan:{...captured.plan,rawInput:{...raw,secret:"not-allowed"}}},{operationId:"extra"})).rejects.toThrow("CALC_SOURCE_INPUT_INVALID");
  expect(p.db).toEqual(before);
 },20000);
});

describe("completed calculation revision preservation before history comparison",()=>{
 it("keeps both completed revisions immutable, binds each result to its own input and rejects execution of the older revision",async()=>{
  const p=persistentSetup(),a=await p.admission.admit(request(),{operationId:"history-first"});
  const r1=await p.writer().execute(a.request.request_id),old=structuredClone(p.db);
  const changed=request();changed.plan.analysis.waterTempC=94;
  const b=await p.admission.admit(changed,{operationId:"history-next",previousRequestId:a.request.request_id});
  const r2=await p.writer().execute(b.request.request_id);
  expect(b.input.input_revision_no).toBe(a.input.input_revision_no+1);
  expect(b.input.source_input.previous_request_id).toBe(a.request.request_id);
  expect(b.input.input_hash).not.toBe(a.input.input_hash);
  expect(r1.calculationResultRef.request_id).toBe(a.request.request_id);expect(r2.calculationResultRef.request_id).toBe(b.request.request_id);
  for(const [admission,result] of [[a,r1],[b,r2]]){
   expect(result.calculationResultRef.input_hash).toBe(admission.input.input_hash);
   expect(result.calculationResultRef.calculation_input_snapshot_id).toBe(admission.input.calculation_input_snapshot_id);
   expect(result.run.input_revision_no).toBe(admission.input.input_revision_no);
   expect(result.recommendation.input_hash).toBe(admission.input.input_hash);
   expect(result.prediction.input_hash).toBe(admission.input.input_hash);
   expect(result.prediction.brew_session_id).toBeNull();expect(result.executionEligible).toBe(false);
  }
  for(const k of ["calculation_run_id","recommendation_snapshot_id","prediction_snapshot_id"])expect(r1.calculationResultRef[k]).not.toBe(r2.calculationResultRef[k]);
  expect(r2.prediction.predicted_outputs.research_estimate.eyPercent-r1.prediction.predicted_outputs.research_estimate.eyPercent).toBeCloseTo(.06);
  expect(p.db.size).toBe(old.size+5);for(const [k,v] of old)expect(p.db.get(k)).toEqual(v);
  const latest=structuredClone(p.db);
  await expect(p.writer().execute(a.request.request_id)).rejects.toThrow("CALC_RESULT_STALE_REVISION");
  for(const id of [a.request.request_id,b.request.request_id])await expect(p.writer("actor-b").execute(id)).rejects.toThrow("CALC_RESULT_REQUEST_FORBIDDEN");
  const replay=await p.writer().execute(b.request.request_id);
  expect(replay.replay).toBe(true);expect(replay.calculationResultRef).toEqual(r2.calculationResultRef);
  expect(p.commits).toBe(4);expect(p.engineCalls).toBe(4);expect(p.db).toEqual(latest);
  expect([...p.db.keys()].some(k=>k.startsWith("brew_sessions/"))).toBe(false);
 },20000);
});

describe("one canonical research prediction per effective condition",()=>{
 it("returns the same single EY/final TDS pair for identical normalized inputs across independent request IDs",async()=>{
  const p=persistentSetup(),input=request();input.plan.analysis.bypassWaterG=0;
  const a=await p.admission.admit(input,{operationId:"same-first"}),r1=await p.writer().execute(a.request.request_id);
  const b=await p.admission.admit(structuredClone(input),{operationId:"same-second"}),r2=await p.writer().execute(b.request.request_id);
  expect(a.request.request_id).not.toBe(b.request.request_id);expect(a.input.input_hash).toBe(b.input.input_hash);
  expect(a.input.normalized_input).toEqual(b.input.normalized_input);
  expect(r1.prediction.predicted_outputs).toEqual(r2.prediction.predicted_outputs);
  for(const r of [r1,r2]){
   const out=r.prediction.predicted_outputs,e=out.research_estimate;
   expect(Array.isArray(e)).toBe(false);expect(e.modelId).toBe(r.prediction.model_version);
   expect(out.metrics.filter((m:{metric_id:string})=>m.metric_id==="estimated_ey")).toHaveLength(1);
   expect(out.metrics.filter((m:{metric_id:string})=>m.metric_id==="estimated_tds_final")).toHaveLength(1);
   expect(out.metrics.find((m:{metric_id:string})=>m.metric_id==="estimated_ey").value).toBe(e.eyPercent);
   expect(out.metrics.find((m:{metric_id:string})=>m.metric_id==="estimated_tds_final").value).toBe(e.tdsFinalPercent);
   expect(e.tdsFinalPercent).toBeCloseTo(100*e.solidsG/e.beverageFinalG,10);
   expect(e.eyPercent).toBeCloseTo(100*e.solidsG/20,10);
   expect(r.prediction.prediction_status).toBe("uncalibrated_research");expect(r.executionEligible).toBe(false);
  }
  expect(p.commits).toBe(4);expect([...p.db.keys()].filter(k=>k.startsWith("prediction_snapshots/"))).toHaveLength(2);
  expect([...p.db.keys()].some(k=>k.startsWith("brew_sessions/"))).toBe(false);
 },20000);
 it("keeps final TDS unavailable with unknown bypass, never invents an alternative final value",async()=>{
  const p=persistentSetup(),a=await p.admission.admit(request(),{operationId:"unknown-bypass"}),r=await p.writer().execute(a.request.request_id);
  const out=r.prediction.predicted_outputs,e=out.research_estimate;
  expect(e.tdsBeforeBypassPercent).toBeGreaterThan(0);expect(e.tdsFinalPercent).toBeNull();
  expect(out.metrics.filter((m:{metric_id:string})=>m.metric_id==="estimated_tds_final")).toHaveLength(1);
  expect(out.metrics.find((m:{metric_id:string})=>m.metric_id==="estimated_tds_final")).toMatchObject({value:null,value_state:"unavailable"});
 },20000);
});

describe("history rejects corrupted immutable data",()=>{
 it("rejects altered provenance digest and inconsistent persisted prediction rather than exposing a competing value",async()=>{
  const p=persistentSetup(),a=await p.admission.admit(request(),{operationId:"corrupt-history"});
  const r=await p.writer().execute(a.request.request_id);
  const inputKey="brewiq_calculation_input_snapshots/"+a.input.calculation_input_snapshot_id;
  const predKey="prediction_snapshots/"+r.prediction.prediction_snapshot_id;
  const original=structuredClone(p.db.get(inputKey)) as typeof a.input;
  const altered=structuredClone(original);altered.source_input.provenance.raw_values.doseG="99";
  p.db.set(inputKey,altered);
  await expect(p.writer().history()).rejects.toThrow("CALC_SOURCE_DIGEST_INVALID");
  await expect(p.admission.admit(request(),{operationId:"corrupt-history"})).rejects.toThrow("CALC_SOURCE_DIGEST_INVALID");
  const redigested=structuredClone(altered),{source_digest:_,...body}=redigested.source_input.provenance;
  redigested.source_input.provenance.source_digest=createHash("sha256").update(canonicalJson(body),"utf8").digest("hex");
  p.db.set(inputKey,redigested);
  await expect(p.writer().history()).rejects.toThrow("CALC_SOURCE_PROVENANCE_MISMATCH");
  p.db.set(inputKey,original);
  const prediction=structuredClone(p.db.get(predKey)) as typeof r.prediction;
  const invalid=structuredClone(prediction);invalid.predicted_outputs.research_estimate.eyPercent=99;
  p.db.set(predKey,invalid);
  await expect(p.writer().history()).rejects.toThrow();
  p.db.set(predKey,prediction);
  const history=await p.writer().history();
  expect(history.records[0].prediction.taste).toMatchObject({basis:expect.any(String),acidity:expect.any(Number),sweetness:expect.any(Number),bitterness:expect.any(Number)});
  expect(p.commits).toBe(2);expect(p.engineCalls).toBe(2);
 },20000);
});

describe("confirmed native grinder provenance with one standard D prediction",()=>{
 it("preserves original FEIMA dial and derives the identical normalized prediction as direct D",async()=>{
  const p=persistentSetup(),q=request();
  const values={brewMethod:"POUR_OVER",doseG:"20.00",contactWaterG:"300.0",bypassWaterG:"0",waterTempC:"93",brewTimeSeconds:"150",grinderSetting:"4.50",grinderScale:"feima_600n",equipmentNote:""};
  const stages=q.plan.stages.map((s:{addedG:number;pourS:number;waitS:number})=>({amountG:String(s.addedG),pourS:String(s.pourS),waitS:String(s.waitS)}));
  const native=buildFullPlanReview({values,source:{kind:"manual"},grinderChoice:"feima_600n",captureRaw:true,stages});
  const confirmed=confirmStandardD(native);
  const direct=buildFullPlanReview({values:{...values,grinderSetting:"16",grinderScale:"standard_d"},source:{kind:"manual"},grinderChoice:"standard_d",captureRaw:true,stages});
  expect(confirmed.grind.standardD).toBe(16);expect(confirmed.rawInput?.grinderSetting).toBe("4.50");
  expect(estimatePourReview(confirmed,"bluebottle")).toEqual(estimatePourReview(direct,"bluebottle"));
  expect(()=>manualRuntimeRequest(native,q.deviceId,"legacy_bean_geisha")).toThrow();
  const x=manualRuntimeRequest(confirmed,q.deviceId,"legacy_bean_geisha"),y=manualRuntimeRequest(direct,q.deviceId,"legacy_bean_geisha");
  expect(restoreRuntimePlan(structuredClone(x)).plan).toEqual(confirmed);
  const a=await p.admission.admit(x,{operationId:"converted"}),b=await p.admission.admit(y,{operationId:"direct"});
  expect(a.input.input_hash).toBe(b.input.input_hash);
  expect(a.input.source_input.provenance.grinder).toMatchObject({choice:"feima_600n",native_setting:"4.50",raw_d:16,standard_d:16,conversion_policy_version:"BM-D-20261203-review"});
  expect(a.input.source_input.provenance.source_digest).not.toBe(b.input.source_input.provenance.source_digest);
  const r1=await p.writer().execute(a.request.request_id),r2=await p.writer().execute(b.request.request_id);
  expect(r1.prediction.predicted_outputs).toEqual(r2.prediction.predicted_outputs);
  const history=await p.writer().history(),row=history.records.find((r:{requestId:string})=>r.requestId===a.request.request_id);
  expect(distinctHistory(history.records)).toHaveLength(1);
  expect(historyDraft(row).plan.grind).toEqual(confirmed.grind);
  expect(historyDraft(row).plan.rawInput?.grinderSetting).toBe("4.50");
  expect(historyDraft(row).plan.rawInput).toEqual(confirmed.rawInput);
  const invalid={...x,plan:{...confirmed,grind:{...confirmed.grind,standardD:17}}};
  await expect(p.admission.admit(invalid,{operationId:"tampered"})).rejects.toThrow("GRINDER_CONVERSION_MISMATCH");
  expect(()=>restoreRuntimePlan(invalid)).toThrow();
 },20000);
 it("validates supported native profiles and blocks unconfirmed or tampered conversion",async()=>{
  const p=persistentSetup(),q=request();
  for(const [choice,setting,d] of [["encore_original","14",14],["feima_600n","4",14],["c40_mk4_standard","21",13],["c3_classic","14",12]] as [GrinderChoice,string,number][]){
   const plan=buildFullPlanReview({values:{brewMethod:"POUR_OVER",doseG:"20",contactWaterG:"300",bypassWaterG:"0",waterTempC:"93",brewTimeSeconds:"150",grinderSetting:setting,grinderScale:choice,equipmentNote:""},source:{kind:"manual"},grinderChoice:choice,captureRaw:true,stages:q.plan.stages.map((s:{addedG:number;pourS:number;waitS:number})=>({amountG:String(s.addedG),pourS:String(s.pourS),waitS:String(s.waitS)}))});
   const a=confirmStandardD(plan);expect(a.grind.standardD).toBe(d);
   await expect(p.admission.admit({...q,plan},{operationId:"unconfirmed-"+choice})).rejects.toThrow("MAPPING_DIRECT_D_ONLY");
   await expect(p.admission.admit({...q,plan:{...a,grind:{...a.grind,profileVersion:"forged"}}},{operationId:"forged-"+choice})).rejects.toThrow("GRINDER_CONVERSION_MISMATCH");
   const committed=await p.admission.admit({...q,plan:a},{operationId:"verified-"+choice});
   expect(committed.input.normalized_input.parameters.grind.effective.value).toBe(d);
  }
 },20000);
});
