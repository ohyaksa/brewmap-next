import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
const load=x=>JSON.parse(readFileSync(new URL(x,import.meta.url),"utf8"));
const pkg=load("../../../src/features/recipes/cleverDerivedCatalog.json"),base=load("../../../src/features/recipes/cleverReferenceCatalog.json"),legacy=load("../fixtures/legacy-catalog-d9d6813.json"),schema=load("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC3.json");
const ajv=new Ajv2020({strict:false,allErrors:true,multipleOfPrecision:8});addFormats(ajv);ajv.addSchema(schema);
test("240 Clever derived recipe and version records pass RC3 item schemas and full 24×2×5 coverage",()=>{
 for(const k of ["recipes","recipe_versions"]){const validate=ajv.compile({$ref:schema.$id+"#/properties/collections/properties/"+k+"/items"});assert.equal(pkg[k].length,240);for(const r of pkg[k])assert.ok(validate(r),JSON.stringify({k,errors:validate.errors}));}
 const ids=new Set(pkg.recipes.map(r=>r.recipe_id));assert.equal(ids.size,240);assert.equal(pkg.write_count,0);assert.equal(pkg.status,"REVIEW_ONLY");
 for(const bean of Object.keys(legacy.beans))for(const size of ["S","L"])for(const roast of ["light","light_medium","medium","medium_dark","dark"])assert.equal(pkg.recipes.filter(r=>r.applicability_scope.legacy_bean_profile_id===bean&&r.applicability_scope.device_size===size&&r.applicability_scope.roast_scenario===roast).length,1);
});
test("all derived rows preserve source reference, bean recommendation provenance and non-executable scope",()=>{
 const versions=new Map(pkg.recipe_versions.map(v=>[v.recipe_version_id,v]));assert.equal(versions.size,240);
 for(const r of pkg.recipes){
  const v=versions.get(r.current_version_id),parent=base.recipes.find(p=>p.recipe_id===r.applicability_scope.parent_recipe_id),source=base.recipe_versions.find(p=>p.recipe_version_id===v.data_provenance.parent_recipe_version_id);
  assert.equal(v.recipe_id,r.recipe_id);assert.equal(source.recipe_id,parent.recipe_id);assert.equal(r.device_id,parent.device_id);assert.deepEqual(r.source_refs,parent.source_refs);
  assert.equal(r.catalog_status,"pending_review");assert.equal(r.source_grade,"S5");assert.equal(r.applicability_scope.roast_is_purchase_fact,false);assert.equal(v.readiness_status,"reference_only");assert.deepEqual(v.pour_events,[]);
  assert.equal(v.parameters.water_total.source.value,source.parameters.water_total.source.value);assert.equal(v.parameters.water_total.effective.value/v.parameters.dose.effective.value,v.parameters.brew_ratio.effective.value);
  assert.equal(v.data_provenance.not_validated,true);assert.equal(v.data_provenance.legacy_bean_ratio,legacy.beans[r.applicability_scope.legacy_bean_profile_id].defaultRatio);
  assert.equal(v.parameters.target_total_time.effective.value,v.data_provenance.immersion_scenario_s+v.data_provenance.drawdown_scenario_s);
  assert.ok(v.parameters.water_total.effective.value<=(r.applicability_scope.device_size==="S"?250:375));
 }
});
