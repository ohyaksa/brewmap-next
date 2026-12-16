// @vitest-environment jsdom
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {webcrypto} from "node:crypto";
import {FakeIndexedDB} from "../slice1/pendingOperationTestFixture";
import {createFirebaseAuthScopedSlice1PendingOperationStore,type Slice1PendingOperationStore} from "../slice1/slice1-pending-operation-store";
import {createProductionScreenRepository} from "../slice1/productionScreenRepository";
import type {User} from "firebase/auth";
import type {Slice1ScreenRepository} from "../slice1/slice1Types";
// @ts-expect-error Actual isolated server runtime on a synthetic transaction fixture.
import {fixture,uid} from "../../../tools/database/test/purchase-correction-app-fixture.mjs";
import App from "../../App";

const state=vi.hoisted(()=>({
 demo:true,auth:{currentUser:{uid:"synthetic-correction-uid",email:"fixture@example.invalid",getIdToken:vi.fn(async()=>"signed")} as {uid:string;email:string;getIdToken:()=>Promise<string>}|null},
 repo:null as Slice1ScreenRepository|null,pendingStore:null as Slice1PendingOperationStore|null
}));
vi.mock("../../firebase",()=>({get firebaseDemoEmulatorEnabled(){return state.demo;},firebaseAuth:state.auth,firebaseDb:null,firebaseApp:null}));
vi.mock("../../auth/AuthProvider",()=>({useAuth:()=>({user:state.auth.currentUser,loading:false,logout:vi.fn()})}));
vi.mock("../slice1/Slice1RuntimeProvider",()=>({useSlice1Runtime:()=>({repository:state.repo,pendingStore:state.pendingStore,loading:false,error:"",retry:vi.fn()})}));
vi.mock("../../auth/AccountActorStatus",()=>({default:()=>null}));
vi.mock("../brewlog/OwnerLibraryPanel",()=>({default:({kind}:{kind:string})=><p>ordinary-library-{kind}</p>,ownerLibraryConfigured:()=>false}));

beforeEach(()=>{
 localStorage.clear();state.demo=true;state.auth.currentUser={uid,email:"fixture@example.invalid",getIdToken:vi.fn(async()=>"signed")};
 vi.stubGlobal("indexedDB",new FakeIndexedDB());vi.stubGlobal("crypto",webcrypto);
 vi.spyOn(window,"scrollTo").mockImplementation(()=>{});
});
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();state.repo=null;state.pendingStore=null;});
function setup(){
 const f=fixture();
 const listPurchases=vi.fn(async()=>[f.originalForm]);
 const listInventoryInputs=vi.fn(async()=>({purchases:[{id:f.purchaseId,beanId:f.beanId,status:"user_recorded_review",weightG:200}],usage:[]}));
 state.repo={listBeans:vi.fn(async()=>[{id:f.beanId,name:"Synthetic correction bean",country:"",region:"",farm:"",producer:"",varieties:"",process:"",altitude:""}]),
  listPurchases,listInventoryInputs,listLots:vi.fn(async()=>[]),createBean:vi.fn(),createPurchase:vi.fn(),listRecipes:vi.fn(async()=>[]),createRecipe:vi.fn(),appendRecipeVersion:vi.fn()};
 const dispatch=vi.fn((request:Request):Promise<Response>=>f.dispatch(request));
 const expectOriginals=()=>{for(const [path,doc] of f.originals)expect(f.records.get(path)).toEqual(doc);};
 return {f,dispatch,listPurchases,listInventoryInputs,expectOriginals};
}
async function navigate(){fireEvent.click(screen.getByRole("button",{name:"원두 관리"}));}
async function chooseBean(){
 await navigate();
 fireEvent.click(await screen.findByRole("button",{name:/Synthetic correction bean/}));
}
function history(){return within(screen.getByRole("region",{name:"격리 개인 구매 이력"}));}
function workspace(){return within(screen.getByRole("region",{name:"격리 구매 정정"}));}
async function openCorrection(){
 const row=await history().findByRole("article",{name:"Synthetic direct purchase"});
 fireEvent.click(within(row).getByRole("button",{name:"구매 정정"}));
 await workspace().findByText(/확인된 구매량 200g/);
}
function edit(quantity="300",amount="24000"){
 const w=workspace();
 fireEvent.change(w.getByLabelText("구매량"),{target:{value:quantity}});
 fireEvent.change(w.getByLabelText("구매가격"),{target:{value:amount}});
 fireEvent.change(w.getByLabelText("수정 사유"),{target:{value:"Synthetic correction only"}});
 fireEvent.click(w.getByLabelText("정정 내용을 확인했습니다."));
}
const save=()=>fireEvent.click(workspace().getByRole("button",{name:"정정 저장"}));
function writes(dispatch:ReturnType<typeof vi.fn>){return dispatch.mock.calls.filter(([request])=>(request as Request).url.endsWith("/write"));}

it("actual App selects a purchase, preserves original and updates weight, price, price per 100g and inventory from the B mixed snapshot",async()=>{
 const x=setup();
 render(<App isolatedPurchaseCorrection={{enabled:true,dispatch:x.dispatch}}/>);
 await chooseBean();
 await history().findByText(/원두별 구매 합계 300g/);
 const legacy=await history().findByRole("article",{name:"Synthetic legacy purchase"});
 expect(within(legacy).queryByRole("button",{name:"구매 정정"})).toBeNull();
 expect(screen.queryByText("ordinary-library-purchases")).toBeNull();
 expect(x.listPurchases).not.toHaveBeenCalled();expect(x.listInventoryInputs).not.toHaveBeenCalled();
 await openCorrection();
 edit("100","24000");
 expect(workspace().getByText("사용량 검증 전 구매 중량 감소는 허용되지 않습니다.")).toBeTruthy();
 expect(workspace().getByRole("button",{name:"정정 저장"})).toHaveProperty("disabled",true);
 expect(writes(x.dispatch)).toHaveLength(0);
 // Changing fields resets consent; set it again after the valid increase.
 fireEvent.change(workspace().getByLabelText("구매량"),{target:{value:"300"}});
 fireEvent.click(workspace().getByLabelText("정정 내용을 확인했습니다."));
 save();
 await workspace().findByText(/확인된 구매량 300g/);
 await workspace().findByText(/확인된 구매가격 24,000 KRW · 100g당 8,000 KRW/);
 expect(workspace().getByText(/최초 구매 원본: 200 g \/ 20000 KRW/)).toBeTruthy();
 expect(workspace().getByText(/원두별 구매 합계 400g/)).toBeTruthy();
 fireEvent.click(workspace().getByRole("button",{name:"구매 이력으로 돌아가기"}));
 const row=await history().findByRole("article",{name:"Synthetic direct purchase"});
 expect(within(row).getByText("100g당 8,000 KRW")).toBeTruthy();
 expect(within(row).getByText(/최초 구매 원본: 200 g/)).toBeTruthy();
 expect(history().getByText(/원두별 구매 합계 400g/)).toBeTruthy();
 expect(writes(x.dispatch)).toHaveLength(1);expect(x.f.commits()).toBe(1);x.expectOriginals();
});

it("lost write receipt remains recoverable after App restart; exact replay never duplicates the audit",async()=>{
 const x=setup();let lost=false;
 const sent:unknown[]=[];
 const dispatch=vi.fn(async(request:Request):Promise<Response>=>{
  if(request.url.endsWith("/write"))sent.push(await request.clone().json());
  const response=await x.dispatch(request);
  if(request.url.endsWith("/write")&&!lost){lost=true;expect(response.ok).toBe(true);throw Error("SYNTHETIC_RESPONSE_LOST");}
  return response;
 });
 const first=render(<App isolatedPurchaseCorrection={{enabled:true,dispatch}}/>);
 await chooseBean();await openCorrection();edit();save();
 await workspace().findByText("미완료 요청: 저장 확인 필요");
 expect(workspace().queryByText(/확인된 구매량/)).toBeNull();
 expect(x.f.commits()).toBe(1);
 first.unmount();
 render(<App isolatedPurchaseCorrection={{enabled:true,dispatch}}/>);
 await navigate();
 fireEvent.click(await history().findByRole("button",{name:"미확정 정정 복구"}));
 fireEvent.click(await workspace().findByRole("button",{name:"동일 요청 재시도"}));
 await workspace().findByText(/확인된 구매량 300g/);
 expect(sent).toHaveLength(2);expect(sent[1]).toEqual(sent[0]);expect(x.f.commits()).toBe(1);
 expect(workspace().queryByText(/미완료 요청/)).toBeNull();x.expectOriginals();
});

it("a failed atomic write does not change original or expose mixed values, and the retained request can recover",async()=>{
 const x=setup();render(<App isolatedPurchaseCorrection={{enabled:true,dispatch:x.dispatch}}/>);
 await chooseBean();await openCorrection();x.f.fail(true);edit();save();
 await workspace().findByText("미완료 요청: 저장 확인 필요");
 expect(workspace().queryByText(/확인된 구매량/)).toBeNull();expect(x.f.commits()).toBe(0);x.expectOriginals();
 x.f.fail(false);fireEvent.click(workspace().getByRole("button",{name:"동일 요청 재시도"}));
 await workspace().findByText(/확인된 구매량 300g/);
 expect(x.f.commits()).toBe(1);x.expectOriginals();
});

it("default, disabled, non-emulator, revoked account and missing baseline never open a correction form",async()=>{
 const x=setup();const view=render(<App/>);await chooseBean();
 expect(screen.queryByRole("region",{name:"격리 개인 구매 이력"})).toBeNull();
 view.rerender(<App isolatedPurchaseCorrection={{enabled:false,dispatch:x.dispatch}}/>);
 await screen.findByText(/구매 정정 비활성/);expect(x.dispatch).not.toHaveBeenCalled();
 state.demo=false;view.rerender(<App isolatedPurchaseCorrection={{enabled:true,dispatch:x.dispatch}}/>);
 expect(screen.queryByRole("region",{name:"격리 개인 구매 이력"})).toBeNull();
 expect(x.dispatch).not.toHaveBeenCalled();
 state.demo=true;x.f.active(false);view.rerender(<App isolatedPurchaseCorrection={{enabled:true,dispatch:x.dispatch}}/>);
 await history().findByText(/구매·재고 검증 실패/);
 expect(history().queryByRole("button",{name:"구매 정정"})).toBeNull();
 x.f.active(true);x.f.removeAnchor();
 fireEvent.click(history().getByRole("button",{name:"구매 이력 다시 조회"}));
 await history().findByText(/구매·재고 검증 실패/);
 expect(history().queryByRole("button",{name:"구매 정정"})).toBeNull();
 expect(writes(x.dispatch)).toHaveLength(0);expect(x.f.commits()).toBe(0);
});

it("stale mixed read after a committed correction is withheld until fresh same-revision purchase and inventory arrive",async()=>{
 const x=setup();let initial:Response|undefined,stale=false;
 const dispatch=vi.fn(async(request:Request):Promise<Response>=>{
  if(request.url.endsWith("/read-mixed")&&stale&&initial)return initial.clone();
  const response=await x.dispatch(request);
  if(request.url.endsWith("/read-mixed")&&!initial&&response.ok)initial=response.clone();
  if(request.url.endsWith("/write")&&response.ok)stale=true;
  return response;
 });
 render(<App isolatedPurchaseCorrection={{enabled:true,dispatch}}/>);await chooseBean();await openCorrection();edit();save();
 await workspace().findByText(/정정 저장 확인 · 구매·재고 자료 재조회 필요/);
 await waitFor(()=>expect(workspace().queryByText(/확인된 구매량/)).toBeNull());
 expect(workspace().queryByText(/원두별 구매 합계/)).toBeNull();
 expect(workspace().queryByRole("button",{name:"정정 저장"})).toBeNull();
 stale=false;fireEvent.click(workspace().getByRole("button",{name:"다시 조회"}));
 await workspace().findByText(/확인된 구매량 300g/);
 expect(workspace().getByText(/원두별 구매 합계 400g/)).toBeTruthy();expect(x.f.commits()).toBe(1);x.expectOriginals();
});

it("closing the isolation gate or changing active account discards an unsaved edit without sending a write",async()=>{
 const x=setup();const view=render(<App isolatedPurchaseCorrection={{enabled:true,dispatch:x.dispatch}}/>);
 await chooseBean();await openCorrection();edit();
 view.rerender(<App isolatedPurchaseCorrection={{enabled:false,dispatch:x.dispatch}}/>);
 expect(screen.queryByRole("button",{name:"정정 저장"})).toBeNull();
 await screen.findByText(/구매 정정 비활성/);
 expect(writes(x.dispatch)).toHaveLength(0);
 view.rerender(<App isolatedPurchaseCorrection={{enabled:true,dispatch:x.dispatch}}/>);
 await openCorrection();edit();
 state.auth.currentUser=null;view.rerender(<App isolatedPurchaseCorrection={{enabled:true,dispatch:x.dispatch}}/>);
 expect(screen.queryByRole("button",{name:"정정 저장"})).toBeNull();
 expect(writes(x.dispatch)).toHaveLength(0);expect(x.f.commits()).toBe(0);x.expectOriginals();
});

it("direct purchase uses B genesis and durable exact retry after lost creation receipt",async()=>{
 const x=setup(),sent:unknown[]=[];let lost=false;
 const dispatch=vi.fn(async(request:Request):Promise<Response>=>{
  const creating=request.url.endsWith("/create-purchase");
  if(creating)sent.push(await request.clone().json());
  const response=await x.dispatch(request);
  if(creating&&!lost){lost=true;expect(response.ok).toBe(true);throw Error("SYNTHETIC_CREATE_RESPONSE_LOST");}
  return response;
 });
 const first=render(<App isolatedPurchaseCorrection={{enabled:true,dispatch}}/>);
 await chooseBean();
 fireEvent.click(await history().findByRole("button",{name:"신규 구매 등록"}));
 const form=within(screen.getByRole("region",{name:"격리 신규 구매 등록"}));
 fireEvent.change(form.getByLabelText("판매처명"),{target:{value:"New vendor"}});
 fireEvent.change(form.getByLabelText("상품명"),{target:{value:"New direct purchase"}});
 fireEvent.change(form.getByLabelText("구매량"),{target:{value:"250"}});
 fireEvent.change(form.getByLabelText("구매가격"),{target:{value:"25000"}});
 fireEvent.click(form.getByRole("button",{name:"신규 구매 저장"}));
 await history().findByRole("button",{name:"미확정 신규 구매 복구"});
 expect(x.f.commits()).toBe(1);expect(history().queryByText(/원두별 구매 합계/)).toBeNull();
 first.unmount();render(<App isolatedPurchaseCorrection={{enabled:true,dispatch}}/>);
 await navigate();
 fireEvent.click(await history().findByRole("button",{name:"미확정 신규 구매 복구"}));
 fireEvent.click(await screen.findByRole("button",{name:/Synthetic correction bean/}));
 const row=await history().findByRole("article",{name:"New direct purchase"});
 expect(within(row).getByText("100g당 10,000 KRW")).toBeTruthy();
 expect(within(row).getByRole("button",{name:"구매 정정"})).toBeTruthy();
 expect(history().getByText(/원두별 구매 합계 550g/)).toBeTruthy();
 expect(sent).toHaveLength(2);expect(sent[0]).toEqual(sent[1]);expect(x.f.commits()).toBe(1);
 expect(x.listPurchases).not.toHaveBeenCalled();expect(x.listInventoryInputs).not.toHaveBeenCalled();x.expectOriginals();
});

it("existing LOT uses atomic B genesis, and selected registered product remains visible but correction-excluded",async()=>{
 const x=setup();
 render(<App isolatedPurchaseCorrection={{enabled:true,dispatch:x.dispatch}}/>);await chooseBean();
 async function formOpen(){
  fireEvent.click(await history().findByRole("button",{name:"신규 구매 등록"}));
  const form=within(screen.getByRole("region",{name:"격리 신규 구매 등록"}));
  await waitFor(()=>expect(form.getByLabelText("기존 LOT 선택")).not.toHaveProperty("disabled",true));
  return form;
 }
 let form=await formOpen();
 fireEvent.change(form.getByLabelText("기존 LOT 선택"),{target:{value:x.f.lotId}});
 fireEvent.change(form.getByLabelText("판매처명"),{target:{value:"LOT vendor"}});
 fireEvent.change(form.getByLabelText("상품명"),{target:{value:"LOT direct"}});
 fireEvent.change(form.getByLabelText("구매가격"),{target:{value:"18000"}});
 fireEvent.click(form.getByRole("button",{name:"신규 구매 저장"}));
 const direct=await history().findByRole("article",{name:"LOT direct"});
 expect(within(direct).getByRole("button",{name:"구매 정정"})).toBeTruthy();
 expect(x.f.commits()).toBe(1);
 form=await formOpen();
 fireEvent.change(form.getByLabelText("기존 등록 상품 선택"),{target:{value:x.f.registeredProductId}});
 fireEvent.change(form.getByLabelText("기존 LOT 선택"),{target:{value:x.f.lotId}});
 fireEvent.change(form.getByLabelText(/포장 개수/),{target:{value:"1"}});
 expect(form.getByLabelText("구매량")).toHaveProperty("value","250");
 fireEvent.change(form.getByLabelText("구매가격"),{target:{value:"22500"}});
 fireEvent.click(form.getByRole("button",{name:"신규 구매 저장"}));
 const selected=await history().findByRole("article",{name:"Registered product"});
 expect(within(selected).getByText("100g당 9,000 KRW")).toBeTruthy();
 expect(within(selected).queryByRole("button",{name:"구매 정정"})).toBeNull();
 expect(history().getByText(/원두별 구매 합계 750g/)).toBeTruthy();
 expect(x.f.commits()).toBe(2);x.expectOriginals();
 expect([...x.f.records.keys()].filter(k=>String(k).startsWith("isolated_correction_heads/"))).toHaveLength(2);
 expect(x.listPurchases).not.toHaveBeenCalled();expect(x.listInventoryInputs).not.toHaveBeenCalled();
});

it("a selected purchase lost receipt survives navigation during recovery and never creates an anchor",async()=>{
 const x=setup(),sent:unknown[]=[];let lost=false,release!:()=>void,entered!:()=>void;
 const paused=new Promise<void>(r=>{release=r;}), retryEntered=new Promise<void>(r=>{entered=r;});
 const dispatch=vi.fn(async(request:Request):Promise<Response>=>{
  const selected=request.url.endsWith("/create-selected");
  if(selected)sent.push(await request.clone().json());
  const response=await x.dispatch(request);
  if(selected&&!lost){lost=true;expect(response.ok).toBe(true);throw Error("SYNTHETIC_LOST_SELECTED");}
  if(selected){entered();await paused;}
  return response;
 });
 render(<App isolatedPurchaseCorrection={{enabled:true,dispatch}}/>);await chooseBean();
 fireEvent.click(await history().findByRole("button",{name:"신규 구매 등록"}));
 const form=within(screen.getByRole("region",{name:"격리 신규 구매 등록"}));
 await waitFor(()=>expect(form.getByLabelText("기존 등록 상품 선택")).not.toHaveProperty("disabled",true));
 fireEvent.change(form.getByLabelText("기존 등록 상품 선택"),{target:{value:x.f.registeredProductId}});
 fireEvent.change(form.getByLabelText("구매량"),{target:{value:"250"}});
 fireEvent.change(form.getByLabelText("구매가격"),{target:{value:"22500"}});
 fireEvent.click(form.getByRole("button",{name:"신규 구매 저장"}));
 fireEvent.click(await history().findByRole("button",{name:"미확정 신규 구매 복구"}));
 await retryEntered;
 fireEvent.click(screen.getByRole("button",{name:"대시보드"}));
 await chooseBean();
 expect(history().queryByRole("article",{name:"Registered product"})).toBeNull();
 release();
 const row=await history().findByRole("article",{name:"Registered product"});
 expect(within(row).queryByRole("button",{name:"구매 정정"})).toBeNull();
 expect(within(row).getByText("100g당 9,000 KRW")).toBeTruthy();
 expect(sent).toHaveLength(2);expect(sent[0]).toEqual(sent[1]);expect(x.f.commits()).toBe(1);
 expect([...x.f.records.keys()].filter(k=>String(k).startsWith("isolated_correction_heads/"))).toHaveLength(1);
 expect(history().queryByRole("button",{name:"미확정 신규 구매 복구"})).toBeNull();x.expectOriginals();
});

it("a mismatched creation receipt retains the exact intent until original readback verifies the correct ID",async()=>{
 const x=setup();let wrong=true;const sent:unknown[]=[];
 const dispatch=vi.fn(async(request:Request):Promise<Response>=>{
  const isCreate=request.url.endsWith("/create-purchase");if(isCreate)sent.push(await request.clone().json());
  const response=await x.dispatch(request);
  if(isCreate&&wrong){wrong=false;expect(response.ok).toBe(true);return Response.json({id:x.f.purchaseId,replayed:false});}
  return response;
 });
 render(<App isolatedPurchaseCorrection={{enabled:true,dispatch}}/>);await chooseBean();
 fireEvent.click(await history().findByRole("button",{name:"신규 구매 등록"}));
 const form=within(screen.getByRole("region",{name:"격리 신규 구매 등록"}));
 fireEvent.change(form.getByLabelText("판매처명"),{target:{value:"Receipt vendor"}});
 fireEvent.change(form.getByLabelText("상품명"),{target:{value:"Verified receipt purchase"}});
 fireEvent.click(form.getByRole("button",{name:"신규 구매 저장"}));
 await history().findByRole("button",{name:"미확정 신규 구매 복구"});
 expect(history().queryByRole("article",{name:"Verified receipt purchase"})).toBeNull();
 fireEvent.click(history().getByRole("button",{name:"미확정 신규 구매 복구"}));
 await history().findByRole("article",{name:"Verified receipt purchase"});
 expect(sent).toHaveLength(2);expect(sent[0]).toEqual(sent[1]);expect(x.f.commits()).toBe(1);
 expect(history().queryByRole("button",{name:"미확정 신규 구매 복구"})).toBeNull();x.expectOriginals();
});


it("selected purchase atomically creates a roast and exact retry then reuses the same roast without another anchor",async()=>{
 const x=setup(),sent:unknown[]=[];let lost=false;
 const dispatch=vi.fn(async(request:Request):Promise<Response>=>{
  const selected=request.url.endsWith("/create-selected");
  if(selected)sent.push(await request.clone().json());
  const response=await x.dispatch(request);
  if(selected&&!lost){lost=true;expect(response.ok).toBe(true);throw Error("SYNTHETIC_ROAST_RESPONSE_LOST");}
  return response;
 });
 render(<App isolatedPurchaseCorrection={{enabled:true,dispatch}}/>);await chooseBean();
 async function formOpen(){
  fireEvent.click(await history().findByRole("button",{name:"신규 구매 등록"}));
  const w=within(screen.getByRole("region",{name:"격리 신규 구매 등록"}));
  await waitFor(()=>expect(w.getByLabelText("기존 등록 상품 선택")).not.toHaveProperty("disabled",true));
  fireEvent.change(w.getByLabelText("기존 등록 상품 선택"),{target:{value:x.f.registeredProductId}});
  fireEvent.change(w.getByLabelText("기존 LOT 선택"),{target:{value:x.f.lotId}});
  fireEvent.change(w.getByLabelText("구매일"),{target:{value:"2026-12-15"}});
  fireEvent.change(w.getByLabelText("구매량"),{target:{value:"250"}});
  fireEvent.change(w.getByLabelText("구매가격"),{target:{value:"22500"}});
  return w;
 }
 let w=await formOpen();
 fireEvent.change(w.getByLabelText("로스트 연결"),{target:{value:"new"}});
 fireEvent.change(w.getByLabelText("로스팅일"),{target:{value:"2026-12-10"}});
 fireEvent.change(w.getByLabelText("로스터명"),{target:{value:"Synthetic roaster"}});
 fireEvent.change(w.getByLabelText("배전도"),{target:{value:"medium"}});
 fireEvent.change(w.getByLabelText("로스트 배치 코드"),{target:{value:"batch-synthetic"}});
 fireEvent.click(w.getByRole("button",{name:"신규 구매 저장"}));
 fireEvent.click(await history().findByRole("button",{name:"미확정 신규 구매 복구"}));
 await history().findByRole("article",{name:"Registered product"});
 const roastKeys=[...x.f.records.keys()].filter(k=>String(k).startsWith("roast_batches/"));
 expect(roastKeys).toHaveLength(1);expect(x.f.commits()).toBe(1);expect(sent[0]).toEqual(sent[1]);
 w=await formOpen();fireEvent.change(w.getByLabelText("로스트 연결"),{target:{value:"existing"}});
 fireEvent.change(w.getByLabelText("기존 로스트 선택"),{target:{value:String(roastKeys[0]).split("/")[1]}});
 expect(w.getByLabelText("로스팅일")).toHaveProperty("value","2026-12-10");
 fireEvent.click(w.getByRole("button",{name:"신규 구매 저장"}));
 await waitFor(()=>expect(history().getAllByRole("article",{name:"Registered product"})).toHaveLength(2));
 expect(x.f.commits()).toBe(2);expect([...x.f.records.keys()].filter(k=>String(k).startsWith("roast_batches/"))).toEqual(roastKeys);
 expect([...x.f.records.keys()].filter(k=>String(k).startsWith("isolated_correction_heads/"))).toHaveLength(1);
 x.expectOriginals();
});


it("corrected purchase uses the same effective values in actual App dashboard, recipe-to-BrewIQ selection and history; failed mixed read cannot fall back",async()=>{
 const x=setup();let unavailable=false;
 const d=vi.fn(async(request:Request):Promise<Response>=>unavailable&&request.url.endsWith("/read-mixed")?new Response("",{status:503}):x.dispatch(request));
 const name="Synthetic saved recipe";
 state.repo!.listRecipes=vi.fn(async()=>[{id:"synthetic-recipe",name,versions:[{id:"synthetic-version",versionNo:1,publishedAt:"2026-12-15T00:00:00Z",name,brewMethod:"Pour-over",doseG:"20",contactWaterG:"300",bypassWaterG:"0",waterTempC:"93",brewTimeSeconds:"150",grinderSetting:"14",grinderScale:"D",equipmentNote:""}]}]);
 render(<App isolatedPurchaseCorrection={{enabled:true,dispatch:d}}/>);
 await chooseBean();await openCorrection();edit();save();await workspace().findByText(/확인된 구매량 300g/);
 fireEvent.click(workspace().getByRole("button",{name:"구매 이력으로 돌아가기"}));
 await history().findByText(/원두별 구매 합계 400g/);
 fireEvent.click(screen.getByRole("button",{name:"대시보드"}));
 await screen.findByRole("button",{name:/Synthetic correction bean.*구매 합계 400g/});
 fireEvent.click(screen.getByRole("button",{name:"추출 레시피"}));
 fireEvent.click(await screen.findByRole("button",{name:/Synthetic saved recipe/}));
 fireEvent.click(await screen.findByRole("button",{name:"현재 버전으로 BrewIQ 분석"}));
 fireEvent.click(await screen.findByRole("button",{name:"실제 구매 원두로 추출 계획"}));
 const option=await screen.findByRole("option",{name:/Synthetic direct purchase.*유효 구매량 300 g.*100g당 8,000 KRW/});
 expect(option).toHaveProperty("value",x.f.purchaseId);
 unavailable=true;
 fireEvent.click(screen.getByRole("button",{name:"대시보드"}));
 await screen.findByText("구매 기록을 확인하지 못했습니다.");
 expect(screen.queryByText(/구매 합계 400g/)).toBeNull();
 await navigate();await history().findByText(/구매·재고 검증 실패/);
 expect(history().queryByText(/최초 구매 원본/)).toBeNull();
 expect(x.listPurchases).not.toHaveBeenCalled();expect(x.listInventoryInputs).not.toHaveBeenCalled();x.expectOriginals();
});

it("existing LOT, product and profile management remain reachable under coherent view; newly registered product is selectable",async()=>{
 const x=setup(),user=state.auth.currentUser as User;
 state.pendingStore=createFirebaseAuthScopedSlice1PendingOperationStore({namespace:"demo",auth:state.auth});
 const calls:string[]=[];
 const repo=createProductionScreenRepository(user,{currentUid:()=>uid,fetchImpl:async(raw,init)=>{
  const u=new URL(String(raw));const path=u.pathname;calls.push(path);
  const caps={productWriteEnabled:true,selectedPurchaseWriteEnabled:true,lotWriteEnabled:true,profileWriteEnabled:true,roastWriteEnabled:true};
  if(path==="/v1/library"){
   const kind=u.searchParams.get("kind");return Response.json({status:"VERIFIED",...await x.f.library.list(kind),productCapabilities:caps});
  }
  const action=({"/v1/library/lots":"createLot","/v1/library/products":"createProduct","/v1/library/product-profiles":"appendProductProfile"} as Record<string,string>)[path];
  if(!action)throw Error("RAW_PURCHASE_FORBIDDEN");
  return Response.json({status:"VERIFIED",...await x.f.library[action](JSON.parse(String(init?.body)))});
 }});
 state.repo={...state.repo!,listLots:repo.listLots,listProductLibrary:repo.listProductLibrary,createLot:repo.createLot,createProduct:repo.createProduct,appendProductProfile:repo.appendProductProfile,createSelectedPurchase:repo.createSelectedPurchase};
 render(<App isolatedPurchaseCorrection={{enabled:true,dispatch:x.dispatch}}/>);await chooseBean();
 const lot=await screen.findByRole("button",{name:"실제 생산 LOT 등록"});
 await waitFor(()=>expect(lot).not.toHaveProperty("disabled",true));fireEvent.click(lot);
 fireEvent.change(screen.getByLabelText("생두 LOT 코드"),{target:{value:"Additional synthetic LOT"}});
 fireEvent.click(screen.getByRole("button",{name:"LOT 정보 저장"}));await screen.findByText("LOT를 등록했습니다.");
 const product=await screen.findByRole("button",{name:"구매 없이 상품 사전등록"});
 await waitFor(()=>expect(product).not.toHaveProperty("disabled",true));fireEvent.click(product);
 fireEvent.change(screen.getByLabelText("판매처명 · 필수"),{target:{value:"Added synthetic vendor"}});
 fireEvent.change(screen.getByLabelText("상품명 · 필수"),{target:{value:"Added synthetic product"}});
 fireEvent.click(screen.getByRole("button",{name:"상품 정보만 저장"}));
 fireEvent.click(await screen.findByRole("button",{name:/Added synthetic product/}));
 fireEvent.click(await screen.findByRole("button",{name:"판매자 컵노트 새 버전"}));
 fireEvent.change(screen.getByLabelText("변경된 판매자 컵노트"),{target:{value:"Synthetic revised profile"}});
 fireEvent.click(screen.getByRole("button",{name:"새 프로필 버전 저장"}));
 await waitFor(()=>expect(calls).toContain("/v1/library/product-profiles"));
 await waitFor(async()=>expect(await state.pendingStore!.listRecoverable()).toEqual([]));
 fireEvent.click(await history().findByRole("button",{name:"신규 구매 등록"}));
 const w=within(screen.getByRole("region",{name:"격리 신규 구매 등록"}));
 await w.findByRole("option",{name:/Added synthetic product/});await w.findByRole("option",{name:"Additional synthetic LOT"});
 expect(calls).toContain("/v1/library/products");expect(calls).toContain("/v1/library/lots");
 expect(calls).not.toContain("/v1/library/selected-purchases");expect(await state.pendingStore.listRecoverable()).toEqual([]);
 x.expectOriginals();
});
