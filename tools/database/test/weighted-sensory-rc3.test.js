import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {QUALITY_WEIGHTS,QUALITY_POLICY_VERSION,validateWeightedQualityAssessment,validateNewRecordRc3} from "../src/bm-sdb-rc3-business-validator.mjs";
const load=name=>JSON.parse(readFileSync(new URL("../schema/"+name,import.meta.url),"utf8"));
const rc2=load("BrewMap_Standard_DB_Schema_v1.2.0-RC2.json"),rc3=load("BrewMap_Standard_DB_Schema_v1.2.0-RC3.json");
const ajv=new Ajv2020({strict:false,allErrors:true,multipleOfPrecision:8});addFormats(ajv);ajv.addSchema(rc3);
const check=name=>ajv.compile({$ref:rc3.$id+"#/$defs/"+name});
const keys=Object.keys(QUALITY_WEIGHTS);
const draft=(v=4.2)=>({policy_version:QUALITY_POLICY_VERSION,policy_status:"review_only",score_basis:"weighted_personal_quality",scores:Object.fromEntries(keys.map(k=>[k,v])),weights:{...QUALITY_WEIGHTS},assessment_status:"complete",weighted_quality_score:v});
const evaluation=()=>({evaluation_id:"synthetic-evaluation",brew_session_id:"synthetic-session",evaluator_id:"actor_A",evaluation_status:"recorded",fields:{acidity:{value:3.7,status:"recorded"},overall_rating:{value:3.9,status:"recorded"}},created_at:"2026-12-03T00:00:00Z"});
const context={ownerActorId:"actor_A",resolve:(collection,id)=>collection==="brew_sessions"&&id==="synthetic-session"?{owner_actor_id:"actor_A"}:null};
test("RC3 is additive with exactly six template precision corrections; all historical definitions unchanged",()=>{
 assert.ok(ajv.validateSchema(rc3));assert.ok(ajv.compile(rc3));assert.equal(Object.keys(rc3.properties.collections.properties).length,34);
 const b=structuredClone(rc3);delete b.$defs.WeightedQualityAssessmentReview;delete b.$defs.TastingEvaluation.properties.quality_assessment;
 const changed=["acidity","sweetness","bitterness","body","balance","overall_rating"];
 for(const k of changed){assert.equal(b.properties.evaluation_template.properties.fields.properties[k].properties.value.multipleOf,0.1);b.properties.evaluation_template.properties.fields.properties[k].properties.value.multipleOf=0.5;}
 b.$id=rc2.$id;b.title=rc2.title;assert.deepEqual(b,rc2);
 assert.deepEqual(rc3.$defs.WeightedQualityAssessmentReview.properties.weights.const,QUALITY_WEIGHTS);
});
test("old tasting evaluation remains valid and unchanged; weighted quality stored separately",()=>{
 const original=evaluation(),before=JSON.stringify(original);assert.ok(check("TastingEvaluation")(original));assert.deepEqual(validateNewRecordRc3("tasting_evaluations",original,context),[]);
 const newRecord={...original,quality_assessment:draft()};assert.ok(check("TastingEvaluation")(newRecord));assert.deepEqual(validateNewRecordRc3("tasting_evaluations",newRecord,context),[]);assert.equal(JSON.stringify(original),before);assert.equal(newRecord.fields.overall_rating.value,3.9);
});
test("compute exact weighted arithmetic, reject forged derived score and changed policy or weights",()=>{
 const a=draft(4);a.scores.balance_satisfaction=4.1;a.weighted_quality_score=4.025;
 assert.ok(check("WeightedQualityAssessmentReview")(a));assert.deepEqual(validateWeightedQualityAssessment(a),[]);
 for(const bad of [{...a,weighted_quality_score:4.5},{...a,policy_version:"unknown"},{...a,weights:{...a.weights,balance_satisfaction:26}}])assert.ok(validateWeightedQualityAssessment(bad).length);
});
test("distinguishes unassessed null from genuine zero; rejects false completion and invalid increments",()=>{
 const a=draft(0);assert.ok(check("WeightedQualityAssessmentReview")(a));assert.deepEqual(validateWeightedQualityAssessment(a),[]);
 const incomplete={...a,scores:{...a.scores,aroma_satisfaction:null},assessment_status:"incomplete",weighted_quality_score:null};
 assert.ok(check("WeightedQualityAssessmentReview")(incomplete));assert.deepEqual(validateWeightedQualityAssessment(incomplete),[]);
 assert.equal(check("WeightedQualityAssessmentReview")({...incomplete,assessment_status:"complete"}),false);
 assert.equal(check("WeightedQualityAssessmentReview")({...a,scores:{...a.scores,acidity_quality:4.25}}),false);
 assert.ok(validateWeightedQualityAssessment({...incomplete,weighted_quality_score:0}).length);
});
test("quality-only entered draft is reviewable; all-null, cross-owner and missing parent fail",()=>{
 const r={...evaluation(),fields:{},quality_assessment:draft(4)};
 assert.deepEqual(validateNewRecordRc3("tasting_evaluations",r,context),[]);
 assert.ok(validateNewRecordRc3("tasting_evaluations",{...r,evaluator_id:"actor_B"},context).some(e=>e.code==="QUALITY_EVALUATOR_OWNER_MISMATCH"));
 assert.ok(validateNewRecordRc3("tasting_evaluations",r,{...context,ownerActorId:"actor_B"}).some(e=>e.code==="OWNER_MISMATCH"));
 assert.ok(validateNewRecordRc3("tasting_evaluations",r,{...context,resolve:()=>null}).some(e=>e.code==="REFERENCE_NOT_FOUND"));
 const empty={...draft(),scores:Object.fromEntries(keys.map(k=>[k,null])),assessment_status:"incomplete",weighted_quality_score:null};
 assert.ok(validateNewRecordRc3("tasting_evaluations",{...r,quality_assessment:empty},context).some(e=>e.code==="EMPTY_EVALUATION"));
});
