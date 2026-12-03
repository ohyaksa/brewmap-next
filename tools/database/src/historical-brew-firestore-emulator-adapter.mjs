// Server-only physical Firestore adapter for the historical import candidate.
// This entry point is restricted to loopback Firestore Emulator/demo projects.
// No production credentials, browser route, or production enable switch.
import {createFirestoreRestTransactionClient} from "./firestore-rest-transaction-client.mjs";
import {assertFirebaseAuthUidDocumentId,assertFirestoreDocumentIdSegment,createUserAccountActorBindingAdapter} from "./user-account-actor-binding.mjs";
import {createHistoricalImportService,historicalRecordId} from "./historical-brew-import-rc2.mjs";
const COL="historical_brew_records";
function fail(code){throw Error(code);}
function encode(v){
 if(v===null)return {nullValue:null};
 if(typeof v==="string")return {stringValue:v};
 if(typeof v==="boolean")return {booleanValue:v};
 if(typeof v==="number"&&Number.isFinite(v))return Number.isSafeInteger(v)?{integerValue:String(v)}:{doubleValue:v};
 if(Array.isArray(v))return {arrayValue:{values:v.map(encode)}};
 if(v&&typeof v==="object"&&[Object.prototype,null].includes(Object.getPrototypeOf(v)))return {mapValue:{fields:encodeFields(v)}};
 fail("HISTORICAL_FIRESTORE_VALUE_INVALID");
}
function encodeFields(v){return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]));}
function decode(v){
 if(!v||Object.keys(v).length!==1)fail("HISTORICAL_FIRESTORE_VALUE_INVALID");
 if(Object.hasOwn(v,"nullValue")){if(v.nullValue!==null&&v.nullValue!=="NULL_VALUE")fail("HISTORICAL_FIRESTORE_VALUE_INVALID");return null;}
 if(typeof v.stringValue==="string")return v.stringValue;
 if(typeof v.booleanValue==="boolean")return v.booleanValue;
 if(Object.hasOwn(v,"integerValue")){const n=Number(v.integerValue);if(!Number.isSafeInteger(n))fail("HISTORICAL_INTEGER_INVALID");return n;}
 if(typeof v.doubleValue==="number"&&Number.isFinite(v.doubleValue))return v.doubleValue;
 if(Object.hasOwn(v,"arrayValue"))return (v.arrayValue.values??[]).map(decode);
 if(Object.hasOwn(v,"mapValue"))return decodeFields(v.mapValue.fields??{});
 fail("HISTORICAL_FIRESTORE_VALUE_INVALID");
}
function decodeFields(f){if(!f||typeof f!=="object"||Array.isArray(f))fail("HISTORICAL_FIELDS_INVALID");return Object.fromEntries(Object.entries(f).map(([k,v])=>[k,decode(v)]));}
const query=(collectionId,fieldPath,value)=>({collectionId,structuredQuery:{from:[{collectionId}],where:{fieldFilter:{field:{fieldPath},op:"EQUAL",value:{stringValue:value}}}}});
export function createHistoricalFirestoreEmulatorAdapter({projectId,emulatorOrigin,verifyIdToken,validateDefinition,fetchImpl=globalThis.fetch,now=()=>new Date(),enabled=false}={}){
 if(enabled!==true)fail("HISTORICAL_FIRESTORE_DISABLED");
 if(typeof projectId!=="string"||!/^demo-[a-z0-9-]+$/.test(projectId))fail("HISTORICAL_NON_DEMO_PROJECT_FORBIDDEN");
 const origin=new URL(emulatorOrigin);
 if(origin.protocol!=="http:"||!["127.0.0.1","localhost","[::1]"].includes(origin.hostname)||!origin.port||origin.username||origin.password||origin.pathname!=="/"||origin.search||origin.hash)fail("HISTORICAL_NON_LOOPBACK_TARGET_FORBIDDEN");
 if(typeof verifyIdToken!=="function"||typeof validateDefinition!=="function"||typeof fetchImpl!=="function"||typeof now!=="function")fail("HISTORICAL_SERVER_DEPENDENCY_REQUIRED");
 const databaseId="(default)",prefix="projects/"+projectId+"/databases/"+databaseId+"/documents/";
 const client=createFirestoreRestTransactionClient({projectId,databaseId,apiRoot:origin.origin+"/v1",getAccessToken:async()=>"owner",fetchImpl:async(url,init)=>{
  const u=new URL(url);
  if(u.origin!==origin.origin||!u.pathname.startsWith("/v1/projects/"+projectId+"/databases/"))fail("HISTORICAL_TARGET_MISMATCH");
  return fetchImpl(url,{...init,redirect:"error"});
 }});
 const binding=createUserAccountActorBindingAdapter({transactionClient:client,locators:{userAccountsByActorIdQuery:({actorId})=>query("user_accounts","actor_id",actorId)},mappers:{
  userAccountFromDocument:d=>({ownerUserId:d.fields?.owner_user_id?.stringValue,canonicalUserId:d.fields?.canonical_user_id?.stringValue,authUid:d.fields?.auth_uid?.stringValue,actorId:d.fields?.actor_id?.stringValue??null,lifecycleStatus:d.fields?.account_lifecycle_status?.stringValue}),
  actorMasterFromDocument:d=>({actorId:d.fields?.actor_id?.stringValue,actorType:d.fields?.actor_type?.stringValue,status:d.fields?.status?.stringValue}),
  mapActorBindingUpdate:()=>fail("HISTORICAL_IDENTITY_WRITE_FORBIDDEN")
 },writeMode:"disabled"});
 function path(id){if(typeof id!=="string"||!/^hbr1_[a-f0-9]{64}$/.test(id))fail("HISTORICAL_ID_INVALID");return COL+"/"+id;}
 function stored(d,id,owner){
  if(d===null)return null;
  const record=decodeFields(d.fields);
  const actual=record.historical_brew_id;
  if(d.name!==prefix+path(actual)||(id!==undefined&&id!==actual)||record.owner_actor_id!==owner)fail("HISTORICAL_STORED_SCOPE_MISMATCH");
  return record;
 }
 async function invoke({idToken,pkg},kind){
  if(typeof idToken!=="string"||!idToken.trim())fail("VERIFIED_AUTH_REQUIRED");
  // Caller supplies only a token. A trusted server verifier supplies the UID.
  const verified=await verifyIdToken(idToken);
  const uid=assertFirebaseAuthUidDocumentId(verified?.uid,"AUTHENTICATED_UID_INVALID");
  const port={runTransaction:async work=>{
   const outcome=await client.runTransaction(async restTx=>{
    let owner=null,batchBytes=0;const absent=new Set(),created=new Set();
    function requireOwner(){if(!owner)fail("HISTORICAL_OWNER_NOT_RESOLVED");return owner;}
    return work(Object.freeze({
     async resolveActiveOwner(authUid){
      if(authUid!==uid)fail("HISTORICAL_AUTH_MISMATCH");
      const identity=await binding.resolveOwnerActorInTransaction({tx:restTx,authUid:uid,requirePersonActor:true});
      if(identity.authUid!==uid||identity.lifecycleStatus!=="ACTIVE"||identity.identityMappingVerified!==true||identity.actorOwnershipVerified!==true||identity.actorStatusVerified!==true||identity.oneToOneVerified!==true)fail("OWNER_ACTOR_MAPPING_UNVERIFIED");
      owner=assertFirestoreDocumentIdSegment(identity.ownerActorId,"OWNER_ACTOR_INVALID");
      return {actorId:owner,status:"active",actorType:"person"};
     },
     async serverNow(){requireOwner();return now().toISOString();},
     async getHistorical(id){const o=requireOwner();const d=await restTx.getDocument({documentPath:path(id)});if(d===null){absent.add(id);return null;}return stored(d,id,o);},
     async listHistoricalByOwner(requested){const o=requireOwner();if(requested!==o)fail("HISTORICAL_QUERY_SCOPE_INVALID");const docs=await restTx.runQuery(query(COL,"owner_actor_id",o));return docs.map(d=>stored(d,undefined,o));},
     async createHistorical(id,record){
      const o=requireOwner();
      if(!absent.has(id)||created.has(id)||record.owner_actor_id!==o||record.historical_brew_id!==id||id!==historicalRecordId(o,record.source_document_sha256,record.content.source_record_key)||record.access_scope!=="private"||record.execution_eligible!==false||record.linked_brew_session_id!==null)fail("HISTORICAL_CREATE_SCOPE_INVALID");
      const fields=encodeFields(record);
      // Conservative request size ceiling, before any staging; no oversized record write.
      const write={update:{name:prefix+path(id),fields},currentDocument:{exists:false}};
      const bytes=Buffer.byteLength(JSON.stringify(write),"utf8");
      if(bytes>256*1024)fail("HISTORICAL_RECORD_TOO_LARGE");
      batchBytes+=bytes;
      if(batchBytes>6*1024*1024)fail("HISTORICAL_BATCH_TOO_LARGE");
      restTx.stageWrite(write);
      created.add(id);
     }
    }));
   });
   return outcome.result;
  }};
  const service=createHistoricalImportService({port,validateDefinition,enabled:true});
  return kind==="import"?service.importPackage({verifiedAuth:uid,pkg}):service.listRecords({verifiedAuth:uid});
 }
 return Object.freeze({importPackage:args=>invoke(args??{},"import"),listRecords:args=>invoke(args??{},"list")});
}
