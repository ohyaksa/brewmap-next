import {test,expect} from "@playwright/test";
import {randomBytes} from "node:crypto";

// Fixture creation/deletion only against the existing loopback Auth Emulator.
// No identity Crosswalk or Actor is seeded: authentication alone must not
// enable writes. The browser still uses the existing demo owner gate.
test("Pixel 7 member ID login authenticates via isolated alias without granting data access",async({page,request})=>{
 const id="m"+randomBytes(3).toString("hex"),pwd="123456";
 const alias="id-"+Buffer.from(id,"utf8").toString("hex")+"@brewmap.local";
 const api="http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:";
 const seeded=await request.post(api+"signUp?key=demo-api-key",{data:{email:alias,password:pwd,returnSecureToken:true}});
 expect(seeded.ok()).toBe(true);
 const {localId,idToken}=await seeded.json();
 try{
  await page.goto("/brewmap-next/");
  await page.getByLabel("회원 사용자 ID",{exact:true}).fill(id.toUpperCase());
  await page.getByLabel("회원 비밀번호",{exact:true}).fill(pwd);
  await page.getByRole("button",{name:"회원 ID 로그인",exact:true}).click();
  await expect(page.getByText("인증 UID: "+localId,{exact:true})).toBeVisible();
  await expect(page.getByText(alias,{exact:true})).toHaveCount(0);
  await page.getByRole("button",{name:"메뉴 열기"}).click();
  await page.getByRole("button",{name:"원두 관리",exact:true}).click();
  await expect(page.getByRole("button",{name:"원두 마스터 저장"})).toBeDisabled();
  await page.reload();
  await expect(page.getByText("인증 UID: "+localId,{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"로그아웃",exact:true}).click();
  await expect(page.getByLabel("회원 사용자 ID",{exact:true})).toBeVisible();
 }finally{
  const deleted=await request.post(api+"delete?key=demo-api-key",{data:{idToken}});
  expect(deleted.ok()).toBe(true);
 }
});
