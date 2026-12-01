// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import RecipesPage from "./RecipesPage";
import type { RecipeInput } from "./recipeValidation";
import type { RecipeView, Slice1ScreenRepository } from "../slice1/slice1Types";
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
  async close(){}
};

afterEach(()=>{cleanup();pendingRows.clear();});

const recipeInput: RecipeInput = {
  name: "Daily V60", brewMethod: "V60", doseG: "15", contactWaterG: "225",
  bypassWaterG: "", waterTempC: "93", brewTimeSeconds: "150",
  grinderSetting: "18", grinderScale: "Demo Scale", equipmentNote: ""
};
const version1 = {
  ...recipeInput, id: "recipe-v1", versionNo: 1, publishedAt: "2026-11-30T10:00:00.000Z"
};
const recipe1: RecipeView = {
  id: "recipe-1", name: "Daily V60", versions: [version1]
};

function makeRepository(overrides: Partial<Slice1ScreenRepository> = {}) {
  return {
    listBeans: vi.fn(async () => []),
    createBean: vi.fn(),
    listLots: vi.fn(async () => []),
    listPurchases: vi.fn(async () => []),
    createPurchase: vi.fn(),
    listRecipes: vi.fn(async () => []),
    createRecipe: vi.fn(async (_input: RecipeInput, _operationId: string) => recipe1),
    appendRecipeVersion: vi.fn(async (_id: string, input: RecipeInput, _operationId: string) => ({
      ...input, id: "recipe-v2", versionNo: 2, publishedAt: "2026-11-30T11:00:00.000Z"
    })),
    ...overrides
  } as unknown as Slice1ScreenRepository;
}

describe("RecipesPage Slice 1 UI persistence contract", () => {
  it("blocks saved Recipe writes until the initial Recipe query has settled", async () => {
    let resolveList!: (rows: RecipeView[]) => void;
    const repository = makeRepository({
      listRecipes: vi.fn(() => new Promise<RecipeView[]>((resolve) => { resolveList = resolve; }))
    });
    render(<RecipesPage repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    const create = screen.getByRole("button", { name: "＋ 새 레시피 등록" });
    expect(create).toHaveProperty("disabled", true);
    resolveList([]);
    await waitFor(() => expect(create).toHaveProperty("disabled", false));
  });

  it("renders a Recipe with no versions as a data-integrity warning instead of crashing", async () => {
    const emptyVersionRecipe: RecipeView = { id: "recipe-empty", name: "Missing Version", versions: [] };
    const repository = makeRepository({ listRecipes: vi.fn(async () => [emptyVersionRecipe]) });
    render(<RecipesPage repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    const row = await screen.findByRole("button", { name: /Missing Version/ });
    expect(row).toHaveProperty("disabled", false);
    fireEvent.click(row);
    expect(await screen.findByText("선택한 레시피에 RecipeVersion이 없습니다. 데이터 정합성을 확인해야 하며, 새 버전 발행은 차단됩니다.")).not.toBeNull();
  });

  it("blocks saved Recipe writes when authentication/owner repository is unavailable", () => {
    render(<RecipesPage repository={null} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    expect(screen.getByRole("button", { name: "＋ 새 레시피 등록" })).toHaveProperty("disabled", true);
  });

  it("creates Recipe with its first RecipeVersion through one repository operation", async () => {
    const repository = makeRepository();
    render(<RecipesPage repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "＋ 새 레시피 등록" })).toHaveProperty("disabled", false));

    fireEvent.click(screen.getByRole("button", { name: "＋ 새 레시피 등록" }));
    fireEvent.change(screen.getByLabelText(/레시피 이름/), { target: { value: recipeInput.name } });
    fireEvent.change(screen.getByLabelText(/추출 방식/), { target: { value: recipeInput.brewMethod } });
    fireEvent.click(screen.getByRole("button", { name: "레시피 저장 및 v1 발행" }));

    await waitFor(() => expect(repository.createRecipe).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Daily V60", brewMethod: "V60" }),
      expect.any(String),
      expect.any(String)
    ));
    expect(await screen.findAllByText("Daily V60")).not.toHaveLength(0);
    expect(screen.getAllByText("v1").length).toBeGreaterThan(0);
  });

  it("appends a new immutable RecipeVersion without replacing the previous version", async () => {
    const repository = makeRepository({
      listRecipes: vi.fn(async () => [recipe1]),
      appendRecipeVersion: vi.fn(async (_id: string, input: RecipeInput, _operationId: string) => ({
        ...input, id: "recipe-v2", versionNo: 2, publishedAt: "2026-11-30T11:00:00.000Z"
      }))
    });
    render(<RecipesPage repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);

    fireEvent.click(await screen.findByRole("button", { name: /Daily V60/ }));
    fireEvent.click(screen.getByRole("button", { name: "새 버전 만들기" }));
    fireEvent.change(screen.getByLabelText(/원두량/), { target: { value: "18" } });
    fireEvent.change(screen.getByLabelText(/접촉수량/), { target: { value: "270" } });
    fireEvent.click(screen.getByRole("button", { name: "새 RecipeVersion 발행" }));

    await waitFor(() => expect(repository.appendRecipeVersion).toHaveBeenCalledWith(
      "recipe-1", expect.objectContaining({ doseG: "18", contactWaterG: "270" }), expect.any(String), expect.any(String)
    ));
    expect((await screen.findAllByText("v2")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("v1").length).toBeGreaterThan(0);
    expect(screen.getByText(/이전 버전 · 수정 불가/)).not.toBeNull();
  });

  it("reuses the same Recipe create operation ID after an ambiguous failed request", async () => {
    let attempts = 0;
    const repository = makeRepository({
      createRecipe: vi.fn(async (_input: RecipeInput, _operationId: string) => {
        attempts += 1;
        if (attempts === 1) throw new Error("network response unavailable");
        return recipe1;
      })
    });
    render(<RecipesPage repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "＋ 새 레시피 등록" })).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByRole("button", { name: "＋ 새 레시피 등록" }));
    fireEvent.change(screen.getByLabelText(/레시피 이름/), { target: { value: recipeInput.name } });
    fireEvent.change(screen.getByLabelText(/추출 방식/), { target: { value: recipeInput.brewMethod } });
    fireEvent.click(screen.getByRole("button", { name: "레시피 저장 및 v1 발행" }));
    expect(await screen.findByText("network response unavailable")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "레시피 저장 및 v1 발행" }));
    await waitFor(() => expect(repository.createRecipe).toHaveBeenCalledTimes(2));
    const calls = vi.mocked(repository.createRecipe).mock.calls;
    expect(calls[0][1]).toBe(calls[1][1]);
  });

  it("does not issue a new Recipe operation ID after an ambiguous failure and restores the original payload", async () => {
    let attempts = 0;
    const repository = makeRepository({
      createRecipe: vi.fn(async (_input: RecipeInput, _operationId: string) => {
        attempts += 1;
        if (attempts === 1) throw new Error("network response unavailable");
        return recipe1;
      })
    });
    render(<RecipesPage repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "＋ 새 레시피 등록" })).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByRole("button", { name: "＋ 새 레시피 등록" }));
    fireEvent.change(screen.getByLabelText(/레시피 이름/), { target: { value: recipeInput.name } });
    fireEvent.change(screen.getByLabelText(/추출 방식/), { target: { value: recipeInput.brewMethod } });
    fireEvent.click(screen.getByRole("button", { name: "레시피 저장 및 v1 발행" }));
    expect(await screen.findByText("network response unavailable")).not.toBeNull();
    fireEvent.change(screen.getByLabelText(/원두량/), { target: { value: "22" } });
    fireEvent.click(screen.getByRole("button", { name: "레시피 저장 및 v1 발행" }));
    expect(repository.createRecipe).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "이전 레시피 요청 입력 복원" }));
    expect(screen.getByLabelText(/원두량/)).toHaveProperty("value", "15");
    fireEvent.click(screen.getByRole("button", { name: "레시피 저장 및 v1 발행" }));
    await waitFor(() => expect(repository.createRecipe).toHaveBeenCalledTimes(2));
    const calls = vi.mocked(repository.createRecipe).mock.calls;
    expect(calls[0][1]).toBe(calls[1][1]);
    expect(calls[1][0].doseG).toBe("15");
  });

  it("reuses the same RecipeVersion operation ID after an ambiguous append retry", async () => {
    let attempts = 0;
    const repository = makeRepository({
      listRecipes: vi.fn(async () => [recipe1]),
      appendRecipeVersion: vi.fn(async (_id: string, input: RecipeInput, _operationId: string) => {
        attempts += 1;
        if (attempts === 1) throw new Error("network response unavailable");
        return { ...input, id: "recipe-v2", versionNo: 2, publishedAt: "2026-11-30T11:00:00.000Z" };
      })
    });
    render(<RecipesPage repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    fireEvent.click(await screen.findByRole("button", { name: /Daily V60/ }));
    fireEvent.click(screen.getByRole("button", { name: "새 버전 만들기" }));
    fireEvent.change(screen.getByLabelText(/원두량/), { target: { value: "18" } });
    fireEvent.click(screen.getByRole("button", { name: "새 RecipeVersion 발행" }));
    expect(await screen.findByText("network response unavailable")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "새 RecipeVersion 발행" }));
    await waitFor(() => expect(repository.appendRecipeVersion).toHaveBeenCalledTimes(2));
    const calls = vi.mocked(repository.appendRecipeVersion).mock.calls;
    expect(calls[0][2]).toBe(calls[1][2]);
  });

  it("drops the prior owner's rendered Recipe data when the keyed page switches owner", async () => {
    const repository = makeRepository({ listRecipes: vi.fn(async () => [recipe1]) });
    const { rerender } = render(<RecipesPage key="auth-uid-A" repository={repository} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    expect(await screen.findByRole("button", { name: /Daily V60/ })).not.toBeNull();
    rerender(<RecipesPage key="signed-out" repository={null} pendingStore={pendingStore} repositoryLoading={false} repositoryError="" />);
    expect(screen.queryByRole("button", { name: /Daily V60/ })).toBeNull();
  });
});
