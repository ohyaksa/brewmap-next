// CI-only preflight. Do not print Firebase config values or use a test config in a deploy artifact.
import {readFileSync,readdirSync} from "node:fs";
const required=["API_KEY","AUTH_DOMAIN","PROJECT_ID","STORAGE_BUCKET","MESSAGING_SENDER_ID","APP_ID"];
const cfg=Object.fromEntries(required.map(k=>[k,process.env["VITE_FIREBASE_"+k]]));
for(const k of required)if(typeof cfg[k]!=="string"||!cfg[k].trim()||cfg[k]!==cfg[k].trim())throw Error("MISSING_OR_INVALID_FIREBASE_"+k);
if(cfg.PROJECT_ID!=="brewmap-next"||!/^[A-Za-z0-9.-]+$/.test(cfg.AUTH_DOMAIN)||!["brewmap-next.firebaseapp.com","brewmap-next.web.app"].includes(cfg.AUTH_DOMAIN)||!/^AIza[A-Za-z0-9_-]{20,}$/.test(cfg.API_KEY)||!/^\d+$/.test(cfg.MESSAGING_SENDER_ID)||!cfg.APP_ID.startsWith("1:"+cfg.MESSAGING_SENDER_ID+":web:")||!["brewmap-next.appspot.com","brewmap-next.firebasestorage.app"].includes(cfg.STORAGE_BUCKET))throw Error("FIREBASE_PRODUCTION_CONFIG_INVALID");
// No private key or owner ID is a VITE variable. Only explicitly reviewed
// endpoint origins are permitted in production artifacts.
const bootstrap=process.env.VITE_BREWMAP_BOOTSTRAP_URL??"";
const enabled=process.env.VITE_BREWMAP_RUNTIME_UI_ENABLED??"false";
const runtime=process.env.VITE_BREWMAP_RUNTIME_API_URL??"";
const allowedBootstrap="https://brewmap-first-account-bootstrap.ohchanwuk.workers.dev/v1/bootstrap/existing-google";
const allowedRuntime="https://brewmap-runtime.ohchanwuk.workers.dev";
if(bootstrap!==""&&bootstrap!==allowedBootstrap)throw Error("BOOTSTRAP_ENDPOINT_NOT_APPROVED");
if(!["true","false"].includes(enabled))throw Error("RUNTIME_UI_FLAG_INVALID");
if(enabled==="true"&&runtime!==allowedRuntime||enabled==="false"&&runtime!=="")throw Error("RUNTIME_UI_ENDPOINT_CONFIG_INVALID");
const accountActor=process.env.VITE_BREWMAP_ACCOUNT_ACTOR_UI_ENABLED??"false";
if(!["true","false"].includes(accountActor))throw Error("ACCOUNT_ACTOR_UI_FLAG_INVALID");
const library=process.env.VITE_BREWMAP_LIBRARY_SCREEN_ENABLED??"false";
if(!["true","false"].includes(library)||library==="true"&&enabled!=="true")throw Error("LIBRARY_SCREEN_CONFIG_INVALID");
const libraryRead=process.env.VITE_BREWMAP_LIBRARY_READ_UI_ENABLED??"false";
if(!["true","false"].includes(libraryRead))throw Error("LIBRARY_READ_UI_FLAG_INVALID");
const firstSave=process.env.VITE_BREWMAP_FIRST_LIBRARY_SAVE_UI_ENABLED??"false";
if(!["true","false"].includes(firstSave)||firstSave==="true"&&(libraryRead!=="true"||enabled!=="false"||library!=="false"))throw Error("FIRST_LIBRARY_SAVE_UI_FLAG_INVALID");
if(process.argv[2]==="--bundle"){
 const html=readFileSync("dist/index.html","utf8");
 if(!html.includes("/brewmap-next/assets/"))throw Error("PAGES_BASE_INVALID");
 const files=readdirSync("dist/assets").filter(f=>f.endsWith(".js"));
 const js=files.map(f=>readFileSync("dist/assets/"+f,"utf8")).join("\n");
 for(const k of required)if(!js.includes(cfg[k]))throw Error("PRODUCTION_BUNDLE_CONFIG_MISSING_"+k);
 if(js.includes("browser-smoke-only-api-key")||js.includes("1:1234567890:web:browser-smoke-only"))throw Error("TEST_CONFIG_IN_PRODUCTION_BUNDLE");
 if(bootstrap!==""&&!js.includes(allowedBootstrap))throw Error("BOOTSTRAP_ENDPOINT_MISSING");
 if(enabled==="true"&&!js.includes(allowedRuntime))throw Error("RUNTIME_ENDPOINT_MISSING");
 if(accountActor==="true"&&(!js.includes(allowedRuntime)||!js.includes("/v1/account/access")))throw Error("ACCOUNT_ACTOR_ENDPOINT_MISSING");
 if(libraryRead==="true"&&(!js.includes(allowedRuntime)||!js.includes("/v1/library?")))throw Error("LIBRARY_READ_ENDPOINT_MISSING");
 if(firstSave==="true"&&(!js.includes(allowedRuntime)||!["/v1/library/beans","/v1/library/purchases","/v1/library/recipes"].every(path=>js.includes(path))))throw Error("FIRST_LIBRARY_SAVE_ENDPOINT_MISSING");
 console.log("PAGES_PRODUCTION_BUNDLE_CONFIG=PASS");
}else if(process.argv[2]==="--env"){console.log("PAGES_PRODUCTION_ENV=PASS");}else throw Error("UNKNOWN_VERIFICATION_MODE");
