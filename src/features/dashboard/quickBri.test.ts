// @vitest-environment jsdom
import {afterEach,describe,expect,it} from "vitest";
import {buildQuickPlan,DEFAULT_QUICK,QUICK_CATALOG,quickStorageKey,readQuickSettings} from "./quickBrew";
import {quickQuery,rankQuickRecommendations,type SavedApplicability} from "./quickBri";
import {reviewRecipeCandidates} from "../recipes/recipeSimilarity";
import {buildPublicReviewCandidates} from "../recipes/recommendationCandidates";
import {createMotionPreview} from "../brewmotion/planMotionPreview";
import type {HistoryRecord} from "../brewlog/BrewLogPage";
import type {ReviewedConditionLink} from "../recipes/recommendationCandidates";
import type {RecipeView} from "../slice1/slice1Types";
const bean=QUICK_CATALOG[0],s={...DEFAULT_QUICK,dose:"25"};
const recipe={id:"r",name:"내 레시피",versions:[{id:"v1",versionNo:1,name:"내 레시피",publishedAt:"2026-12-01",brewMethod:"POUR_OVER",doseG:"25",contactWaterG:"400",bypassWaterG:"0",waterTempC:"92",brewTimeSeconds:"150",grinderSetting:"99",grinderScale:"unknown",equipmentNote:""}]} as RecipeView;
const link:SavedApplicability={beanKey:bean.key,device:s.device,recipeId:"r",versionId:"v1",versionNo:1};
afterEach(()=>localStorage.clear());
describe("Quick Brew BRI review integration",()=>{
 it("ranks known public candidates with existing policy, preserving reference metadata and endpoint",()=>{
  const q=quickQuery(bean,s)!;
  const a=rankQuickRecommendations(bean,s,[],[]);
  expect(a.alternatives.length).toBeGreaterThan(0);
  const top=a.alternatives[0],known=reviewRecipeCandidates(q,buildPublicReviewCandidates()).ranked.find(x=>x.candidate.id===top.ranked!.candidate.id);
  expect(top.ranked!.score.index).toBe(known?.score.index);
  expect(top.ranked!.match.similarity).toBe(known?.match.similarity);
  expect(a.recommended).toBe(top);
  const plan=buildQuickPlan(bean,s,top.parameters,top.source);
  expect(plan.plan.analysis.source.kind).toBe("recommendation_reference");
  expect(plan.plan.executionEligible).toBe(false);
  expect(createMotionPreview(plan.plan,s.device)?.review.endpoint.beverageFinalG).toBe(plan.prediction.beverageFinalG);
 });
 it("requires exact confirmed recipe version, bean and device, never matches by name",()=>{
  const no=rankQuickRecommendations(bean,s,[recipe],[]);
  expect(no.alternatives.some(a=>a.ranked?.candidate.kind==="saved_recipe")).toBe(false);
  const yes=rankQuickRecommendations(bean,s,[recipe],[link]);
  const saved=yes.alternatives.find(a=>a.ranked?.candidate.kind==="saved_recipe");
  expect(saved?.parameters.ratio).toBe(16);expect(saved?.parameters.temp).toBe(92);expect(saved?.parameters.d).toBe(14);
  expect(rankQuickRecommendations(bean,s,[recipe],[{...link,versionId:"old"}]).alternatives.some(a=>a.ranked?.candidate.kind==="saved_recipe")).toBe(false);
  expect(rankQuickRecommendations({...bean,key:"different",profileId:undefined},s,[recipe],[link]).alternatives.some(a=>a.ranked?.candidate.kind==="saved_recipe")).toBe(false);
  expect(rankQuickRecommendations(bean,{...s,device:"hario"},[recipe],[link]).alternatives.some(a=>a.ranked?.candidate.kind==="saved_recipe")).toBe(false);
 });
 it("only considers linked historical records with explicit water and bypass evidence",()=>{
  const value=(v:number|null,unit:string,origin="recorded")=>({value:v,unit,value_origin:origin});
  const h={historical_brew_id:"synthetic-1",recorded_date:"2026-12-01",record_content_sha256:"a".repeat(64),content:{bean_label_raw:"synthetic coffee",dose:value(25,"g"),water:value(375,"g"),bypass_water:value(0,"g"),temperature_recorded:value(92,"°C"),program_time_recorded:value(200,"s","program_recorded_not_actual_elapsed"),grinder_label_raw:"unverified",native_setting_raw:99,sensory:{overall_rating:value(4.8,"score","reported_subjective")}}} as unknown as HistoryRecord;
  const link:ReviewedConditionLink={recordId:h.historical_brew_id,beanScope:{kind:"exact",components:quickQuery(bean,s)!.components},deviceFamily:s.device,compatibility:"family_reference"};
  const links=new Map([[h.historical_brew_id,link]]);
  expect(rankQuickRecommendations(bean,s,[],[],[h]).alternatives.some(x=>x.ranked?.candidate.kind==="personal_history")).toBe(false);
  const best=rankQuickRecommendations(bean,s,[],[],[h],links).recommended;
  expect(best.ranked?.candidate.kind).toBe("personal_history");expect(best.ranked?.score.index).toBe(96);
  expect(best.parameters).toMatchObject({ratio:15,bypass:0,temp:92,time:150,d:14});
  const unknown={...h,content:{...h.content,bypass_water:null}};
  expect(rankQuickRecommendations(bean,s,[],[],[unknown],links).alternatives.some(x=>x.ranked?.candidate.kind==="personal_history")).toBe(false);
 });
 it("honors explicit remembered preference and isolates applicability per account",()=>{
  const settings={...s,savedApplicability:[link],personal:[{key:bean.key,device:s.device,ratio:12,temp:94,time:150,d:15,bypass:0}]};
  localStorage.setItem(quickStorageKey("a"),JSON.stringify(settings));
  const a=readQuickSettings("a",localStorage),b=readQuickSettings("b",localStorage);
  expect(a.savedApplicability).toEqual([link]);expect(b.savedApplicability??[]).toEqual([]);
  expect(rankQuickRecommendations(bean,a,[recipe],a.savedApplicability??[]).recommended.parameters.ratio).toBe(12);
 });
});
