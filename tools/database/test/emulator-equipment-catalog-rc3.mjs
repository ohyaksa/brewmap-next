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


import {mapEquipmentRc3,EQUIPMENT_ID_FIELDS} from "../src/equipment-catalog-rc3.mjs";
import {createEquipmentReviewWriter} from "../src/equipment-review-writer.mjs";
input.conversionSpec=load(dir+"grinderConversionSpec.json");
const expected=mapUnifiedCatalogRc3(input,validate),eq=mapEquipmentRc3(input,validate);
const fields={...IDS,...EQUIPMENT_ID_FIELDS,staging_receipts:"receipt_id"};
function make(){
 assert.ok(process.env.FIRESTORE_EMULATOR_HOST);
 const probe=createCommitProbe();
 const port=createCatalogFirestoreEmulatorPort({enabled:true,projectId:"demo-brewmap-next",emulatorOrigin:"http://"+process.env.FIRESTORE_EMULATOR_HOST,runId:"equip_"+randomUUID(),stagedReview:true,equipmentReview:true,fetchImpl:probe.fetch});
 return {port,probe,get commits(){return probe.commits;}};
}
const eqWriter=p=>createEquipmentReviewWriter({mode:"isolated_test",port:p.port,input,validateItem:validate});
const catalog=p=>createUnifiedCatalogStagingWriter({mode:"isolated_test",port:p.port,input,validateItem:validate,equipmentReview:true});
async function seed(p){for(const [col,rs] of [["sources",[...input.referenceIndex.sources,...input.cleverReference.sources]],["source_evidence",[...input.referenceIndex.source_evidence,...input.cleverReference.source_evidence]]])for(const r of rs)await p.port.seedFixture(col,r[fields[col]],r);}
async function cleanup(p){const rows=await p.port.listCollections();for(const [c,rs] of Object.entries(rows))for(const r of rs)await p.port.removeFixture(c,r[fields[c]]);}
function pick(actual,expected){return Object.fromEntries(Object.entries(expected).map(([c,rs])=>[c,rs.map(r=>actual[c].find(x=>x[fields[c]]===r[fields[c]])??null)]));}
test("equipment Emulator: 31 create-only documents, 110 rows, 880 catalog exact link and replay",{timeout:300000},async()=>{
 const p=make();try{
  await seed(p);const w=eqWriter(p);
  await assert.rejects(catalog(p).stage(),/UNIFIED_REQUIRED_RECORD_MISSING/);assert.equal(p.commits,0);assert.equal(p.probe.attempts,0);
  assert.equal((await w.preview()).wouldCreateCount,31);assert.equal(p.commits,0);assert.equal(p.probe.attempts,0);
  // Thin old fixture is not silently replaced.
  const old=input.referenceIndex.brewing_devices[0];await p.port.seedFixture("brewing_devices",old.device_id,old);
  await assert.rejects(w.writeIsolatedTest(),/EQUIPMENT_EXISTING_CONFLICT/);assert.equal(p.commits,0);assert.equal(p.probe.attempts,0);
  await p.port.removeFixture("brewing_devices",old.device_id);
  p.probe.abortNextCommit(); // Force an ABORTED response before any commit reaches Firestore.
  assert.equal((await w.writeIsolatedTest()).createdCount,31);assert.equal(p.commits,1);assert.ok(p.probe.attempts>=2);assert.ok(p.probe.aborted>=1);assert.equal(p.probe.otherFailures,0);
  const afterWrite=p.probe.attempts;
  assert.equal((await w.writeIsolatedTest()).createdCount,0);assert.equal(p.commits,1);assert.equal(p.probe.attempts,afterWrite);
  const rows=await p.port.listCollections();assert.deepEqual(pick(rows,eq.collections),eq.collections);
  assert.equal(rows.grinder_conversion_profiles.reduce((n,r)=>n+r.rows.length,0),110);
  const c=catalog(p);const result=await c.stage();assert.equal(result.createdCount,880);assert.equal(result.existingCount,880);assert.equal(result.executionAllowed,false);assert.equal(p.commits,6);
  const all=await p.port.listCollections();assert.deepEqual(pick(all,expected.collections),expected.collections);assert.deepEqual(pick(all,eq.collections),eq.collections);
  const devices=new Map(all.brewing_devices.map(r=>[r.device_id,r]));
  for(const r of all.recipes){if(r.device_id)assert.ok(devices.has(r.device_id));for(const d of r.applicability_scope.device_candidates??[])assert.ok(devices.has(d));}
  const beforeReplay=p.probe.attempts;
  assert.equal((await c.stage()).createdCount,0);assert.equal(p.commits,6);assert.equal(p.probe.attempts,beforeReplay);
  // Drift in a conversion profile must block catalog completion/backup too.
  const gp=all.grinder_conversion_profiles[0];await p.port.seedFixture("grinder_conversion_profiles",gp.conversion_profile_id,{...gp,source_confidence:"changed"});
  await assert.rejects(c.inspect(),/UNIFIED_EXISTING_CONFLICT/);
  await assert.rejects(c.backup(),/UNIFIED_EXISTING_CONFLICT/);assert.equal(p.commits,6);assert.equal(p.probe.attempts,beforeReplay);
  await p.port.seedFixture("grinder_conversion_profiles",gp.conversion_profile_id,gp);
  assert.equal((await c.inspect()).status,"COMPLETE_REVIEW_ONLY");
  console.log("EQUIPMENT_COMMIT_PROBE "+JSON.stringify(p.probe.snapshot()));
  console.log("EQUIPMENT_EMULATOR created=31 devices=10 profiles=4 rows=110 catalog=880 replay=0 thin_conflict=BLOCKED profile_drift=BLOCKED");
 }finally{await cleanup(p);}
});
