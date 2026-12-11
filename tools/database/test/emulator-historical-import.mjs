import test from "node:test";
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {createHistoricalFirestoreEmulatorAdapter} from "../src/historical-brew-firestore-emulator-adapter.mjs";
import {historicalContentHash} from "../src/historical-brew-import-rc2.mjs";
const projectId="demo-brewmap-next";
function loopback(env){
 const u=new URL("http://"+process.env[env]);
 assert.ok(["localhost","127.0.0.1","[::1]"].includes(u.hostname)&&u.port,env+" must be loopback emulator");return u.origin;
}
const schema=JSON.parse(readFileSync(new URL("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC2.json",import.meta.url),"utf8"));
const ajv=new Ajv2020({strict:false,allErrors:true,multipleOfPrecision:8});addFormats(ajv);ajv.addSchema(schema);
const validateDefinition=(name,value)=>ajv.getSchema(schema.$id+"#/$defs/"+name)(value);
const rc4=JSON.parse(readFileSync(new URL("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC4.json",import.meta.url),"utf8"));
const nativeAjv=new Ajv2020({strict:false,allErrors:true,multipleOfPrecision:8});addFormats(nativeAjv);nativeAjv.addSchema(rc4);
const validateNative=(name,value)=>nativeAjv.getSchema(rc4.$id+"#/$defs/"+name)(value);
const val=(value,unit,value_origin="recorded")=>({value,unit,value_origin,source:null});
const missing=unit=>val(null,unit,"not_recorded");
const hash="c".repeat(64);
function pkg(n=27){
 const entries=Array.from({length:n},(_,i)=>{
  const dose=i===0?30:20;
  const c={source_record_key:"synthetic-"+(i+1),recorded_date:"2026-01-01",source_row:i+2,original_experiment_no:i+1,bean_label_raw:"Synthetic only",dose:val(dose,"g"),components_recorded:{},water:val(300,"mL","reported_measured"),bypass_water:null,device_label_raw:null,grinder_label_raw:null,native_setting_raw:null,temperature_recorded:missing("degC"),program_time_recorded:missing("s"),stages:[],measurements:{initial_beverage_g:missing("g"),tds:missing("%"),ey:missing("%")},delayed_discharge:null,initial_recovery_recorded:missing("fraction"),sensory:{acidity:missing("score_0_to_5"),sweetness:missing("score_0_to_5"),bitterness:missing("score_0_to_5"),overall_rating:val(3.9,"score_0_to_5","reported_subjective")},historical_predictions:[],memo_raw:null,flags:[]};
  return {source_record_key:c.source_record_key,content:c,record_content_sha256:historicalContentHash(c)};
 });
 return {contract_version:"historical-brew-import-rc2-0.2.0",status:"PENDING_TRUSTED_OWNER_BINDING_NO_DB_WRITE",access_scope:"private",owner_actor_id:null,hash_contract:"BM-HISTORICAL-CANONICAL-JSON-V1",source:{sha256:hash},summary:{experiments:n,dose_g_total:20*n+10},source_checks:[],entries,raw_sheet_rows:{},policy:{}};
}
const S=stringValue=>({stringValue});
test("historical Firestore: Auth Emulator identity, 27-document atomic import, replay, private query, conflict and direct Rules denial",async()=>{
 const firestore=loopback("FIRESTORE_EMULATOR_HOST"),auth=loopback("FIREBASE_AUTH_EMULATOR_HOST");
 const base=firestore+"/v1/projects/"+projectId+"/databases/(default)/documents";
 const paths=[];
 const request=async(url,init)=>{const r=await fetch(url,{...init,redirect:"error"});assert.ok(r.ok,"emulator request failed "+r.status+" "+await (r.ok?Promise.resolve(""):r.text()));return r.json();};
 const authRequest=(action,body)=>request(auth+"/identitytoolkit.googleapis.com/v1/accounts:"+action+"?key=demo-api-key",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
 const seed=async(path,fields)=>{await request(base+"/"+path,{method:"PATCH",headers:{authorization:"Bearer owner","content-type":"application/json"},body:JSON.stringify({fields})});paths.push(path);};
 const accounts=[];
 async function account(actorType="person",status="active"){
  const token=await authRequest("signUp",{email:randomUUID()+"@brewmap.local",password:"Synthetic-test-123",returnSecureToken:true});
  accounts.push(token.idToken);
  const uid=token.localId,owner="usr1_"+createHash("sha256").update(uid).digest("base64url"),actor=actorType===null?null:"hist_test_"+randomUUID();
  await seed("identity_crosswalks/"+uid,{auth_uid:S(uid),owner_user_id:S(owner),provisioning_request_id:S("prv_"+randomUUID()),created_at:{timestampValue:new Date().toISOString()}});
  await seed("user_accounts/"+owner,{owner_user_id:S(owner),auth_uid:S(uid),canonical_user_id:S("user123"),account_lifecycle_status:S("ACTIVE"),actor_id:actor===null?{nullValue:null}:S(actor)});
  if(actor!==null)await seed("actors/"+actor,{actor_id:S(actor),actor_type:S(actorType),status:S(status)});
  return {idToken:token.idToken,uid,actor,owner};
 }
 let commits=0,begins=0;
 const adapterConfig={projectId,emulatorOrigin:firestore,enabled:true,validateDefinition,verifyIdToken:async idToken=>{
  const response=await authRequest("lookup",{idToken});const u=response.users?.[0];if(!u?.localId||u.disabled===true)throw Error("AUTH_INVALID");return {uid:u.localId};
 },fetchImpl:async(url,init)=>{if(String(url).includes(":commit"))commits++;if(String(url).includes(":beginTransaction"))begins++;return fetch(url,init);}};
 const adapter=createHistoricalFirestoreEmulatorAdapter(adapterConfig);
 try{
  const a=await account(),b=await account(),org=await account("organization"),inactive=await account("person","inactive");
  const original=pkg();
  assert.deepEqual(await adapter.previewPackage({idToken:a.idToken,pkg:original}),{mode:"READ_ONLY_PREFLIGHT",wouldCreateCount:27,skippedCount:0,writeCount:0});
  assert.equal(commits,0);
  const first=await adapter.importPackage({idToken:a.idToken,pkg:original});assert.equal(first.createdCount,27);assert.equal(first.skippedCount,0);
  for(const id of first.recordIds)paths.push("historical_brew_records/"+id);
  assert.equal(commits,1);
  const repeat=await adapter.importPackage({idToken:a.idToken,pkg:original});assert.equal(repeat.createdCount,0);assert.equal(repeat.skippedCount,27);assert.equal(commits,1);
  assert.deepEqual(await adapter.previewPackage({idToken:a.idToken,pkg:original}),{mode:"READ_ONLY_PREFLIGHT",wouldCreateCount:0,skippedCount:27,writeCount:0});assert.equal(commits,1);
  const rows=await adapter.listRecords({idToken:a.idToken});assert.equal(rows.length,27);assert.ok(rows.every(r=>r.owner_actor_id===a.actor&&r.content.device_label_raw===null&&r.content.water.unit==="mL"&&r.execution_eligible===false));assert.deepEqual(rows.map(r=>r.content),original.entries.map(e=>e.content));assert.equal(rows.reduce((s,r)=>s+r.content.dose.value,0),original.summary.dose_g_total);
  assert.deepEqual(await adapter.listRecords({idToken:b.idToken}),[]);
  const other=await adapter.importPackage({idToken:b.idToken,pkg:pkg(1)});paths.push("historical_brew_records/"+other.recordIds[0]);assert.equal(other.createdCount,1);assert.notEqual(first.recordIds[0],other.recordIds[0]);assert.equal((await adapter.listRecords({idToken:b.idToken})).length,1);assert.equal((await adapter.listRecords({idToken:a.idToken})).length,27);
  const conflict=pkg(28);conflict.entries.reverse();const e=conflict.entries.at(-1);e.content.memo_raw="conflict";e.record_content_sha256=historicalContentHash(e.content);
  const before=commits;await assert.rejects(adapter.importPackage({idToken:a.idToken,pkg:conflict}),/HISTORICAL_IMPORT_CONFLICT/);assert.equal(commits,before);assert.equal((await adapter.listRecords({idToken:a.idToken})).length,27);
  await assert.rejects(adapter.importPackage({idToken:org.idToken,pkg:pkg(1)}),/PERSON_ACTOR_REQUIRED/);
  await assert.rejects(adapter.importPackage({idToken:inactive.idToken,pkg:pkg(1)}),/ACTOR_STATUS_UNVERIFIED/);
  const beginBefore=begins;await assert.rejects(adapter.importPackage({idToken:"invalid-token",pkg:pkg(1)}));assert.equal(begins,beginBefore);assert.equal(commits,before);
  const ownUrl=base+"/historical_brew_records/"+first.recordIds[0];
  const deniedCreate=await fetch(base+"/historical_brew_records/hbr1_"+ "d".repeat(64),{method:"PATCH",headers:{authorization:"Bearer "+a.idToken,"content-type":"application/json"},body:JSON.stringify({fields:{owner_actor_id:S(a.actor)}}),redirect:"error"});
  assert.ok([401,403].includes(deniedCreate.status),"direct create must be denied");
  const deniedQuery=await fetch(base+":runQuery",{method:"POST",headers:{authorization:"Bearer "+a.idToken,"content-type":"application/json"},body:JSON.stringify({structuredQuery:{from:[{collectionId:"historical_brew_records"}],where:{fieldFilter:{field:{fieldPath:"owner_actor_id"},op:"EQUAL",value:S(a.actor)}}}}),redirect:"error"});
  assert.ok([401,403].includes(deniedQuery.status),"direct query must be denied");
  for(const [url,init] of [[ownUrl,{headers:{authorization:"Bearer "+a.idToken}}],[ownUrl,{headers:{authorization:"Bearer "+b.idToken}}],[ownUrl,{}],[ownUrl,{method:"PATCH",headers:{authorization:"Bearer "+a.idToken,"content-type":"application/json"},body:JSON.stringify({fields:{record_status:S("modified")}})}],[ownUrl,{method:"DELETE",headers:{authorization:"Bearer "+a.idToken}}]]){
   const r=await fetch(url,{...init,redirect:"error"});assert.ok([401,403].includes(r.status),"direct access must be denied: "+r.status);
  }
  assert.equal((await adapter.listRecords({idToken:a.idToken})).length,27);assert.equal(commits,before);
  const native=createHistoricalFirestoreEmulatorAdapter({...adapterConfig,validateDefinition:validateNative,accountNative:true});
  const newAccount=await account(null);
  const prior=await native.listRecords({idToken:a.idToken});assert.deepEqual(prior,rows);
  const replay=await native.importPackage({idToken:a.idToken,pkg:original});assert.equal(replay.createdCount,0);assert.equal(replay.skippedCount,27);assert.equal(commits,before);
  const next=await native.importPackage({idToken:a.idToken,pkg:pkg(28)});assert.equal(next.createdCount,1);assert.equal(next.skippedCount,27);paths.push("historical_brew_records/"+next.recordIds[0]);
  assert.deepEqual((await native.listRecords({idToken:a.idToken})).slice(0,27),rows);
  const created=await native.importPackage({idToken:newAccount.idToken,pkg:pkg(1)});assert.equal(created.createdCount,1);paths.push("historical_brew_records/"+created.recordIds[0]);
  const newRows=await native.listRecords({idToken:newAccount.idToken});assert.equal(newRows.length,1);assert.equal(newRows[0].owner_user_id,newAccount.owner);assert.equal(Object.hasOwn(newRows[0],"owner_actor_id"),false);
  assert.equal((await native.listRecords({idToken:b.idToken})).length,1);
  const last=commits;assert.equal((await native.importPackage({idToken:newAccount.idToken,pkg:pkg(1)})).skippedCount,1);assert.equal(commits,last);
  console.log("ACCOUNT_NATIVE_HISTORY legacy_ids=PASS replay=PASS mixed_read=PASS native_owner=PASS foreign_isolation=PASS");
 }finally{
  for(const path of paths.reverse())await fetch(base+"/"+path,{method:"DELETE",headers:{authorization:"Bearer owner"},redirect:"error"});
  for(const idToken of accounts)await authRequest("delete",{idToken}).catch(()=>{});
 }
});
test("historical Firestore: production and non-loopback configuration rejected without network",()=>{
 const common={enabled:true,projectId,emulatorOrigin:"http://127.0.0.1:8080",verifyIdToken:async()=>({uid:"uid"}),validateDefinition,fetchImpl:()=>{throw Error("unexpected network");}};
 assert.throws(()=>createHistoricalFirestoreEmulatorAdapter({...common,enabled:false}),/DISABLED/);
 assert.throws(()=>createHistoricalFirestoreEmulatorAdapter({...common,projectId:"brewmap-next"}),/NON_DEMO/);
 assert.throws(()=>createHistoricalFirestoreEmulatorAdapter({...common,emulatorOrigin:"https://firestore.googleapis.com"}),/NON_LOOPBACK/);
});
