import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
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
test("full 30-bean 411-recipe catalog maps 880 schema-valid review records without touching inputs",()=>{
 const original=JSON.stringify(input),p=mapUnifiedCatalogRc3(input,validate);
 assert.equal(JSON.stringify(input),original);assert.equal(p.recordCount,880);assert.equal(p.writeCount,0);assert.equal(p.executionReadyCount,0);
 assert.deepEqual(p.coverage,{originalPourOver:16,derivedPourOver:90,originalClever:5,derivedClever:300});
 assert.ok(Object.values(p.perBean).every(x=>x.pourOver===3&&x.clever===10));assert.equal(p.identities.filter(x=>x.disposition==="REUSE_REVIEW_REGISTRY_ID").length,24);
 assert.equal(p.identities.filter(x=>x.disposition==="INDEPENDENT_REVIEW_ID").length,6);
 assert.equal(p.collections.vendor_products.filter(x=>x.bean_id===null).length,7);
 assert.ok(p.unresolvedSources.length>0);
 console.log("UNIFIED_CATALOG beans=30 recipes=411 versions=411 records=880 hash="+p.sha256+" unresolved_source_occurrences="+p.unresolvedSources.length+" batches="+p.batchPlan.map(b=>b.records.length).join(","));
});
test("previous 190-document candidate package is preserved exactly; batch plan covers all IDs once with pairs together",()=>{
 const p=mapUnifiedCatalogRc3(input,validate),prior=mapVendorCatalogRc3(input);
 for(const [col,rows] of Object.entries(prior.collections))for(const r of rows)assert.deepEqual(p.collections[col].find(x=>x[IDS[col]]===r[IDS[col]]),r);
 const all=p.batchPlan.flatMap(b=>b.records.map(x=>x.collection+"/"+x.id));assert.equal(all.length,880);assert.equal(new Set(all).size,880);
 assert.deepEqual(p.batchPlan.map(b=>b.records.length),[58,300,300,222]);
 for(const r of p.collections.recipes){const b=p.batchPlan.find(b=>b.records.some(x=>x.collection==="recipes"&&x.id===r.recipe_id));assert.ok(b.records.some(x=>x.collection==="recipe_versions"&&x.id===r.current_version_id));}
 assert.equal(p.sha256,mapUnifiedCatalogRc3(input,validate).sha256);
});
test("missing registry, duplicate recipe, missing parent or altered source linkage are rejected",()=>{
 let x=structuredClone(input);x.referenceIndex.brewing_devices=x.referenceIndex.brewing_devices.filter(r=>r.device_id!=="DEV-HARIO-V60-CLASSIC");assert.throws(()=>mapUnifiedCatalogRc3(x,validate));
 x=structuredClone(input);x.cleverDerived.recipes.push(x.cleverDerived.recipes[0]);assert.throws(()=>mapUnifiedCatalogRc3(x,validate),/CATALOG_ID_COLLISION/);
 x=structuredClone(input);x.cleverDerived.recipe_versions[0].data_provenance.parent_recipe_version_id="missing";assert.throws(()=>mapUnifiedCatalogRc3(x,validate),/PARENT_VERSION_MISSING/);
 x=structuredClone(input);x.crosswalk.beans[0].source_evidence_refs=[];assert.throws(()=>mapUnifiedCatalogRc3(x,validate),/BEAN_EVIDENCE_REFERENCE_MISMATCH/);
});
