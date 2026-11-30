import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = process.env.BREWMAP_SMOKE_URL ?? "http://127.0.0.1:4173/";
const browser = await chromium.launch({
  headless: true,
  args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-gl=angle", "--use-angle=swiftshader"]
});

async function verifyRenderer(page, label) {
  await page.getByRole("button", { name: "BrewMotion", exact: true }).click();
  await page.waitForFunction(() =>
    document.querySelector(".page-heading h1")?.textContent?.trim() === "BrewMotion"
  , null, { timeout: 5000 });
  const feature = page.locator(".bm-motion");
  await feature.waitFor({ state: "visible", timeout: 5000 });
  const canvas = page.locator(".bm-motion-stage canvas");
  const canvasCount = await canvas.count();
  if (canvasCount !== 1) {
    const inventory = await page.locator("canvas").evaluateAll(nodes =>
      nodes.map(node => ({
        ariaLabel: node.getAttribute("aria-label"),
        className: node.className,
        width: node.width,
        height: node.height
      }))
    );
    throw new Error(
      `${label}: BrewMotion route mounted without exactly one scene canvas. ` +
      `heading=${await page.locator(".page-heading h1").textContent()}, ` +
      `featureCount=${await feature.count()}, canvases=${JSON.stringify(inventory)}, ` +
      `body=${(await page.locator("body").innerText()).slice(0, 1200)}`
    );
  }
  await canvas.waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await canvas.getAttribute("aria-label"), "BrewMotion 3D 브루잉 장면");
  await page.waitForFunction(() => {
    const status = document.querySelector(".bm-motion-status")?.textContent ?? "";
    return status.includes("렌더링 중") || status.includes("준비 완료") || status.includes("초기화 실패");
  }, null, { timeout: 15000 });

  const rendererStatus = await page.locator(".bm-motion-status").textContent();
  assert.match(rendererStatus ?? "", /렌더링 중|준비 완료/, `${label}: Renderer did not start: ${rendererStatus}`);

  const webglAvailable = await canvas.evaluate((element) => {
    const context = element.getContext("webgl");
    return Boolean(context && !context.isContextLost() && element.width > 0 && element.height > 0);
  });
  assert.equal(webglAvailable, true, `${label}: WebGL canvas is not active`);

  await page.getByRole("button", { name: "Blue Bottle", exact: true }).click();
  assert.equal(await page.getByRole("button", { name: "Blue Bottle", exact: true }).getAttribute("aria-pressed"), "true");

  await page.getByRole("button", { name: "연습 모드 시작", exact: true }).click();
  assert.equal(await page.getByRole("button", { name: "연습 모드 종료", exact: true }).getAttribute("aria-pressed"), "true");
  await page.getByRole("button", { name: "연습 모드 종료", exact: true }).click();

  await page.getByRole("button", { name: "시작", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".bm-motion-clock")?.textContent !== "00:00", null, { timeout: 2500 });
  await page.getByRole("button", { name: "일시정지", exact: true }).click();

  return { label, rendererStatus, webglAvailable, timerAdvanced: true };
}

try {
  const desktop = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const desktopErrors = [];
  desktop.on("pageerror", error => desktopErrors.push(error.message));
  await desktop.goto(baseUrl, { waitUntil: "load" });
  const desktopResult = await verifyRenderer(desktop, "desktop");
  assert.deepEqual(desktopErrors, [], `desktop runtime errors: ${desktopErrors.join("; ")}`);

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mobileErrors = [];
  mobile.on("pageerror", error => mobileErrors.push(error.message));
  await mobile.goto(baseUrl, { waitUntil: "load" });
  await mobile.getByRole("button", { name: "메뉴 열기" }).click();
  const mobileResult = await verifyRenderer(mobile, "mobile");
  assert.deepEqual(mobileErrors, [], `mobile runtime errors: ${mobileErrors.join("; ")}`);

  process.stdout.write(JSON.stringify({ desktop: desktopResult, mobile: mobileResult }, null, 2) + "\n");
} finally {
  await browser.close();
}
