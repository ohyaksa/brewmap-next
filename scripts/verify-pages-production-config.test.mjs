import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const script=fileURLToPath(new URL("./verify-pages-production-config.mjs",import.meta.url));
// Deliberately synthetic format-valid fixture, never published and never used for network requests.
const cfg={API_KEY:"AIza"+"X".repeat(35),AUTH_DOMAIN:"brewmap-next.firebaseapp.com",PROJECT_ID:"brewmap-next",STORAGE_BUCKET:"brewmap-next.appspot.com",MESSAGING_SENDER_ID:"111111111111",APP_ID:"1:111111111111:web:syntheticfixture"};
const env=Object.fromEntries(Object.entries(cfg).map(([k,v])=>["VITE_FIREBASE_"+k,v]));
function run(mode,overrides={},cwd=process.cwd()){return spawnSync(process.execPath,[script,mode],{cwd,encoding:"utf8",env:{...env,...overrides}});}
test("production config accepts complete canonical shape; missing, demo and inconsistent values fail closed",()=>{
 assert.equal(run("--env").status,0);
 for(const [key,value] of [["API_KEY",""],["API_KEY","browser-smoke-only-api-key"],["PROJECT_ID","demo-brewmap-next"],["AUTH_DOMAIN","demo-brewmap-next.firebaseapp.com"],["APP_ID","1:999:web:wrong"],["STORAGE_BUCKET","demo-brewmap-next.appspot.com"]]){
  const result=run("--env",{["VITE_FIREBASE_"+key]:value});assert.notEqual(result.status,0,key);
 }
});
test("production artifact requires config, correct base and no test-only token",()=>{
 const dir=mkdtempSync(join(tmpdir(),"bm-pages-verify-"));
 try{
  mkdirSync(join(dir,"dist","assets"),{recursive:true});
  const html=join(dir,"dist","index.html"),js=join(dir,"dist","assets","index.js");
  writeFileSync(html,'<script src="/brewmap-next/assets/index.js"></script>');
  writeFileSync(js,JSON.stringify(cfg));assert.equal(run("--bundle",{},dir).status,0);
  writeFileSync(js,JSON.stringify({...cfg,APP_ID:"wrong"}));assert.notEqual(run("--bundle",{},dir).status,0);
  writeFileSync(js,JSON.stringify(cfg)+" browser-smoke-only-api-key");assert.notEqual(run("--bundle",{},dir).status,0);
  writeFileSync(js,JSON.stringify(cfg));writeFileSync(html,'<script src="/assets/index.js"></script>');assert.notEqual(run("--bundle",{},dir).status,0);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
