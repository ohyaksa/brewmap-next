import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const previewUrl = new URL("../../../public/local-actor-preview.html", import.meta.url);

test("browser preview wires the canonical Local Actor store to window.localStorage", async () => {
  const html = await readFile(previewUrl, "utf8");
  assert.match(html, /from "\.\/modules\/local-actor-store\.mjs"/);
  assert.match(html, /createLocalActorStore\(\{ storage: window\.localStorage \}\)/);
  assert.match(html, /store\.getCurrent\(\)/);
  assert.match(html, /store\.getOrCreate\(\{ displayName \}\)/);
});

test("browser preview keeps identity internals off-screen and uses safe text rendering", async () => {
  const html = await readFile(previewUrl, "utf8");
  assert.doesNotMatch(html, /local_actor_id|owner_user_id|auth_uid|idToken/i);
  assert.match(html, /profileName\.textContent/);
  assert.doesNotMatch(html, /innerHTML|outerHTML/);
});

test("browser preview does not delete or clear existing Local Actor or legacy storage", async () => {
  const html = await readFile(previewUrl, "utf8");
  assert.doesNotMatch(html, /localStorage\.clear\(|localStorage\.removeItem\(/);
  assert.match(html, /자동으로 덮어쓰지 않습니다/);
  assert.match(html, /기존 데이터를 보존했습니다/);
});

test("browser preview is isolated from cloud linking and leaves the existing Hosting home page untouched", async () => {
  const html = await readFile(previewUrl, "utf8");
  const indexUrl = new URL("../../../public/index.html", import.meta.url);
  const indexHtml = await readFile(indexUrl, "utf8");
  assert.match(html, /클라우드 저장/);
  assert.match(html, /계정 연결/);
  assert.doesNotMatch(indexHtml, /local-actor-preview\.html/);
});
