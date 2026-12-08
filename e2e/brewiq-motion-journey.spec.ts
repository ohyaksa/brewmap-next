import { test, expect } from "@playwright/test";

for (const layout of ["mobile", "desktop"] as const) {
  test.describe(layout, () => {
    if (layout === "desktop") {
      test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });
    }

    test("revises a prediction and returns from 3D with its inputs intact", async ({ page, request }) => {
      const authBase = "http://127.0.0.1:9099";
      async function register() {
        const email = `brewiq-${crypto.randomUUID()}@example.test`;
        const password = crypto.randomUUID();
        const signup = await request.post(`${authBase}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`, {
          data: { email, password, returnSecureToken: true }
        });
        expect(signup.ok()).toBeTruthy();
        return { email, password };
      }
      async function signIn(account: Awaited<ReturnType<typeof register>>) {
        await page.getByLabel("이메일").fill(account.email);
        await page.getByLabel("비밀번호", { exact: true }).fill(account.password);
        await page.getByRole("button", { name: "로그인", exact: true }).click();
        await expect(page.getByText(/인증 UID:/)).toBeVisible();
      }
      async function signOut() {
        await page.getByRole("button", { name: "로그아웃", exact: true }).click();
        await expect(page.getByLabel("이메일")).toBeVisible();
      }

      const first = await register();
      await page.goto("/brewmap-next/");
      await signIn(first);

      await page.getByRole("button", { name: "전체", exact: true }).click();
      await page.locator(".qb-bean").first().click();
      await page.getByRole("button", { name: "25g", exact: true }).click();
      await page.getByRole("button", { name: "장비·레시피 수정" }).click();
      await page.getByLabel("내 드리퍼").selectOption("hario");
      await page.getByLabel("내 그라인더").selectOption("encore_original");
      await page.getByRole("button", { name: "상세 수정·예측" }).click();
      await expect(page.getByLabel("원두량 (g)", { exact: true })).toHaveValue("25");
      await expect(page.getByLabel("예측용 드리퍼")).toHaveValue("hario");

      if (layout === "mobile") await page.getByRole("button", { name: "메뉴 열기" }).click();
      await page.getByRole("button", { name: "추출 레시피", exact: true }).click();
      await page.getByRole("button", { name: "일회성 Manual Recipe" }).click();
      await page.getByLabel("추출 방식 · 직접 입력").fill("V60");
      await page.getByLabel("원두량 (g) · 필수").fill("15");
      await page.getByLabel("접촉수량 (g) · 필수").fill("225");
      await page.getByRole("button", { name: "입력값 검증" }).click();
      await page.getByRole("button", { name: "검증된 입력으로 BrewIQ 분석" }).click();
      await page.getByLabel("예측용 드리퍼").selectOption("hario");
      await page.getByLabel("수온 (°C)").fill("93");
      await page.getByLabel("바이패스 물량 (g)").fill("0");
      await page.getByRole("button", { name: "표준 D14 직접 적용" }).click();
      await page.getByRole("button", { name: "개인 4단계 참고 계획 적용" }).click();
      await page.getByRole("button", { name: "추출 예측 계산" }).click();
      const preview = page.getByRole("button", { name: "3D 계획 미리보기" });
      await expect(preview).toBeEnabled();
      await expect(page.locator("[data-quick-tds]")).toHaveText(/^[0-9.]+\s*%$/);
      const predictedEy = page.locator("[data-quick-ey]");
      await expect(predictedEy).toHaveText(/^[0-9.]+\s*%$/);
      const initialEy = await predictedEy.innerText();
      await expect(page.locator("[data-quick-cup]")).toHaveText(/^[0-9.]+\s*g$/);
      await expect(page.getByText(/^Golden Cup ·/)).toBeVisible();

      await page.getByText("실측값 입력 (추출 후 · 선택)", { exact: true }).click();
      await page.getByLabel("추출액 중량 (g) · 실측 선택").fill("180");
      await page.getByLabel("TDS (%) · 굴절계 실측 선택").fill("1.5");
      await page.getByRole("button", { name: "추출 예측 계산" }).click();
      await expect(page.getByText("실측 TDS 1.5% · 계산 EY 18.00%")).toBeVisible();
      await expect(predictedEy).toHaveText(initialEy);

      await page.getByRole("button", { name: "조건 수정" }).click();
      await page.getByLabel("접촉수량 (g)", { exact: true }).fill("240");
      await expect(preview).toHaveCount(0);
      await page.getByRole("button", { name: "접촉수량에 맞게 기존 단계 물량 재배분" }).click();
      await page.getByRole("button", { name: "추출 예측 계산" }).click();
      await expect(page.getByRole("button", { name: "실제 추출 시작", exact: true })).toBeDisabled();
      await preview.click();
      await expect(page.getByLabel("3D 계획 미리보기")).toContainText("15g / 240g");
      const play = page.getByRole("button", { name: "추출 시작", exact: true });
      await expect(play).toBeEnabled();
      await play.click();
      await expect(page.getByRole("status", { name: "추출 시작 카운트다운" })).toBeVisible();
      await expect(page.getByRole("button", { name: "미리보기 일시정지" })).toBeVisible();
      await page.getByLabel("미리보기 시간 (초)").fill("150");
      await expect(page.locator("[data-motion-phase]")).toHaveAttribute("data-motion-phase", "COMPLETE");
      await page.getByRole("button", { name: "BrewIQ 조건으로 돌아가기" }).click();
      await expect(page.getByLabel("접촉수량 (g)", { exact: true })).toHaveValue("240");
      await expect(preview).toBeEnabled();

      await page.reload();
      await expect(page.getByText(/인증 UID:/)).toBeVisible();
      const firstDose = page.getByRole("button", { name: "25g", exact: true });
      await expect(firstDose).toHaveAttribute("aria-pressed", "true");
      await signOut();
      await signIn(await register());
      await expect(page.getByRole("button", { name: "20g", exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect(firstDose).toHaveAttribute("aria-pressed", "false");
      await signOut();
      await signIn(first);
      await expect(firstDose).toHaveAttribute("aria-pressed", "true");
    });
  });
}
