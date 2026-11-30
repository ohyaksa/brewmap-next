import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist", "--disable-dev-shm-usage"]
});

const pageErrors = [];
const baseUrl = "http://127.0.0.1:4173/brewmap-next/";
try {
  const desktop = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  desktop.setDefaultTimeout(15000);
  desktop.on("pageerror", error => pageErrors.push(error.message));
  await desktop.goto(baseUrl, { waitUntil: "networkidle" });
  await desktop.getByRole("button", { name: "BrewMotion" }).click();
  const canvas = desktop.locator(".brewmotion-canvas-wrap canvas");
  await canvas.waitFor({ state: "visible" });
  await desktop.locator(".brewmotion-state").waitFor({ state: "visible" });
  await desktop.waitForFunction(() => {
    const status = document.querySelector(".brewmotion-state")?.textContent ?? "";
    return status.includes("실행 중") || Boolean(document.querySelector('.brewmotion-error[role="alert"]'));
  }, null, { timeout: 15000 });

  const desktopCanvasCount = await canvas.count();
  if (desktopCanvasCount !== 1) {
    throw new Error("Expected one React BrewMotion canvas after initialization; count=" + desktopCanvasCount + "; page=" + (await desktop.locator("body").innerText()));
  }
  const desktopState = await canvas.first().evaluate(element => {
    const gl = element.getContext("webgl");
    const rect = element.getBoundingClientRect();
    return {
      width: element.width,
      height: element.height,
      clientWidth: element.clientWidth,
      clientHeight: element.clientHeight,
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      hasWebGL: Boolean(gl),
      glError: gl?.getError() ?? -1
    };
  });
  desktopState.status = await desktop.locator(".brewmotion-state").innerText();
  desktopState.error = await desktop.locator(".brewmotion-error").count()
    ? await desktop.locator(".brewmotion-error").innerText()
    : "";
  await desktop.screenshot({ path: "/tmp/brewmap-react-brewmotion-desktop.png", fullPage: true });
  assert.ok(desktopState.width > 0 && desktopState.height > 0, "React BrewMotion canvas must have a backing resolution; diagnostics: " + JSON.stringify(desktopState));
  assert.equal(desktopState.hasWebGL, true, "React BrewMotion must create a WebGL context");
  assert.equal(desktopState.glError, 0, "WebGL must not report an error after mounting");
  assert.match(desktopState.status, /3D Renderer 실행 중/, "Renderer must reach running state; diagnostics: " + JSON.stringify(desktopState));

  for (const [label, key] of [["Hario V60", "v60"], ["Blue Bottle", "blueBottle"], ["Kalita Wave", "kalita"]]) {
    const button = desktop.getByRole("button", { name: label });
    await button.click();
    assert.equal(await button.getAttribute("aria-pressed"), "true", key + " must become the selected dripper");
  }

  // Leaving BrewMotion must unmount its canvas; re-entry must create a fresh Renderer canvas.
  const originalCanvas = await canvas.first().elementHandle();
  assert.ok(originalCanvas, "desktop Renderer canvas handle must exist");
  await originalCanvas.evaluate(element => { element.dataset.integrationTestInstance = "first"; });
  await desktop.getByRole("button", { name: "원두 관리" }).click();
  await desktop.waitForFunction(() => document.querySelector(".brewmotion-canvas-wrap canvas") === null);
  assert.equal(await originalCanvas.evaluate(element => element.isConnected), false, "leaving BrewMotion must detach the old canvas");

  await desktop.getByRole("button", { name: "BrewMotion" }).click();
  const remountedCanvas = desktop.locator(".brewmotion-canvas-wrap canvas");
  await remountedCanvas.waitFor({ state: "visible" });
  await desktop.waitForFunction(() => (document.querySelector(".brewmotion-state")?.textContent ?? "").includes("실행 중"), null, { timeout: 15000 });
  assert.notEqual(await remountedCanvas.getAttribute("data-integration-test-instance"), "first", "re-entry must create a new canvas element");
  const reentryState = await remountedCanvas.evaluate(element => {
    const gl = element.getContext("webgl");
    return { width: element.width, height: element.height, hasWebGL: Boolean(gl), glError: gl?.getError() ?? -1 };
  });
  assert.ok(reentryState.width > 0 && reentryState.height > 0, "re-entered Renderer canvas must have a backing resolution");
  assert.equal(reentryState.hasWebGL, true, "re-entered Renderer must create a WebGL context");
  assert.equal(reentryState.glError, 0, "re-entered Renderer WebGL must be healthy");

  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true
  });
  mobile.setDefaultTimeout(15000);
  mobile.on("pageerror", error => pageErrors.push(error.message));
  await mobile.goto(baseUrl, { waitUntil: "networkidle" });
  await mobile.getByRole("button", { name: "메뉴 열기" }).click();
  await mobile.getByRole("button", { name: "BrewMotion" }).click();
  const mobileCanvas = mobile.locator(".brewmotion-canvas-wrap canvas");
  await mobileCanvas.waitFor({ state: "visible" });
  await mobile.locator(".brewmotion-state").waitFor({ state: "visible" });
  await mobile.waitForFunction(() => {
    const status = document.querySelector(".brewmotion-state")?.textContent ?? "";
    return status.includes("실행 중") || Boolean(document.querySelector('.brewmotion-error[role="alert"]'));
  }, null, { timeout: 15000 });
  const mobileCanvasCount = await mobileCanvas.count();
  if (mobileCanvasCount !== 1) {
    throw new Error("Expected one mobile React BrewMotion canvas after initialization; count=" + mobileCanvasCount + "; page=" + (await mobile.locator("body").innerText()));
  }
  const mobileState = await mobileCanvas.first().evaluate(element => {
    const gl = element.getContext("webgl");
    const rect = element.getBoundingClientRect();
    return {
      width: element.width,
      height: element.height,
      cssWidth: element.clientWidth,
      cssHeight: element.clientHeight,
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      hasWebGL: Boolean(gl)
    };
  });
  mobileState.status = await mobile.locator(".brewmotion-state").innerText();
  mobileState.error = await mobile.locator(".brewmotion-error").count()
    ? await mobile.locator(".brewmotion-error").innerText()
    : "";
  await mobile.screenshot({ path: "/tmp/brewmap-react-brewmotion-mobile.png", fullPage: true });
  assert.equal(mobileState.hasWebGL, true, "mobile React BrewMotion must create a WebGL context");
  assert.match(mobileState.status, /3D Renderer 실행 중/, "Mobile Renderer must reach running state; diagnostics: " + JSON.stringify(mobileState));
  assert.ok(mobileState.width > 0 && mobileState.height > 0, "mobile canvas must have a backing resolution");
  assert.ok(mobileState.width <= mobileState.cssWidth * 2 + 2, "mobile canvas DPR must respect the Renderer 2x cap");
  await mobile.getByRole("button", { name: "Kalita Wave" }).click();
  assert.equal(await mobile.getByRole("button", { name: "Kalita Wave" }).getAttribute("aria-pressed"), "true");
  assert.deepEqual(pageErrors, [], "React BrewMotion browser session must not throw uncaught errors");
  console.log(JSON.stringify({ desktopState, mobileState, reentryState, pageErrors, result: "PASS" }, null, 2));
} finally {
  await browser.close();
}
