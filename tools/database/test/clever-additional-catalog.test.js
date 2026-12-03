import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
const load=x=>JSON.parse(readFileSync(new URL(x,import.meta.url),"utf8"));
const data=load("../../../src/features/recipes/cleverAdditionalDerivedCatalog.json"),products=load("../../../src/features/recipes/additionalVendorBeans.json"),base=load("../../../src/features/recipes/cleverDerivedCatalog.json"),schema=load("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC3.json");
test("50 new review recipes and versions satisfy schema and maintain analog isolation",()=>{
 const ajv=new Ajv2020({strict:false,allErrors:true,multipleOfPrecision:8});addFormats(ajv);ajv.addSchema(schema);
 for(const k of ["recipes","recipe_versions"]){const validate=ajv.compile({$ref:schema.$id+"#/properties/collections/properties/"+k+"/items"});assert.equal(data[k].length,50);for(const r of data[k])assert.ok(validate(r),JSON.stringify(validate.errors));}
 assert.equal(data.write_count,0);assert.equal(new Set(data.recipes.map(r=>r.recipe_id)).size,50);
 for(const p of products.products)for(const size of ["S","L"])for(const roast of ["light","light_medium","medium","medium_dark","dark"]){
 const rows=data.recipes.filter(r=>r.applicability_scope.active_bean_profile_id===p.id&&r.applicability_scope.device_size===size&&r.applicability_scope.roast_scenario===roast);assert.equal(rows.length,1);const r=rows[0],v=data.recipe_versions.find(v=>v.recipe_version_id===r.current_version_id),analog=base.recipe_versions.find(x=>x.recipe_version_id===v.data_provenance.reference_analog_recipe_version_id);
 assert.equal(r.applicability_scope.legacy_reference_is_same_bean,false);assert.equal(r.catalog_status,"pending_review");assert.equal(v.readiness_status,"reference_only");assert.deepEqual(v.parameters,analog.parameters);assert.deepEqual(v.data_provenance.legacy_tasting_notes,[]);assert.equal(v.data_provenance.not_validated,true);assert.deepEqual(v.pour_events,[]);
 }
});
