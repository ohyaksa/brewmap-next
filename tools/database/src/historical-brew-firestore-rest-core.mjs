// Shared server-only historical import persistence. Use reviewed target-specific wrappers.
import {assertFirebaseAuthUidDocumentId,assertFirestoreDocumentIdSegment,createUserAccountActorBindingAdapter} from "./user-account-actor-binding.mjs";
import {createHistoricalImportService,historicalRecordId} from "./historical-brew-import-rc2.mjs";
import {requireAccountRecordScope,accountOwnsRecord} from "./account-record-scope.mjs";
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
// Internal server-only persistence. Target/credentials are fixed by the caller's reviewed wrapper.
export function createHistoricalFirestoreRestCore({projectId,databaseId="(default)",client,verifyIdToken,validateDefinition,now=()=>new Date(),allowCreate=false,accountNative=false,verifyCandidateV2Identity}={}){
 if(typeof client?.runTransaction!=="function"||typeof verifyIdToken!=="function"||typeof validateDefinition!=="function"||typeof now!=="function")fail("HISTORICAL_SERVER_DEPENDENCY_REQUIRED");
 const prefix="projects/"+projectId+"/databases/"+databaseId+"/documents/";
 const binding=createUserAccountActorBindingAdapter({transactionClient:client,verifyCandidateV2Identity,locators:{userAccountsByActorIdQuery:({actorId})=>query("user_accounts","actor_id",actorId)},mappers:{
  userAccountFromDocument:d=>({ownerUserId:d.fields?.owner_user_id?.stringValue,canonicalUserId:d.fields?.canonical_user_id?.stringValue,authUid:d.fields?.auth_uid?.stringValue,actorId:d.fields?.actor_id?.stringValue??null,lifecycleStatus:d.fields?.account_lifecycle_status?.stringValue}),
  actorMasterFromDocument:d=>({actorId:d.fields?.actor_id?.stringValue,actorType:d.fields?.actor_type?.stringValue,status:d.fields?.status?.stringValue}),
  mapActorBindingUpdate:()=>fail("HISTORICAL_IDENTITY_WRITE_FORBIDDEN")
 },writeMode:"disabled"});
 function path(id){if(typeof id!=="string"||!/^hbr1_[a-f0-9]{64}$/.test(id))fail("HISTORICAL_ID_INVALID");return COL+"/"+id;}
 function stored(d,id,owner,scope=null){
  if(d===null)return null;
  const record=decodeFields(d.fields);
  const actual=record.historical_brew_id;
  if(d.name!==prefix+path(actual)||(id!==undefined&&id!==actual)||!(scope?accountOwnsRecord(record,scope):record.owner_actor_id===owner&&!Object.hasOwn(record,"owner_user_id")))fail("HISTORICAL_STORED_SCOPE_MISMATCH");
  return record;
 }
 async function invoke({idToken,pkg},kind){
  if(typeof idToken!=="string"||!idToken.trim())fail("VERIFIED_AUTH_REQUIRED");
  // Caller supplies only a token. A trusted server verifier supplies the UID.
  const verified=await verifyIdToken(idToken);
  const uid=assertFirebaseAuthUidDocumentId(verified?.uid,"AUTHENTICATED_UID_INVALID");
  const port={runTransaction:async work=>{
   const outcome=await client.runTransaction(async restTx=>{
    let owner=null,scope=null,batchBytes=0;const absent=new Set(),created=new Set();
    function requireOwner(){if(!owner)fail("HISTORICAL_OWNER_NOT_RESOLVED");return owner;}
    return work(Object.freeze({
     ...(accountNative?{async resolveAccountRecordScope(authUid){if(authUid!==uid)fail("HISTORICAL_AUTH_MISMATCH");scope=requireAccountRecordScope(await binding.resolveAccountRecordScopeInTransaction({tx:restTx,authUid:uid}),uid);owner=scope.ownerUserId;return scope;}}:{}),
     async resolveActiveOwner(authUid){
      if(accountNative)fail("HISTORICAL_ACTOR_ROUTE_DISABLED");
      if(authUid!==uid)fail("HISTORICAL_AUTH_MISMATCH");
      const identity=await binding.resolveOwnerActorInTransaction({tx:restTx,authUid:uid,requirePersonActor:true});
      if(identity.authUid!==uid||identity.lifecycleStatus!=="ACTIVE"||identity.identityMappingVerified!==true||identity.actorOwnershipVerified!==true||identity.actorStatusVerified!==true||identity.oneToOneVerified!==true)fail("OWNER_ACTOR_MAPPING_UNVERIFIED");
      owner=assertFirestoreDocumentIdSegment(identity.ownerActorId,"OWNER_ACTOR_INVALID");
      return {actorId:owner,status:"active",actorType:"person"};
     },
     async serverNow(){requireOwner();return now().toISOString();},
     async getHistorical(id){const o=requireOwner();const d=await restTx.getDocument({documentPath:path(id)});if(d===null){absent.add(id);return null;}return stored(d,id,o,scope);},
     async listHistoricalByOwner(requested){const o=requireOwner();if(requested!==o)fail("HISTORICAL_QUERY_SCOPE_INVALID");const fields=scope?[["owner_user_id",o],...(scope.legacyRecordOwnerId?[["owner_actor_id",scope.legacyRecordOwnerId]]:[])]:[["owner_actor_id",o]];const rows=[];for(const [field,value] of fields){const docs=await restTx.runQuery(query(COL,field,value));for(const d of docs){const record=stored(d,undefined,o,scope);if(record[field]!==value)fail("HISTORICAL_QUERY_SCOPE_INVALID");rows.push(record);}}return rows;},
     async createHistorical(id,record){
      if(allowCreate!==true)fail("HISTORICAL_CREATE_DISABLED");
      const o=requireOwner();
      if(!absent.has(id)||created.has(id)||!(scope?record.owner_user_id===o&&!Object.hasOwn(record,"owner_actor_id"):record.owner_actor_id===o&&!Object.hasOwn(record,"owner_user_id"))||record.historical_brew_id!==id||id!==historicalRecordId(o,record.source_document_sha256,record.content.source_record_key)||record.access_scope!=="private"||record.execution_eligible!==false||record.linked_brew_session_id!==null)fail("HISTORICAL_CREATE_SCOPE_INVALID");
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
  const service=createHistoricalImportService({port,validateDefinition,enabled:true,accountNative});
  if(kind==="import"){if(allowCreate!==true)fail("HISTORICAL_CREATE_DISABLED");return service.importPackage({verifiedAuth:uid,pkg});}
  if(kind==="preview")return service.previewPackage({verifiedAuth:uid,pkg});
  return service.listRecords({verifiedAuth:uid});
 }
 return Object.freeze({importPackage:args=>invoke(args??{},"import"),previewPackage:args=>invoke(args??{},"preview"),listRecords:args=>invoke(args??{},"list")});
}
