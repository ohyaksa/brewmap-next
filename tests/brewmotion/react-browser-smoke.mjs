import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist", "--disable-dev-shm-usage"]
});

const pageErrors = [];
const baseUrl = "http://127.0.0.1:4173/brewmap-next/";

// v1.655 and Next use the same Pages origin. Seed ONLY synthetic fixtures in
// the disposable test browser, through a separate legacy-path test document.
// Never read a real user's storage, and never reseed after navigation/reload.
const legacyKeys=["ohBaristaCumulativeRecipesDB_v3","brewmap_tasting_logs_v1652"];
async function seedLegacyStorage(page, label) {
  const fixtureUrl=new URL("/brewmap/__synthetic_storage_fixture__",baseUrl).href;
  const records={
    [legacyKeys[0]]:JSON.stringify([{id:"synthetic-recipe-"+label,memo:'원본 그대로 "인용"\n다음 줄',dose:20}],null,2),
    [legacyKeys[1]]:JSON.stringify([{id:"synthetic-tasting-"+label,tds:null,mass:0,memo:"합성 기록"}],null,2)
  };
  await page.route(fixtureUrl,route=>route.fulfill({status:200,contentType:"text/html",body:"<!doctype html><title>Synthetic legacy storage fixture</title>"}));
  await page.goto(fixtureUrl);
  await page.evaluate(values=>{
    for(const [key,value] of Object.entries(values)){
      if(localStorage.getItem(key)!==null)throw Error("Unexpected preexisting legacy storage in disposable test context");
      localStorage.setItem(key,value);
    }
  },records);
  await page.unroute(fixtureUrl);
  return records;
}
async function assertLegacyStorage(page,records,label){
  const observed=await page.evaluate(keys=>Object.fromEntries(keys.map(key=>[key,localStorage.getItem(key)])),legacyKeys);
  assert.deepEqual(observed,records,"Legacy storage changed: "+label);
  console.log("LEGACY_ORIGIN_PRESERVATION "+label+" PASS");
}

async function installFirebaseAuthMock(page) {
  const uid = "brewmap-browser-smoke-user";
  const email = "brewmap-smoke@example.test";
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(JSON.stringify({
    iss: "https://securetoken.google.com/demo-brewmap-next",
    aud: "demo-brewmap-next",
    auth_time: now,
    user_id: uid,
    sub: uid,
    iat: now,
    exp: now + 3600,
    email,
    email_verified: true,
    firebase: { identities: { email: [email] }, sign_in_provider: "password" }
  })).toString("base64url");
  const idToken = "eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0." + payload + ".test-signature";

  await page.route("**/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        localId: uid,
        email,
        displayName: "BrewMap Browser Smoke",
        idToken,
        registered: true,
        refreshToken: "brewmap-browser-smoke-refresh-token",
        expiresIn: "3600"
      })
    });
  });
  await page.route("**/identitytoolkit.googleapis.com/v1/accounts:lookup?*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        users: [{
          localId: uid,
          email,
          emailVerified: true,
          displayName: "BrewMap Browser Smoke",
          providerUserInfo: [{ providerId: "password", federatedId: email, email, rawId: email }],
          lastLoginAt: String(Date.now()),
          createdAt: String(Date.now())
        }]
      })
    });
  });
  await page.route("**/securetoken.googleapis.com/v1/token?*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        access_token: idToken,
        id_token: idToken,
        refresh_token: "brewmap-browser-smoke-refresh-token",
        expires_in: "3600",
        token_type: "Bearer",
        user_id: uid,
        project_id: "demo-brewmap-next"
      })
    });
  });
}

async function signInForBrowserSmoke(page) {
  await page.getByLabel("이메일").fill("brewmap-smoke@example.test");
  await page.getByLabel("비밀번호").fill("test-password-123");
  await page.getByRole("button", { name: "이메일로 로그인" }).click();
  // The closed mobile drawer is deliberately inert and absent from the accessibility tree.
  await page.getByRole("heading", { name: "나의 커피 워크스페이스" }).waitFor({ state: "visible" });
  if(await page.locator(".menu-toggle").isVisible()){
    await page.locator(".menu-toggle").click();
    await page.getByRole("button", { name: "BrewMotion", exact:true }).waitFor({ state: "visible" });
    await page.getByRole("button", { name: "메뉴 닫기" }).click();
  }else await page.getByRole("button", { name: "BrewMotion", exact:true }).waitFor({ state: "visible" });
  await page.waitForFunction(() => document.querySelector(".account-email")?.textContent?.trim() === "brewmap-smoke@example.test");
}

try {
  const desktop = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  desktop.setDefaultTimeout(15000);
  desktop.on("pageerror", error => pageErrors.push(error.message));
  await installFirebaseAuthMock(desktop);
  const desktopLegacy=await seedLegacyStorage(desktop,"desktop");
  await desktop.goto(baseUrl, { waitUntil: "networkidle" });
  await desktop.getByRole("heading", { name: "다시 만나서 반갑습니다." }).waitFor({ state: "visible" });
  await assertLegacyStorage(desktop,desktopLegacy,"desktop-before-login");
  await signInForBrowserSmoke(desktop);
  await assertLegacyStorage(desktop,desktopLegacy,"desktop-after-login");
  // Signed-in home: select a reference bean, change only dose, start guide.
  await desktop.getByRole("heading",{name:"오늘 어떤 커피를 내릴까요?"}).waitFor({state:"visible"});
  await desktop.locator(".qb-bean").first().click();
  await desktop.getByRole("button",{name:"25g",exact:true}).click();
  await desktop.getByRole("button",{name:"추출 안내 시작",exact:true}).click();
  const guide=desktop.getByLabel("빠른 추출 타이머");
  await guide.waitFor({state:"visible"});
  assert.ok(await guide.getByText("현재 목표 누적",{exact:true}).isVisible());
  assert.ok(await guide.getByText("단계 종료 목표",{exact:true}).isVisible());
  assert.ok(await guide.getByRole("progressbar",{name:"계획 물량 진행"}).isVisible());
  assert.ok(await guide.getByRole("button",{name:"소리 꺼짐",exact:true}).isVisible());
  assert.ok(await guide.getByRole("button",{name:"음성 꺼짐",exact:true}).isVisible());
  await guide.getByRole("button",{name:"추출 시작",exact:true}).waitFor({state:"visible"});
  const scene=desktop.locator(".brewmotion-page");
  assert.equal(await scene.locator("[data-preview-water]").innerText(),"0.0 g");
  await desktop.waitForTimeout(1100);
  assert.equal(await guide.locator(".bm-guide-time strong").innerText(),"0:00");
  await guide.getByRole("button",{name:"추출 시작",exact:true}).click();
  const countdown=desktop.getByRole("status",{name:"추출 시작 카운트다운"});
  await countdown.waitFor({state:"visible"});
  assert.equal(await countdown.locator("strong").innerText(),"10");
  await desktop.waitForTimeout(1100);
  assert.equal(await guide.locator(".bm-guide-time strong").innerText(),"0:00");
  await countdown.getByRole("button",{name:"취소",exact:true}).click();
  assert.equal(await countdown.count(),0);
  await guide.getByRole("button",{name:"추출 시작",exact:true}).click();
  await guide.getByRole("button",{name:"안내 일시정지",exact:true}).waitFor({state:"visible",timeout:15000});
  await desktop.waitForFunction(()=>Number(document.querySelector("[data-preview-water]")?.textContent?.split(" ")[0])>0);
  await guide.getByRole("button",{name:"안내 일시정지",exact:true}).click();
  console.log("PREPARATION_COUNTDOWN idle_on_entry=PASS ten_seconds=PASS cancel=PASS start_after_countdown=PASS");
  assert.ok(await guide.getByText(/1단계/).first().isVisible());
  await guide.getByRole("button",{name:"홈으로",exact:true}).click();
  await desktop.getByRole("heading",{name:"오늘 어떤 커피를 내릴까요?"}).waitFor({state:"visible"});
  // The heading may render before the account-scoped preference hydration effect.
  // Wait for the saved selection, then assert it; never change the dose here.
  await desktop.waitForFunction(()=>Array.from(document.querySelectorAll(".qb-dose button")).some(b=>b.textContent?.trim()==="25g"&&b.getAttribute("aria-pressed")==="true")&&!!document.querySelector(".qb-selected"));
  assert.equal(await desktop.getByRole("button",{name:"25g",exact:true}).getAttribute("aria-pressed"),"true");
  assert.ok(await desktop.locator(".qb-selected").isVisible());
  console.log("QUICK_BREW_HOME selection=PASS dose=PASS immediate_guide=PASS return_preferences=PASS");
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

  // Exercise dynamic WebGL using an actual calculated, non-persisted plan.
  await desktop.getByRole("button",{name:"BrewIQ",exact:true}).click();
  await desktop.getByLabel("원두량 (g)",{exact:true}).fill("20");
  await desktop.getByLabel("예측용 드리퍼").selectOption("bluebottle");
  await desktop.getByLabel("접촉수량 (g)",{exact:true}).fill("300");
  await desktop.getByLabel("수온 (°C)",{exact:true}).fill("93");
  await desktop.getByRole("button",{name:"표준 D14 직접 적용"}).click();
  await desktop.getByRole("button",{name:"개인 4단계 참고 계획 적용"}).click();
  await desktop.getByRole("button",{name:"추출 예측 계산"}).click();
  await desktop.getByRole("button",{name:"3D 계획 미리보기"}).click();
  const motion=desktop.getByRole("region",{name:"3D 계획 미리보기"});
  await motion.waitFor({state:"visible"});
  await desktop.waitForFunction(()=>document.querySelector(".brewmotion-state")?.textContent?.includes("실행 중"));
  const seek=async value=>{await motion.getByLabel("미리보기 시간 (초)").fill(String(value));};
  await seek(20);assert.equal(await motion.locator("[data-preview-water]").innerText(),"40.0 g");
  assert.equal(await motion.locator("[data-motion-phase]").getAttribute("data-motion-phase"),"POUR");
  await seek(35);assert.equal(await motion.locator("[data-preview-water]").innerText(),"126.7 g");
  assert.equal(await motion.locator("[data-motion-phase]").getAttribute("data-motion-phase"),"WAIT");
  await seek(145);assert.equal(await motion.locator("[data-motion-phase]").getAttribute("data-motion-phase"),"UNALLOCATED");
  assert.equal(await motion.locator("[data-preview-water]").innerText(),"300.0 g");
  await seek(2);await motion.getByRole("button",{name:"미리보기 재생"}).click();
  await desktop.waitForFunction(()=>Number(document.querySelector('[aria-label="3D 계획 미리보기"] input[type=range]')?.value)>2.2);
  await motion.getByRole("button",{name:"미리보기 일시정지"}).click();
  await seek(100);
  await desktop.waitForFunction(()=>{const c=document.querySelector(".brewmotion-canvas-wrap canvas"),gl=c?.getContext("webgl");return gl&&gl.getError()===0&&document.querySelector(".brewmotion-state")?.textContent?.includes("실행 중");});
  assert.equal(await desktop.locator(".brewmotion-error").count(),0);
  await desktop.screenshot({path:"/tmp/brewmap-react-brewmotion-dynamic.png",fullPage:true});
  console.log("REACT_DYNAMIC_PLAN_PREVIEW actual_webgl=PASS plan_transfer=PASS seek=PASS play_pause=PASS unallocated=PASS local_only=PASS");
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

  // Dedicated Clever WebGL preview uses research timing and valve boundaries only.
  await desktop.getByRole("button",{name:"BrewIQ",exact:true}).click();
  await desktop.getByRole("button",{name:"클레버 연구 예측",exact:true}).click();
  await desktop.getByLabel("침지 시간 (초)",{exact:true}).fill("120");
  await desktop.getByLabel("배수 시간 (초)",{exact:true}).fill("60");
  await desktop.getByRole("button",{name:"클레버 연구 예측 계산"}).click();
  await desktop.getByRole("button",{name:"클레버 3D 미리보기 열기"}).click();
  const clever=desktop.getByRole("region",{name:"클레버 3D 연구 미리보기"});
  await clever.getByText(/3D 준비 완료/).waitFor({state:"visible"});
  const cleverSeek=async value=>{await clever.getByLabel("미리보기 경과 시간 (초)").fill(String(value));};
  await cleverSeek(119.9);assert.ok(await clever.getByText("침지 · 닫힘",{exact:true}).isVisible());
  await cleverSeek(120);assert.ok(await clever.getByText("배수 · 열림",{exact:true}).isVisible());
  await cleverSeek(150);
  const cleverCanvas=clever.locator("canvas");
  await cleverCanvas.scrollIntoViewIfNeeded();
  try {
    // Inspect the exact located canvas from Node rather than using an injected page wait.
    // Diagnostics on both prior failures showed renderedTime=150 and glError=0.
    const deadline=Date.now()+30000;
    let rendered=null;
    do {
      rendered=await cleverCanvas.getAttribute("data-rendered-time");
      if(rendered==="150")break;
      await new Promise(resolve=>setTimeout(resolve,100));
    }while(Date.now()<deadline);
    assert.equal(rendered,"150","Clever drawdown frame must actually be rendered");
  } catch(error) {
    console.log("CLEVER_RENDER_DIAGNOSTIC",await clever.innerText(),await cleverCanvas.evaluate(c=>({renderedTime:c.dataset.renderedTime,width:c.width,height:c.height,contextLost:c.getContext("webgl")?.isContextLost(),error:c.getContext("webgl")?.getError()})));
    throw error;
  }
  const cleverGl=await cleverCanvas.evaluate(c=>{const gl=c.getContext("webgl");return {width:c.width,height:c.height,healthy:!!gl&&!gl.isContextLost(),error:gl?.getError()??-1};});
  assert.ok(cleverGl.width>0&&cleverGl.height>0&&cleverGl.healthy,JSON.stringify(cleverGl));
  assert.equal(cleverGl.error,0);
  assert.equal(await clever.getByRole("alert").count(),0);
  await cleverSeek(180);assert.ok(await clever.getByText("완료 · 열림",{exact:true}).isVisible());
  await desktop.getByRole("button",{name:"3D 미리보기 닫기"}).click();
  assert.equal(await desktop.locator('canvas[aria-label="클레버 밸브 및 침지 3D 장면"]').count(),0);
  console.log("CLEVER_LOCAL_WEBGL actual_webgl=PASS valve_boundary=PASS drain_seek=PASS dispose=PASS local_only=PASS");

  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true
  });
  mobile.setDefaultTimeout(15000);
  mobile.on("pageerror", error => pageErrors.push(error.message));
  await installFirebaseAuthMock(mobile);
  const mobileLegacy=await seedLegacyStorage(mobile,"mobile");
  await mobile.goto(baseUrl, { waitUntil: "networkidle" });
  await mobile.getByRole("heading", { name: "다시 만나서 반갑습니다." }).waitFor({ state: "visible" });
  await assertLegacyStorage(mobile,mobileLegacy,"mobile-before-login");
  await signInForBrowserSmoke(mobile);
  await assertLegacyStorage(mobile,mobileLegacy,"mobile-after-login");
  await mobile.getByRole("heading",{name:"오늘 어떤 커피를 내릴까요?"}).waitFor({state:"visible"});
  const toggle=mobile.locator(".menu-toggle");
  await toggle.click();
  await mobile.getByRole("dialog",{name:"BrewMap 주 메뉴"}).waitFor({state:"visible"});
  assert.equal(await toggle.getAttribute("aria-expanded"),"true");
  assert.equal(await mobile.locator(".main-area").getAttribute("inert"),"");
  await mobile.getByRole("button",{name:"메뉴 닫기"}).click();
  assert.equal(await toggle.getAttribute("aria-expanded"),"false");
  await toggle.click();await mobile.keyboard.press("Escape");
  assert.equal(await toggle.getAttribute("aria-expanded"),"false");
  await mobile.getByRole("group",{name:"원두 보기"}).getByRole("button",{name:"전체",exact:true}).click();
  const initialCount=await mobile.locator(".qb-bean").count();
  const more=mobile.getByRole("button",{name:/원두 더 보기/});
  if(await more.count()){await more.click();assert.ok(await mobile.locator(".qb-bean").count()>initialCount);}
  await mobile.getByRole("searchbox").fill("BrewMap test no matching bean");
  assert.ok(await mobile.getByText("일치하는 원두가 없습니다.",{exact:true}).isVisible());
  await mobile.getByRole("button",{name:"지우기",exact:true}).click();
  await mobile.locator(".qb-bean").first().click();
  const startButton=mobile.getByRole("button",{name:"추출 안내 시작",exact:true});
  await startButton.scrollIntoViewIfNeeded();
  const homeFit=await mobile.locator(".qb-home").evaluate(e=>({width:e.clientWidth,scroll:e.scrollWidth}));
  assert.ok(homeFit.scroll<=homeFit.width+2,"Quick home must not overflow horizontally: "+JSON.stringify(homeFit));
  assert.ok((await startButton.boundingBox()).height>=44);
  const dose=mobile.getByLabel("직접 입력 (g)",{exact:true});
  await dose.focus();
  assert.equal(await mobile.locator(".qb-start").evaluate(e=>getComputedStyle(e).position),"static");
  await dose.blur();
  assert.equal(await mobile.locator(".qb-start").evaluate(e=>getComputedStyle(e).position),"fixed");
  console.log("RELEASE_UI drawer_dismiss=PASS search_and_more=PASS dock_input_focus=PASS");
  // Real mobile viewport: BrewIQ basic input, optional research, compact stage table.
  await mobile.getByRole("button",{name:"상세 수정·예측",exact:true}).click();
  const iq=mobile.locator(".iq-workspace");
  await iq.waitFor({state:"visible"});
  const grid=iq.locator(".iq-core .iq-input-grid");
  assert.equal((await grid.evaluate(e=>getComputedStyle(e).gridTemplateColumns)).split(" ").length,2);
  assert.ok(!(await iq.getByLabel("접촉수량 슬라이더 (g)").count()));
  const fit=await iq.evaluate(e=>({width:e.clientWidth,scroll:e.scrollWidth,formHeight:e.querySelector(".iq-form").getBoundingClientRect().height}));
  assert.ok(fit.scroll<=fit.width+2,"BrewIQ must not overflow horizontally: "+JSON.stringify(fit));
  assert.ok(fit.formHeight<1500,"Compact basic form exceeded height budget: "+JSON.stringify(fit));
  await iq.getByRole("button",{name:"단계 편집 열기"}).click();
  const stage=iq.getByRole("table",{name:"단계별 추출 조건"});
  assert.ok(await stage.isVisible());
  const water=await iq.getByLabel("접촉수량 (g)",{exact:true}).inputValue();
  await iq.getByRole("button",{name:"상세 연구",exact:true}).click();
  await iq.getByRole("button",{name:"기본 추출",exact:true}).click();
  assert.equal(await iq.getByLabel("접촉수량 (g)",{exact:true}).inputValue(),water);
  await iq.getByRole("button",{name:"추출 예측 계산",exact:true}).click();
  await iq.getByRole("heading",{name:"분석 결과",exact:true}).waitFor({state:"visible"});
  await mobile.screenshot({path:"/tmp/brewmap-react-brewiq-mobile.png",fullPage:true});
  console.log("BREWIQ_COMPACT mobile_two_columns=PASS stage_table=PASS mode_retention=PASS no_overflow=PASS basic_form_height="+fit.formHeight);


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

  await assertLegacyStorage(mobile,mobileLegacy,"mobile-after-quick-brew-iq-motion");
  await assertLegacyStorage(desktop,desktopLegacy,"desktop-after-guide-iq-motion");
  await desktop.reload({ waitUntil: "networkidle" });
  await desktop.getByRole("button", { name: "BrewMotion" }).waitFor({ state: "visible" });
  await assertLegacyStorage(desktop,desktopLegacy,"desktop-after-signed-in-reload");
  await desktop.getByRole("button", { name: "로그아웃" }).click();
  await desktop.getByRole("button", { name: "이메일로 로그인" }).waitFor({ state: "visible" });
  await desktop.getByRole("heading", { name: "다시 만나서 반갑습니다." }).waitFor({ state: "visible" });
  await desktop.waitForFunction(() => !document.querySelector(".account-email"));
  await desktop.screenshot({ path: "/tmp/brewmap-react-login-desktop.png", fullPage: true });

  // Logout must persist across a full reload; protected workspace must not reappear.
  await desktop.reload({ waitUntil: "networkidle" });
  await desktop.getByRole("heading", { name: "다시 만나서 반갑습니다." }).waitFor({ state: "visible" });
  assert.equal(await desktop.getByRole("button", { name: "로그아웃" }).count(), 0, "logout action must not remain visible after logout");
  assert.equal(await desktop.getByRole("heading", { name: "나의 커피 워크스페이스" }).count(), 0, "protected workspace must not render after logout");
  await assertLegacyStorage(desktop,desktopLegacy,"desktop-after-logout-and-reload");
  assert.deepEqual(pageErrors, [], "React BrewMotion browser session must not throw uncaught errors");
  console.log(JSON.stringify({ desktopState, mobileState, reentryState, pageErrors, result: "PASS" }, null, 2));
} finally {
  await browser.close();
}
