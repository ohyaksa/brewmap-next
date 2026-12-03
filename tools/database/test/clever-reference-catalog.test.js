import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
const read=url=>JSON.parse(readFileSync(new URL(url,import.meta.url),"utf8"));
const schema=read("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC3.json");
const pkg=read("../../../src/features/recipes/cleverReferenceCatalog.json");
const index=read("../fixtures/bm-sdb-v1.1.2-reference-index.json");
const ajv=new Ajv2020({strict:false,allErrors:true,multipleOfPrecision:8});addFormats(ajv);ajv.addSchema(schema);
test("Clever catalog validates all two devices, four sources, six evidence, five recipes and five versions against RC3",()=>{
 for(const k of ["brewing_devices","sources","source_evidence","recipes","recipe_versions"]){const validate=ajv.compile({$ref:schema.$id+"#/properties/collections/properties/"+k+"/items"});for(const r of pkg[k])assert.ok(validate(r),JSON.stringify({k,errors:validate.errors}));}
 assert.equal(pkg.brewing_devices.length,2);assert.equal(pkg.sources.length,4);assert.equal(pkg.source_evidence.length,6);assert.equal(pkg.recipes.length,5);assert.equal(pkg.recipe_versions.length,5);
 assert.equal(pkg.write_count,0);assert.equal(pkg.status,"REVIEW_ONLY");
});
test("reference identity, size, evidence and versions resolve uniquely without promotion or legacy collision",()=>{
 const indexBy=(rows,k)=>{const m=new Map(rows.map(r=>[r[k],r]));assert.equal(m.size,rows.length);return m;};
 const devices=indexBy(pkg.brewing_devices,"device_id"),sources=indexBy(pkg.sources,"source_id"),ev=indexBy(pkg.source_evidence,"evidence_id"),versions=indexBy(pkg.recipe_versions,"recipe_version_id");
 assert.ok(index.brewing_devices.some(d=>d.device_id==="DEV-CLEVER-DRIPPER"));
 for(const d of devices.values()){assert.equal(d.parent_reference_device_id,"DEV-CLEVER-DRIPPER");assert.equal(d.status,"pending_registration");assert.equal(d.brew_method,"immersion_then_percolation");assert.ok(!index.brewing_devices.some(x=>x.device_id===d.device_id));}
 for(const e of ev.values()){assert.equal(sources.get(e.source_id).url,e.url);}
 for(const r of pkg.recipes){assert.equal(r.catalog_status,"pending_review");assert.ok(devices.has(r.device_id));assert.ok(!index.recipes.some(x=>x.recipe_id===r.recipe_id));assert.ok(r.source_refs.every(x=>ev.has(x)));const v=versions.get(r.current_version_id);assert.equal(v.recipe_id,r.recipe_id);assert.equal(v.readiness_status,"reference_only");assert.deepEqual(v.pour_events,[]);assert.equal(v.is_immutable,true);assert.equal(v.parameters.brew_ratio.effective.value,v.parameters.water_total.effective.value/v.parameters.dose.effective.value);}
});
test("keeps source timings and missing fields distinct rather than inventing drawdown or water-motion timing",()=>{
 const v=key=>pkg.recipe_versions.find(r=>r.data_provenance.source_recipe_key===key);
 assert.equal(v("ozone-s").data_provenance.release_at_s,135);
 assert.equal(v("clever-l").data_provenance.release_at_s,null);
 assert.equal(v("clever-l").data_provenance.timer_origin,"coffee_add");
 assert.equal(v("subtext-two-l").parameters.target_total_time.effective.value,null);
 assert.equal(v("subtext-l").parameters.water_temperature.effective.value,null);
 assert.equal(v("prima-l").parameters.water_temperature.source.raw_text,"210°F");
 assert.ok(v("prima-l").data_provenance.source_phases.some(p=>p.phase==="POUR"&&p.note.includes("동심원")));
});
