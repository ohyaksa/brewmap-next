import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {createHistoricalFirestoreProductionCandidate} from "../src/historical-brew-firestore-production-candidate.mjs";
import {createHistoricalImportService,historicalRecordId,historicalContentHash,validateHistoricalPackage} from "../src/historical-brew-import-rc2.mjs";
const load=name=>JSON.parse(readFileSync(new URL("../schema/"+name,import.meta.url),"utf8"));
const rc1=load("BrewMap_Standard_DB_Schema_v1.2.0-RC1.json"),rc2=load("BrewMap_Standard_DB_Schema_v1.2.0-RC2.json");
const ajv=new Ajv2020({strict:false,allErrors:true,multipleOfPrecision:8});addFormats(ajv);ajv.addSchema(rc2);const checks=new Map();
const validateDefinition=(name,value)=>{if(!checks.has(name))checks.set(name,ajv.compile({$ref:rc2.$id+"#/$defs/"+name}));return checks.get(name)(value);};
const hash="a".repeat(64);
const value=(v,unit,origin="recorded")=>({value:v,unit,value_origin:origin,source:null});
const missing=unit=>value(null,unit,"not_recorded");
function entry(n){
 const c={source_record_key:"synthetic-"+n,recorded_date:"2026-01-01",source_row:n+1,original_experiment_no:n,bean_label_raw:"synthetic bean",dose:value(20,"g"),components_recorded:{},water:value(300,"mL","reported_measured"),bypass_water:null,device_label_raw:null,grinder_label_raw:null,native_setting_raw:null,temperature_recorded:missing("degC"),program_time_recorded:missing("s"),stages:[],measurements:{initial_beverage_g:missing("g"),tds:missing("%"),ey:missing("%")},delayed_discharge:null,initial_recovery_recorded:missing("fraction"),sensory:{acidity:missing("score_0_to_5"),sweetness:missing("score_0_to_5"),bitterness:missing("score_0_to_5"),overall_rating:value(3.9,"score_0_to_5","reported_subjective")},historical_predictions:[],memo_raw:null,flags:[]};
 return {source_record_key:c.source_record_key,content:c,record_content_sha256:historicalContentHash(c)};
}
const pkg=(n=2)=>({contract_version:"historical-brew-import-rc2-0.2.0",status:"PENDING_TRUSTED_OWNER_BINDING_NO_DB_WRITE",access_scope:"private",owner_actor_id:null,hash_contract:"BM-HISTORICAL-CANONICAL-JSON-V1",source:{sha256:hash},summary:{experiments:n,dose_g_total:20*n},source_checks:[],entries:Array.from({length:n},(_,i)=>entry(i+1)),raw_sheet_rows:{},policy:{}});
function harness({leak=false}={}){
 const store=new Map();let commits=0,staged=0;
 const port={async runTransaction(work){const writes=[];const result=await work({resolveActiveOwner:async auth=>auth==="valid-A"?{actorId:"actor_A",status:"active",actorType:"person"}:auth==="valid-B"?{actorId:"actor_B",status:"active",actorType:"person"}:{status:"inactive"},serverNow:async()=>"2026-12-03T00:00:00Z",getHistorical:async id=>{assert.equal(writes.length,0);return store.get(id)??null;},listHistoricalByOwner:async owner=>[...store.values()].filter(r=>leak||r.owner_actor_id===owner),createHistorical:async(id,record)=>{assert.ok(!store.has(id));writes.push([id,record]);staged++;}});if(writes.length){for(const [id,r] of writes)store.set(id,r);commits++;}return result;}};
 const svc=createHistoricalImportService({port,validateDefinition,enabled:true});
 return {store,svc,stats:()=>({commits,staged})};
}
const rehash=e=>{e.record_content_sha256=historicalContentHash(e.content);};
test("RC2 additive only: prior 33 collections and 45 definitions unchanged",()=>{assert.ok(ajv.validateSchema(rc2));assert.ok(ajv.compile(rc2));assert.equal(Object.keys(rc2.properties.collections.properties).length,34);const b=structuredClone(rc2);delete b.properties.collections.properties.historical_brew_records;for(const k of Object.keys(b.$defs))if(!Object.hasOwn(rc1.$defs,k))delete b.$defs[k];b.$id=rc1.$id;b.title=rc1.title;assert.deepEqual(b,rc1);});
test("create only, skip same source and same content, preserve mL and null device",async()=>{const h=harness();const p=pkg();const r=await h.svc.importPackage({verifiedAuth:"valid-A",pkg:p});assert.equal(r.createdCount,2);const again=await h.svc.importPackage({verifiedAuth:"valid-A",pkg:p});assert.equal(again.skippedCount,2);assert.deepEqual(h.stats(),{commits:1,staged:2});const record=[...h.store.values()][0];assert.equal(record.owner_actor_id,"actor_A");assert.equal(record.content.water.unit,"mL");assert.equal(record.content.device_label_raw,null);assert.equal(record.execution_eligible,false);assert.equal(record.imported_at,"2026-12-03T00:00:00Z");assert.equal(record.recorded_date,"2026-01-01");});
test("default disabled and inactive auth denied",async()=>{assert.throws(()=>createHistoricalImportService(),/DISABLED/);const h=harness();await assert.rejects(h.svc.importPackage({verifiedAuth:"inactive",pkg:pkg()}),/ACTIVE_PERSON_OWNER_REQUIRED/);assert.equal(h.store.size,0);});
test("same source content separated by verified owner",async()=>{const h=harness();await h.svc.importPackage({verifiedAuth:"valid-A",pkg:pkg()});await h.svc.importPackage({verifiedAuth:"valid-B",pkg:pkg()});assert.equal(h.store.size,4);assert.notEqual(historicalRecordId("actor_A",hash,"synthetic-1"),historicalRecordId("actor_B",hash,"synthetic-1"));});
test("changed same source content rejects entire batch before creates",async()=>{const h=harness();await h.svc.importPackage({verifiedAuth:"valid-A",pkg:pkg(1)});const p=pkg(2);p.entries.reverse();p.entries[1].content.memo_raw="conflict";rehash(p.entries[1]);await assert.rejects(h.svc.importPackage({verifiedAuth:"valid-A",pkg:p}),/HISTORICAL_IMPORT_CONFLICT/);assert.deepEqual(h.stats(),{commits:1,staged:1});});
test("tampered hash, summary and duplicate key rejected",()=>{const p=pkg();p.entries[0].content.memo_raw="tamper";assert.throws(()=>validateHistoricalPackage(p,validateDefinition),/CONTENT_HASH_MISMATCH/);const q=pkg();q.summary.dose_g_total=1;assert.throws(()=>validateHistoricalPackage(q,validateDefinition),/IMPORT_SUMMARY_MISMATCH/);const d=pkg();d.entries[1]=structuredClone(d.entries[0]);assert.throws(()=>validateHistoricalPackage(d,validateDefinition),/DUPLICATE_SOURCE_RECORD/);});
test("no supplied owner, execution flags or foreign session binding",async()=>{const p=pkg();p.owner_actor_id="actor_B";assert.throws(()=>validateHistoricalPackage(p,validateDefinition),/SCHEMA_INVALID/);const h=harness();await h.svc.importPackage({verifiedAuth:"valid-A",pkg:pkg(1)});const r=[...h.store.values()][0];for(const patch of [{access_scope:"catalog"},{execution_eligible:true},{linked_brew_session_id:"live"},{owner_actor_id:""}])assert.equal(validateDefinition("HistoricalBrewRecord",{...r,...patch}),false);});
test("historical predictions stay unverified; direct D5 cannot be estimated",()=>{const p=pkg();const c=p.entries[0].content;c.delayed_discharge={d5_direct:value(1,"g","estimated_from_d15"),d15_original:missing("g"),d5_transfer:missing("g"),note:null};rehash(p.entries[0]);assert.throws(()=>validateHistoricalPackage(p,validateDefinition),/D5_DIRECT_ORIGIN_INVALID/);const q=pkg();q.entries[0].content.measurements.tds=value(1.4,"%","planned");rehash(q.entries[0]);assert.throws(()=>validateHistoricalPackage(q,validateDefinition),/PREDICTION_IN_ACTUAL_MEASUREMENT/);});
test("prior Session schema not weakened and historical import not a live Session",()=>{const r=entry(1).content;assert.equal(validateDefinition("BrewSession",r),false);});

test("history query isolates owners and fails closed on a leaking adapter",async()=>{const h=harness();await h.svc.importPackage({verifiedAuth:"valid-A",pkg:pkg(2)});await h.svc.importPackage({verifiedAuth:"valid-B",pkg:pkg(1)});const a=await h.svc.listRecords({verifiedAuth:"valid-A"});const b=await h.svc.listRecords({verifiedAuth:"valid-B"});assert.equal(a.length,2);assert.equal(b.length,1);assert.ok(a.every(r=>r.owner_actor_id==="actor_A"));assert.ok(b.every(r=>r.owner_actor_id==="actor_B"));assert.deepEqual(h.stats(),{commits:2,staged:3});const l=harness({leak:true});await l.svc.importPackage({verifiedAuth:"valid-B",pkg:pkg(1)});await assert.rejects(l.svc.listRecords({verifiedAuth:"valid-A"}),/OWNER_SCOPE_OR_INTEGRITY_VIOLATION/);});

test("preview uses the same owner and conflict checks without staging or committing",async()=>{
 const h=harness(),p=pkg();
 assert.deepEqual(await h.svc.previewPackage({verifiedAuth:"valid-A",pkg:p}),{mode:"READ_ONLY_PREFLIGHT",wouldCreateCount:2,skippedCount:0,writeCount:0});
 assert.deepEqual(h.stats(),{commits:0,staged:0});
 await h.svc.importPackage({verifiedAuth:"valid-A",pkg:p});
 assert.deepEqual(await h.svc.previewPackage({verifiedAuth:"valid-A",pkg:p}),{mode:"READ_ONLY_PREFLIGHT",wouldCreateCount:0,skippedCount:2,writeCount:0});
 p.entries[0].content.memo_raw="conflict";rehash(p.entries[0]);
 await assert.rejects(h.svc.previewPackage({verifiedAuth:"valid-A",pkg:p}),/HISTORICAL_IMPORT_CONFLICT/);
 assert.deepEqual(h.stats(),{commits:1,staged:2});
});
function productionMock(){
 const uid="synthetic-production-test-uid",owner="usr1_"+"A".repeat(43),actor="synthetic-actor";
 const prefix="projects/brewmap-next/databases/(default)/documents/";
 const S=stringValue=>({stringValue});
 const account={name:prefix+"user_accounts/"+owner,fields:{owner_user_id:S(owner),auth_uid:S(uid),canonical_user_id:S("user123"),account_lifecycle_status:S("ACTIVE"),actor_id:S(actor)}};
 const docs=new Map([[account.name,account],[prefix+"identity_crosswalks/"+uid,{name:prefix+"identity_crosswalks/"+uid,fields:{auth_uid:S(uid),owner_user_id:S(owner),provisioning_request_id:S("prv_12345678-1234-4234-8234-123456789abc"),created_at:{timestampValue:"2026-12-03T00:00:00Z"}}}],[prefix+"actors/"+actor,{name:prefix+"actors/"+actor,fields:{actor_id:S(actor),actor_type:S("person"),status:S("active")}}]]);
 const requests=[],authCalls=[];
 const serverApproval={projectId:"brewmap-next",trustedServerVerified:true,iamReviewed:true,rulesReviewed:true,importAndRecoveryReviewed:true};
 const common={enabled:true,projectId:"brewmap-next",serverApproval,validateDefinition,now:()=>new Date("2026-12-03T00:00:00Z"),adminAuth:{async verifyIdToken(token,checkRevoked){authCalls.push({token,checkRevoked});if(token!=="valid-synthetic")throw Error("TOKEN_INVALID");return {uid,sub:uid,aud:"brewmap-next",iss:"https://securetoken.google.com/brewmap-next"};}},getAccessToken:async()=>"synthetic-oauth-token",
 fetchImpl:async(url,init)=>{
  const u=new URL(url);assert.equal(u.origin,"https://firestore.googleapis.com");assert.equal(init.redirect,"error");assert.equal(init.headers.authorization,"Bearer synthetic-oauth-token");
  const op=u.pathname.split(":").at(-1),body=JSON.parse(init.body??"{}");requests.push({op,body});
  const json=x=>new Response(JSON.stringify(x),{status:200});
  if(op==="beginTransaction")return json({transaction:"synthetic-transaction"});
  if(op==="batchGet")return json(body.documents.map(name=>docs.has(name)?{found:docs.get(name)}:{missing:name}));
  if(op==="runQuery"){const col=body.structuredQuery.from[0].collectionId;const f=body.structuredQuery.where.fieldFilter;return json([...docs.values()].filter(d=>d.name.startsWith(prefix+col+"/")&&d.fields[f.field.fieldPath]?.stringValue===f.value.stringValue).map(document=>({document})));}
  if(op==="rollback")return json({});
  if(op==="commit"){for(const w of body.writes){assert.deepEqual(w.currentDocument,{exists:false});assert.ok(w.update.name.startsWith(prefix+"historical_brew_records/"));assert.ok(!docs.has(w.update.name));docs.set(w.update.name,w.update);}return json({writeResults:body.writes.map(()=>({}))});}
  throw Error("unexpected mock operation");
 }};
 return {common,requests,authCalls,docs};
}
test("production candidate default disabled, project/approval boundaries, and read-only guard",async()=>{
 const h=productionMock();
 assert.throws(()=>createHistoricalFirestoreProductionCandidate(),/PRODUCTION_DISABLED/);
 assert.throws(()=>createHistoricalFirestoreProductionCandidate({...h.common,projectId:"demo-brewmap-next"}),/PROJECT_MISMATCH/);
 assert.throws(()=>createHistoricalFirestoreProductionCandidate({...h.common,serverApproval:{}}),/BOUNDARY_NOT_APPROVED/);
 assert.throws(()=>createHistoricalFirestoreProductionCandidate({...h.common,createEnabled:true,serverApproval:{...h.common.serverApproval,importAndRecoveryReviewed:false}}),/CREATE_NOT_APPROVED/);
 const adapter=createHistoricalFirestoreProductionCandidate(h.common);
 assert.throws(()=>adapter.importPackage({idToken:"valid-synthetic",pkg:pkg()}),/CREATE_DISABLED/);
 assert.equal(h.requests.length,0);
 assert.deepEqual(await adapter.previewPackage({idToken:"valid-synthetic",pkg:pkg()}),{mode:"READ_ONLY_PREFLIGHT",wouldCreateCount:2,skippedCount:0,writeCount:0});
 assert.equal(h.authCalls[0].checkRevoked,true);assert.equal(h.requests.filter(r=>r.op==="commit").length,0);
 assert.equal(h.requests.at(-1).op,"rollback");
});
test("production candidate uses revocation-aware Auth and create-only transport with mock Firestore; no network",async()=>{
 const h=productionMock(),adapter=createHistoricalFirestoreProductionCandidate({...h.common,createEnabled:true}),p=pkg();
 await assert.rejects(adapter.importPackage({idToken:"bad-token",pkg:p}),/TOKEN_INVALID/);assert.equal(h.requests.length,0);
 const r=await adapter.importPackage({idToken:"valid-synthetic",pkg:p});assert.equal(r.createdCount,2);
 assert.equal(h.requests.filter(r=>r.op==="commit").length,1);
 const replay=await adapter.importPackage({idToken:"valid-synthetic",pkg:p});assert.equal(replay.skippedCount,2);
 assert.equal(h.requests.filter(r=>r.op==="commit").length,1);
 const rows=await adapter.listRecords({idToken:"valid-synthetic"});assert.deepEqual(rows.map(r=>r.content),p.entries.map(e=>e.content));assert.ok(h.authCalls.every(c=>c.checkRevoked===true));
});
