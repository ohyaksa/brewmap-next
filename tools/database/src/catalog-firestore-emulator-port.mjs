// Catalog RC3 review-only REST adapter for isolated local Emulator namespaces.
// No production endpoint, credential, publication or execution support.
import {createFirestoreRestTransactionClient} from "./firestore-rest-transaction-client.mjs";
import {CATALOG_REVIEW_ID_FIELDS as IDS} from "./vendor-catalog-rc3.mjs";
const BASE_FIELDS=Object.freeze({...IDS,brewing_devices:"device_id"});
const fail=c=>{throw Error(c);};
function segment(s){if(typeof s!=="string"||!/^[-A-Za-z0-9_]{1,200}$/.test(s))fail("CATALOG_EMULATOR_SEGMENT_INVALID");return s;}
function encode(v,insideArray=false){
 if(v===null)return {nullValue:null};
 if(typeof v==="string")return {stringValue:v};
 if(typeof v==="boolean")return {booleanValue:v};
 if(typeof v==="number"&&Number.isFinite(v))return Number.isSafeInteger(v)?{integerValue:String(v)}:{doubleValue:v};
 if(Array.isArray(v)){if(insideArray)fail("CATALOG_FIRESTORE_NESTED_ARRAY");return {arrayValue:{values:v.map(x=>encode(x,true))}};}
 if(v&&typeof v==="object"&&[Object.prototype,null].includes(Object.getPrototypeOf(v)))return {mapValue:{fields:encodeFields(v)}};
 fail("CATALOG_FIRESTORE_VALUE_INVALID");
}
function encodeFields(r){return Object.fromEntries(Object.entries(r).map(([k,v])=>[k,encode(v)]));}
function decode(v){
 if(!v||Object.keys(v).length!==1)fail("CATALOG_FIRESTORE_VALUE_INVALID");
 if(Object.hasOwn(v,"nullValue")&&(v.nullValue===null||v.nullValue==="NULL_VALUE"))return null;
 if(typeof v.stringValue==="string")return v.stringValue;
 if(typeof v.timestampValue==="string")return v.timestampValue;
 if(typeof v.booleanValue==="boolean")return v.booleanValue;
 if(Object.hasOwn(v,"integerValue")){const n=Number(v.integerValue);if(!Number.isSafeInteger(n))fail("CATALOG_FIRESTORE_INTEGER_INVALID");return n;}
 if(typeof v.doubleValue==="number"&&Number.isFinite(v.doubleValue))return v.doubleValue;
 if(Object.hasOwn(v,"arrayValue"))return (v.arrayValue.values??[]).map(decode);
 if(Object.hasOwn(v,"mapValue"))return decodeFields(v.mapValue.fields??{});
 fail("CATALOG_FIRESTORE_VALUE_INVALID");
}
function decodeFields(f){if(!f||typeof f!=="object"||Array.isArray(f))fail("CATALOG_FIRESTORE_FIELDS_INVALID");return Object.fromEntries(Object.entries(f).map(([k,v])=>[k,decode(v)]));}
export function createCatalogFirestoreEmulatorPort({projectId,emulatorOrigin,runId,enabled=false,stagedReview=false,equipmentReview=false,purchaseReview=false,identityReview=false,calculationReview=false,resultReview=false,fetchImpl=globalThis.fetch}={}){
 if(enabled!==true)fail("CATALOG_EMULATOR_DISABLED");
 if(projectId!=="demo-brewmap-next")fail("CATALOG_EMULATOR_NON_DEMO_FORBIDDEN");
 const origin=new URL(emulatorOrigin);
 if(origin.protocol!=="http:"||!["127.0.0.1","localhost","[::1]"].includes(origin.hostname)||!origin.port||origin.username||origin.password||origin.pathname!=="/"||origin.search||origin.hash)fail("CATALOG_EMULATOR_NON_LOOPBACK_FORBIDDEN");
 if(typeof fetchImpl!=="function")fail("CATALOG_EMULATOR_FETCH_REQUIRED");
 const CALC_FIELDS=Object.freeze({"brewiq_calculation_requests":"request_id","brewiq_calculation_input_snapshots":"calculation_input_snapshot_id","brewiq_calculation_runs":"calculation_run_id","recommendation_snapshots":"recommendation_snapshot_id","prediction_snapshots":"prediction_snapshot_id"});
 const FIELDS=Object.freeze({...BASE_FIELDS,...(resultReview===true&&calculationReview===true&&identityReview===true?{extraction_measurements:"measurement_id",tasting_evaluations:"evaluation_id"}:{}),...(calculationReview===true?CALC_FIELDS:{}),...(stagedReview===true?{staging_receipts:"receipt_id"}:{}),...(equipmentReview===true?{grinders:"grinder_id",grinder_conversion_profiles:"conversion_profile_id"}:{}),...(purchaseReview===true?{actors:"actor_id",purchase_records:"purchase_record_id",coffee_lots:"coffee_lot_id",roast_batches:"roast_batch_id"}:{}),...(identityReview===true?{identity_crosswalks:"auth_uid",user_accounts:"owner_user_id"}:{})});
 function collection(c){if(!Object.hasOwn(FIELDS,c))fail("CATALOG_EMULATOR_COLLECTION_FORBIDDEN");return c;}
 const parent="catalog_emulator_runs/"+segment(runId);
 const prefix="projects/"+projectId+"/databases/(default)/documents/";
 const base=origin.origin+"/v1/"+prefix.slice(0,-1);
 const path=(col,id)=>parent+"/"+collection(col)+"/"+segment(id);
 const client=createFirestoreRestTransactionClient({projectId,apiRoot:origin.origin+"/v1",getAccessToken:async()=>"owner",fetchImpl:async(url,init)=>{
  const u=new URL(url);
  if(u.origin!==origin.origin||!u.pathname.startsWith("/v1/projects/"+projectId+"/databases/"))fail("CATALOG_EMULATOR_TARGET_MISMATCH");
  return fetchImpl(url,{...init,redirect:"error"});
 }});
 function check(col,id,r){if(!r||r[FIELDS[collection(col)]]!==id)fail("CATALOG_EMULATOR_ID_MISMATCH");return r;}
 function read(col,id,d){if(d===null)return null;if(d.name!==prefix+path(col,id))fail("CATALOG_EMULATOR_DOCUMENT_MISMATCH");return check(col,id,decodeFields(d.fields));}
 // Only an isolated, trusted Host integration may borrow the same REST transaction.
 function readContext(restTx,canRead=()=>true){
   // The canonical resolver expects root logical names. Translate only after
   // verifying exact physical namespace, collection and record ID. These
   // projected documents are read-only; never use their names for writes.
   function logicalIdentityDocument(col,id,d){
    if(d===null)return null;
    if(d.name!==prefix+path(col,id))fail("CATALOG_EMULATOR_DOCUMENT_MISMATCH");
    if(d.fields?.[FIELDS[col]]?.stringValue!==id)fail("CATALOG_EMULATOR_ID_MISMATCH");
    return Object.freeze({...d,name:prefix+col+"/"+id});
   }
   const identityTransaction=identityReview===true?Object.freeze({
    async getDocument({documentPath}){const [c,i,...rest]=documentPath.split("/");if(rest.length||!["identity_crosswalks","user_accounts","actors"].includes(c)||!canRead())fail("CATALOG_IDENTITY_PATH_FORBIDDEN");const p=path(c,i),d=await restTx.getDocument({documentPath:p});return logicalIdentityDocument(c,i,d);},
    async runQuery({collectionId,structuredQuery,parentDocumentPath}){if(collectionId!=="user_accounts"||parentDocumentPath||!canRead()||structuredQuery?.where?.fieldFilter?.field?.fieldPath!=="actor_id"||structuredQuery.where.fieldFilter.op!=="EQUAL"||typeof structuredQuery.where.fieldFilter.value?.stringValue!=="string")fail("CATALOG_IDENTITY_QUERY_FORBIDDEN");const rows=await restTx.runQuery({parentDocumentPath:parent,collectionId,structuredQuery});return rows.map(d=>logicalIdentityDocument(collectionId,d.name?.split("/").at(-1),d));}
   }):null;

  return Object.freeze({identityTransaction,async get(col,id){if(!canRead())fail("CATALOG_EMULATOR_READ_AFTER_WRITE");return read(col,id,await restTx.getDocument({documentPath:path(col,id)}));}});
 }
 async function runTransaction(work){
  const result=await client.runTransaction(async restTx=>{
   const cache=new Map(),staged=new Set();let bytes=0;
   const {identityTransaction}=readContext(restTx,()=>staged.size===0);
   return work(Object.freeze({
    ...(identityTransaction?{identityTransaction}:{}),
    async get(col,id){const p=path(col,id);if(staged.size)fail("CATALOG_EMULATOR_READ_AFTER_WRITE");if(!cache.has(p))cache.set(p,read(col,id,await restTx.getDocument({documentPath:p})));return cache.get(p);},
    async create(col,id,r){
     if(!(calculationReview===true&&Object.hasOwn(CALC_FIELDS,col))&&!Object.hasOwn(IDS,col)&&!(stagedReview===true&&col==="staging_receipts")&&!(equipmentReview===true&&["brewing_devices","grinders","grinder_conversion_profiles"].includes(col))&&!(purchaseReview===true&&["purchase_records","coffee_lots","roast_batches"].includes(col)))fail("CATALOG_EMULATOR_REFERENCE_WRITE_FORBIDDEN");
     const p=path(col,id);if(!cache.has(p)||cache.get(p)!==null||staged.has(p))fail("CATALOG_EMULATOR_CREATE_PRECONDITION");
     const write={update:{name:prefix+p,fields:encodeFields(check(col,id,r))},currentDocument:{exists:false}};
     const size=Buffer.byteLength(JSON.stringify(write),"utf8");bytes+=size;
     if(size>256*1024||bytes>6*1024*1024||staged.size>=400)fail("CATALOG_EMULATOR_BATCH_LIMIT");
     restTx.stageWrite(write);staged.add(p);
    }
   }));
  });return result.result;
 }
 async function listCollections(){
  const out=await client.runTransaction(async tx=>{
   const rows={};
   for(const col of Object.keys(FIELDS)){
    const docs=await tx.runQuery({parentDocumentPath:parent,collectionId:col});
    rows[col]=docs.map(d=>{const id=d.name?.split("/").at(-1);return read(col,id,d);}).sort((a,b)=>a[FIELDS[col]].localeCompare(b[FIELDS[col]]));
   }
   return rows;
  });return out.result;
 }
 // Fixture seeding and cleanup are deliberately separate from the candidate writer.
 // Only test-owned namespace and loopback URLs are reachable.
 async function fixtureRequest(col,id,method,r){
  const p=path(col,id),url=base+"/"+p;
  const res=await fetchImpl(url,{method,redirect:"error",headers:{authorization:"Bearer owner","content-type":"application/json"},...(r===undefined?{}:{body:JSON.stringify({fields:{...encodeFields(check(col,id,r)),...(col==="identity_crosswalks"?{created_at:{timestampValue:r.created_at}}:{})}})})});
  if(!res.ok&&!(method==="DELETE"&&res.status===404))fail("CATALOG_EMULATOR_FIXTURE_HTTP_"+res.status);
 }
 return Object.freeze({runTransaction,listCollections,...(calculationReview===true&&identityReview===true?{isolatedHostContext:Object.freeze({client,documentPath:path,readTransaction:restTx=>readContext(restTx),resultReview:resultReview===true})}:{}),seedFixture:(col,id,r)=>fixtureRequest(col,id,"PATCH",r),removeFixture:(col,id)=>fixtureRequest(col,id,"DELETE")});
}
