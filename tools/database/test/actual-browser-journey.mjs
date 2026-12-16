// Browser seam for the existing real Emulator service, not a deployed server.
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import {resolve} from "node:path";
import {readFile} from "node:fs/promises";
import {createServer} from "vite";
import react from "@vitejs/plugin-react";
import {chromium,expect} from "@playwright/test";
import {testRuntimeOrigin} from "./isolated-brew-http-port.mjs";
const root=fileURLToPath(new URL("../../../",import.meta.url));
export async function openActualBrowserJourney({account,fetchPort,integrityFetch,advanceClock}){
 const ah=process.env.FIREBASE_AUTH_EMULATOR_HOST,fh=process.env.FIRESTORE_EMULATOR_HOST,loop=/^(127\.0\.0\.1|localhost):\d+$/;
 assert.equal(process.env.GCLOUD_PROJECT,"demo-brewmap-next");assert.ok(loop.test(ah??"")&&loop.test(fh??""));
 const env={VITE_BREWMAP_DEMO_EMULATOR:"true",VITE_BREWMAP_RUNTIME_UI_ENABLED:"true",VITE_BREWMAP_RUNTIME_API_URL:testRuntimeOrigin,VITE_BREWMAP_LIBRARY_SCREEN_ENABLED:"true"};
 const previous=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
 let vite,browser,context;
 const restore=()=>{for(const [k,v] of Object.entries(previous)){if(v===undefined)delete process.env[k];else process.env[k]=v;}};
 const close=async()=>{try{await browser?.close();}finally{try{await vite?.close();}finally{restore();}}};
 try{
  Object.assign(process.env,env);
  vite=await createServer({root,configFile:false,mode:"development",base:"/brewmap-next/",define:{__APP_VERSION__:JSON.stringify("isolated"),__BUILD_DATETIME__:JSON.stringify("isolated")},plugins:[{
   name:"isolated-owner-library-test-origin",enforce:"pre",apply:"serve",
   async load(id){
    // Read exact original TSX before React or Vite transforms it. Scope to
    // this loopback dev server and this one source module, never a build.
    const modules={
     "src/features/brewlog/OwnerLibraryPanel.tsx":[/\bconst\s+endpoint\s*=\s*["']https:\/\/brewmap-runtime\.ohchanwuk\.workers\.dev["']\s*;/g,"const endpoint="+JSON.stringify(testRuntimeOrigin)+";"],
     "src/features/slice1/productionScreenRepository.ts":[/\bconst\s+ENDPOINT\s*=\s*["']https:\/\/brewmap-runtime\.ohchanwuk\.workers\.dev["']\s*;/g,"const ENDPOINT="+JSON.stringify(testRuntimeOrigin)+";"],
     "src/features/slice1/Slice1RuntimeProvider.tsx":[/const production=!firebaseDemoEmulatorEnabled&&productionScreenEnabled\(\);/g,"const production=productionScreenEnabled();"],
     "src/features/brewmotion/ActualBrewStartPanel.tsx":[/uid&&auth&&base&&onOpen&&!firebaseDemoEmulatorEnabled/g,"uid&&auth&&base&&onOpen"]
    };
    const filename=id.split("?")[0];
    const entry=Object.entries(modules).find(([p])=>filename===resolve(root,p));if(!entry)return null;
    const [anchor,replacement]=entry[1],code=await readFile(filename,"utf8");
    assert.equal([...code.matchAll(anchor)].length,1,"isolated test anchor changed: "+entry[0]);
    return {code:code.replace(anchor,replacement),map:null};
   }
  },react()],publicDir:root+"public/brewmotion",server:{host:"127.0.0.1",port:0,strictPort:true},resolve:{dedupe:["react","react-dom","firebase","@firebase/app","@firebase/auth"]}});
  await vite.listen();const address=vite.httpServer.address();assert.ok(address&&typeof address==="object");const origin="http://127.0.0.1:"+address.port;
  const prepared=await vite.transformRequest("/src/features/brewlog/OwnerLibraryPanel.tsx");
  assert.ok(prepared?.code.includes(testRuntimeOrigin)&&!prepared.code.includes("https://brewmap-runtime.ohchanwuk.workers.dev"),"isolated owner library module not prepared");
  const repoPrepared=await vite.transformRequest("/src/features/slice1/productionScreenRepository.ts");
  assert.ok(repoPrepared?.code.includes(testRuntimeOrigin)&&!repoPrepared.code.includes("https://brewmap-runtime.ohchanwuk.workers.dev"));
  await vite.transformRequest("/src/features/slice1/Slice1RuntimeProvider.tsx");await vite.transformRequest("/src/features/brewmotion/ActualBrewStartPanel.tsx");
  console.log("ACTUAL_BROWSER_MODULE_PREFLIGHT owner_library_origin=ISOLATED");
  browser=await chromium.launch({headless:true,args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
  context=await browser.newContext({viewport:{width:412,height:915},isMobile:true,hasTouch:true,serviceWorkers:"block"});
  const permitted=new Set([origin,"http://127.0.0.1:9099","http://127.0.0.1:8080"]);
  let result=null,lostCalculation=false;const blocked=[],errors=[],libraryReads=[];let mixedReads=0;
  await context.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin===testRuntimeOrigin){
    const headers={"access-control-allow-origin":origin,"access-control-allow-methods":"GET, POST, OPTIONS","access-control-allow-headers":"authorization, content-type, accept","cache-control":"no-store"};
    if(req.method()==="OPTIONS")return route.fulfill({status:204,headers,body:""});
    const init={method:req.method(),headers:await req.allHeaders(),...(req.method()==="POST"?{body:req.postData()??""}:{})};
    const mixed=u.pathname==="/v1/library-integrity/correction/read-mixed";
    const res=await (mixed?integrityFetch:fetchPort)(req.url(),init);
    if(mixed){assert.equal(res.status,200,"coherent mixed snapshot");mixedReads++;}
    if(u.pathname==="/v1/library"){const data=await res.clone().json();const entry={kind:u.searchParams.get("kind"),status:res.status,count:Array.isArray(data.records)?data.records.length:null,forms:Array.isArray(data.records)?data.records.filter(r=>r.form!=null).length:null};libraryReads.push(entry);console.log("ISOLATED_BROWSER_LIBRARY_RESPONSE",JSON.stringify(entry));}
    if(req.method()==="POST"&&u.pathname==="/v1/brewiq/calculations"&&!lostCalculation){assert.equal(res.status,200);lostCalculation=true;return route.abort("failed");}
    if(req.method()==="POST"&&u.pathname.endsWith("/results")&&res.ok)result=res.clone();
    return route.fulfill({status:res.status,headers:{...Object.fromEntries(res.headers),...headers},body:await res.text()});
   }
   if(permitted.has(u.origin))return route.continue();
   blocked.push(u.origin);return route.abort();
  });
  const page=await context.newPage();page.on("pageerror",e=>{errors.push(e.message);console.error("ISOLATED_BROWSER_PAGE_ERROR",e.message);});
  const entryResponse=await page.goto(origin+"/brewmap-next/tools/database/test/actual-browser-entry.html");assert.ok(entryResponse?.ok(),"isolated browser entry unavailable");
  await page.getByLabel("시험 이메일").fill(account.email);await page.getByLabel("시험 비밀번호").fill("Demo-only-123!");await page.getByRole("button",{name:"시험 로그인",exact:true}).click();
  await expect(page.getByTestId("test-uid")).toHaveText(account.localId,{timeout:20000});
  const key="brewmap.runtime.v1:"+encodeURIComponent(account.localId)+":start";
  return {close,async begin({recipeName,purchaseIds}){
   try{await expect(page.getByTestId("test-repository-ready")).toHaveText("READY",{timeout:20000});
    await page.getByRole("button",{name:"메뉴 열기"}).click();
    await page.getByRole("button",{name:"추출 레시피",exact:true}).click();
    await expect(page.locator(".recipe-row").filter({hasText:recipeName})).toHaveCount(1,{timeout:20000});
   }catch(e){console.error("ISOLATED_BROWSER_LIBRARY_FAILURE",JSON.stringify({state:await page.getByTestId("test-repository-ready").textContent().catch(()=>null),alerts:await page.getByRole("alert").allTextContents(),libraryReads,errors}));throw e;}
   await page.locator(".recipe-row").filter({hasText:recipeName}).click();
   await page.getByRole("button",{name:"현재 버전으로 BrewIQ 분석",exact:true}).click();
   await page.getByLabel("원두량 (g)",{exact:true}).fill("20");
   await page.getByLabel("접촉수량 (g)",{exact:true}).fill("300");
   // Use the same wrapped-select locator as the existing passing browser journey.
   await page.getByLabel("예측용 드리퍼").selectOption("bluebottle");
   await page.getByLabel("수온 (°C)",{exact:true}).fill("93");
   await page.getByLabel("바이패스 물량 (g)").fill("0");
   // Explicit edited plan; do not rely on a projected source time or silently ignored preset error.
   await page.getByLabel("전체 추출시간 (초)",{exact:true}).fill("150");
   await page.getByRole("button",{name:"표준 D14 직접 적용",exact:true}).click();
   await page.getByRole("button",{name:"개인 4단계 참고 계획 적용",exact:true}).click();
   await expect(page.getByRole("table",{name:"단계별 추출 조건",exact:true})).toBeVisible();
   await expect(page.getByText("총 300g / 140초 · 미배정 시간 10초",{exact:true})).toBeVisible();
   // Select the actual stable option value, then verify controlled input and preview.
   const grindSelect=page.locator(".iq-plan select");
   await expect(grindSelect).toHaveCount(1);
   await grindSelect.selectOption("standard_d");
   await expect(grindSelect).toHaveValue("standard_d");
   const grindInput=page.locator(".iq-plan label").filter({hasText:"BrewMap 표준 D"}).locator("input");
   await grindInput.fill("14");
   await expect(grindInput).toHaveValue("14");
   await expect(page.locator(".iq-plan").getByText(/표준입자도: D14 \(raw D 14\)/)).toBeVisible();
   await page.getByRole("button",{name:"실제 구매 원두로 추출 계획",exact:true}).click();
   await page.getByLabel("1번 구매 원두",{exact:true}).selectOption(purchaseIds[0],{timeout:20000});
   await page.getByLabel("1번 계획 중량 (g)",{exact:true}).fill("15");
   await page.getByRole("button",{name:"구매 원두 추가",exact:true}).click();
   await page.getByLabel("2번 구매 원두",{exact:true}).selectOption(purchaseIds[1]);
   await page.getByLabel("2번 계획 중량 (g)",{exact:true}).fill("5");
   await expect(page.getByText("합계 20.0g · 100%",{exact:true})).toBeVisible();
   await page.getByRole("button",{name:"추출 예측 계산",exact:true}).click();
   await expect(page.getByRole("heading",{name:"분석 결과",exact:true})).toBeVisible();
   const reviewed=page.getByText("검증한 추출 계획 (비저장)",{exact:true}).locator("..");
   await expect(reviewed).toContainText("표준입자도: D14 · 단계 4개");
   const actualDevice=page.locator(".data-panel label").filter({hasText:"실제 드리퍼"}).locator("select");
   await expect(actualDevice).toHaveValue("DEV-BLUE-BOTTLE-DRIPPER");
   const confirm=page.getByRole("button",{name:"확정 계획 저장 및 실제 추출 준비",exact:true});
   try{await expect(confirm).toBeEnabled();}catch(e){
    const panel=page.locator(".data-panel").filter({has:confirm});
    console.error("ISOLATED_BROWSER_START_BLOCKED",JSON.stringify({panel:await panel.innerText().catch(()=>null),device:await page.getByLabel("실제 드리퍼",{exact:true}).inputValue().catch(()=>null),alerts:await page.getByRole("alert").allTextContents(),journalPresent:await page.evaluate(k=>localStorage.getItem(k)!==null,key),webLocks:await page.evaluate(()=>typeof navigator.locks?.request==="function"),errors}));throw e;
   }
   await confirm.click();
   await expect(page.getByRole("button",{name:"이전 추출 복구",exact:true})).toBeEnabled({timeout:20000});
   assert.equal(lostCalculation,true);assert.ok(mixedReads>=2,"coherent selection and fresh pre-start verification");
   assert.ok(libraryReads.every(e=>!["purchases","inventoryPurchases","inventoryUsage"].includes(e.kind)),"no raw purchase or inventory fallback");
   const journal=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)||"null"),key);
   assert.equal(journal?.uid,account.localId);assert.equal(journal.phase,"PREPARED");
   console.log("ACTUAL_BROWSER_SELECTED_PLAN actual_app=PASS coherent_purchase_read=PASS saved_recipe=PASS purchase_blend=PASS edited_prediction=PASS fresh_start=PASS lost_response_journal=PASS");
   return journal;
  },async recover(start){
   await page.getByRole("button",{name:"이전 추출 복구",exact:true}).click();
   await expect(page.getByRole("heading",{name:"실제 추출 · 서버 확인"})).toBeVisible();
   await expect(page.getByText("Session "+start.receipt.sessionId,{exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"실제 추출 시작",exact:true})).toBeEnabled({timeout:20000});
  const canvas=page.locator(".brewmotion-page .brewmotion-canvas-wrap > canvas");
  await expect(canvas).toHaveCount(1);
  await expect(canvas).toBeVisible();
  // OrbitCameraController.mount changes the accessible name; require the actual
  // mounted camera/renderer instead of the initial JSX aria-label.
  await expect(canvas).toHaveAttribute("aria-label","3D 장면 회전: 드래그, 확대/축소: 휠, 키보드 방향키");
  assert.equal(await canvas.evaluate(c=>{const gl=c.getContext("webgl");return !!gl&&!gl.isContextLost()&&gl.drawingBufferWidth>0&&gl.drawingBufferHeight>0;}),true);
  console.log("ACTUAL_BROWSER_READY auth=PASS server_session=PASS webgl_context=PASS");
  },async runTimer(){
   await page.getByRole("button",{name:"실제 추출 시작",exact:true}).click();
   await expect(page.getByRole("status",{name:"추출 시작 카운트다운"})).toBeVisible();
   await expect(page.getByText(/서버 상태: RUNNING/)).toBeVisible({timeout:20000});
   advanceClock(1000);await page.getByRole("button",{name:"일시정지",exact:true}).click();
   await expect(page.getByText(/서버 상태: PAUSED/)).toBeVisible();
   await page.getByRole("button",{name:"재개",exact:true}).click();
   await expect(page.getByText(/서버 상태: RUNNING/)).toBeVisible();
   advanceClock(1000);await page.getByRole("button",{name:"추출 종료",exact:true}).click();
   await expect(page.getByText(/서버 상태: STOPPED/)).toBeVisible();
  },async submit(input){
   for(const r of input.stageObservations){
    for(const [k,label] of [["amountG","실제 주입량 (g)"],["pourS","실제 붓기 (초)"],["waitS","실제 대기 (초)"]])if(r[k]!==null)await page.getByLabel(r.sequence+"단계 "+label,{exact:true}).fill(String(r[k]));
   }
   const save=page.getByRole("button",{name:"실측 결과 및 관능평가 저장",exact:true});
   await expect(save).toBeDisabled();await page.getByRole("button",{name:"실측 단계 기기에 저장",exact:true}).click();
   await expect(page.getByText("기기 단계 기록 저장 완료 · 최종 결과 저장 시 서버에 포함",{exact:true})).toBeVisible();
   for(const [k,label] of [["doseG","실제 원두량 (g)"],["contactWaterG","실제 접촉수량 (g)"],["bypassWaterG","실제 바이패스 (g)"],["beverageG","최종 음료 중량 (g)"],["tdsPercent","최종 음료 실측 TDS (%)"]])if(input[k]!==null)await page.getByLabel(label,{exact:true}).fill(String(input[k]));
   for(const [k,label] of [["acidity","산미"],["sweetness","단맛"],["bitterness","쓴맛"],["body","바디"],["balance","밸런스"],["overall_rating","종합 평가"]])if(input.scores[k]!==null)await page.getByLabel(label+" (0~5, 0.1 단위)",{exact:true}).fill(String(input.scores[k]));
   await page.getByLabel("메모",{exact:true}).fill(input.memo);await expect(save).toBeEnabled();await save.click();
   await expect(page.getByText("측정 기록 저장 완료 · 단계별 실측 저장 완료 · 관능평가 저장 완료",{exact:true})).toBeVisible({timeout:20000});
   await expect(page.getByText("실측 기반 계산 EY 19.60%",{exact:true})).toBeVisible();
   assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),null);assert.ok(result);assert.deepEqual(errors,[]);
   // Every non-allowlisted request is aborted. No operational origin is allowed.
   assert.ok(blocked.every(o=>!permitted.has(o)&&o!==testRuntimeOrigin));
   return result;
  },async verifyReadback(){
   await page.getByRole("button",{name:"추출 기록 열기",exact:true}).click();
   const panel=page.locator(".bm-owner-library");await expect(panel.getByRole("heading",{name:"서버 저장 추출 결과"})).toBeVisible();
   await panel.getByRole("button",{name:"조회",exact:true}).click();
   const row=panel.locator("details.recipe-detail").filter({has:page.locator("summary",{hasText:/^블렌딩$/})});
   await expect(row).toHaveCount(1,{timeout:20000});
   await row.locator("summary").first().click();
   await expect(row.locator(".recipe-metrics")).toContainText("19.6 %");
   await expect(row.locator(".recipe-metrics")).toContainText("1.4 %");
   await row.getByText("서버 저장 단계별 실측",{exact:true}).click();
   await expect(row.getByText(/1단계 · 주입 39.8g/)).toBeVisible();
   await expect(row.getByText(/3단계 .* 대기 미측정초/)).toBeVisible();
   await expect(row.getByText(/합계 300.0g · 미측정초/)).toBeVisible();
   assert.deepEqual(errors,[]);
   console.log("ACTUAL_BROWSER_LIBRARY owner_result=PASS tds_ey=PASS partial_stage_readback=PASS");
  }};
 }catch(e){await close();throw e;}
}
