// @vitest-environment jsdom
import {afterEach,describe,it,expect,vi} from "vitest";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {buildPublicReviewCandidates,historicalReviewCandidate,type ReviewedConditionLink} from "./recommendationCandidates";
import {reviewRecipeCandidates,type SearchConditions} from "./recipeSimilarity";
import {resolveTransferReference,buildRecommendationAnalysis,referenceContactWater,searchWater} from "./recommendationAnalysis";
import RecommendationTransfer from "./RecommendationTransfer";
import RecipeRecommendationReview from "./RecipeRecommendationReview";
import BrewIQPage from "../brewiq/BrewIQPage";
import {editAnalysisDraft} from "../brewiq/analysisDraft";
import type {HistoryRecord} from "../brewlog/BrewLogPage";
import type {User} from "firebase/auth";
afterEach(cleanup);
const query:SearchConditions={components:[{beanKey:"legacy:ethiopia_koke_honey",ratioBp:10000}],deviceFamily:"bluebottle",doseG:20,ratio:15};
const publicRows=buildPublicReviewCandidates();
function ref(){
 const ranked=reviewRecipeCandidates(query,publicRows).ranked.find(x=>x.candidate.id==="original:bluebottle_official_single_origin")!;
 return resolveTransferReference({query,ranked,history:[],saved:[]});
}
const make=(basis:string,unit:string)=>({historical_brew_id:"synthetic-history",record_content_sha256:"b".repeat(64),recorded_date:"2026-01-01",content:{bean_label_raw:"Synthetic",dose:{value:30,unit:"g",value_origin:"recorded"},water:{value:420,unit,value_origin:basis},grinder_label_raw:null,native_setting_raw:null,sensory:{overall_rating:{value:4.5,unit:"score",value_origin:"reported_subjective"}}}} as unknown as HistoryRecord);
const link:ReviewedConditionLink={recordId:"synthetic-history",beanScope:{kind:"exact",components:query.components},deviceFamily:"bluebottle",compatibility:"family_reference"};
function historyRef(r:HistoryRecord){
 const q={...query,ratio:null};
 const ranked=reviewRecipeCandidates(q,[historicalReviewCandidate(r,link)]).ranked[0];
 return resolveTransferReference({query:q,ranked,history:[r],historyLinks:new Map([[link.recordId,link]]),saved:[]});
}
describe("recommendation-to-BrewIQ handoff",()=>{
 it("preserves exact source 22/350 and selected 20/300 separately; requires explicit confirmation",()=>{
  const r=ref();expect(r.originalDoseG).toBe(22);expect(referenceContactWater(r)).toBe(350);expect(searchWater(r)).toBe(300);
  expect(()=>buildRecommendationAnalysis(r,{doseG:"20",contactWaterG:"300",confirmed:false,transferMode:"confirmed_search"})).toThrow();
  expect(()=>buildRecommendationAnalysis(r,{doseG:"20",contactWaterG:"299",confirmed:true,transferMode:"confirmed_search"})).toThrow();
  const d=buildRecommendationAnalysis(r,{doseG:"20",contactWaterG:"300",confirmed:true,transferMode:"confirmed_search"});
  expect(d.doseG).toBe(20);expect(d.contactWaterG).toBe(300);expect(d.bypassWaterG).toBeNull();expect(d.waterTempC).toBeNull();expect(d.brewTimeSeconds).toBeNull();
  if(d.source.kind!=="recommendation_reference")throw Error("source");expect(d.source.reference.originalWater.value).toBe(350);expect(Object.isFrozen(d.source.reference.selectedComponents[0])).toBe(true);
  const e=editAnalysisDraft(d,{brewMethod:"POUR_OVER",doseG:"21",contactWaterG:"315"});expect(e.source).toEqual(d.source);expect(d.doseG).toBe(20);
  expect(()=>editAnalysisDraft(d,{brewMethod:"MOKA_POT",doseG:"21",contactWaterG:"315"})).toThrow();
 });
 it("rejects missing source and stale ranks, and does not promote unsupported equipment",()=>{
  const ranked=reviewRecipeCandidates(query,publicRows).ranked[0];expect(()=>resolveTransferReference({query,ranked:{...ranked,score:{...ranked.score,index:100}},history:[],saved:[]})).toThrow();
  expect(()=>resolveTransferReference({query,ranked:{...ranked,candidate:{...ranked.candidate,id:"original:unknown"}},history:[],saved:[]})).toThrow();
 });
 it("does not turn past mL, planned or conflicting quantities into contact grams; accepts manual confirmed plan",()=>{
  for(const [basis,unit] of [["reported_measured","mL"],["planned","g"],["reported_measured_conflict","g"],["recorded_unverified","g"]]){
   const r=make(basis,unit),before=JSON.stringify(r),f=historyRef(r);expect(referenceContactWater(f)).toBeNull();expect(searchWater(f)).toBeNull();expect(f.originalWater.unit).toBe(unit);expect(f.bri).toBe(90);
   const d=buildRecommendationAnalysis(f,{doseG:"20",contactWaterG:"300",confirmed:true,transferMode:"manual_adjustment"});expect(d.contactWaterG).toBe(300);expect(JSON.stringify(r)).toBe(before);
  }
  const f=historyRef(make("reported_measured","g"));expect(referenceContactWater(f)).toBe(420);
 });
 it("requires matching owner-scoped record reference and reviewed link",()=>{
  const r=make("reported_measured","g"),q={...query,ratio:null},ranked=reviewRecipeCandidates(q,[historicalReviewCandidate(r,link)]).ranked[0];
  expect(()=>resolveTransferReference({query:q,ranked,history:[],saved:[]})).toThrow();
  expect(()=>resolveTransferReference({query:q,ranked,history:[r],saved:[]})).toThrow();
 });
 it("uses explicit source or search choice and resets confirmation on edit",()=>{
  const send=vi.fn(),r=ref();render(<RecommendationTransfer reference={r} onAnalyze={send} onCancel={()=>{}}/>);
  const submit=screen.getByRole("button",{name:"확인 후 BrewIQ 분석"}) as HTMLButtonElement;
  expect(submit.disabled).toBe(true);fireEvent.click(screen.getByRole("button",{name:"후보의 원두량·물량 사용"}));
  expect((screen.getByLabelText("새 분석 접촉수량 (g)") as HTMLInputElement).value).toBe("350");
  fireEvent.click(screen.getByRole("checkbox"));expect(submit.disabled).toBe(false);
  fireEvent.change(screen.getByLabelText("새 분석 원두량 (g)"),{target:{value:"21"}});expect(submit.disabled).toBe(true);
  fireEvent.click(screen.getByRole("button",{name:"검색 조건으로 물량 계산"}));fireEvent.click(screen.getByRole("checkbox"));fireEvent.click(submit);
  expect(send).toHaveBeenCalledTimes(1);expect(send.mock.calls[0][0].contactWaterG).toBe(300);
 });
 it("actual recommendation screen opens selected reference, cancels on changed query, and sends confirmed draft",()=>{
  const send=vi.fn();render(<RecipeRecommendationReview user={{uid:"synthetic-user"} as User} savedRecipes={[]} historyApi="" onAnalyze={send}/>);
  fireEvent.change(screen.getByLabelText("원두"),{target:{value:"ethiopia_koke_honey"}});
  fireEvent.change(screen.getByLabelText("드리퍼 계열"),{target:{value:"bluebottle"}});
  fireEvent.click(screen.getAllByRole("button",{name:"이 후보로 조건 선택"})[0]);expect(screen.getByText("추천 조건 → BrewIQ")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("원두량 (g)"),{target:{value:"21"}});expect(screen.queryByText("추천 조건 → BrewIQ")).toBeNull();
  fireEvent.click(screen.getAllByRole("button",{name:"이 후보로 조건 선택"})[0]);fireEvent.click(screen.getByRole("button",{name:"검색 조건으로 물량 계산"}));fireEvent.click(screen.getByRole("checkbox"));fireEvent.click(screen.getByRole("button",{name:"확인 후 BrewIQ 분석"}));expect(send).toHaveBeenCalledTimes(1);expect(send.mock.calls[0][0].doseG).toBe(21);expect(send.mock.calls[0][0].contactWaterG).toBe(315);
 });
 it("BrewIQ displays source, starts without actual measurements, and invalidates after change",()=>{
  const d=buildRecommendationAnalysis(ref(),{doseG:"20",contactWaterG:"300",confirmed:true,transferMode:"confirmed_search"});render(<BrewIQPage draft={d}/>);
  expect(screen.getByText("추천 출처 및 새 분석 조건")).toBeTruthy();expect((screen.getByLabelText("추출액 중량 (g) · 실측 선택") as HTMLInputElement).value).toBe("");
  fireEvent.click(screen.getByRole("button",{name:"추출 예측 계산"}));expect(screen.getByText("15.000 : 1")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("접촉수량 (g)"),{target:{value:"320"}});expect(screen.queryByText("15.000 : 1")).toBeNull();fireEvent.click(screen.getByRole("button",{name:"추출 예측 계산"}));expect(screen.getByText("16.000 : 1")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("TDS (%) · 굴절계 실측 선택"),{target:{value:"1.4"}});fireEvent.click(screen.getByRole("button",{name:"추출 예측 계산"}));expect(screen.getByRole("alert").textContent).toContain("바이패스가 미확정");
 });
});
