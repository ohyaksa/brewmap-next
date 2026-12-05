// @vitest-environment jsdom
import {afterEach,describe,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,within,waitFor} from "@testing-library/react";
import type {User} from "firebase/auth";
import type {BeanMasterView,PurchaseRecordView,Slice1ScreenRepository} from "../slice1/slice1Types";
import type {HistoryRecord} from "../brewlog/BrewLogPage";
import {buildQuickPlan,DEFAULT_QUICK,historyBeans,markQuickGuideBrewed,nativeGrind,purchasedBeans,quickDefaults,quickStorageKey,readQuickGuideMarkers,readQuickSettings,QUICK_CATALOG,savedQuickParameters} from "./quickBrew";
import QuickBrewHome from "./QuickBrewHome";
import BrewIQPage from "../brewiq/BrewIQPage";
const bean=(id:string,name:string):BeanMasterView=>({id,name,country:"",region:"",farm:"",producer:"",varieties:"",process:"",altitude:""});
const purchase=(id:string,beanId:string,date:string):PurchaseRecordView=>({id,beanId,date,quantity:200,unit:"g",seller:"",product:"",amount:"",currency:"KRW",roastDate:"",bestBefore:"",memo:""});
const registered={key:"master:a",label:"내 원두 A",kind:"registered"} as const;
const user={uid:"alice"} as User;
afterEach(()=>{cleanup();localStorage.clear();});
describe("quick brew personal home",()=>{
 it("uses purchase dates and exact owner master keys, never name-matches",()=>{
  const rows=purchasedBeans([bean("a","같은 이름"),bean("b","같은 이름"),bean("c","미구매")],[purchase("1","a","2026-11-30"),purchase("2","a","2026-12-03"),purchase("3","b","2026-12-01"),purchase("4","not-owner","2026-12-05")]);
  expect(rows.map(x=>[x.key,x.purchaseDate])).toEqual([["master:a","2026-12-03"],["master:b","2026-12-01"],["master:c",undefined]]);
 });
 it("aggregates raw historical labels only and deduplicates record IDs",()=>{
  const h=(id:string,date:string,label:string)=>({historical_brew_id:id,recorded_date:date,content:{bean_label_raw:label}} as HistoryRecord);
  const rows=historyBeans([h("1","2026-12-02","A"),h("2","2026-12-04","A"),h("2","2026-12-04","A"),h("3","2026-12-03","B")]);
  expect(rows.map(x=>[x.key,x.brewCount,x.brewDate])).toEqual([["history:A",2,"2026-12-04"],["history:B",1,"2026-12-03"]]);
 });
 it("scales personal plan with exact water total and validates grinder conversions",()=>{
  const s={...DEFAULT_QUICK,dose:"25",grinder:"feima_600n" as const};
  const p=quickDefaults(registered,s).parameters,r=buildQuickPlan(registered,s,p);
  expect(r.plan.analysis.contactWaterG).toBe(375);expect(r.plan.stages.at(-1)?.cumulativeG).toBe(375);expect(r.plan.grind.standardD).toBe(14);expect(r.native).toBe("4");expect(r.plan.executionEligible).toBe(false);expect(r.prediction.executionEligible).toBe(false);
  expect(nativeGrind(16,"feima_600n")).toBe("4.5");expect(nativeGrind(20,"feima_600n")).toBeNull();
  expect(()=>buildQuickPlan(registered,s,{...p,d:20})).toThrow();expect(()=>buildQuickPlan(registered,{...s,dose:"25.01"},p)).toThrow();
  const catalog=QUICK_CATALOG[0],base=quickDefaults(catalog,DEFAULT_QUICK),q=buildQuickPlan(catalog,DEFAULT_QUICK,base.parameters);
  expect(q.plan.analysis.source.kind).toBe("catalog_reference");expect(q.plan.analysis.contactWaterG).toBe(Math.round(20*base.parameters.ratio*10)/10);
 });
 it("keeps preference and guide confirmation separated per account; repeat never counts twice",()=>{
  const settings={...DEFAULT_QUICK,dose:"25",personal:[{key:registered.key,device:"bluebottle",ratio:16,temp:92,time:150,d:16,bypass:0}]};
  localStorage.setItem(quickStorageKey("alice"),JSON.stringify(settings));
  expect(readQuickSettings("alice",localStorage).dose).toBe("25");expect(readQuickSettings("bob",localStorage).dose).toBe("20");
  expect(quickDefaults(registered,readQuickSettings("alice",localStorage)).parameters.ratio).toBe(16);
  expect(markQuickGuideBrewed("alice","guide-1",registered.key,localStorage,new Date("2026-12-05T00:00:00Z"))).toBe(true);
  expect(markQuickGuideBrewed("alice","guide-1",registered.key,localStorage)).toBe(false);
  expect(readQuickGuideMarkers("alice",localStorage).get(registered.key)?.count).toBe(1);expect(readQuickGuideMarkers("bob",localStorage).size).toBe(0);
 });
 it("requires an explicit valid saved plan and never assumes native grinder or missing water",()=>{
  const v={id:"r1",name:"내 레시피",versionNo:1,publishedAt:"2026-12-01",brewMethod:"POUR_OVER",doseG:"20",contactWaterG:"320",bypassWaterG:"0",waterTempC:"92",brewTimeSeconds:"150",grinderSetting:"99",grinderScale:"unknown",equipmentNote:""};
  const p=quickDefaults(registered,DEFAULT_QUICK).parameters;
  expect(savedQuickParameters(v,p)).toEqual({ratio:16,temp:92,time:150,d:14,bypass:0});
  expect(()=>savedQuickParameters({...v,bypassWaterG:""},p)).toThrow();
 });
 it("opens a calculated preview immediately after selection/dose; full editor retains exact stages",()=>{
  const open=vi.fn(),edit=vi.fn(),nav=vi.fn();
  render(<QuickBrewHome user={user} repository={null} repositoryLoading={false} repositoryError="" onNavigate={nav} onPreview={open} onEdit={edit} historyBaseUrl=""/>);
  expect(screen.getByText(/실제 구매 원두는 아직 확인할 수 없습니다/)).toBeTruthy();
  fireEvent.click(screen.getAllByRole("button",{name:/카탈로그 참고/})[0]);fireEvent.click(screen.getByRole("button",{name:"25g"}));
  fireEvent.click(screen.getByRole("button",{name:"추출 안내 시작"}));expect(open).toHaveBeenCalledTimes(1);const [preview,chosen]=open.mock.calls[0];expect(preview.plan.analysis.doseG).toBe(25);expect(preview.executionEligible).toBe(false);expect(chosen.kind).toBe("catalog");
  fireEvent.click(screen.getByRole("button",{name:"상세 수정·예측"}));const [plan,device]=edit.mock.calls[0];expect(plan.stages).toHaveLength(4);
  cleanup();render(<BrewIQPage draft={plan.analysis} initialPlan={plan} initialDevice={device}/>);
  expect((screen.getByLabelText("원두량 (g)") as HTMLInputElement).value).toBe("25");
  fireEvent.click(screen.getByRole("button",{name:"단계 편집 열기"}));
  expect((screen.getByLabelText("1단계 주입량 (g)") as HTMLInputElement).value).toBe("50");
 });
 it("remembers dose and selection after unmount and return, without changing another account",()=>{
  const props={user,repository:null,repositoryLoading:false,repositoryError:"",onNavigate:vi.fn(),onPreview:vi.fn(),onEdit:vi.fn(),historyBaseUrl:""};
  const first=render(<QuickBrewHome {...props}/>);
  fireEvent.click(screen.getAllByRole("button",{name:/카탈로그 참고/})[0]);
  fireEvent.click(screen.getByRole("button",{name:"25g"}));
  fireEvent.click(screen.getByRole("button",{name:"추출 안내 시작"}));
  expect(readQuickSettings("alice",localStorage).dose).toBe("25");
  expect(readQuickSettings("alice",localStorage).lastKeys).toHaveLength(1);
  expect(readQuickSettings("bob",localStorage).dose).toBe("20");
  first.unmount();
  render(<QuickBrewHome {...props}/>);
  expect(screen.getByRole("button",{name:"25g"}).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByText(/선택:/)).toBeTruthy();
 });
 it("shows actual recent purchases and local user-confirmed selection on the home, without writes",async()=>{
  const write=vi.fn();const repo={listBeans:async()=>[bean("a","구입한 원두")],listPurchases:async()=>[purchase("p","a","2026-12-04")],listRecipes:async()=>[],createBean:write,createPurchase:write} as unknown as Slice1ScreenRepository;
  markQuickGuideBrewed("alice","guide-2",QUICK_CATALOG[0].key,localStorage,new Date("2026-12-05T00:00:00Z"));
  render(<QuickBrewHome user={user} repository={repo} repositoryLoading={false} repositoryError="" onNavigate={()=>{}} onPreview={()=>{}} onEdit={()=>{}} historyBaseUrl=""/>);
  expect(await screen.findByRole("button",{name:/구입한 원두 구매 2026-12-04/})).toBeTruthy();
  fireEvent.click(within(screen.getByRole("group",{name:"원두 보기"})).getByRole("button",{name:"최근 추출"}));
  expect(screen.getByRole("button",{name:/기기 추출 확인 1회/})).toBeTruthy();expect(write).not.toHaveBeenCalled();
 });
});

it("offers all owner and catalog beans without a fixed list ceiling; search resets display limit",async()=>{
 const rows=Array.from({length:37},(_,i)=>bean("b"+i,"테스트원두 "+String(i).padStart(2,"0")));
 const all=vi.fn(async()=>rows.map(b=>purchase("p"+b.id,b.id,"2026-12-05"))),individual=vi.fn(async()=>[]);
 const repo={listBeans:async()=>rows,listAllPurchases:all,listPurchases:individual,listRecipes:async()=>[]} as unknown as Slice1ScreenRepository;
 render(<QuickBrewHome user={user} repository={repo} repositoryLoading={false} repositoryError="" onNavigate={()=>{}} onPreview={()=>{}} onEdit={()=>{}} historyBaseUrl=""/>);
 await waitFor(()=>expect(screen.getByText("37종 중 6종 표시")).toBeTruthy());
 expect(all).toHaveBeenCalledTimes(1);expect(individual).not.toHaveBeenCalled();
 fireEvent.change(screen.getByRole("searchbox"),{target:{value:"테스트원두"}});
 expect(screen.getByText("37종 중 12종 표시")).toBeTruthy();
 for(let i=0;i<3;i++)fireEvent.click(screen.getByRole("button",{name:/원두 더 보기/}));
 expect(screen.getByText("37종 중 37종 표시")).toBeTruthy();
 expect(screen.getAllByRole("button",{name:/테스트원두 .*구매/})).toHaveLength(37);
 fireEvent.click(screen.getByRole("button",{name:"지우기"}));
 expect(screen.getByText("37종 중 6종 표시")).toBeTruthy();
});
