// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import RecipesPage from "./RecipesPage";
import type { RecipeInput } from "./recipeValidation";
import type { RecipeView, Slice1ScreenRepository } from "../slice1/slice1Types";

afterEach(cleanup);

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
    createRecipe: vi.fn(async () => recipe1),
    appendRecipeVersion: vi.fn(async (_id: string, input: RecipeInput) => ({
      ...input, id: "recipe-v2", versionNo: 2, publishedAt: "2026-11-30T11:00:00.000Z"
    })),
    ...overrides
  } as unknown as Slice1ScreenRepository;
}

describe("RecipesPage Slice 1 UI persistence contract", () => {
  it("blocks saved Recipe writes when authentication/owner repository is unavailable", () => {
    render(<RecipesPage repository={null} repositoryLoading={false} repositoryError="" />);
    expect(screen.getByRole("button", { name: "＋ 새 레시피 등록" })).toHaveProperty("disabled", true);
  });

  it("creates Recipe with its first RecipeVersion through one repository operation", async () => {
    const repository = makeRepository();
    render(<RecipesPage repository={repository} repositoryLoading={false} repositoryError="" />);

    fireEvent.click(screen.getByRole("button", { name: "＋ 새 레시피 등록" }));
    fireEvent.change(screen.getByLabelText(/레시피 이름/), { target: { value: recipeInput.name } });
    fireEvent.change(screen.getByLabelText(/추출 방식/), { target: { value: recipeInput.brewMethod } });
    fireEvent.click(screen.getByRole("button", { name: "레시피 저장 및 v1 발행" }));

    await waitFor(() => expect(repository.createRecipe).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Daily V60", brewMethod: "V60" })
    ));
    expect(await screen.findAllByText("Daily V60")).not.toHaveLength(0);
    expect(screen.getAllByText("v1").length).toBeGreaterThan(0);
  });

  it("appends a new immutable RecipeVersion without replacing the previous version", async () => {
    const repository = makeRepository({
      listRecipes: vi.fn(async () => [recipe1]),
      appendRecipeVersion: vi.fn(async (_id: string, input: RecipeInput) => ({
        ...input, id: "recipe-v2", versionNo: 2, publishedAt: "2026-11-30T11:00:00.000Z"
      }))
    });
    render(<RecipesPage repository={repository} repositoryLoading={false} repositoryError="" />);

    fireEvent.click(await screen.findByRole("button", { name: /Daily V60/ }));
    fireEvent.click(screen.getByRole("button", { name: "새 버전 만들기" }));
    fireEvent.change(screen.getByLabelText(/원두량/), { target: { value: "18" } });
    fireEvent.change(screen.getByLabelText(/접촉수량/), { target: { value: "270" } });
    fireEvent.click(screen.getByRole("button", { name: "새 RecipeVersion 발행" }));

    await waitFor(() => expect(repository.appendRecipeVersion).toHaveBeenCalledWith(
      "recipe-1", expect.objectContaining({ doseG: "18", contactWaterG: "270" })
    ));
    expect((await screen.findAllByText("v2")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("v1").length).toBeGreaterThan(0);
    expect(screen.getByText(/이전 버전 · 수정 불가/)).not.toBeNull();
  });
});
