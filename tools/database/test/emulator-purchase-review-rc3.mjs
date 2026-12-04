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



import {createPurchaseReviewWriter} from "../src/purchase-review-writer.mjs";
const pkg=mapVendorCatalogRc3(input);
const fields={...IDS,brewing_devices:"device_id",actors:"actor_id",purchase_records:"purchase_record_id",coffee_lots:"coffee_lot_id",roast_batches:"roast_batch_id"};
test("purchase Emulator: repurchase, optional facts, private lot/roast, replay, owner and reference isolation",{timeout:180000},async()=>{
 assert.ok(process.env.FIRESTORE_EMULATOR_HOST);
 const probe=createCommitProbe();
 const port=createCatalogFirestoreEmulatorPort({enabled:true,projectId:"demo-brewmap-next",emulatorOrigin:"http://"+process.env.FIRESTORE_EMULATOR_HOST,runId:"purchase_"+randomUUID(),purchaseReview:true,fetchImpl:probe.fetch});
 const w=(actorId="test_actor_a",status="ACTIVE")=>createPurchaseReviewWriter({mode:"isolated_test",port,validateItem:validate,resolveTrustedActor:async()=>({actorId,lifecycleStatus:status,bindingVerified:true}),now:()=>new Date("2026-12-04T00:00:00Z")});
 try{
  for(const a of ["test_actor_a","test_actor_b"])await port.seedFixture("actors",a,{actor_id:a,actor_type:"person",display_name:"Synthetic test",status:"active",created_at:"2026-12-04T00:00:00Z"});
  for(const [col,rs] of [["brewing_devices",[...input.referenceIndex.brewing_devices,...input.cleverReference.brewing_devices]],["source_evidence",[...input.referenceIndex.source_evidence,...input.cleverReference.source_evidence]]])for(const r of rs)await port.seedFixture(col,r[fields[col]],r);
  const cw=createCatalogReviewWriter({mode:"isolated_test",port,validateItem:validate,buildPackage:()=>mapVendorCatalogRc3(input)});
  assert.equal((await cw.writeIsolatedTest()).createCount,190);const before=await port.listCollections();
  const product=pkg.collections.vendor_products.find(r=>r.bean_id!==null),unknown=pkg.collections.vendor_products.find(r=>r.bean_id===null);
  const a=w(),b=w("test_actor_b"),request={requestId:"first",vendorProductId:product.vendor_product_id,beanId:product.bean_id,purchaseDate:"2026-12-04",weightG:200,price:12000,currency:"KRW",newLot:{lotCode:"SYNTHETIC-LOT-A"},newRoast:{roasterName:"Synthetic roaster",roastDate:"2026-12-01",roastLevel:"medium"}};
  const first=await a.save(request);assert.equal(first.createdCount,3);assert.equal(probe.commits,2);
  const r=await a.get(first.purchaseRecordId);assert.equal(r.bean_id,product.bean_id);assert.ok(r.coffee_lot_id&&r.roast_batch_id);
  assert.deepEqual(await b.get(first.purchaseRecordId),null);
  const beforeReplay=probe.attempts;
  assert.equal((await a.save(request)).createdCount,0);assert.equal(probe.commits,2);assert.equal(probe.attempts,beforeReplay);
  await assert.rejects(a.save({...request,price:15000}),/PURCHASE_REQUEST_CONFLICT/);
  await assert.rejects(b.save({requestId:"foreign",vendorProductId:product.vendor_product_id,lotId:r.coffee_lot_id}),/PURCHASE_LOT_FORBIDDEN/);
  await assert.rejects(b.save({requestId:"foreign-roast",vendorProductId:product.vendor_product_id,roastBatchId:r.roast_batch_id}),/PURCHASE_ROAST_FORBIDDEN/);
  await assert.rejects(a.save({requestId:"wrongbean",vendorProductId:unknown.vendor_product_id,beanId:product.bean_id}),/PURCHASE_BEAN_PRODUCT_MISMATCH/);
  await assert.rejects(a.save({requestId:"currency",vendorProductId:product.vendor_product_id,price:100}),/PURCHASE_CURRENCY_REQUIRED/);
  await assert.rejects(w("test_actor_a","SUSPENDED").save(request),/PURCHASE_ACTOR_UNVERIFIED/);
  await assert.rejects(a.save({...request,requestId:"invalid-roast",newRoast:{...request.newRoast,roastDate:"2026-12-05"}}),/PURCHASE_ROAST_AFTER_PURCHASE/);
  assert.equal(probe.commits,2);assert.equal(probe.attempts,beforeReplay);
  const second=await a.save({requestId:"second",vendorProductId:product.vendor_product_id,lotId:r.coffee_lot_id,roastBatchId:r.roast_batch_id});assert.equal(second.createdCount,1);assert.notEqual(second.purchaseRecordId,first.purchaseRecordId);
  const third=await a.save({requestId:"unknown",vendorProductId:unknown.vendor_product_id});assert.equal(third.createdCount,1);
  const u=await a.get(third.purchaseRecordId);assert.equal(u.bean_id,null);assert.equal(u.coffee_lot_id,null);assert.equal(u.roast_batch_id,null);assert.equal(u.purchase_date,null);assert.equal(u.purchased_weight_g.effective.value,null);
  const after=await port.listCollections();
  assert.equal(after.purchase_records.length,3);assert.equal(after.coffee_lots.length,1);assert.equal(after.roast_batches.length,1);
  for(const c of Object.keys(IDS))assert.deepEqual(after[c],before[c]);
  console.log("PURCHASE_EMULATOR purchases=3 lot=1 roast=1 master_delta=0 replay=0 rejected_commit=0 owner_isolation=PASS");
 }finally{const rows=await port.listCollections();for(const [c,rs] of Object.entries(rows))for(const r of rs)await port.removeFixture(c,r[fields[c]]);}
});
