import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const previewUrl = new URL("../../../public/local-actor-backup-preview.html", import.meta.url);
const indexUrl = new URL("../../../public/index.html", import.meta.url);

test("isolated app shell wires the real browser Local Actor Store to window.localStorage", async () => {
  const html = await readFile(previewUrl, "utf8");
  assert.match(html, /from "\.\/modules\/local-actor-store\.mjs"/);
  assert.match(html, /createLocalActorStore\(\{ storage: window\.localStorage \}\)/);
  assert.match(html, /localActorStore\.getCurrent\(\)/);
  assert.match(html, /localActorStore\.getOrCreate/);
});

test("app shell calls Local Actor exportSnapshot through the Backup V2 package creator", async () => {
  const html = await readFile(previewUrl, "utf8");
  assert.match(html, /from "\.\/modules\/backup-v2-client\.mjs"/);
  assert.match(html, /createBackupPackageV2/);
  assert.match(html, /createBackupPackageV2\(\{\s*localActorStore,/);
  assert.match(html, /localActorStore,\s*recordsByCollection:\s*\{\}/);
  assert.match(html, /verifyBackupPackage\(currentBackupPackage\)/);
  assert.match(html, /file_checksum/);
});

test("restore UI verifies and dry-runs the full package before enabling Local Actor apply", async () => {
  const html = await readFile(previewUrl, "utf8");
  assert.match(html, /verifyBackupPackage\(parsed\)/);
  assert.match(html, /restoreBackupDryRun\(/);
  assert.match(html, /applyRestoreButton\.disabled = false/);
  assert.match(html, /restoreBackupClientState\(/);
  assert.match(html, /DOMAIN_RECORD_REPOSITORY_NOT_CONNECTED/);
});

test("preview uses safe text APIs and contains no destructive storage reset or cloud write", async () => {
  const html = await readFile(previewUrl, "utf8");
  assert.doesNotMatch(html, /innerHTML|outerHTML/);
  assert.doesNotMatch(html, /localStorage\.clear\(|localStorage\.removeItem\(/);
  assert.doesNotMatch(html, /firebase\.firestore|firebase\.auth|\.setDoc\(|\.addDoc\(/);
  assert.match(html, /Local Actor ID를 덮어쓰지 않습니다/);
  assert.match(html, /기존 Hosting 시작 페이지와 v1\.655 저장 데이터에는 연결하지 않습니다/);
});

test("existing public/index.html remains independent from the isolated Backup V2 preview", async () => {
  const [html,indexHtml] = await Promise.all([
    readFile(previewUrl,"utf8"),
    readFile(indexUrl,"utf8")
  ]);
  assert.match(html, /비운영 미리보기/);
  assert.doesNotMatch(indexHtml, /local-actor-backup-preview\.html/);
  assert.doesNotMatch(indexHtml, /backup-v2-client\.mjs/);
});
