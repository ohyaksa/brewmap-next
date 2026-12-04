import {createCommitProbe} from "./commit-probe.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {catalogBackupHash} from "../src/unified-catalog-backup-rc3.mjs";
import {randomUUID,createHash} from "node:crypto";
import {createCatalogFirestoreEmulatorPort} from "../src/catalog-firestore-emulator-port.mjs";
import {createUnifiedCatalogStagingWriter} from "../src/unified-catalog-staging-writer.mjs";
import {createCatalogReviewWriter} from "../src/catalog-review-writer-rc3.mjs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {mapUnifiedCatalogRc3} from "../src/unified-catalog-rc3.mjs";
import {mapVendorCatalogRc3,CATALOG_REVIEW_ID_FIELDS as IDS} from "../src/vendor-catalog-rc3.mjs";
const load=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),"utf8"));
const dir="../../../src/features/recipes/";
const input={preferred:load(dir+"preferredVendorBeans.json"),additional:load(dir+"additionalVendorBeans.json"),fixture:load("../fixtures/legacy-catalog-d9d6813.json"),crosswalk:load("../fixtures/rc1-catalog-reference-crosswalk.json"),referenceIndex:load("../fixtures/bm-sdb-v1.1.2-reference-index.json"),cleverReference:load(dir+"cleverReferenceCatalog.json"),cleverDerived:load(dir+"cleverDerivedCatalog.json"),cleverG2:load(dir+"cleverG2DerivedCatalog.json"),cleverAdditional:load(dir+"cleverAdditionalDerivedCatalog.json"),createdAt:"2026-12-04T00:00:00Z"};
const schema=load("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC3.json");
const ajv=new Ajv2020({strict:false,allErrors:true,multipleOfPrecision:8});addFormats(ajv);ajv.addSchema(schema);
const validators=new Map();
function validate(col,r){if(!validators.has(col))validators.set(col,ajv.compile({$ref:schema.$id+"#/properties/collections/properties/"+col+"/items"}));const v=validators.get(col);assert.ok(v(r),col+":"+JSON.stringify(v.errors));return true;}

const expected=mapUnifiedCatalogRc3(input,validate);
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const hash=x=>createHash("sha256").update(JSON.stringify(canonical(x))).digest("hex");
const fields={...IDS,brewing_devices:"device_id",staging_receipts:"receipt_id"};
function make(){
 assert.ok(process.env.FIRESTORE_EMULATOR_HOST);
 const runId="unified_"+randomUUID(),emulatorOrigin="http://"+process.env.FIRESTORE_EMULATOR_HOST;const probe=createCommitProbe();
 const port=createCatalogFirestoreEmulatorPort({enabled:true,projectId:"demo-brewmap-next",emulatorOrigin,runId,stagedReview:true,fetchImpl:probe.fetch});
 return {port,probe,get commits(){return probe.commits;},loseResponseAt:n=>probe.loseResponseAt(n)};
}
const writer=(p,restoreBackup=null)=>createUnifiedCatalogStagingWriter({mode:"isolated_test",port:p.port,input,validateItem:validate,restoreBackup});
async function seed(p){
 for(const [col,rs] of [["brewing_devices",[...input.referenceIndex.brewing_devices,...input.cleverReference.brewing_devices]],["sources",[...input.referenceIndex.sources,...input.cleverReference.sources]],["source_evidence",[...input.referenceIndex.source_evidence,...input.cleverReference.source_evidence]]])
  for(const r of rs)await p.port.seedFixture(col,r[fields[col]],r);
}
async function cleanup(p){const rows=await p.port.listCollections();for(const [c,rs] of Object.entries(rows))for(const r of rs)await p.port.removeFixture(c,r[fields[c]]);}
function actual(rows){
 return Object.fromEntries(Object.entries(expected.collections).map(([c,rs])=>[c,rs.map(r=>rows[c].find(x=>x[IDS[c]]===r[IDS[c]])??null)]));
}
test("unified Emulator: lost commit response, resume 880, exact query, replay and independent file restore",{timeout:300000},async()=>{
 const a=make(),b=make(),temp=mkdtempSync(join(tmpdir(),"brewmap-catalog-backup-"));
 try{
  await seed(a);const w=writer(a);
  assert.deepEqual(w.plan.map(x=>x.recordCount),[58,300,300,222]);
  assert.equal((await w.inspect()).existingCount,0);assert.equal(a.commits,0);assert.equal(a.probe.attempts,0);
  a.loseResponseAt(2);
  await assert.rejects(w.stage(),/SIMULATED_LOST_COMMIT_RESPONSE/);
  const partial=await writer(a).inspect();assert.equal(partial.status,"STAGING_INCOMPLETE");assert.equal(partial.completedBatches,2);assert.equal(partial.existingCount,358);assert.equal(partial.publicationAllowed,false);
  await assert.rejects(writer(a).backup(),/UNIFIED_BACKUP_INCOMPLETE/);
  const stored=await a.port.listCollections();assert.equal(stored.staging_receipts.length,2);assert.equal(stored.staging_receipts.some(x=>x.receipt_id==="complete"),false);
  const result=await writer(a).stage();assert.equal(result.createdCount,522);assert.equal(result.status,"COMPLETE_REVIEW_ONLY");assert.equal(result.existingCount,880);assert.equal(result.completedBatches,4);assert.equal(result.publicationAllowed,false);assert.equal(result.executionAllowed,false);assert.equal(a.commits,5);
  const queried=await a.port.listCollections();assert.deepEqual(actual(queried),expected.collections);assert.equal(hash(actual(queried)),expected.sha256);assert.equal(queried.staging_receipts.length,5);
  const beforeReplay=a.probe.attempts;
  const replay=await writer(a).stage();assert.equal(replay.createdCount,0);assert.equal(replay.receiptsCreated,0);assert.equal(a.commits,5);assert.equal(a.probe.attempts,beforeReplay);
  const backup=await writer(a).backup(),file=join(temp,"catalog-880.json");
  writeFileSync(file,JSON.stringify(backup),{flag:"wx",mode:0o600});
  const disk=JSON.parse(readFileSync(file,"utf8"));
  assert.equal(disk.record_count,880);assert.deepEqual(disk.collections,actual(queried));
  const corrupt=structuredClone(disk);corrupt.collections.vendors[0].vendor_name="tamper";
  assert.throws(()=>writer(b,corrupt),/UNIFIED_BACKUP_HASH_MISMATCH/);
  const {backup_sha256:ignored,...modified}=corrupt;
  assert.throws(()=>writer(b,{...modified,backup_sha256:catalogBackupHash(modified)}),/UNIFIED_BACKUP_MAPPER_MISMATCH/);
  assert.equal(b.commits,0);assert.equal(b.probe.attempts,0);
  await seed(b);
  const restore=writer(b,disk);assert.equal((await restore.inspect()).existingCount,0);
  const restored=await restore.stage();assert.equal(restored.createdCount,880);assert.equal(restored.existingCount,880);assert.equal(restored.status,"COMPLETE_REVIEW_ONLY");assert.equal(restored.publicationAllowed,false);
  assert.equal(b.commits,5);assert.deepEqual(actual(await b.port.listCollections()),disk.collections);
  assert.deepEqual(await restore.backup(),disk);
  const beforeRestoreReplay=b.probe.attempts;
  assert.equal((await restore.stage()).createdCount,0);assert.equal(b.commits,5);assert.equal(b.probe.attempts,beforeRestoreReplay);
  assert.equal(hash(actual(await a.port.listCollections())),expected.sha256);
  console.log("UNIFIED_EMULATOR partial=358 resumed=522 total=880 receipts=5 replay=0 sha256="+expected.sha256);
  console.log("UNIFIED_BACKUP file_records=880 restored=880 restore_replay=0 tampered=REJECTED backup_sha256="+disk.backup_sha256);
 }finally{try{await cleanup(a);}finally{try{await cleanup(b);}finally{rmSync(temp,{recursive:true,force:true});}}}
});
test("unified Emulator: previous 190 unchanged, conflict preflight zero commits, upgrade 690",{timeout:240000},async()=>{
 const a=make();try{
  await seed(a);
  const old=createCatalogReviewWriter({mode:"isolated_test",port:a.port,validateItem:validate,buildPackage:()=>mapVendorCatalogRc3(input)});
  assert.equal((await old.writeIsolatedTest()).createCount,190);assert.equal(a.commits,1);
  const w=writer(a),pre=await w.inspect();assert.equal(pre.existingCount,190);assert.equal(pre.remainingCount,690);
  const row=expected.collections.recipe_versions.at(-1);await a.port.seedFixture("recipe_versions",row.recipe_version_id,{...row,testing_status:"conflict"});
  const beforeConflict=a.probe.attempts;
  await assert.rejects(w.stage(),/UNIFIED_EXISTING_CONFLICT/);assert.equal(a.commits,1);assert.equal(a.probe.attempts,beforeConflict);
  await a.port.removeFixture("recipe_versions",row.recipe_version_id);
  const result=await writer(a).stage();assert.equal(result.createdCount,690);assert.equal(result.existingCount,880);assert.equal(a.commits,6);
  assert.deepEqual(actual(await a.port.listCollections()),expected.collections);
  console.log("UNIFIED_EMULATOR existing190_preserved=190 created=690 conflict_new_commits=0");
 }finally{await cleanup(a);}
});
test("unified writer disabled outside isolated test",()=>{assert.throws(()=>createUnifiedCatalogStagingWriter({mode:"production"}),/UNIFIED_WRITER_DISABLED/);});
