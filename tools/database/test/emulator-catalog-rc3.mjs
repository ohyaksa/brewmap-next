import {createCommitProbe} from "./commit-probe.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID,createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {mapVendorCatalogRc3,CATALOG_REVIEW_ID_FIELDS as IDS} from "../src/vendor-catalog-rc3.mjs";
import {createCatalogReviewWriter} from "../src/catalog-review-writer-rc3.mjs";
import {createCatalogFirestoreEmulatorPort} from "../src/catalog-firestore-emulator-port.mjs";
const load=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),"utf8"));
const dir="../../../src/features/recipes/";
const input={preferred:load(dir+"preferredVendorBeans.json"),additional:load(dir+"additionalVendorBeans.json"),fixture:load("../fixtures/legacy-catalog-d9d6813.json"),crosswalk:load("../fixtures/rc1-catalog-reference-crosswalk.json"),cleverG2:load(dir+"cleverG2DerivedCatalog.json"),cleverAdditional:load(dir+"cleverAdditionalDerivedCatalog.json"),createdAt:"2026-12-04T00:00:00Z"};
const schema=load("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC3.json"),ref=load("../fixtures/bm-sdb-v1.1.2-reference-index.json"),clever=load(dir+"cleverReferenceCatalog.json");
const ajv=new Ajv2020({strict:false,allErrors:true,multipleOfPrecision:8});addFormats(ajv);ajv.addSchema(schema);
const validators=new Map();
function validateItem(col,r){if(!validators.has(col))validators.set(col,ajv.compile({$ref:schema.$id+"#/properties/collections/properties/"+col+"/items"}));const v=validators.get(col);assert.ok(v(r),col+":"+JSON.stringify(v.errors));return true;}
const buildPackage=()=>mapVendorCatalogRc3(input);
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const hash=x=>createHash("sha256").update(JSON.stringify(canonical(x))).digest("hex");
const sorted=(col,rows)=>[...rows].sort((a,b)=>a[IDS[col]].localeCompare(b[IDS[col]]));
const candidateRows=rows=>Object.fromEntries(Object.entries(IDS).map(([col,key])=>[col,sorted(col,rows[col].filter(r=>r[key].startsWith("BM-CAND-")||col==="recipes"&&expected.collections.recipes.some(x=>x.recipe_id===r[key])||col==="recipe_versions"&&expected.collections.recipe_versions.some(x=>x.recipe_version_id===r[key])))]));
const expected=buildPackage();
const expectRows=Object.fromEntries(Object.entries(expected.collections).map(([c,rs])=>[c,sorted(c,rs)]));
const counts=rows=>Object.values(rows).reduce((n,a)=>n+a.length,0);
const allFields={...IDS,brewing_devices:"device_id"};
const projectId="demo-brewmap-next";
const origin=()=>{assert.ok(process.env.FIRESTORE_EMULATOR_HOST,"Emulator required");return "http://"+process.env.FIRESTORE_EMULATOR_HOST;};
function make(){
 const runId="catalog_"+randomUUID(),emulatorOrigin=origin();const probe=createCommitProbe();
 const port=createCatalogFirestoreEmulatorPort({enabled:true,projectId,emulatorOrigin,runId,fetchImpl:probe.fetch});
 return {port,runId,probe,get commits(){return probe.commits;}};
}
const writer=(p,build=buildPackage)=>createCatalogReviewWriter({mode:"isolated_test",port:p.port,validateItem,buildPackage:build});
async function seed(p){
 for(const r of [...ref.brewing_devices,...clever.brewing_devices])await p.port.seedFixture("brewing_devices",r.device_id,r);
 for(const r of [...ref.source_evidence,...clever.source_evidence])await p.port.seedFixture("source_evidence",r.evidence_id,r);
}
async function cleanup(p){
 const rows=await p.port.listCollections();
 for(const [col,rs] of Object.entries(rows))for(const r of rs)await p.port.removeFixture(col,r[allFields[col]]);
}
test("catalog Emulator: preview, atomic 190-document create, actual query, idempotent replay and backup restore", {timeout:180000},async()=>{
 const a=make(),b=make();
 try{
  await seed(a);await seed(b);
  const pre=await writer(a).preview();assert.equal(pre.wouldCreateCount,190);assert.equal(a.commits,0);assert.equal(a.probe.attempts,0);assert.equal(counts(candidateRows(await a.port.listCollections())),0);
  const first=await writer(a).writeIsolatedTest();assert.equal(first.createCount,190);assert.equal(a.commits,1);
  const actual=candidateRows(await a.port.listCollections());assert.equal(counts(actual),190);assert.deepEqual(actual,expectRows);
  const beforeReplay=a.probe.attempts;
  const replay=await writer(a).writeIsolatedTest();assert.equal(replay.createCount,0);assert.equal(replay.reusedCount,190);assert.equal(a.commits,1);assert.equal(a.probe.attempts,beforeReplay);
  const backup=JSON.parse(JSON.stringify({contract:expected.contract,collections:actual,sha256:hash(actual)}));
  assert.equal(hash(backup.collections),backup.sha256);
  // This is a catalog-only restore into a fresh namespace, from actual queried rows,
  // with the same pinned external-reference fixtures and the original mapper contract.
  function restorePackage(snapshot){
   assert.equal(snapshot.contract,expected.contract);
   assert.equal(hash(snapshot.collections),snapshot.sha256,"BACKUP_HASH_MISMATCH");
   assert.deepEqual(snapshot.collections,expectRows,"BACKUP_MAPPER_MISMATCH");
   return {...expected,collections:snapshot.collections};
  }
  const altered=structuredClone(backup);altered.collections.vendors[0].vendor_name="modified";
  assert.throws(()=>restorePackage(altered),/BACKUP_HASH_MISMATCH/);assert.equal(b.commits,0);assert.equal(b.probe.attempts,0);
  const restored=await writer(b,()=>restorePackage(backup)).writeIsolatedTest();assert.equal(restored.createCount,190);assert.equal(b.commits,1);
  const restoredRows=candidateRows(await b.port.listCollections());assert.deepEqual(restoredRows,actual);assert.equal(hash(restoredRows),backup.sha256);
  const beforeRestoreReplay=b.probe.attempts;
  assert.equal((await writer(b,()=>restorePackage(backup)).writeIsolatedTest()).createCount,0);assert.equal(b.commits,1);assert.equal(b.probe.attempts,beforeRestoreReplay);
  assert.equal(hash(candidateRows(await a.port.listCollections())),backup.sha256);
  // Existing Emulator deny-by-default Rules must prevent direct unauthenticated access.
  const path=origin()+"/v1/projects/"+projectId+"/databases/(default)/documents/catalog_emulator_runs/"+a.runId+"/vendors/"+expected.collections.vendors[0].vendor_id;
  const response=await fetch(path,{redirect:"error"});assert.ok([401,403].includes(response.status),"direct read denied: "+response.status);
  const deniedWrite=await fetch(path,{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({fields:{vendor_name:{stringValue:"tamper"}}}),redirect:"error"});assert.ok([401,403].includes(deniedWrite.status),"direct write denied: "+deniedWrite.status);
  assert.equal(hash(candidateRows(await a.port.listCollections())),backup.sha256);
  console.log("CATALOG_EMULATOR created=190 queried=190 replay=0 restored=190 sha256="+backup.sha256);
 }finally{await cleanup(a);await cleanup(b);}
});
test("catalog Emulator: conflicting existing data and missing device abort without partial writes",{timeout:120000},async()=>{
 const p=make();
 try{
  await seed(p);
  const v=expected.collections.recipe_versions.at(-1);
  const conflict={...v,testing_status:"conflict"};
  await p.port.seedFixture("recipe_versions",v.recipe_version_id,conflict);
  const before=await p.port.listCollections();
  await assert.rejects(writer(p).writeIsolatedTest(),/CATALOG_EXISTING_CONFLICT/);
  assert.equal(p.commits,0);assert.equal(p.probe.attempts,0);assert.deepEqual(await p.port.listCollections(),before);
  await p.port.removeFixture("recipe_versions",v.recipe_version_id);
  await p.port.removeFixture("brewing_devices","DEV-CLEVER-DRIPPER-S");
  const missing=await p.port.listCollections();
  await assert.rejects(writer(p).writeIsolatedTest(),/CATALOG_REFERENCE_MISSING/);
  assert.equal(p.commits,0);assert.equal(p.probe.attempts,0);assert.deepEqual(await p.port.listCollections(),missing);
  console.log("CATALOG_EMULATOR conflict_commit=0 missing_reference_commit=0");
 }finally{await cleanup(p);}
});
test("catalog Emulator: production, disabled, non-loopback and invalid namespace fail closed",()=>{
 const args={projectId,enabled:true,emulatorOrigin:"http://127.0.0.1:8080",runId:"test",fetchImpl:()=>{throw Error("unexpected network");}};
 assert.throws(()=>createCatalogFirestoreEmulatorPort({...args,enabled:false}),/DISABLED/);
 assert.throws(()=>createCatalogFirestoreEmulatorPort({...args,projectId:"brewmap-next"}),/NON_DEMO/);
 assert.throws(()=>createCatalogFirestoreEmulatorPort({...args,emulatorOrigin:"https://firestore.googleapis.com"}),/NON_LOOPBACK/);
 assert.throws(()=>createCatalogFirestoreEmulatorPort({...args,runId:"../escape"}),/SEGMENT_INVALID/);
});
