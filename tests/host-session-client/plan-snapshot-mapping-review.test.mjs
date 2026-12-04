import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {reviewManualPourSnapshot} from "../../tools/host-session-client/src/plan-snapshot-mapping-review.mjs";
import {createBrewSessionDraftMapper} from "../../tools/timer-authority/src/brew-session-mapper.mjs";
import {createSchemaDefinitionValidator} from "../../tools/database/src/schema-validator.js";
const schema=JSON.parse(readFileSync(new URL("../../tools/database/schema/BrewMap_Standard_DB_Schema_v1.2.0-RC3.json",import.meta.url),"utf8"));
const validate=createSchemaDefinitionValidator(schema,"BrewSession");
import {fixture} from "./plan-snapshot-review-fixture.mjs";

test("confirmed manual review maps exact mass/time and unknown provenance to existing RC3 shape",()=>{
 const f=fixture(),r=reviewManualPourSnapshot(f),d=r.candidateSessionDraft;
 assert.equal(r.executionEligible,false);assert.equal(d.plan_snapshot.pour_events.length,8);
 assert.equal(d.plan_snapshot.pour_events.at(-1).timing.end_s.value,140);
 assert.equal(r.unallocatedTimeS,10);assert.equal(d.plan_snapshot.parameters.bypass_water.effective.value,null);
 assert.equal(d.plan_snapshot.parameters.brew_ratio.effective.value,15);
 assert.equal(d.plan_snapshot.pour_events.reduce((s,e)=>s+Math.round(e.water.added_g.value*10),0),3000);
 assert.equal(d.plan_snapshot.pour_events[0].motion.status,"not_yet_recorded");
 assert.ok(!("calculation_result_ref" in d.plan_snapshot));assert.ok(!("grind_context" in d.plan_snapshot));
 const mapped=createBrewSessionDraftMapper({now:()=>1800000000000})({sessionId:"synthetic-session-review",ownerActorId:"synthetic-actor-review",sessionDraft:d});
 const result=validate(mapped);assert.equal(result.valid,true,JSON.stringify(result.errors));
 f.plan.stages[0].addedG=999;assert.equal(d.plan_snapshot.pour_events[0].water.added_g.value,40);assert.ok(Object.isFrozen(d.plan_snapshot));
});
test("rejects production, inferred stages, ambiguous device and modified reviewed totals",()=>{
 for(const patch of [{mode:"production"},{confirmation:"PREVIEW"},{stageOrigin:"reference_unknown"},{deviceId:"kalita"},{selectedBeanId:""}])assert.throws(()=>reviewManualPourSnapshot({...fixture(),...patch}));
 const f=fixture();f.plan.stages[2].cumulativeG=200;assert.throws(()=>reviewManualPourSnapshot(f),/MAPPING_STAGE_TAMPERED/);
 const b=fixture();b.plan.analysis.source.kind="recommendation_reference";assert.throws(()=>reviewManualPourSnapshot(b),/MAPPING_MANUAL_ONLY/);
 const g=fixture();g.plan.grind.choice="encore_original";assert.throws(()=>reviewManualPourSnapshot(g),/MAPPING_DIRECT_D_ONLY/);
});
