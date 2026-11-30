export interface PurchaseValidationInput {
  date: string;
  quantity: string | number;
  amount: string;
  currency: string;
  roastDate: string;
  bestBefore: string;
}

export function getLocalDateInputValue(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function validateExistingLotSelection(
  selectedLotId: string,
  validLotIds: string[]
): string | null {
  if (selectedLotId && !validLotIds.includes(selectedLotId)) {
    return "선택한 LOT가 현재 원두의 기존 LOT 목록에 없습니다. 목록을 다시 확인해 주세요.";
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

  return null;
}
