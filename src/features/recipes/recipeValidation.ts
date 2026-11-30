export type RecipeInput = {
  name: string;
  brewMethod: string;
  doseG: string;
  contactWaterG: string;
  bypassWaterG: string;
  waterTempC: string;
  brewTimeSeconds: string;
  grinderSetting: string;
  grinderScale: string;
  equipmentNote: string;
};

function positiveNumber(value: string): boolean {
  return value.trim() !== "" && Number.isFinite(Number(value)) && Number(value) > 0;
}
function optionalNonNegative(value: string): boolean {
  return value.trim() === "" || (Number.isFinite(Number(value)) && Number(value) >= 0);
}
export function validateRecipeInput(input: RecipeInput): string | null {
  if (!input.name.trim()) return "레시피 이름을 입력해 주세요.";
  if (!input.brewMethod.trim()) return "추출 방식을 입력해 주세요.";
  if (!positiveNumber(input.doseG)) return "원두량은 0보다 큰 숫자여야 합니다.";
  if (!positiveNumber(input.contactWaterG)) return "접촉수량은 0보다 큰 숫자여야 합니다.";
  if (!optionalNonNegative(input.bypassWaterG)) return "바이패스 물은 0 이상의 숫자여야 합니다.";
  if (!optionalNonNegative(input.waterTempC)) return "물 온도는 0 이상의 숫자여야 합니다.";
  if (!optionalNonNegative(input.brewTimeSeconds)) return "추출 시간은 0 이상의 숫자여야 합니다.";
  return null;
}
