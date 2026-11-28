import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist", "--disable-dev-shm-usage"]
});

const pageErrors = [];
const defaultTimeout = 15000;
try {
  const desktop = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  desktop.setDefaultTimeout(defaultTimeout);
  desktop.on("pageerror", error => pageErrors.push(error.message));
  await desktop.goto("http://127.0.0.1:4173/", { waitUntil: "networkidle" });
  await desktop.locator('[data-module="brewmotion"]:visible').first().click();
  await desktop.locator("#brewmotion-canvas").waitFor({ state: "visible" });
  await desktop.waitForFunction(() => {
    const status = document.querySelector("#brewmotion-renderer-status")?.textContent || "";
    return status.includes("렌더링 중") || status.includes("오류") || status.includes("정지") || status.includes("실패");
  }, null, { timeout: 15000 });

  const desktopState = await desktop.evaluate(() => {
    const canvas = document.querySelector("#brewmotion-canvas");
    const gl = canvas?.getContext("webgl");
    return {
      width: canvas?.width || 0,
      height: canvas?.height || 0,
      hasWebGL: Boolean(gl),
      glError: gl?.getError() ?? -1,
      status: document.querySelector("#brewmotion-renderer-status")?.textContent || ""
    };
  });
  assert.ok(desktopState.width > 0 && desktopState.height > 0, "desktop canvas must have a backing resolution");
  assert.equal(desktopState.hasWebGL, true, "desktop WebGL context must be created");
  assert.ok(desktopState.status.includes("렌더링 중"), "Renderer must reach running state: " + desktopState.status);
  assert.equal(desktopState.glError, 0, "WebGL must not report an error after rendering");

  for (const id of ["preview-pour-toggle", "preview-cutaway-toggle", "preview-thermal-toggle"]) {
    await desktop.locator("#" + id).click();
    assert.equal(await desktop.locator("#" + id).getAttribute("aria-pressed"), "true");
  }
  await desktop.locator('[data-dripper="blueBottle"]').click();
  await desktop.locator('[data-dripper="kalita"]').click();
  await desktop.locator('[data-dripper="v60"]').click();

  const audioToggle = desktop.locator("#preview-audio-toggle");
  await audioToggle.click();
  assert.equal(await audioToggle.getAttribute("aria-pressed"), "true", "ASMR must enable from a user gesture");
  await audioToggle.click();
  assert.equal(await audioToggle.getAttribute("aria-pressed"), "false");

  // Exercise the local manual-pour practice input while the demo timer runs.
  const manualToggle = desktop.locator("#manual-pour-toggle");
  await manualToggle.click();
  assert.equal(await manualToggle.getAttribute("aria-pressed"), "true");
  await desktop.locator("#timer-toggle").click();
  await desktop.locator("#brewmotion-canvas").scrollIntoViewIfNeeded();
  const canvasBox = await desktop.locator("#brewmotion-canvas").boundingBox();
  assert.ok(canvasBox);
  const hitTarget = await desktop.evaluate(({ x, y }) => {
    const element = document.elementFromPoint(x, y);
    const canvas = document.querySelector("#brewmotion-canvas");
    return { tag: element?.tagName, id: element?.id, className: element?.className, isCanvas: element === canvas, isStage: element === canvas?.parentElement };
  }, { x: canvasBox.x + canvasBox.width * 0.5, y: canvasBox.y + canvasBox.height * 0.5 });
  console.log("manual input hit target", JSON.stringify(hitTarget));
  await desktop.mouse.move(canvasBox.x + canvasBox.width * 0.5, canvasBox.y + canvasBox.height * 0.5);
  await desktop.mouse.down();
  await desktop.waitForTimeout(50);
  assert.equal(await desktop.locator("#brewmotion-canvas").getAttribute("data-manual-pouring"), "true", "manual pointerdown must enter pouring state");
  await desktop.mouse.move(canvasBox.x + canvasBox.width * 0.56, canvasBox.y + canvasBox.height * 0.55, { steps: 5 });
  await desktop.waitForTimeout(650);
  await desktop.mouse.up();
  assert.equal(await desktop.locator("#brewmotion-canvas").getAttribute("data-manual-pouring"), "false", "manual pointerup must stop pouring");
  const practiceText = await desktop.locator("#manual-pour-status").innerText();
  assert.match(practiceText, /연습 물량 [1-9]/, "manual pour must accumulate practice water while timer is running");
  await desktop.locator("#timer-toggle").click();
  await manualToggle.click();
  assert.equal(await manualToggle.getAttribute("aria-pressed"), "false");

  // Advance to the first non-zero server-liquid frame (9 seconds / about 1.6 mL).
  // This catches the previous yTop <= yBottom failure that stopped the whole Renderer.
  await desktop.locator("#timer-toggle").click();
  await desktop.waitForFunction(() => {
    const text = document.querySelector("#timer-face")?.textContent || "00:00";
    const [minutes, seconds] = text.split(":").map(Number);
    return minutes * 60 + seconds >= 9;
  }, null, { timeout: 12000 });
  await desktop.locator("#timer-toggle").click();
  const rendererStatusAfterSmallLiquid = await desktop.locator("#brewmotion-renderer-status").innerText();
  assert.match(rendererStatusAfterSmallLiquid, /렌더링 중/, "Renderer must remain running when the first shallow server liquid appears: " + rendererStatusAfterSmallLiquid);

  const gl = await desktop.evaluate(() => {
    const canvas = document.querySelector("#brewmotion-canvas");
    const context = canvas.getContext("webgl");
    return Boolean(context && context.getError() === 0);
  });
  assert.equal(gl, true, "WebGL must remain healthy after dynamic scene controls and low-volume server liquid");

  await desktop.locator("#brewmotion-canvas").screenshot({ path: "/tmp/brewmotion-desktop.png" });

  // Terminal context loss must stop the Renderer without throwing page errors.
  await desktop.evaluate(() => {
    const canvas = document.querySelector("#brewmotion-canvas");
    const extension = canvas.getContext("webgl").getExtension("WEBGL_lose_context");
    if (!extension) throw new Error("WEBGL_lose_context extension is unavailable");
    extension.loseContext();
  });
  await desktop.waitForFunction(() => (document.querySelector("#brewmotion-renderer-status")?.textContent || "").includes("정지"), null, { timeout: 5000 });

  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true
  });
  mobile.setDefaultTimeout(defaultTimeout);
  mobile.on("pageerror", error => pageErrors.push(error.message));
  await mobile.goto("http://127.0.0.1:4173/", { waitUntil: "networkidle" });
  await mobile.locator('.mobile-nav-item[data-module="more"]').click();
  await mobile.locator('.tool-card[data-module="brewmotion"]').click();
  await mobile.locator("#brewmotion-canvas").waitFor({ state: "visible" });
  await mobile.waitForFunction(() => (document.querySelector("#brewmotion-renderer-status")?.textContent || "").includes("렌더링 중"), null, { timeout: 15000 });
  const mobileState = await mobile.evaluate(() => {
    const canvas = document.querySelector("#brewmotion-canvas");
    return { width: canvas.width, height: canvas.height, cssWidth: canvas.clientWidth, cssHeight: canvas.clientHeight };
  });
  assert.ok(mobileState.width >= mobileState.cssWidth && mobileState.height >= mobileState.cssHeight);
  assert.ok(mobileState.width <= mobileState.cssWidth * 2 + 2, "DPR backing width should be capped at 2x");
  await mobile.locator('[data-dripper="kalita"]').click();
  await mobile.locator("#timer-toggle").click();
  await mobile.waitForFunction(() => {
    const text = document.querySelector("#timer-face")?.textContent || "00:00";
    const [minutes, seconds] = text.split(":").map(Number);
    return minutes * 60 + seconds >= 9;
  }, null, { timeout: 12000 });
  await mobile.locator("#timer-toggle").click();
  const mobileRendererStatus = await mobile.locator("#brewmotion-renderer-status").innerText();
  assert.match(mobileRendererStatus, /렌더링 중/, "Mobile Renderer must remain running when shallow server liquid appears: " + mobileRendererStatus);
  await mobile.locator("#brewmotion-canvas").screenshot({ path: "/tmp/brewmotion-mobile.png" });

  assert.deepEqual(pageErrors, [], "browser page must not throw uncaught JavaScript errors");
  console.log(JSON.stringify({ desktopState, mobileState, pageErrors, result: "PASS" }, null, 2));
} finally {
  await browser.close();
}
