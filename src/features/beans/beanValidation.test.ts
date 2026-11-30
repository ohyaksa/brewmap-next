import { describe, expect, it } from "vitest";
import {
  getLocalDateInputValue,
  validateExistingLotSelection,
  validatePurchase
} from "./beanValidation";

const validPurchase = {
  date: "2026-11-30",
  quantity: "200",
  amount: "18000",
  currency: "KRW",
  roastDate: "2026-11-20",
  bestBefore: "2027-02-20"
};

describe("Slice 1 local date input", () => {
  it("formats the date using local calendar fields", () => {
    const localDate = new Date(2026, 10, 30, 0, 5);
    expect(getLocalDateInputValue(localDate)).toBe("2026-11-30");
  });
});

describe("Slice 1 existing CoffeeLot selection", () => {
  it("allows no LOT selection", () => {
    expect(validateExistingLotSelection("", [])).toBeNull();
  });

  it("allows only a LOT found in the current bean's list", () => {
    expect(validateExistingLotSelection("lot-other", ["lot-current"])).toContain("기존 LOT");
    expect(validateExistingLotSelection("lot-current", ["lot-current"])).toBeNull();
  });
});

describe("Slice 1 PurchaseRecord validation", () => {
  it("requires a date and positive quantity", () => {
    expect(validatePurchase({ ...validPurchase, date: "" })).toContain("구매일");
    expect(validatePurchase({ ...validPurchase, quantity: "0" })).toContain("구매량");
    expect(validatePurchase({ ...validPurchase, quantity: "-2" })).toContain("구매량");
    expect(validatePurchase(validPurchase)).toBeNull();
  });

  it("validates an optional price and its currency", () => {
    expect(validatePurchase({ ...validPurchase, amount: "abc" })).toContain("가격");
    expect(validatePurchase({ ...validPurchase, amount: "-1" })).toContain("가격");
    expect(validatePurchase({ ...validPurchase, currency: "" })).toContain("통화");
    expect(validatePurchase({ ...validPurchase, amount: "", currency: "" })).toBeNull();
    expect(validatePurchase({ ...validPurchase, amount: "0" })).toBeNull();
  });

  it("rejects a best-before date earlier than the roast date", () => {
    expect(
      validatePurchase({
        ...validPurchase,
        roastDate: "2026-12-01",
        bestBefore: "2026-11-30"
      })
    ).toContain("소비 권장기한");
  });
});
