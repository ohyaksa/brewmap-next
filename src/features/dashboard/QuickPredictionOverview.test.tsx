// @vitest-environment jsdom
import {afterEach,describe,it,expect,vi} from "vitest";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import type {User} from "firebase/auth";
import {buildQuickPlan,DEFAULT_QUICK,quickDefaults,QUICK_CATALOG} from "./quickBrew";
import {createMotionPreview} from "../brewmotion/planMotionPreview";
import QuickPredictionOverview,{goldenCupCoordinates} from "./QuickPredictionOverview";
import QuickBrewHome from "./QuickBrewHome";
import {compareQuickConditions,filterComparisonGoal} from "./QuickConditionComparison";
import BrewIQPage from "../brewiq/BrewIQPage";
const bean=QUICK_CATALOG[0];
const settings={...DEFAULT_QUICK,dose:"25"};
const p=quickDefaults(bean,settings).parameters;
afterEach(()=>{cleanup();localStorage.clear();});
describe("quick prediction overview",()=>{
 it("plots unrounded final values in the correct reference rectangle; never clamps outliers",()=>{
  const a=goldenCupCoordinates(20,1.25)!;
  expect(a.point.x).toBeGreaterThan(a.band.x);
  expect(a.point.x).toBeLessThan(a.band.x+a.band.width);
  expect(a.point.y).toBeGreaterThan(a.band.y);
  expect(a.point.y).toBeLessThan(a.band.y+a.band.height);
  const b=goldenCupCoordinates(30,2.5)!;expect(b.point.x).toBeGreaterThan(b.band.x+b.band.width);expect(b.point.y).toBeLessThan(b.band.y);
  expect(goldenCupCoordinates(20,null)).toBeNull();expect(goldenCupCoordinates(NaN,1.2)).toBeNull();
 });
 it("shows final predictions, Golden Cup, and matching timeline; labels reference taste trends only",()=>{
  const r=buildQuickPlan(bean,settings,p),preview=createMotionPreview(r.plan,settings.device)!;
  const {rerender,container}=render(<QuickPredictionOverview prediction={r.prediction} temporal={preview.review}/>);
  expect(container.querySelector(".qb-model-label")?.textContent).toContain("미보정 연구 추정");
  fireEvent.click(screen.getByText("예측 그래프 및 계산 근거"));
  expect(container.querySelector("svg.qb-golden-chart [data-predicted-point]")).toBeTruthy();
  expect(screen.getByText(/원두별 최종 관능점수는/)).toBeTruthy();
  expect(container.querySelector("svg[aria-label='시간별 산미 단맛 쓴맛 상대 경향 그래프']")).toBeTruthy();
  const changed=buildQuickPlan(bean,settings,{...p,bypass:40});
  rerender(<QuickPredictionOverview prediction={changed.prediction} temporal={preview.review}/>);
  expect(container.querySelector("svg[aria-label='시간별 산미 단맛 쓴맛 상대 경향 그래프']")).toBeNull();
  expect(screen.getByText("시간별 예상값 미확정")).toBeTruthy();
  expect(changed.prediction.eyPercent).toBe(r.prediction.eyPercent);
  expect(changed.prediction.tdsFinalPercent!).toBeLessThan(r.prediction.tdsFinalPercent!);
 });
 it("updates predictions as dose and contact ratio change, without separate calculation action",()=>{
  const {container}=render(<QuickBrewHome user={{uid:"overview"} as User} repository={null} repositoryLoading={false} repositoryError="" onNavigate={vi.fn()} onPreview={vi.fn()} onEdit={vi.fn()} historyBaseUrl=""/>);
  fireEvent.click(screen.getAllByRole("button",{name:/카탈로그 참고/})[0]);
  const val=()=>container.querySelector("[data-quick-cup]")?.textContent;
  const before=val();
  fireEvent.click(screen.getByRole("button",{name:"25g"}));expect(val()).not.toBe(before);
  const doseChanged=val();
  fireEvent.click(screen.getByRole("button",{name:"장비·레시피 수정"}));
  fireEvent.change(screen.getByLabelText("물/원두 비율"),{target:{value:"18"}});
  expect(val()).not.toBe(doseChanged);expect(container.querySelector(".qb-model-label")?.textContent).toContain("미보정 연구 추정");
 });
});

describe("release prediction workspace",()=>{
 it("uses exactly the same B-type reference score in summary and graph",()=>{
  const r=buildQuickPlan(bean,settings,p),preview=createMotionPreview(r.plan,settings.device)!;
  const {container,rerender}=render(<QuickPredictionOverview prediction={r.prediction} temporal={preview.review} reference={{label:"참고 원두",notes:["산미"],roast:"light"}}/>);
  const scores=()=>Array.from(container.querySelectorAll("[data-summary-taste]")).map(x=>x.textContent);
  const endpoint=()=>Array.from(container.querySelectorAll("[data-final-taste]")).map(x=>x.textContent);
  expect(scores()).toEqual(endpoint());const before=scores();
  rerender(<QuickPredictionOverview prediction={r.prediction} temporal={preview.review} reference={{label:"참고 원두",notes:["산미"],roast:"dark"}}/>);
  expect(scores()).toEqual(endpoint());expect(scores()).not.toEqual(before);
 });
 it("compares existing engine results without mutating or auto-applying conditions",()=>{
  const r=buildQuickPlan(bean,settings,p);
  const rows=compareQuickConditions(bean,settings,p,r.prediction);expect(rows.length).toBeGreaterThan(0);
  for(const row of rows){const expected=buildQuickPlan(bean,settings,row.next,{kind:"manual"}).prediction;expect(row.prediction).toEqual(expected);expect(row.delta.ey).toBeCloseTo(expected.eyPercent-r.prediction.eyPercent);}
  expect(buildQuickPlan(bean,settings,p).prediction).toEqual(r.prediction);
  const k={...settings,device:"kalita" as const},kp=buildQuickPlan(bean,k,p).prediction;
  expect(compareQuickConditions(bean,k,p,kp).every(row=>row.delta.ey===0)).toBe(true);
 });
 it("reuses an explicitly transferred preview and invalidates it when plan inputs change",()=>{
  const r=buildQuickPlan(bean,settings,p);
  const {container}=render(<BrewIQPage draft={r.plan.analysis} initialPlan={r.plan} initialDevice={settings.device} initialTasteReference={{label:"참고 원두",notes:[],roast:"medium"}}/>);
  expect(container.querySelector("[data-quick-ey]")?.textContent).toBe(r.prediction.eyPercent.toFixed(2)+"%");
  fireEvent.change(screen.getByLabelText("원두량 (g)"),{target:{value:"30"}});
  expect(container.querySelector("[data-quick-ey]")).toBeNull();
 });
});

it("filters comparison candidates by an explicit selected concentration/reference goal",()=>{
 const r=buildQuickPlan(bean,settings,p),rows=compareQuickConditions(bean,settings,p,r.prediction);
 expect(filterComparisonGoal(rows,"all")).toEqual(rows);
 expect(filterComparisonGoal(rows,"lighter").length).toBeGreaterThan(0);
 expect(filterComparisonGoal(rows,"lighter").every(row=>row.delta.tds!==null&&row.delta.tds<0)).toBe(true);
 expect(filterComparisonGoal(rows,"stronger").every(row=>row.delta.tds!==null&&row.delta.tds>0)).toBe(true);
 expect(filterComparisonGoal(rows,"golden").every(row=>row.prediction.goldenCupReference===true)).toBe(true);
});
