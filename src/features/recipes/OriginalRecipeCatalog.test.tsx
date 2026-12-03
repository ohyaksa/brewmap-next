// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import OriginalRecipeCatalog from "./OriginalRecipeCatalog";

afterEach(cleanup);

describe("OriginalRecipeCatalog", () => {
  it("loads the 16 original records without converting them into user recipes", () => {
    render(<OriginalRecipeCatalog />);
    expect(screen.getByText("16종 보존")).not.toBeNull();
    expect(screen.getByText("16종 검색됨")).not.toBeNull();
    expect(screen.getByText("제조사 5종")).not.toBeNull();
    expect(screen.getByText("로스터 5종")).not.toBeNull();
    expect(screen.getByText("바리스타 6종")).not.toBeNull();
  });

  it("filters the source records by exact dripper family", () => {
    render(<OriginalRecipeCatalog />);
    fireEvent.change(screen.getByLabelText("드리퍼"), { target: { value: "HARIO Switch" } });
    expect(screen.getByText("1종 검색됨")).not.toBeNull();
    expect(screen.getByRole("button", { name: /HARIO Switch/ })).not.toBeNull();
  });

  it("keeps competition recipes with special equipment separate from generic V60", () => {
    render(<OriginalRecipeCatalog />);
    fireEvent.click(screen.getByRole("button", { name: /2025 World Brewers Cup Champion Recipe/ }));
    expect(screen.getByText(/특수 장비/)).not.toBeNull();
    expect(screen.getAllByText(/일반 V60 기본값으로 자동 적용 금지/).length).toBeGreaterThan(0);
  });

  it("shows the preserved original pour schedule and source links", () => {
    render(<OriginalRecipeCatalog />);
    fireEvent.click(screen.getByRole("button", { name: /A Better 1 Cup V60 Technique/ }));
    expect(screen.getByText(/원본 푸어 일정/)).not.toBeNull();
    expect(screen.getByText(/0:00–0:15/)).not.toBeNull();
    expect(screen.getByText("원본 출처")).not.toBeNull();
  });
});
