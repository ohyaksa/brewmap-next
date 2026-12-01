import { test, expect, type Page } from "@playwright/test";

const email = process.env.AUTH_EMULATOR_EMAIL ?? "brewmap-e2e@example.test";
const password = process.env.AUTH_EMULATOR_PASSWORD ?? "BrewMap-E2E!2026";

async function openMobilePage(page: Page, name: string) {
  await page.getByRole("button", { name: "메뉴 열기" }).click();
  await page.getByRole("button", { name, exact: true }).click();
}

test("Pixel 7: authentication, BeanMaster, PurchaseRecord, RecipeVersion and reload", async ({ page }) => {
  await page.goto("/brewmap-next/");

  // Unauthenticated visitors cannot use Slice 1 save actions.
  await openMobilePage(page, "원두 관리");
  await expect(page.getByRole("button", { name: "원두 마스터 저장" })).toBeDisabled();

  // Sign in to the disposable Auth Emulator account.
  await page.getByLabel("이메일").fill(email);
  await page.getByLabel("비밀번호").fill(password);
  await page.getByRole("button", { name: "로그인", exact: true }).click();

  await expect(page.getByText("인증 UID:", { exact: false })).toBeVisible();
  await expect(page.getByText("Demo Emulator · Firestore 저장 연결").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "원두 마스터 저장" })).toBeEnabled();

  // Read a seeded BeanMaster, select its CoffeeLot and persist a PurchaseRecord.
  await expect(page.getByRole("button", { name: /E2E Seed Bean/ })).toBeVisible();
  await page.getByRole("button", { name: /E2E Seed Bean/ }).click();
  await page.getByRole("button", { name: /E2E-LOT-001/ }).click();
  await expect(page.getByText(/연결할 LOT: E2E-LOT-001/)).toBeVisible();

  await page.getByLabel("구매량 · 필수").fill("250");
  await page.getByLabel("판매처명").fill("E2E Demo Roaster");
  await page.getByLabel("상품명").fill("E2E Guatemala Honey");
  await page.getByLabel("구매 가격").fill("18000");
  await page.getByRole("button", { name: "구매 이력 저장" }).evaluate((element) => { const button = element as HTMLButtonElement; button.click(); button.click(); });
  await expect(page.getByText("E2E Guatemala Honey", { exact: true })).toBeVisible();
  await expect(page.locator(".bean-layout .data-panel").nth(1).locator(".count-pill")).toHaveText("1건");
  await expect(page.getByText("LOT 연결: e2e-seed-lot", { exact: true })).toBeVisible();

  // Create a new BeanMaster from the real screen.
  await page.getByLabel("원두명 · 필수").fill("E2E Newly Created Bean");
  await page.getByLabel("국가").fill("Colombia");
  await page.getByLabel("지역").fill("Huila");
  await page.getByRole("button", { name: "원두 마스터 저장" }).evaluate((element) => { const button = element as HTMLButtonElement; button.click(); button.click(); });
  await expect(page.getByRole("button", { name: /E2E Newly Created Bean/ })).toBeVisible();

  // Create a Recipe and publish version 1.
  await openMobilePage(page, "추출 레시피");
  await page.getByRole("button", { name: "＋ 새 레시피 등록" }).click();
  await page.getByLabel("레시피 이름 · 필수").fill("E2E Daily V60");
  await page.getByLabel("추출 방식 · 직접 입력").fill("V60");
  await page.getByLabel("원두량 (g) · 필수").fill("15");
  await page.getByLabel("접촉수량 (g) · 필수").fill("225");
  await page.getByLabel("물 온도 (°C)").fill("93");
  await page.getByLabel("추출 시간 (초)").fill("150");
  await page.getByLabel("그라인더 설정").fill("18");
  await page.getByLabel("그라인더 눈금 체계").fill("E2E Scale");
  await page.getByRole("button", { name: "레시피 저장 및 v1 발행" }).evaluate((element) => { const button = element as HTMLButtonElement; button.click(); button.click(); });
  await expect(page.getByRole("heading", { name: "E2E Daily V60" })).toBeVisible();
  await expect(page.locator(".version-history-row")).toHaveCount(1);

  // Append version 2 and preserve version 1.
  await page.getByRole("button", { name: "새 버전 만들기" }).click();
  await page.getByLabel("원두량 (g) · 필수").fill("18");
  await page.getByLabel("접촉수량 (g) · 필수").fill("270");
  await page.getByRole("button", { name: "새 RecipeVersion 발행" }).evaluate((element) => { const button = element as HTMLButtonElement; button.click(); button.click(); });
  await page.waitForTimeout(1000);
  console.log("SLICE1 E2E after RecipeVersion publish:", await page.locator("body").innerText());
  await expect(page.locator(".version-history-row")).toHaveCount(2);
  await expect(page.getByText("이전 버전 · 수정 불가", { exact: true })).toBeVisible();

  // Reload the browser and verify Auth plus all persisted data is restored.
  await page.reload();
  await expect(page.getByText("인증 UID:", { exact: false })).toBeVisible();

  await openMobilePage(page, "추출 레시피");
  await expect(page.getByText("Demo Emulator · Firestore 저장 연결").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /E2E Daily V60/ })).toBeVisible();
  await page.getByRole("button", { name: /E2E Daily V60/ }).click();
  await expect(page.locator(".version-history-row")).toHaveCount(2);
  await expect(page.getByText("이전 버전 · 수정 불가", { exact: true })).toBeVisible();

  await openMobilePage(page, "원두 관리");
  await expect(page.getByRole("button", { name: /E2E Newly Created Bean/ })).toBeVisible();
  await page.getByRole("button", { name: /E2E Seed Bean/ }).click();
  await expect(page.getByText("E2E Guatemala Honey", { exact: true })).toBeVisible();
  await expect(page.getByText("LOT 연결: e2e-seed-lot", { exact: true })).toBeVisible();

  // Sign out and confirm the UI returns to a fail-closed, unauthenticated state.
  await page.getByRole("button", { name: "로그아웃", exact: true }).click();
  await expect(page.getByLabel("이메일")).toBeVisible();
  await expect(page.getByRole("button", { name: "원두 마스터 저장" })).toBeDisabled();
});
