export interface CoffeeLotDraft {
  code: string;
  harvestYear: string;
  cropSeason: string;
  variety: string;
  process: string;
}

export interface PurchaseValidationInput {
  date: string;
  quantity: string | number;
  amount: string;
  currency: string;
  roastDate: string;
  bestBefore: string;
  lotId: string;
  validLotIds: string[];
}

export function validateCoffeeLotDraft(
  draft: CoffeeLotDraft,
  confirmed: boolean
): string | null {
  if (!confirmed) {
    return "실제 LOT임을 확인한 경우에만 등록할 수 있습니다.";
  }

  const hasIdentifier = [
    draft.code,
    draft.harvestYear,
    draft.cropSeason,
    draft.variety,
    draft.process
  ].some((value) => value.trim().length > 0);

  if (!hasIdentifier) {
    return "LOT 코드 또는 수확 연도·시즌·품종·가공방식 중 하나 이상을 입력해 주세요.";
  }

  return null;
}

export function validatePurchase(input: PurchaseValidationInput): string | null {
  const quantityText = String(input.quantity).trim();
  const quantity = Number(quantityText);

  if (!input.date.trim() || !quantityText || !Number.isFinite(quantity) || quantity <= 0) {
    return "구매일과 0보다 큰 구매량을 입력해 주세요.";
  }

  const amountText = input.amount.trim();
  if (amountText) {
    const amount = Number(amountText);
    if (!Number.isFinite(amount) || amount < 0) {
      return "가격을 확인해 주세요.";
    }
    if (!input.currency.trim()) {
      return "가격을 입력했다면 통화도 선택해야 합니다.";
    }
  }

  if (input.roastDate && input.bestBefore && input.bestBefore < input.roastDate) {
    return "소비 권장기한은 로스팅일보다 빠를 수 없습니다.";
  }

  if (input.lotId && !input.validLotIds.includes(input.lotId)) {
    return "선택한 LOT가 현재 원두에 연결되어 있지 않습니다. LOT 선택을 다시 확인해 주세요.";
  }

  return null;
}
