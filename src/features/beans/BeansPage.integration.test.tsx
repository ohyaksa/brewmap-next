// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import BeansPage from "./BeansPage";
import type { PurchaseRecordView, Slice1ScreenRepository } from "../slice1/slice1Types";

afterEach(cleanup);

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
    createBean: vi.fn(async (input: Record<string, any>) => ({ ...bean, ...input, id: "bean-created" })),
    listLots: vi.fn(async () => []),
    listPurchases: vi.fn(async () => []),
    createPurchase: vi.fn(async (input: Omit<PurchaseRecordView, "id">): Promise<PurchaseRecordView> => ({ ...input, id: "purchase-created" })),
    listRecipes: vi.fn(async () => []),
    createRecipe: vi.fn(),
    appendRecipeVersion: vi.fn(),
    ...overrides
  } as unknown as Slice1ScreenRepository;
}

describe("BeansPage Slice 1 UI persistence contract", () => {
  it("blocks BeanMaster writes when authentication/owner repository is unavailable", () => {
    render(<BeansPage repository={null} repositoryLoading={false} repositoryError="" />);
    expect(screen.getByRole("button", { name: "원두 마스터 저장" })).toHaveProperty("disabled", true);
  });

  it("keeps BeanMaster input and validation, then writes and lists the saved bean", async () => {
    const repository = makeRepository();
    render(<BeansPage repository={repository} repositoryLoading={false} repositoryError="" />);

    fireEvent.change(screen.getByLabelText(/원두명/), { target: { value: "Ethiopia Guji" } });
    fireEvent.change(screen.getByLabelText("국가"), { target: { value: "Ethiopia" } });
    fireEvent.click(screen.getByRole("button", { name: "원두 마스터 저장" }));

    await waitFor(() => expect(repository.createBean).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Ethiopia Guji", country: "Ethiopia" })
    ));
    expect(await screen.findByRole("button", { name: /Ethiopia Guji/ })).not.toBeNull();
  });

  it("validates purchase input and persists the selected CoffeeLot relationship", async () => {
    const repository = makeRepository({
      listBeans: vi.fn(async () => [bean]),
      listLots: vi.fn(async () => [lot]),
      createPurchase: vi.fn(async (input: Omit<PurchaseRecordView, "id">): Promise<PurchaseRecordView> => ({ ...input, id: "purchase-created" }))
    });
    render(<BeansPage repository={repository} repositoryLoading={false} repositoryError="" />);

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
      expect.objectContaining({ beanId: "bean-1", coffeeLotId: "lot-1", quantity: 200 })
    ));
    expect(await screen.findByText(/LOT 연결: lot-1/)).not.toBeNull();
  });
});
