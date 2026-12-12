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

test("optional operational endpoint flags default off; exact designated destinations only",()=>{
 const bootstrap="https://brewmap-first-account-bootstrap.ohchanwuk.workers.dev/v1/bootstrap/existing-google",runtime="https://brewmap-runtime.ohchanwuk.workers.dev";
 assert.equal(run("--env",{VITE_BREWMAP_RUNTIME_UI_ENABLED:"false"}).status,0);
 assert.equal(run("--env",{VITE_BREWMAP_BOOTSTRAP_URL:bootstrap}).status,0);
 assert.equal(run("--env",{VITE_BREWMAP_RUNTIME_UI_ENABLED:"true",VITE_BREWMAP_RUNTIME_API_URL:runtime}).status,0);
 for(const overrides of [{VITE_BREWMAP_BOOTSTRAP_URL:bootstrap+"?x=1"},{VITE_BREWMAP_BOOTSTRAP_URL:"https://unreviewed.example/v1/bootstrap/existing-google"},{VITE_BREWMAP_RUNTIME_UI_ENABLED:"TRUE"},{VITE_BREWMAP_RUNTIME_UI_ENABLED:"true"},{VITE_BREWMAP_RUNTIME_UI_ENABLED:"true",VITE_BREWMAP_RUNTIME_API_URL:"https://unreviewed.example"},{VITE_BREWMAP_RUNTIME_UI_ENABLED:"false",VITE_BREWMAP_RUNTIME_API_URL:runtime}])assert.notEqual(run("--env",overrides).status,0);
});

test("production library screen cannot be enabled without the verified runtime endpoint",()=>{
 const runtime="https://brewmap-runtime.ohchanwuk.workers.dev";
 assert.notEqual(run("--env",{VITE_BREWMAP_LIBRARY_SCREEN_ENABLED:"true"}).status,0);
 assert.notEqual(run("--env",{VITE_BREWMAP_LIBRARY_SCREEN_ENABLED:"yes"}).status,0);
 assert.equal(run("--env",{VITE_BREWMAP_LIBRARY_SCREEN_ENABLED:"true",VITE_BREWMAP_RUNTIME_UI_ENABLED:"true",VITE_BREWMAP_RUNTIME_API_URL:runtime}).status,0);
});

test("account-only production UI flag is independent of shared runtime and requires the designated endpoint in the bundle",()=>{
 const account={VITE_BREWMAP_ACCOUNT_ACTOR_UI_ENABLED:"true",VITE_BREWMAP_RUNTIME_UI_ENABLED:"false"};
 assert.equal(run("--env",account).status,0);
 assert.notEqual(run("--env",{...account,VITE_BREWMAP_ACCOUNT_ACTOR_UI_ENABLED:"yes"}).status,0);
 const dir=mkdtempSync(join(tmpdir(),"bm-account-ui-"));
 try{
  mkdirSync(join(dir,"dist","assets"),{recursive:true});
  writeFileSync(join(dir,"dist","index.html"),'<script src="/brewmap-next/assets/index.js"></script>');
  const js=join(dir,"dist","assets","index.js");
  writeFileSync(js,JSON.stringify(cfg));assert.notEqual(run("--bundle",account,dir).status,0);
  writeFileSync(js,JSON.stringify(cfg)+" https://brewmap-runtime.ohchanwuk.workers.dev/v1/account/access");
  assert.equal(run("--bundle",account,dir).status,0);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

 test("independent library read-only UI is allowed without shared Runtime or write UI and requires exact endpoint markers",()=>{
 const flags={VITE_BREWMAP_LIBRARY_READ_UI_ENABLED:"true",VITE_BREWMAP_RUNTIME_UI_ENABLED:"false",VITE_BREWMAP_LIBRARY_SCREEN_ENABLED:"false"};
 assert.equal(run("--env",flags).status,0);
 assert.notEqual(run("--env",{...flags,VITE_BREWMAP_LIBRARY_READ_UI_ENABLED:"yes"}).status,0);
 const dir=mkdtempSync(join(tmpdir(),"bm-library-read-ui-"));
 try{
  mkdirSync(join(dir,"dist","assets"),{recursive:true});
  writeFileSync(join(dir,"dist","index.html"),'<script src="/brewmap-next/assets/index.js"></script>');
  const js=join(dir,"dist","assets","index.js");
  writeFileSync(js,JSON.stringify(cfg));assert.notEqual(run("--bundle",flags,dir).status,0);
  writeFileSync(js,JSON.stringify(cfg)+" https://brewmap-runtime.ohchanwuk.workers.dev/v1/library?");
  assert.equal(run("--bundle",flags,dir).status,0);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("first save deployment requires independent read flag and no full Runtime UI",()=>{
 const flags={VITE_BREWMAP_FIRST_LIBRARY_SAVE_UI_ENABLED:"true",VITE_BREWMAP_LIBRARY_READ_UI_ENABLED:"true",VITE_BREWMAP_RUNTIME_UI_ENABLED:"false",VITE_BREWMAP_LIBRARY_SCREEN_ENABLED:"false"};
 assert.equal(run("--env",flags).status,0);
 for(const v of [{VITE_BREWMAP_FIRST_LIBRARY_SAVE_UI_ENABLED:"yes"},{VITE_BREWMAP_LIBRARY_READ_UI_ENABLED:"false"},{VITE_BREWMAP_RUNTIME_UI_ENABLED:"true",VITE_BREWMAP_RUNTIME_API_URL:"https://brewmap-runtime.ohchanwuk.workers.dev"},{VITE_BREWMAP_LIBRARY_SCREEN_ENABLED:"true"}])assert.notEqual(run("--env",{...flags,...v}).status,0);
 const dir=mkdtempSync(join(tmpdir(),"bm-first-save-ui-"));
 try{
  mkdirSync(join(dir,"dist","assets"),{recursive:true});
  writeFileSync(join(dir,"dist","index.html"),'<script src="/brewmap-next/assets/index.js"></script>');
  const js=join(dir,"dist","assets","index.js"),base=JSON.stringify(cfg)+" https://brewmap-runtime.ohchanwuk.workers.dev/v1/library?";
  writeFileSync(js,base);assert.notEqual(run("--bundle",flags,dir).status,0);
  writeFileSync(js,base+" /v1/library/beans /v1/library/purchases /v1/library/recipes");assert.equal(run("--bundle",flags,dir).status,0);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
