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
  const canvas = desktop.locator('canvas[aria-label="BrewMotion 3D 드리퍼 장면"]');
  await canvas.waitFor({ state: "visible" });
  await desktop.locator(".brewmotion-state").waitFor({ state: "visible" });
  await desktop.waitForFunction(() => {
    const status = document.querySelector(".brewmotion-state")?.textContent ?? "";
    return status.includes("실행 중") || Boolean(document.querySelector('.brewmotion-error[role="alert"]'));
  }, null, { timeout: 15000 });

  const desktopState = await desktop.evaluate(() => {
    const canvas = document.querySelector('canvas[aria-label="BrewMotion 3D 드리퍼 장면"]');
    const gl = canvas?.getContext("webgl");
    return {
      width: canvas?.width ?? 0,
      height: canvas?.height ?? 0,
      clientWidth: canvas?.clientWidth ?? 0,
      clientHeight: canvas?.clientHeight ?? 0,
      rect: canvas ? (() => { const r = canvas.getBoundingClientRect(); return { x:r.x, y:r.y, width:r.width, height:r.height }; })() : null,
      hasWebGL: Boolean(gl),
      glError: gl?.getError() ?? -1,
      status: document.querySelector(".brewmotion-state")?.textContent ?? "",
      error: document.querySelector('.brewmotion-error[role="alert"]')?.textContent ?? ""
    };
  });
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
  const mobileCanvas = mobile.locator('canvas[aria-label="BrewMotion 3D 드리퍼 장면"]');
  await mobileCanvas.waitFor({ state: "visible" });
  await mobile.locator(".brewmotion-state").waitFor({ state: "visible" });
  await mobile.waitForFunction(() => {
    const status = document.querySelector(".brewmotion-state")?.textContent ?? "";
    return status.includes("실행 중") || Boolean(document.querySelector('.brewmotion-error[role="alert"]'));
  }, null, { timeout: 15000 });
  const mobileState = await mobile.evaluate(() => {
    const canvas = document.querySelector('canvas[aria-label="BrewMotion 3D 드리퍼 장면"]');
    const gl = canvas?.getContext("webgl");
    return {
      width: canvas?.width ?? 0,
      height: canvas?.height ?? 0,
      cssWidth: canvas?.clientWidth ?? 0,
      cssHeight: canvas?.clientHeight ?? 0,
      hasWebGL: Boolean(gl),
      status: document.querySelector(".brewmotion-state")?.textContent ?? "",
      error: document.querySelector('.brewmotion-error[role="alert"]')?.textContent ?? ""
    };
  });
  await mobile.screenshot({ path: "/tmp/brewmap-react-brewmotion-mobile.png", fullPage: true });
  assert.equal(mobileState.hasWebGL, true, "mobile React BrewMotion must create a WebGL context");
  assert.match(mobileState.status, /3D Renderer 실행 중/, "Mobile Renderer must reach running state; diagnostics: " + JSON.stringify(mobileState));
  assert.ok(mobileState.width > 0 && mobileState.height > 0, "mobile canvas must have a backing resolution");
  assert.ok(mobileState.width <= mobileState.cssWidth * 2 + 2, "mobile canvas DPR must respect the Renderer 2x cap");
  await mobile.getByRole("button", { name: "Kalita Wave" }).click();
  assert.equal(await mobile.getByRole("button", { name: "Kalita Wave" }).getAttribute("aria-pressed"), "true");
  assert.deepEqual(pageErrors, [], "React BrewMotion browser session must not throw uncaught errors");
  console.log(JSON.stringify({ desktopState, mobileState, pageErrors, result: "PASS" }, null, 2));
} finally {
  await browser.close();
}
