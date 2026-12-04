// CI-only preflight. Do not print Firebase config values or use a test config in a deploy artifact.
import {readFileSync,readdirSync} from "node:fs";
const required=["API_KEY","AUTH_DOMAIN","PROJECT_ID","STORAGE_BUCKET","MESSAGING_SENDER_ID","APP_ID"];
const cfg=Object.fromEntries(required.map(k=>[k,process.env["VITE_FIREBASE_"+k]]));
for(const k of required)if(typeof cfg[k]!=="string"||!cfg[k].trim()||cfg[k]!==cfg[k].trim())throw Error("MISSING_OR_INVALID_FIREBASE_"+k);
if(cfg.PROJECT_ID!=="brewmap-next"||!/^[A-Za-z0-9.-]+$/.test(cfg.AUTH_DOMAIN)||!["brewmap-next.firebaseapp.com","brewmap-next.web.app"].includes(cfg.AUTH_DOMAIN)||!/^AIza[A-Za-z0-9_-]{20,}$/.test(cfg.API_KEY)||!/^\d+$/.test(cfg.MESSAGING_SENDER_ID)||!cfg.APP_ID.startsWith("1:"+cfg.MESSAGING_SENDER_ID+":web:")||!["brewmap-next.appspot.com","brewmap-next.firebasestorage.app"].includes(cfg.STORAGE_BUCKET))throw Error("FIREBASE_PRODUCTION_CONFIG_INVALID");
if(process.argv[2]==="--bundle"){
 const html=readFileSync("dist/index.html","utf8");
 if(!html.includes("/brewmap-next/assets/"))throw Error("PAGES_BASE_INVALID");
 const files=readdirSync("dist/assets").filter(f=>f.endsWith(".js"));
 const js=files.map(f=>readFileSync("dist/assets/"+f,"utf8")).join("\n");
 for(const k of required)if(!js.includes(cfg[k]))throw Error("PRODUCTION_BUNDLE_CONFIG_MISSING_"+k);
 if(js.includes("browser-smoke-only-api-key")||js.includes("1:1234567890:web:browser-smoke-only"))throw Error("TEST_CONFIG_IN_PRODUCTION_BUNDLE");
 console.log("PAGES_PRODUCTION_BUNDLE_CONFIG=PASS");
}else if(process.argv[2]==="--env"){console.log("PAGES_PRODUCTION_ENV=PASS");}else throw Error("UNKNOWN_VERIFICATION_MODE");
