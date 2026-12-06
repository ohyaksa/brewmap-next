// @vitest-environment jsdom
import {afterEach,describe,it,expect,vi} from "vitest";
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {useRef,useState} from "react";
import RegisteredProductsPanel,{isProductFlowPending} from "./RegisteredProductsPanel";
import type {Slice1PendingOperationRecord,Slice1PendingOperationStore} from "../slice1/slice1-pending-operation-store";
import type {ProductLibraryView,RegisteredProduct,Slice1ScreenRepository,SelectedPurchaseInput} from "../slice1/slice1Types";
afterEach(cleanup);
const product:RegisteredProduct={id:"p1",name:"케냐 AA",beanId:"b1",lotId:null,vendorId:"v1",vendorName:"커피",profileVersionId:"profile1",packageWeightG:200,roastLevel:"중배전",originGrade:"AA",cuppingNotes:"시트러스"};
function setup({enabled=true,lost=false,lotId=null as string|null,extras=false,duplicate=false,crossBean=false}={}){
 const records=new Map<string,Slice1PendingOperationRecord>();
 const store:Slice1PendingOperationStore={
  async prepare(operationId,request){const record:Slice1PendingOperationRecord={recordVersion:1,operationId,request,requestFingerprint:"sha256:test",state:"PREPARED",createdAtMs:1,lastAttemptAtMs:null};records.set(operationId,record);return {status:"CREATED",record};},
  async markSubmitted(operationId){const old=records.get(operationId)!;const next={...old,state:"SUBMITTED" as const,lastAttemptAtMs:2};records.set(operationId,next);return next;},
  async listRecoverable(){return [...records.values()];},async remove(id){records.delete(id);},async discardPrepared(){throw Error("not used");},async close(){}
 };
 const library:ProductLibraryView={products:[{...product,lotId,accessScope:"private",profileVersionNo:1},...(crossBean?[{...product,id:"p2",beanId:"b2",name:"브라질 상품",accessScope:"private" as const}]:[])],vendors:[{id:"v1",name:"커피"}],productWriteEnabled:enabled,selectedPurchaseWriteEnabled:enabled,profileWriteEnabled:extras&&enabled,lotWriteEnabled:extras&&enabled,roastWriteEnabled:extras&&enabled,roasts:[]};
 const buy=vi.fn(async(input:SelectedPurchaseInput,_id:string)=>({...input.purchase,id:"purchase1"}));
 if(lost)buy.mockRejectedValueOnce(Error("응답 유실"));
 const register=vi.fn(async()=>({id:"new-product",profileVersionId:"new-profile",duplicateCandidate:duplicate}));
 const append=vi.fn(async()=>({id:"p1",profileVersionId:"profile2",version:2}));const lotCreate=vi.fn(async()=>({id:"lot1",duplicateCandidate:false}));
 const repo={listProductLibrary:vi.fn(async()=>library),createProduct:register,appendProductProfile:append,createLot:lotCreate,createSelectedPurchase:buy} as unknown as Slice1ScreenRepository;
 const onPurchaseSaved=vi.fn();
 function Harness(){
  const lock=useRef(false),[busy,setBusy]=useState(false),[beanId,setBeanId]=useState("b1");
  const [pending,setPending]=useState<ReturnType<typeof filterPending>>([]);
  return <RegisteredProductsPanel repository={repo} pendingStore={store} pendingReady={true} beanId={beanId} beanName={beanId==="b1"?"케냐":"브라질"} availableBeanIds={["b1","b2"]} onSelectBean={id=>{setBeanId(id);return true;}} lots={[]} detailsReady={true} busy={busy} saveLock={lock} onBusy={setBusy} pending={pending} onPending={setPending} oldPending={false} onPurchaseSaved={onPurchaseSaved}/>;
 }
 const filterPending=(r:readonly Slice1PendingOperationRecord[])=>r.filter(isProductFlowPending);
 render(<Harness/>);
 return {register,buy,records,onPurchaseSaved,append,lotCreate};
}
describe("registered product UI flow",()=>{
 it("does not create a pending write when server capability is disabled",async()=>{
  const f=setup({enabled:false});await screen.findByRole("button",{name:/케냐 AA/});
  expect(screen.getByRole("button",{name:"구매 없이 상품 사전등록"})).toHaveProperty("disabled",true);
  fireEvent.click(screen.getByRole("button",{name:/케냐 AA/}));expect(screen.getByRole("button",{name:"선택 상품 구매 저장"})).toHaveProperty("disabled",true);
  expect(f.records.size).toBe(0);expect(f.buy).not.toHaveBeenCalled();
 });
 it("pre-registers only the product with selected vendor and does not create purchase",async()=>{
  const f=setup();await screen.findByRole("button",{name:/케냐 AA/});
  fireEvent.click(screen.getByRole("button",{name:"구매 없이 상품 사전등록"}));
  fireEvent.change(screen.getByLabelText("기존 판매처 선택"),{target:{value:"v1"}});
  fireEvent.change(screen.getByLabelText("상품명 · 필수"),{target:{value:"케냐 AB"}});
  fireEvent.change(screen.getByLabelText("포장 중량(g)"),{target:{value:"500"}});
  fireEvent.click(screen.getByRole("button",{name:"상품 정보만 저장"}));
  await waitFor(()=>expect(f.register).toHaveBeenCalledWith(expect.objectContaining({vendorId:"v1",vendorName:"커피",productName:"케냐 AB",packageWeightG:500}),expect.any(String)));
  await waitFor(()=>expect(f.records.size).toBe(0));expect(f.buy).not.toHaveBeenCalled();
 });
 it("uses actual selected references, quantity and exact pending operation on lost-response retry",async()=>{
  const f=setup({lost:true});fireEvent.click(await screen.findByRole("button",{name:/케냐 AA/}));
  fireEvent.change(screen.getByLabelText("구매 포장 개수"),{target:{value:"2"}});
  expect(screen.getByText("총 구매 중량: 400g")).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"선택 상품 구매 저장"}));
  await screen.findByRole("button",{name:"같은 요청 다시 확인"});
  expect(f.records.size).toBe(1);
  const first=f.buy.mock.calls[0];expect(first[0]).toMatchObject({vendorProductId:"p1",profileVersionId:"profile1",packageCount:2,purchase:{quantity:400,unit:"g",seller:"커피",product:"케냐 AA",coffeeLotId:null}});
  await waitFor(()=>expect(screen.getByRole("button",{name:"같은 요청 다시 확인"})).toHaveProperty("disabled",false));
  fireEvent.click(screen.getByRole("button",{name:"같은 요청 다시 확인"}));await waitFor(()=>expect(f.buy).toHaveBeenCalledTimes(2));
  expect(f.buy.mock.calls[1]).toEqual(first);await waitFor(()=>expect(f.records.size).toBe(0));expect(f.onPurchaseSaved).toHaveBeenCalledTimes(1);
 });
 it("requires confirmation of product-bound lot and supports actual total without inferred count",async()=>{
  const f=setup({lotId:"lot1"});fireEvent.click(await screen.findByRole("button",{name:/케냐 AA/}));
  expect(screen.getByRole("button",{name:"선택 상품 구매 저장"})).toHaveProperty("disabled",true);
  fireEvent.click(screen.getByLabelText(/실제 구매한 원두가/));fireEvent.click(screen.getByLabelText("총 구매 중량 직접 입력"));
  fireEvent.change(screen.getByLabelText("총 구매 중량(g) · 필수"),{target:{value:"190"}});
  fireEvent.click(screen.getByRole("button",{name:"선택 상품 구매 저장"}));
  await waitFor(()=>expect(f.buy).toHaveBeenCalledWith(expect.objectContaining({packageCount:null,purchase:expect.objectContaining({quantity:190,coffeeLotId:"lot1"})}),expect.any(String)));
 });
});

describe("new lot/profile/roast forms",()=>{
 it("appends cup-note changes with prior profile ID without creating a purchase",async()=>{
  const f=setup({extras:true});fireEvent.click(await screen.findByRole("button",{name:/케냐 AA/}));
  fireEvent.click(screen.getByRole("button",{name:"판매자 컵노트 새 버전"}));
  fireEvent.change(screen.getByLabelText("변경된 판매자 컵노트"),{target:{value:"새로운 컵노트"}});
  fireEvent.click(screen.getByRole("button",{name:"새 프로필 버전 저장"}));
  await waitFor(()=>expect(f.append).toHaveBeenCalledWith({productId:"p1",expectedProfileId:"profile1",cuppingNotes:"새로운 컵노트",details:{}},expect.any(String)));
  await waitFor(()=>expect(f.records.size).toBe(0));expect(f.buy).not.toHaveBeenCalled();
 });
 it("requires an actual lot identifier and refreshes without creating a purchase",async()=>{
  const f=setup({extras:true});fireEvent.click(await screen.findByRole("button",{name:"실제 생산 LOT 등록"}));
  fireEvent.click(screen.getByRole("button",{name:"LOT 정보 저장"}));expect(f.lotCreate).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("생두 LOT 코드"),{target:{value:"LOT-01"}});
  fireEvent.change(screen.getByLabelText("수확연도"),{target:{value:"2026"}});
  fireEvent.click(screen.getByRole("button",{name:"LOT 정보 저장"}));
  await waitFor(()=>expect(f.lotCreate).toHaveBeenCalledWith(expect.objectContaining({beanId:"b1",code:"LOT-01",harvestYear:"2026"}),expect.any(String)));
  await waitFor(()=>expect(f.records.size).toBe(0));expect(f.buy).not.toHaveBeenCalled();
 });
 it("writes a new roast only with explicit date, roaster, and level",async()=>{
  const f=setup({extras:true});fireEvent.click(await screen.findByRole("button",{name:/케냐 AA/}));
  fireEvent.change(screen.getByLabelText("로스팅 배치"),{target:{value:"new"}});
  fireEvent.click(screen.getByRole("button",{name:"선택 상품 구매 저장"}));expect(f.buy).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("로스팅 날짜"),{target:{value:"2026-12-01"}});
  fireEvent.change(screen.getByLabelText("실제 로스터 · 필수"),{target:{value:"실제 로스터"}});
  fireEvent.change(screen.getByLabelText("실제 배전도 · 필수"),{target:{value:"중배전"}});
  fireEvent.change(screen.getByLabelText("로스팅 배치 번호"),{target:{value:"RB-01"}});
  fireEvent.click(screen.getByRole("button",{name:"선택 상품 구매 저장"}));
  await waitFor(()=>expect(f.buy).toHaveBeenCalledWith(expect.objectContaining({roast:{mode:"new",roasterName:"실제 로스터",roastLevel:"중배전",batchCode:"RB-01"}}),expect.any(String)));
 });
});

describe("purchase price calculation",()=>{
 it("shows 100g unit price only with actual price and weight, not an invented price",async()=>{
  const f=setup();fireEvent.click(await screen.findByRole("button",{name:/케냐 AA/}));
  expect(screen.queryByText(/100g당 구매 가격:/)).toBeNull();
  fireEvent.change(screen.getByLabelText("실제 구매 가격"),{target:{value:"12000"}});
  expect(screen.getByText("100g당 구매 가격: 6,000 KRW (입력값 기준)")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("구매 포장 개수"),{target:{value:"2"}});
  expect(screen.getByText("100g당 구매 가격: 3,000 KRW (입력값 기준)")).toBeTruthy();
  expect(f.buy).not.toHaveBeenCalled();
 });
});

it("finds an explicitly selected product across registered beans before purchase",async()=>{
 const f=setup({crossBean:true});
 await screen.findByRole("button",{name:/케냐 AA/});
 expect(screen.queryByRole("button",{name:/브라질 상품/})).toBeNull();
 fireEvent.change(screen.getByLabelText("등록 상품 검색"),{target:{value:"브라질"}});
 fireEvent.click(await screen.findByRole("button",{name:/브라질 상품/}));
 expect(await screen.findByText("구매 상품: 브라질 상품")).toBeTruthy();
 fireEvent.click(screen.getByRole("button",{name:"선택 상품 구매 저장"}));
 await waitFor(()=>expect(f.buy).toHaveBeenCalledWith(expect.objectContaining({vendorProductId:"p2",purchase:expect.objectContaining({beanId:"b2"})}),expect.any(String)));
});
