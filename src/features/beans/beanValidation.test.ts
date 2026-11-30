import { describe, expect, it } from "vitest";
import { validateCoffeeLotDraft, validatePurchase } from "./beanValidation";

const validPurchase = {
  date: "2026-11-30",
  quantity: "200",
  amount: "18000",
  currency: "KRW",
  roastDate: "2026-11-20",
  bestBefore: "2027-02-20",
  lotId: "",
  validLotIds: []
};

describe("Slice 1 CoffeeLot validation", () => {
  it("requires explicit confirmation", () => {
    expect(
      validateCoffeeLotDraft(
        { code: "LOT-01", harvestYear: "", cropSeason: "", variety: "", process: "" },
        false
      )
    ).toContain("실제 LOT");
  });

  it("does not register an empty LOT even when confirmed", () => {
    expect(
      validateCoffeeLotDraft(
        { code: "", harvestYear: "", cropSeason: "", variety: "", process: "" },
        true
      )
    ).toContain("하나 이상");
  });

  it("allows a verified LOT without a code when a descriptor is supplied", () => {
    expect(
      validateCoffeeLotDraft(
        { code: "", harvestYear: "2025", cropSeason: "", variety: "", process: "" },
        true
      )
    ).toBeNull();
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
      validatePurchase({ ...validPurchase, roastDate: "2026-12-01", bestBefore: "2026-11-30" })
    ).toContain("소비 권장기한");
  });

  it("only accepts a LOT belonging to the selected bean", () => {
    expect(
      validatePurchase({ ...validPurchase, lotId: "lot-other", validLotIds: ["lot-current"] })
    ).toContain("LOT");
    expect(
      validatePurchase({ ...validPurchase, lotId: "lot-current", validLotIds: ["lot-current"] })
    ).toBeNull();
  });
});
