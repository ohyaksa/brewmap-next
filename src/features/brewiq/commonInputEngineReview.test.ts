import {describe,it,expect} from "vitest";
import {recommendCommonInput,predictCommonInput,type CommonInputReview} from "./commonInputEngineReview";
import {buildFullPlanReview} from "./fullPlanReview";
import {estimatePourReview} from "./pourResearchEstimate";
// @ts-expect-error Existing server-side JavaScript review module has no TS declarations.
import {createCalculationInputReview} from "../../../tools/database/src/calculation-input-review.mjs";
// @ts-expect-error Existing test-only JavaScript fixture.
import {fixture} from "../../../tests/host-session-client/plan-snapshot-review-fixture.mjs";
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
