import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {mapVendorCatalogRc3} from "../src/vendor-catalog-rc3.mjs";
import {createCatalogReviewWriter} from "../src/catalog-review-writer-rc3.mjs";
const load=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),"utf8"));
const dir="../../../src/features/recipes/";
const input={preferred:load(dir+"preferredVendorBeans.json"),additional:load(dir+"additionalVendorBeans.json"),fixture:load("../fixtures/legacy-catalog-d9d6813.json"),crosswalk:load("../fixtures/rc1-catalog-reference-crosswalk.json"),cleverG2:load(dir+"cleverG2DerivedCatalog.json"),cleverAdditional:load(dir+"cleverAdditionalDerivedCatalog.json"),createdAt:"2026-12-04T00:00:00Z"};
const schema=load("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC3.json"),ref=load("../fixtures/bm-sdb-v1.1.2-reference-index.json"),clever=load(dir+"cleverReferenceCatalog.json");
const ajv=new Ajv2020({strict:false,allErrors:true,multipleOfPrecision:8});addFormats(ajv);ajv.addSchema(schema);
const validators=new Map();
function validateItem(col,r){if(!validators.has(col))validators.set(col,ajv.compile({$ref:schema.$id+"#/properties/collections/properties/"+col+"/items"}));const v=validators.get(col);assert.ok(v(r),col+":"+JSON.stringify(v.errors));return true;}
const buildPackage=()=>mapVendorCatalogRc3(input);
function store(){const db=new Map();for(const row of [...ref.brewing_devices,...clever.brewing_devices])db.set("brewing_devices/"+row.device_id,row);for(const row of [...ref.source_evidence,...clever.source_evidence])db.set("source_evidence/"+row.evidence_id,row);let writes=0;return {db,get writes(){return writes;},runTransaction:async work=>{const staged=new Map();const result=await work({get:async(c,id)=>{assert.equal(staged.size,0,"read after write");return db.get(c+"/"+id)??null;},create:async(c,id,r)=>{const key=c+"/"+id;assert.ok(!db.has(key)&&!staged.has(key));staged.set(key,structuredClone(r));}});for(const [k,v] of staged)db.set(k,v);writes+=staged.size;return result;}};}
const writer=(port,overrides={})=>createCatalogReviewWriter({mode:"isolated_test",port,validateItem,buildPackage,...overrides});
test("maps 13 vendor products, six independent bean candidates and 78 recipe/version pairs without modifying legacy sources",()=>{
 const before=JSON.stringify(input),p=buildPackage(),c=p.collections;
 assert.equal(JSON.stringify(input),before);assert.equal(c.bean_masters.length,6);assert.equal(c.vendor_products.length,13);assert.equal(c.recipes.length,78);assert.equal(c.recipe_versions.length,78);
 assert.equal(c.vendor_products.filter(x=>x.bean_id===null).length,7);assert.ok(c.vendor_products.every(x=>x.coffee_lot_id===null&&x.seller_sku===null&&x.roast_level.effective.value===null));
 for(const [col,rows] of Object.entries(c))for(const r of rows)validateItem(col,r);
 for(const l of p.links.filter(x=>x.candidate_bean_id)){const rows=c.recipes.filter(x=>x.applicability_scope.candidate_bean_id===l.candidate_bean_id);assert.equal(rows.length,13);assert.equal(rows.filter(r=>r.device_id===null).length,1);assert.ok(rows.every(r=>r.applicability_scope.legacy_reference_is_same_bean===false));}
});
test("isolated writer previews zero writes, creates once, then replays idempotently",async()=>{
 const s=store(),w=writer(s),p=await w.preview();assert.equal(s.writes,0);assert.equal(p.candidateCount,190);assert.equal(p.wouldCreateCount,190);assert.equal((await w.writeIsolatedTest()).createCount,190);assert.equal((await w.writeIsolatedTest()).createCount,0);assert.equal(s.writes,190);
});
test("rejects conflicting record atomically and refuses non-isolated mode",async()=>{
 const s=store(),p=buildPackage();s.db.set("vendors/"+p.collections.vendors[0].vendor_id,{...p.collections.vendors[0],vendor_name:"conflict"});
 await assert.rejects(writer(s).writeIsolatedTest(),/CATALOG_EXISTING_CONFLICT/);assert.equal(s.writes,0);
 assert.throws(()=>writer(s,{mode:"production"}),/CATALOG_WRITER_DISABLED/);
});
test("rejects missing external references and publication attempts with zero writes",async()=>{
 const s=store();s.db.delete("brewing_devices/DEV-CLEVER-DRIPPER-S");
 await assert.rejects(writer(s).writeIsolatedTest(),/CATALOG_REFERENCE_MISSING/);assert.equal(s.writes,0);
 const t=store();await assert.rejects(writer(t,{buildPackage:()=>{const p=buildPackage();p.collections.recipes[0].catalog_status="active";return p;}}).writeIsolatedTest(),/CATALOG_PUBLICATION_FORBIDDEN/);assert.equal(t.writes,0);
});
