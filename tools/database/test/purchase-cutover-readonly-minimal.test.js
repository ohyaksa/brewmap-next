import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {mapPrivateBean} from "../src/owner-library-worker.mjs";
import {purchaseRecords} from "../src/owner-library-form-mapping.mjs";
const schema=JSON.parse(readFileSync(new URL("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC4.json",import.meta.url),"utf8"));
const ajv=new Ajv2020({strict:false});addFormats(ajv);ajv.addSchema(schema);
const validateDefinition=(def,row)=>ajv.getSchema(schema.$id+(def.startsWith("collection:")?"#/properties/collections/properties/"+def.slice(11)+"/items":"#/$defs/"+def))(row)===true;
const owner="usr1_"+"A".repeat(43),uid="synthetic-uid",legacy="synthetic-old-reference",now="2026-12-15T00:00:00.000Z";
const root="projects/brewmap-next/databases/(default)/documents/";
const encode=v=>v===null?{nullValue:null}:typeof v==="string"?{stringValue:v}:typeof v==="boolean"?{booleanValue:v}:typeof v==="number"?{doubleValue:v}:Array.isArray(v)?{arrayValue:{values:v.map(encode)}}:{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]))}};
function fixture(){
 const records=new Map();
 const put=(path,row)=>records.set(path,{name:root+path,fields:encode(row).mapValue.fields});
 const fv={source:{value:null,status:"not_stated",unit:null,raw_text:null,evidence_refs:[]},effective:{value:null,status:"not_yet_recorded",unit:null,policy_id:null}};
 put("brewing_devices/synthetic-device",{device_id:"synthetic-device",device_family:"synthetic",device_name:"Synthetic",device_category:"dripper",manufacturer:null,model:null,size:fv,material:fv,filter_family:"paper",brew_method:"pour_over",status:"active"});
 const bean=mapPrivateBean({owner,ownerField:"owner_user_id",operationId:"bean",createdAt:now,input:{name:"Synthetic",country:"",region:"",farm:"",producer:"",varieties:"",process:"",altitude:""}});
 put("bean_masters/"+bean.bean_id,bean);
 const input={beanId:bean.bean_id,coffeeLotId:null,date:"2026-12-01",quantity:200,unit:"g",seller:"Synthetic",product:"Synthetic",amount:"20000",currency:"KRW",roastDate:"",bestBefore:"",memo:""};
 const made=purchaseRecords({owner,operationId:"direct",input,createdAt:now,accountOwned:true});
 const prior=purchaseRecords({owner:legacy,operationId:"legacy",input,createdAt:now});
 for(const p of [made,prior]){
  put("purchase_records/"+p.purchase.purchase_record_id,p.purchase);
  put("vendors/"+p.vendor.vendor_id,p.vendor);
  put("vendor_products/"+p.product.vendor_product_id,p.product);
 }
 return {records,put,made,prior,commits:()=>0};
}
test("unmounted owner census uses a read-only REST transaction, returns counts only and rejects writes",async()=>{
 const {createPurchaseCutoverReadOnlyWorker,createCensusReadTransport}=await import("../src/purchase-cutover-readonly-worker.mjs");
 const f=fixture(),before=structuredClone(f.records),calls=[];
 const firestore="https://firestore.googleapis.com/v1/projects/brewmap-next/databases/(default)/documents";
 const reply=value=>new Response(JSON.stringify(value),{status:200});
 const transport=async(url,init)=>{
  const b=JSON.parse(init.body);
  if(url.startsWith("https://identitytoolkit.googleapis.com/")){calls.push("lookup");return reply({users:[{localId:uid,disabled:false,validSince:"1"}]});}
  assert.ok(url.startsWith(firestore+":"));const op=url.slice(firestore.length+1);calls.push(op);
  if(op==="beginTransaction"){assert.deepEqual(b,{options:{readOnly:{}}});return reply({transaction:"synthetic-transaction"});}
  assert.equal(b.transaction,"synthetic-transaction");
  if(op==="batchGet"){const name=b.documents[0],d=f.records.get(name.slice(root.length));return reply([d?{found:d}:{missing:name}]);}
  if(op==="runQuery"){
   const q=b.structuredQuery,c=q.from[0].collectionId,filters=q.where.compositeFilter?.filters??[q.where];
   return reply([...f.records.entries()].filter(([p,d])=>p.startsWith(c+"/")&&filters.every(({fieldFilter:g})=>d.fields[g.field.fieldPath]?.stringValue===g.value.stringValue)).slice(0,q.limit).map(([,document])=>({document})));
  }
  if(op==="rollback")return reply({});
  assert.fail("Unexpected operation "+op);
 };
 const scope={authUid:uid,ownerUserId:owner,lifecycleStatus:"ACTIVE",identityMappingVerified:true,legacyRecordOwnerId:legacy,legacyRecordReferenceVerified:true};
 const opts={mode:"isolated_readonly_census_test",readVerifiedDeployment:async()=>({projectId:"brewmap-next",databaseId:"(default)",mainSha:"a".repeat(40),runtimeVersion:"550d8912-d241-45a6-94ae-aed19f5af6be",correctionRoutesDisabled:true}),validateDefinition,fetchImpl:transport,
  createAuth:()=>({verifyFirebaseIdToken:async t=>({uid:t==="foreign"?"other":uid,claims:{auth_time:2}}),getFirestoreAccessToken:async()=>"synthetic-token"}),
  createBinding:()=>({resolveAccountRecordScopeInTransaction:async args=>{assert.equal(args.authUid,uid);return scope;}})};
 const env={FIREBASE_PROJECT_ID:"brewmap-next",BREWMAP_ALLOWED_ORIGIN:"https://ohyaksa.github.io",BM_DIAGNOSTIC_OWNER_UID:uid,FIRESTORE_SERVICE_ACCOUNT_EMAIL:"synthetic",FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY:"synthetic",FIREBASE_WEB_API_KEY:"synthetic"};
 const request=(token="owner",method="GET",query="")=>new Request("https://example.invalid/v1/diagnostics/purchase-preflight"+query,{method,headers:{origin:"https://ohyaksa.github.io",authorization:"Bearer "+token}});
 const disabled=createPurchaseCutoverReadOnlyWorker(opts);
 assert.equal((await disabled(request(),env)).status,503);assert.deepEqual(calls,[]);
 const worker=createPurchaseCutoverReadOnlyWorker({...opts,enabled:true});
 assert.equal((await worker(request("foreign"),env)).status,403);assert.equal((await worker(request("owner","POST"),env)).status,405);assert.equal((await worker(request("owner","GET","?uid=other"),env)).status,404);assert.deepEqual(calls,[]);
 const response=await worker(request(),env);assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{status:"PURCHASE_SCOPE_REVIEWED",purchaseCount:2,eligibleCount:1,excludedCount:1,historicalAbsence:"NOT_ESTABLISHED",writeCount:0,scope:"PURCHASE_ONLY",initializationEligible:false});
 assert.equal(calls[0],"lookup");assert.equal(calls.at(-1),"rollback");assert.ok(!calls.includes("commit"));assert.deepEqual(f.records,before);assert.equal(f.commits(),0);
 const operator=createPurchaseCutoverReadOnlyWorker({...opts,mode:"operator_data_census",enabled:true,readVerifiedDeployment:undefined});
 const opEnv={...env,BM_LIBRARY_ENABLED:"true",BM_LIBRARY_ROOT_MAPPING_REVIEWED:"true",BM_LIBRARY_IAM_REVIEWED:"true",BM_LIBRARY_RECOVERY_REVIEWED:"true"};
 calls.length=0;assert.equal((await operator(request(),opEnv)).status,503);assert.deepEqual(calls,[]);
 const opResponse=await operator(request(),{...opEnv,BM_PURCHASE_PREFLIGHT_READ_ENABLED:"true"});
 assert.equal(opResponse.status,200);
 assert.deepEqual(await opResponse.json(),{status:"OWNER_PURCHASE_SCOPE_READ",formSupportedCount:1,otherCount:1,purchaseCount:2,scope:"EXISTING_PURCHASES_ONLY",deploymentVerification:"EXTERNAL_REQUIRED",historicalAbsence:"NOT_ESTABLISHED",initializationEligible:false,writeCount:0});
 assert.ok(!calls.includes("commit"));assert.equal(calls.at(-1),"rollback");assert.deepEqual(f.records,before);
 const guarded=createCensusReadTransport(transport);
 await assert.rejects(guarded(firestore+":commit",{method:"POST",body:"{}"}),/TRANSPORT_DENIED/);
 await assert.rejects(guarded("https://example.invalid/anything",{method:"POST",body:"{}"}),/TRANSPORT_DENIED/);
});
