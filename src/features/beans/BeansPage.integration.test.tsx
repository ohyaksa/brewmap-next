// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import BeansPage from "./BeansPage";
import type { PurchaseRecordView, Slice1ScreenRepository } from "../slice1/slice1Types";
import type { Slice1PendingOperationRecord, Slice1PendingOperationRequest, Slice1PendingOperationStore } from "../slice1/slice1-pending-operation-store";

const pendingRows=new Map<string,Slice1PendingOperationRecord>();
const pendingStore:Slice1PendingOperationStore={
  async prepare(operationId:string,request:Slice1PendingOperationRequest){
    const existing=pendingRows.get(operationId);
    const requestFingerprint="sha256:test:"+JSON.stringify(request);
    if(existing){
      if(existing.requestFingerprint!==requestFingerprint)throw new Error("SLICE1_PENDING_OPERATION_CONFLICT");
      return {status:"EXISTING" as const,record:existing};
    }
    const record:Slice1PendingOperationRecord={recordVersion:1,operationId,request,requestFingerprint,state:"PREPARED",createdAtMs:1000+pendingRows.size,lastAttemptAtMs:null};
    pendingRows.set(operationId,record);
    return {status:"CREATED" as const,record};
  },
  async markSubmitted(operationId:string,expectedFingerprint:string){
    const row=pendingRows.get(operationId);
    if(!row||row.requestFingerprint!==expectedFingerprint)throw new Error("SLICE1_PENDING_RECORD_CHANGED");
    const updated={...row,state:"SUBMITTED" as const,lastAttemptAtMs:2000};
    pendingRows.set(operationId,updated);
    return updated;
  },
  async listRecoverable(){return [...pendingRows.values()];},
  async remove(operationId:string,expectedFingerprint:string){
    const row=pendingRows.get(operationId);
    if(row&&row.requestFingerprint!==expectedFingerprint)throw new Error("SLICE1_PENDING_RECORD_CHANGED");
    pendingRows.delete(operationId);
  },
  async discardPrepared(operationId:string,expectedFingerprint:string){
    const row=pendingRows.get(operationId);
    if(!row)throw new Error("SLICE1_PENDING_NOT_FOUND");
    if(row.requestFingerprint!==expectedFingerprint)throw new Error("SLICE1_PENDING_RECORD_CHANGED");
    if(row.state!=="PREPARED")throw new Error("SLICE1_PENDING_NOT_PREPARED");
    pendingRows.delete(operationId);
  },
  async close(){}
};

afterEach(()=>{cleanup();pendingRows.clear();});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

const bean = {
  id: "bean-1", name: "Ethiopia Guji", country: "Ethiopia", region: "Guji",
  farm: "Demo Farm", producer: "Demo Producer", varieties: "74110",
  process: "Honey", altitude: "1900"
};
const lot = {
  id: "lot-1", beanId: "bean-1", code: "GUJI-LOT-01",
  harvestYear: "2026", cropSeason: "2026", variety: "74110", process: "Honey"
};

function makeRepository(overrides: Partial<Slice1ScreenRepository> = {}) {
  return {
    listBeans: vi.fn(async () => []),
    createBean: vi.fn(async (input: Record<string, any>, _operationId: string) => ({ ...bean, ...input, id: "bean-created" })),
    listLots: vi.fn(async () => []),
    listPurchases: vi.fn(async () => []),
    createPurchase: vi.fn(async (input: Omit<PurchaseRecordView, "id">, _operationId: string): Promise<PurchaseRecordView> => ({ ...input, id: "purchase-created" })),
    listRecipes: vi.fn(async () => []),
    createRecipe: vi.fn(),
    appendRecipeVersion: vi.fn(),
    ...overrides
  } as unknown as Slice1ScreenRepository;
}

describe("BeansPage Slice 1 UI persistence contract", () => {
  it("blocks BeanMaster writes until the first BeanMaster read has settled", async () => {
    const pending = deferred<Array<typeof bean>>();
    const repository = makeRepository({ listBeans: vi.fn(() => pending.promise) });
    render(<BeansPage repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    const save = screen.getByRole("button", { name: "원두 마스터 저장" });
    expect(save).toHaveProperty("disabled", true);
    pending.resolve([]);
    await waitFor(() => expect(save).toHaveProperty("disabled", false));
  });

  it("blocks PurchaseRecord writes until the selected bean's LOT and purchase reads have settled", async () => {
    const pendingLots = deferred<Array<typeof lot>>();
    const repository = makeRepository({
      listBeans: vi.fn(async () => [bean]),
      listLots: vi.fn(() => pendingLots.promise),
      listPurchases: vi.fn(async () => [])
    });
    render(<BeansPage repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    fireEvent.click(await screen.findByRole("button", { name: /Ethiopia Guji/ }));
    const save = screen.getByRole("button", { name: "구매 이력 저장" });
    expect(save).toHaveProperty("disabled", true);
    pendingLots.resolve([]);
    await waitFor(() => expect(save).toHaveProperty("disabled", false));
  });

  it("blocks BeanMaster writes when authentication/owner repository is unavailable", () => {
    render(<BeansPage repository={null} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    expect(screen.getByRole("button", { name: "원두 마스터 저장" })).toHaveProperty("disabled", true);
  });

  it("keeps BeanMaster input and validation, then writes and lists the saved bean", async () => {
    const repository = makeRepository();
    render(<BeansPage repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "원두 마스터 저장" })).toHaveProperty("disabled", false));

    fireEvent.change(screen.getByLabelText(/원두명/), { target: { value: "Ethiopia Guji" } });
    fireEvent.change(screen.getByLabelText("국가"), { target: { value: "Ethiopia" } });
    fireEvent.click(screen.getByRole("button", { name: "원두 마스터 저장" }));

    await waitFor(() => expect(repository.createBean).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Ethiopia Guji", country: "Ethiopia" }),
      expect.any(String),
      expect.any(String)
    ));
    expect(await screen.findByRole("button", { name: /Ethiopia Guji/ })).not.toBeNull();
  });

  it("validates purchase input and persists the selected CoffeeLot relationship", async () => {
    const repository = makeRepository({
      listBeans: vi.fn(async () => [bean]),
      listLots: vi.fn(async () => [lot]),
      createPurchase: vi.fn(async (input: Omit<PurchaseRecordView, "id">, _operationId: string): Promise<PurchaseRecordView> => ({ ...input, id: "purchase-created" }))
    });
    render(<BeansPage repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);

    const beanButton = await screen.findByRole("button", { name: /Ethiopia Guji/ });
    fireEvent.click(beanButton);
    fireEvent.click(await screen.findByRole("button", { name: /GUJI-LOT-01/ }));

    fireEvent.change(screen.getByLabelText(/구매량/), { target: { value: "-1" } });
    fireEvent.click(screen.getByRole("button", { name: "구매 이력 저장" }));
    expect(await screen.findByText("구매일과 0보다 큰 구매량을 입력해 주세요.")).not.toBeNull();
    expect(repository.createPurchase).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/구매량/), { target: { value: "200" } });
    fireEvent.click(screen.getByRole("button", { name: "구매 이력 저장" }));
    await waitFor(() => expect(repository.createPurchase).toHaveBeenCalledWith(
      expect.objectContaining({ beanId: "bean-1", coffeeLotId: "lot-1", quantity: 200 }),
      expect.any(String),
      expect.any(String)
    ));
    expect(await screen.findByText(/LOT 연결: lot-1/)).not.toBeNull();
  });

  it("reuses the same BeanMaster operation ID when a failed save is retried unchanged", async () => {
    let attempts = 0;
    const repository = makeRepository({
      createBean: vi.fn(async (input: Record<string, any>, _operationId: string) => {
        attempts += 1;
        if (attempts === 1) throw new Error("network response unavailable");
        return { ...bean, ...input, id: "bean-created" };
      })
    });
    render(<BeansPage repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "원두 마스터 저장" })).toHaveProperty("disabled", false));
    fireEvent.change(screen.getByLabelText(/원두명/), { target: { value: "Retry Bean" } });
    fireEvent.click(screen.getByRole("button", { name: "원두 마스터 저장" }));
    expect(await screen.findByText("network response unavailable")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "원두 마스터 저장" }));
    await waitFor(() => expect(repository.createBean).toHaveBeenCalledTimes(2));
    const calls = vi.mocked(repository.createBean).mock.calls;
    expect(calls[0][1]).toBe(calls[1][1]);
  });

  it("does not issue a new BeanMaster operation ID after an ambiguous failure and restores the original payload", async () => {
    let attempts = 0;
    const repository = makeRepository({
      createBean: vi.fn(async (input: Record<string, any>, _operationId: string) => {
        attempts += 1;
        if (attempts === 1) throw new Error("network response unavailable");
        return { ...bean, ...input, id: "bean-created" };
      })
    });
    render(<BeansPage repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "원두 마스터 저장" })).toHaveProperty("disabled", false));
    fireEvent.change(screen.getByLabelText(/원두명/), { target: { value: "Retry Bean" } });
    fireEvent.click(screen.getByRole("button", { name: "원두 마스터 저장" }));
    expect(await screen.findByText("network response unavailable")).not.toBeNull();
    fireEvent.change(screen.getByLabelText("국가"), { target: { value: "Changed country" } });
    fireEvent.click(screen.getByRole("button", { name: "원두 마스터 저장" }));
    expect(repository.createBean).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "이전 원두 요청 입력 복원" }));
    expect(screen.getByLabelText("국가")).toHaveProperty("value", "");
    fireEvent.click(screen.getByRole("button", { name: "원두 마스터 저장" }));
    await waitFor(() => expect(repository.createBean).toHaveBeenCalledTimes(2));
    const calls = vi.mocked(repository.createBean).mock.calls;
    expect(calls[0][1]).toBe(calls[1][1]);
    expect(calls[1][0].country).toBe("");
  });

  it("reuses the same PurchaseRecord operation ID after an ambiguous failure even when the form was edited", async () => {
    let attempts = 0;
    const repository = makeRepository({
      listBeans: vi.fn(async () => [bean]),
      createPurchase: vi.fn(async (input: Omit<PurchaseRecordView, "id">, _operationId: string): Promise<PurchaseRecordView> => {
        attempts += 1;
        if (attempts === 1) throw new Error("network response unavailable");
        return { ...input, id: "purchase-created" };
      })
    });
    render(<BeansPage repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    fireEvent.click(await screen.findByRole("button", { name: /Ethiopia Guji/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: "구매 이력 저장" })).toHaveProperty("disabled", false));
    fireEvent.change(screen.getByLabelText(/구매량/), { target: { value: "250" } });
    fireEvent.click(screen.getByRole("button", { name: "구매 이력 저장" }));
    expect(await screen.findByText("network response unavailable")).not.toBeNull();
    fireEvent.change(screen.getByLabelText(/판매처명/), { target: { value: "Changed seller" } });
    fireEvent.click(screen.getByRole("button", { name: "구매 이력 저장" }));
    expect(repository.createPurchase).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "이전 구매 요청 입력 복원" }));
    expect(screen.getByLabelText(/판매처명/)).toHaveProperty("value", "");
    fireEvent.click(screen.getByRole("button", { name: "구매 이력 저장" }));
    await waitFor(() => expect(repository.createPurchase).toHaveBeenCalledTimes(2));
    const calls = vi.mocked(repository.createPurchase).mock.calls;
    expect(calls[0][1]).toBe(calls[1][1]);
    expect(calls[1][0].quantity).toBe(250);
  });

  it("restores JPY support and complete purchase details in the history row", async () => {
    const repository = makeRepository({
      listBeans: vi.fn(async () => [bean]),
      createPurchase: vi.fn(async (input: Omit<PurchaseRecordView, "id">, _operationId: string): Promise<PurchaseRecordView> => ({ ...input, id: "purchase-created" }))
    });
    render(<BeansPage repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    fireEvent.click(await screen.findByRole("button", { name: /Ethiopia Guji/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: "구매 이력 저장" })).toHaveProperty("disabled", false));
    fireEvent.change(screen.getByLabelText(/구매 가격/), { target: { value: "1200" } });
    fireEvent.change(screen.getByLabelText("통화"), { target: { value: "JPY" } });
    fireEvent.change(screen.getByLabelText(/판매처명/), { target: { value: "Coffee Shop" } });
    fireEvent.change(screen.getByLabelText(/상품명/), { target: { value: "LOT A" } });
    fireEvent.change(screen.getByLabelText(/로스팅 날짜/), { target: { value: "2026-11-30" } });
    fireEvent.change(screen.getByLabelText(/메모/), { target: { value: "Fresh roast" } });
    fireEvent.click(screen.getByRole("button", { name: "구매 이력 저장" }));
    expect(await screen.findByText("LOT A", { exact: true })).not.toBeNull();
    expect(screen.getByText(/2026-11-30/)).not.toBeNull();
    expect(screen.getByText(/Coffee Shop/)).not.toBeNull();
    expect(screen.getByText(/Fresh roast/)).not.toBeNull();
    expect(screen.getByText(/1,200 JPY/)).not.toBeNull();
  });

  it("reuses the same PurchaseRecord operation ID when a failed save is retried unchanged", async () => {
    let attempts = 0;
    const repository = makeRepository({
      listBeans: vi.fn(async () => [bean]),
      createPurchase: vi.fn(async (input: Omit<PurchaseRecordView, "id">, _operationId: string): Promise<PurchaseRecordView> => {
        attempts += 1;
        if (attempts === 1) throw new Error("network response unavailable");
        return { ...input, id: "purchase-created" };
      })
    });
    render(<BeansPage repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    fireEvent.click(await screen.findByRole("button", { name: /Ethiopia Guji/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: "구매 이력 저장" })).toHaveProperty("disabled", false));
    fireEvent.change(screen.getByLabelText(/구매량/), { target: { value: "250" } });
    fireEvent.click(screen.getByRole("button", { name: "구매 이력 저장" }));
    expect(await screen.findByText("network response unavailable")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "구매 이력 저장" }));
    await waitFor(() => expect(repository.createPurchase).toHaveBeenCalledTimes(2));
    const calls = vi.mocked(repository.createPurchase).mock.calls;
    expect(calls[0][1]).toBe(calls[1][1]);
  });

  it("recovers an interrupted BeanMaster write after a page remount with the original operation ID and createdAt", async () => {
    const requestInput={name:"Reload Bean",country:"Ethiopia",region:"Guji",farm:"",producer:"",varieties:"74110",process:"Honey",altitude:"1900"};
    const createdAt="2026-12-01T02:30:00.000Z";
    const prepared=await pendingStore.prepare("op_bean_reload",{kind:"bean.create",input:requestInput,createdAt});
    await pendingStore.markSubmitted(prepared.record.operationId,prepared.record.requestFingerprint);
    const repository=makeRepository({
      createBean:vi.fn(async (input:Omit<typeof bean,"id">,_operationId:string,_createdAt:string)=>({...bean,...input,id:"op_bean_reload"}))
    });
    const firstPage=render(<BeansPage repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    expect(await screen.findByRole("button",{name:/요청 복원: Reload Bean/})).not.toBeNull();
    firstPage.unmount();

    render(<BeansPage repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    fireEvent.click(await screen.findByRole("button",{name:/요청 복원: Reload Bean/}));
    fireEvent.click(screen.getByRole("button",{name:"원두 마스터 저장"}));
    await waitFor(()=>expect(repository.createBean).toHaveBeenCalledWith(requestInput,"op_bean_reload",createdAt));
    await waitFor(()=>expect(pendingRows.has("op_bean_reload")).toBe(false));
    expect(await screen.findByRole("button",{name:/Reload Bean/})).not.toBeNull();
  });

  it("recovers an interrupted PurchaseRecord write with its original bean, lot, operation ID and createdAt", async () => {
    const requestInput:Omit<PurchaseRecordView,"id">={
      beanId:"bean-1",coffeeLotId:"lot-1",date:"2026-12-01",quantity:250,unit:"g",
      seller:"Demo Roaster",product:"Reload LOT",amount:"18000",currency:"KRW",
      roastDate:"2026-11-29",bestBefore:"",memo:"retry exactly"
    };
    const createdAt="2026-12-01T02:31:00.000Z";
    const prepared=await pendingStore.prepare("op_purchase_reload",{kind:"purchase.create",input:requestInput,createdAt});
    await pendingStore.markSubmitted(prepared.record.operationId,prepared.record.requestFingerprint);
    const repository=makeRepository({
      listBeans:vi.fn(async()=>[bean]),
      listLots:vi.fn(async()=>[lot]),
      createPurchase:vi.fn(async (input:Omit<PurchaseRecordView,"id">,_operationId:string,_createdAt:string)=>({...input,id:"op_purchase_reload"}))
    });
    render(<BeansPage repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    fireEvent.click(await screen.findByRole("button",{name:/요청 복원: Reload LOT/}));
    await waitFor(()=>expect(screen.getByRole("button",{name:"구매 이력 저장"})).toHaveProperty("disabled",false));
    fireEvent.click(screen.getByRole("button",{name:"구매 이력 저장"}));
    await waitFor(()=>expect(repository.createPurchase).toHaveBeenCalledWith(
      expect.objectContaining({beanId:"bean-1",coffeeLotId:"lot-1",quantity:250,product:"Reload LOT"}),
      "op_purchase_reload",
      createdAt
    ));
    await waitFor(()=>expect(pendingRows.has("op_purchase_reload")).toBe(false));
  });

  it("allows a user-confirmed discard of a PREPARED BeanMaster intent only", async () => {
    const input={name:"Unsent Bean",country:"Ethiopia",region:"Guji",farm:"",producer:"",varieties:"74110",process:"Washed",altitude:"1900"};
    await pendingStore.prepare("op_bean_prepared_discard",{kind:"bean.create",input,createdAt:"2026-12-01T03:00:00.000Z"});
    const repository=makeRepository();
    render(<BeansPage repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    expect(await screen.findByRole("button",{name:/요청 복원: Unsent Bean/})).not.toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"요청 폐기"}));
    fireEvent.click(screen.getByRole("button",{name:"확인 후 폐기"}));
    await waitFor(()=>expect(pendingRows.has("op_bean_prepared_discard")).toBe(false));
    expect(screen.queryByRole("button",{name:/요청 복원: Unsent Bean/})).toBeNull();
    expect(repository.createBean).not.toHaveBeenCalled();
  });

  it("drops the prior owner's rendered BeanMaster data when the keyed page switches owner", async () => {
    const repository = makeRepository({ listBeans: vi.fn(async () => [bean]) });
    const { rerender } = render(<BeansPage key="auth-uid-A" repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    expect(await screen.findByRole("button", { name: /Ethiopia Guji/ })).not.toBeNull();
    rerender(<BeansPage key="signed-out" repository={null} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    expect(screen.queryByRole("button", { name: /Ethiopia Guji/ })).toBeNull();
  });
});

describe("local DB assisted registration",()=>{
 it("suggests country and region from existing records only and requires explicit choice",async()=>{
  const repo=makeRepository({listBeans:vi.fn(async()=>[bean,{...bean,id:"other",country:"Kenya",region:"Nyeri"}])});
  render(<BeansPage repository={repo} pendingStore={pendingStore} repositoryLoading={false} repositoryError=""/>);
  await waitFor(()=>expect(screen.getByRole("button",{name:"원두 마스터 저장"})).toHaveProperty("disabled",false));
  const country=screen.getByLabelText("국가");
  fireEvent.focus(country);
  expect(country).toHaveProperty("value","");
  fireEvent.click(screen.getByRole("button",{name:"Ethiopia (1)"}));
  expect(country).toHaveProperty("value","Ethiopia");
  const region=screen.getByLabelText("지역");fireEvent.focus(region);
  expect(screen.queryByRole("button",{name:"Nyeri (1)"})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Guji (1)"}));
  expect(region).toHaveProperty("value","Guji");
  expect(repo.createBean).not.toHaveBeenCalled();
 });
 it("requires candidate confirmation before independent same-name registration",async()=>{
  const repo=makeRepository({listBeans:vi.fn(async()=>[bean])});
  render(<BeansPage repository={repo} pendingStore={pendingStore} repositoryLoading={false} repositoryError=""/>);
  await waitFor(()=>expect(screen.getByRole("button",{name:"원두 마스터 저장"})).toHaveProperty("disabled",false));
  fireEvent.change(screen.getByLabelText(/원두명/),{target:{value:bean.name}});
  fireEvent.click(screen.getByRole("button",{name:"원두 마스터 저장"}));expect(repo.createBean).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText("기존 후보를 확인했으며 별도 원두로 등록합니다."));
  fireEvent.click(screen.getByRole("button",{name:"원두 마스터 저장"}));await waitFor(()=>expect(repo.createBean).toHaveBeenCalledTimes(1));
 });
});

describe("server reported bean duplicate candidate handling",()=>{
 it("clears only a verified no-write request and does not auto-select or create the existing candidate",async()=>{
  const repo=makeRepository({listBeans:vi.fn(async()=>[bean]),createBean:vi.fn(async()=>{throw Object.assign(Error("새로 저장하지 않았습니다."),{code:"BEAN_DUPLICATE_CANDIDATE_NO_WRITE",candidateId:bean.id});})});
  render(<BeansPage repository={repo} pendingStore={pendingStore} repositoryLoading={false} repositoryError=""/>);
  await waitFor(()=>expect(screen.getByRole("button",{name:"원두 마스터 저장"})).toHaveProperty("disabled",false));
  fireEvent.change(screen.getByLabelText(/원두명/),{target:{value:"Reported observation"}});
  fireEvent.click(screen.getByRole("button",{name:"원두 마스터 저장"}));
  await screen.findByText("새로 저장하지 않았습니다.");
  expect(pendingRows.size).toBe(0);
  expect(screen.getByLabelText(/원두명/)).toHaveProperty("value","Reported observation");
  expect(repo.listBeans).toHaveBeenCalledTimes(2);
  expect(repo.createPurchase).not.toHaveBeenCalled();
 });
});

describe("approved registered purchase flow and legacy compatibility",()=>{
 const caps=(enabled:boolean)=>({products:[],vendors:[],productWriteEnabled:enabled,selectedPurchaseWriteEnabled:enabled});
 const newRepo=(enabled:boolean)=>makeRepository({listBeans:vi.fn(async()=>[bean]),listProductLibrary:vi.fn(async()=>caps(enabled)),createProduct:vi.fn(),createSelectedPurchase:vi.fn()});
 it("offers only registered product flow for a new purchase when both capabilities are ready",async()=>{
  const repo=newRepo(true);render(<BeansPage repository={repo} pendingStore={pendingStore} repositoryLoading={false} repositoryError=""/>);
  fireEvent.click(await screen.findByRole("button",{name:/Ethiopia Guji/}));
  await screen.findByText(/신규 구매는 위 등록 상품 선택 방식/);
  expect(screen.queryByRole("button",{name:"구매 이력 저장"})).toBeNull();
  expect(screen.getByRole("button",{name:"구매 없이 상품 사전등록"})).toHaveProperty("disabled",false);
  expect(repo.createPurchase).not.toHaveBeenCalled();
 });
 it("keeps unavailable server fallback but requires the four purchase facts",async()=>{
  const repo=newRepo(false);render(<BeansPage repository={repo} pendingStore={pendingStore} repositoryLoading={false} repositoryError=""/>);
  fireEvent.click(await screen.findByRole("button",{name:/Ethiopia Guji/}));
  await waitFor(()=>expect(screen.getByRole("button",{name:"구매 이력 저장"})).toHaveProperty("disabled",false));
  fireEvent.click(screen.getByRole("button",{name:"구매 이력 저장"}));
  expect(await screen.findByText("새 구매는 상품명과 판매처명이 필수입니다.")).toBeTruthy();
  expect(repo.createPurchase).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("판매처명 · 필수"),{target:{value:"판매처"}});
  fireEvent.change(screen.getByLabelText("상품명 · 필수"),{target:{value:"상품"}});
  fireEvent.click(screen.getByRole("button",{name:"구매 이력 저장"}));
  await waitFor(()=>expect(repo.createPurchase).toHaveBeenCalledTimes(1));
 });
 it("recovers an old submitted purchase even after new capabilities are enabled",async()=>{
  const request:Slice1PendingOperationRequest={kind:"purchase.create",createdAt:"2026-12-06T00:00:00Z",input:{beanId:bean.id,coffeeLotId:null,date:"2026-12-05",quantity:200,unit:"g",seller:"",product:"",amount:"",currency:"KRW",roastDate:"",bestBefore:"",memo:"legacy"}};
  const prepared=await pendingStore.prepare("legacy-op",request);await pendingStore.markSubmitted("legacy-op",prepared.record.requestFingerprint);
  const repo=newRepo(true);render(<BeansPage repository={repo} pendingStore={pendingStore} repositoryLoading={false} repositoryError=""/>);
  fireEvent.click(await screen.findByRole("button",{name:/요청 복원: 2026-12-05/}));
  await waitFor(()=>expect(screen.getByRole("button",{name:"구매 이력 저장"})).toHaveProperty("disabled",false));
  fireEvent.click(screen.getByRole("button",{name:"구매 이력 저장"}));
  await waitFor(()=>expect(repo.createPurchase).toHaveBeenCalledWith(expect.objectContaining({seller:"",product:"",memo:"legacy"}),"legacy-op",request.createdAt));
  await waitFor(()=>expect(pendingRows.size).toBe(0));
 });
});
