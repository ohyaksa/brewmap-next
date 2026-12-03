import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {mapEquipmentRc3,resolveEquipmentChoice} from "../src/equipment-catalog-rc3.mjs";
const load=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),"utf8"));
const input={referenceIndex:load("../fixtures/bm-sdb-v1.1.2-reference-index.json"),cleverReference:load("../../../src/features/recipes/cleverReferenceCatalog.json"),conversionSpec:load("../../../src/features/recipes/grinderConversionSpec.json"),createdAt:"2026-12-04T00:00:00Z"};
const schema=load("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC3.json");
const ajv=new Ajv2020({strict:false,allErrors:true,multipleOfPrecision:8});addFormats(ajv);ajv.addSchema(schema);
const vs=new Map();
function validate(c,r){if(!vs.has(c))vs.set(c,ajv.compile({$ref:schema.$id+"#/properties/collections/properties/"+c+"/items"}));const v=vs.get(c);assert.ok(v(r),c+":"+JSON.stringify(v.errors));return true;}
test("equipment RC3 keeps all ten registry IDs, separates Kalita and preserves Clever rows",()=>{
 const before=JSON.stringify(input),p=mapEquipmentRc3(input,validate),c=p.collections;
 assert.equal(JSON.stringify(input),before);assert.equal(c.brewing_devices.length,10);
 assert.deepEqual(c.brewing_devices.slice(-2),input.cleverReference.brewing_devices);
 assert.equal(p.crosswalk.length,5);assert.equal(resolveEquipmentChoice(p,"kalita"),null);
 assert.equal(resolveEquipmentChoice(p,"kalita","DEV-KALITA-WAVE-155"),"DEV-KALITA-WAVE-155");
 assert.equal(resolveEquipmentChoice(p,"kalita","DEV-CLEVER-DRIPPER-L"),null);
 assert.equal(resolveEquipmentChoice(p,"clever_s"),"DEV-CLEVER-DRIPPER-S");
 assert.equal(p.writeCount,0);assert.equal(p.executionReadyCount,0);
});
test("four selected grinder profiles have 110 exact scoped rows and preserve native/raw/rounded values",()=>{
 const p=mapEquipmentRc3(input,validate),ps=p.collections.grinder_conversion_profiles;
 assert.deepEqual(ps.map(x=>x.rows.length),[40,16,32,22]);assert.equal(p.excludedModels.length,9);
 const f=ps.find(x=>x.native_grinder_scale==="feima_600n");
 assert.deepEqual(f.rows.filter(r=>r.brew_method==="hand-drip").map(r=>[r.native_grinder_setting,r.brewmap_standard_d]),[[4,14],[4.5,16],[5,18]]);
 assert.equal(f.rows.find(r=>r.brew_method==="chemex-clever"&&r.native_grinder_setting===5.5).brewmap_standard_d,20);
 assert.ok(ps.every(p=>p.rows.every(r=>r.brewmap_standard_d===Math.floor(r.raw_d+0.5))));
 assert.ok(ps.every(p=>p.calibration_context.physical_psd_equivalence===false));
 console.log("EQUIPMENT_RC3 devices=10 choices=5 grinder_profiles=4 rows=110 held_models=9");
});
test("unapproved extra grinder and missing device fail closed",()=>{
 const x=structuredClone(input);x.referenceIndex.brewing_devices.pop();assert.throws(()=>mapEquipmentRc3(x,validate),/REGISTRY_COUNT/);
 const y=structuredClone(input);y.conversionSpec.profiles.push(y.conversionSpec.profiles[0]);assert.throws(()=>mapEquipmentRc3(y,validate));
});
