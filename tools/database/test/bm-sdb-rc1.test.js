import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {validateNewRecord} from "../src/bm-sdb-rc1-business-validator.mjs";
const read = name => JSON.parse(readFileSync(new URL("../schema/"+name,import.meta.url),"utf8"));
const baseline=read("BrewMap_Standard_DB_Schema_v1.1.0.reconstructed.json");
const rc=read("BrewMap_Standard_DB_Schema_v1.2.0-RC1.json");
const ajv=new Ajv2020({strict:false,allErrors:true,multipleOfPrecision:8});
addFormats(ajv);
test("both full schemas compile under Draft 2020-12",()=>{assert.equal(ajv.validateSchema(baseline),true,JSON.stringify(ajv.errors));assert.equal(ajv.validateSchema(rc),true,JSON.stringify(ajv.errors));ajv.addSchema(baseline);ajv.addSchema(rc);assert.equal(typeof ajv.getSchema(baseline.$id),"function");assert.equal(typeof ajv.getSchema(rc.$id),"function");});
test("all existing collection names are retained and 3 optional definitions added",()=>{const a=baseline.properties.collections,b=rc.properties.collections;assert.equal(Object.keys(b.properties).length,33);assert.deepEqual(b.required,a.required);for(const k of Object.keys(a.properties))assert.ok(k in b.properties);});
test("RC1 item validators preserve numeric precision and optional evaluation fields",()=>{const check=ajv.getSchema(rc.$id+"#/$defs/TastingEvaluation");const sample={evaluation_id:"e",brew_session_id:"s",evaluator_id:"a",evaluation_status:"recorded",created_at:"2026-12-03T00:00:00Z",fields:{acidity:{value:3.7,status:"recorded"}}};assert.ok(check(sample),JSON.stringify(check.errors));sample.fields.acidity.value=3.75;assert.equal(check(sample),false);sample.fields.acidity.value=0;assert.ok(check(sample));});
test("read-compatible legacy measurement definition remains typed",()=>{const check=ajv.getSchema(rc.$id+"#/$defs/ExtractionMeasurement");assert.ok(check({measurement_id:"m",brew_session_id:"s",created_at:"2026-12-03T00:00:00Z",measurements:{tds:{value:null,unit:"%",status:"not_measured",method:"unknown"}}}),JSON.stringify(check.errors));});
const owner="actor-a";
const session={owner_actor_id:owner};
const ctx={ownerActorId:owner,resolve:(col,key)=>col==="brew_sessions"&&key==="s"?session:col==="brewing_devices"&&key==="d"?{device_id:"d",status:"active"}:col==="bean_masters"?{access_scope:"catalog"}:col==="purchase_records"?{purchaser_actor_id:owner,bean_id:key}:col==="vendors"?{vendor_id:"v",access_scope:"catalog"}:col==="vendor_products"?{vendor_id:"v",access_scope:"catalog"}:col==="grinders"?{grinder_id:key}:null};
const fixtures=[
  {
    "name": "3.7 score",
    "col": "tasting_evaluations",
    "rec": {
      "brew_session_id": "s",
      "fields": {
        "acidity": {
          "value": 3.7,
          "status": "recorded"
        }
      }
    },
    "ctxExtra": {},
    "expected": null
  },
  {
    "name": "zero score",
    "col": "tasting_evaluations",
    "rec": {
      "brew_session_id": "s",
      "fields": {
        "acidity": {
          "value": 0,
          "status": "recorded"
        }
      }
    },
    "ctxExtra": {},
    "expected": null
  },
  {
    "name": "null only",
    "col": "tasting_evaluations",
    "rec": {
      "brew_session_id": "s",
      "fields": {
        "acidity": {
          "value": null,
          "status": "recorded"
        }
      }
    },
    "ctxExtra": {},
    "expected": "EMPTY_EVALUATION"
  },
  {
    "name": "3.75 invalid",
    "col": "tasting_evaluations",
    "rec": {
      "brew_session_id": "s",
      "fields": {
        "acidity": {
          "value": 3.75,
          "status": "recorded"
        }
      }
    },
    "ctxExtra": {},
    "expected": "SENSORY_PRECISION_INVALID"
  },
  {
    "name": "valid blend",
    "col": "brew_sessions",
    "rec": {
      "owner_actor_id": "actor-a",
      "device_id": "d",
      "brew_type": "blend",
      "plan_snapshot": {
        "blend_snapshot": {
          "total_dose_g": 20,
          "components": [
            {
              "component_id": "c1",
              "bean_id": "a",
              "purchase_record_id": "a",
              "applied_ratio_bp": 7500,
              "planned_dose_g": 15
            },
            {
              "component_id": "c2",
              "bean_id": "b",
              "purchase_record_id": "b",
              "applied_ratio_bp": 2500,
              "planned_dose_g": 5
            }
          ]
        }
      }
    },
    "ctxExtra": {},
    "expected": null
  },
  {
    "name": "invalid ratio",
    "col": "brew_sessions",
    "rec": {
      "owner_actor_id": "actor-a",
      "device_id": "d",
      "brew_type": "blend",
      "plan_snapshot": {
        "blend_snapshot": {
          "total_dose_g": 20,
          "components": [
            {
              "component_id": "c1",
              "bean_id": "a",
              "purchase_record_id": "a",
              "applied_ratio_bp": 7500,
              "planned_dose_g": 15
            },
            {
              "component_id": "c2",
              "bean_id": "b",
              "purchase_record_id": "b",
              "applied_ratio_bp": 2400,
              "planned_dose_g": 5
            }
          ]
        }
      }
    },
    "ctxExtra": {},
    "expected": "BLEND_RATIO_SUM_INVALID"
  },
  {
    "name": "wrong device",
    "col": "brew_sessions",
    "rec": {
      "owner_actor_id": "actor-a",
      "device_id": "bad",
      "brew_type": "blend",
      "plan_snapshot": {
        "blend_snapshot": {
          "total_dose_g": 20,
          "components": [
            {
              "component_id": "c1",
              "bean_id": "a",
              "purchase_record_id": "a",
              "applied_ratio_bp": 7500,
              "planned_dose_g": 15
            },
            {
              "component_id": "c2",
              "bean_id": "b",
              "purchase_record_id": "b",
              "applied_ratio_bp": 2500,
              "planned_dose_g": 5
            }
          ]
        }
      }
    },
    "ctxExtra": {},
    "expected": "REFERENCE_NOT_FOUND"
  },
  {
    "name": "wrong owner",
    "col": "brew_sessions",
    "rec": {
      "owner_actor_id": "other",
      "device_id": "d",
      "brew_type": "blend",
      "plan_snapshot": {
        "blend_snapshot": {
          "total_dose_g": 20,
          "components": [
            {
              "component_id": "c1",
              "bean_id": "a",
              "purchase_record_id": "a",
              "applied_ratio_bp": 7500,
              "planned_dose_g": 15
            },
            {
              "component_id": "c2",
              "bean_id": "b",
              "purchase_record_id": "b",
              "applied_ratio_bp": 2500,
              "planned_dose_g": 5
            }
          ]
        }
      }
    },
    "ctxExtra": {},
    "expected": "OWNER_MISMATCH"
  },
  {
    "name": "unknown TDS",
    "col": "extraction_measurements",
    "rec": {
      "brew_session_id": "s",
      "measurements": {
        "tds": {
          "status": "not_measured",
          "value": null
        }
      }
    },
    "ctxExtra": {},
    "expected": null
  },
  {
    "name": "estimate as actual",
    "col": "extraction_measurements",
    "rec": {
      "brew_session_id": "s",
      "measurements": {
        "tds": {
          "status": "estimated",
          "value": 1.3
        }
      }
    },
    "ctxExtra": {},
    "expected": "ESTIMATE_NOT_ACTUAL"
  },
  {
    "name": "wrong TDS unit",
    "col": "extraction_measurements",
    "rec": {
      "brew_session_id": "s",
      "measurements": {
        "tds": {
          "status": "measured",
          "value": 1.3,
          "unit": "g",
          "method": "refractometer"
        }
      }
    },
    "ctxExtra": {},
    "expected": "TDS_MEASUREMENT_INVALID"
  },
  {
    "name": "actual EY without lineage",
    "col": "extraction_measurements",
    "rec": {
      "brew_session_id": "s",
      "measurements": {
        "ey": {
          "status": "calculated",
          "value": 19,
          "unit": "%"
        }
      }
    },
    "ctxExtra": {},
    "expected": "EY_LINEAGE_REQUIRED"
  },
  {
    "name": "purchase with unknown price",
    "col": "purchase_records",
    "rec": {
      "purchaser_actor_id": "actor-a",
      "vendor_id": "v",
      "vendor_product_id": "p"
    },
    "ctxExtra": {},
    "expected": null
  },
  {
    "name": "purchase price without currency",
    "col": "purchase_records",
    "rec": {
      "purchaser_actor_id": "actor-a",
      "vendor_id": "v",
      "vendor_product_id": "p",
      "purchase_price": {
        "effective": {
          "value": 20000
        }
      }
    },
    "ctxExtra": {},
    "expected": "PRICE_CURRENCY_REQUIRED"
  },
  {
    "name": "untrusted catalog",
    "col": "bean_masters",
    "rec": {
      "access_scope": "catalog"
    },
    "ctxExtra": {},
    "expected": "CATALOG_WRITE_FORBIDDEN"
  },
  {
    "name": "private own bean",
    "col": "bean_masters",
    "rec": {
      "access_scope": "private",
      "owner_actor_id": "actor-a"
    },
    "ctxExtra": {},
    "expected": null
  },
  {
    "name": "D half-up",
    "col": "grinder_conversion_profiles",
    "rec": {
      "grinder_id": "g",
      "rows": [
        {
          "native_grinder_setting": 4.5,
          "raw_d": 13.5,
          "brewmap_standard_d": 14
        }
      ]
    },
    "ctxExtra": {
      "trustedCatalogWriter": true
    },
    "expected": null
  },
  {
    "name": "D wrong rounding",
    "col": "grinder_conversion_profiles",
    "rec": {
      "grinder_id": "g",
      "rows": [
        {
          "native_grinder_setting": 4.5,
          "raw_d": 13.5,
          "brewmap_standard_d": 13
        }
      ]
    },
    "ctxExtra": {
      "trustedCatalogWriter": true
    },
    "expected": "GRINDER_D_ROUNDING_INVALID"
  },
  {
    "name": "no pair",
    "col": "prediction_snapshots",
    "rec": {
      "owner_actor_id": "actor-a",
      "predicted_outputs": {
        "metrics": []
      }
    },
    "ctxExtra": {},
    "expected": "CALCULATION_PAIR_MISMATCH"
  }
];
for(const {name,col,rec,ctxExtra,expected} of fixtures)test("business: "+name,()=>{const issues=validateNewRecord(col,rec,{...ctx,...ctxExtra});if(expected)assert.ok(issues.some(x=>x.code===expected),JSON.stringify(issues));else assert.deepEqual(issues,[]);});
