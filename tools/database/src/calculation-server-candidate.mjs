// Trusted server candidate only. Never import into the browser.
import {createFirestoreRestTransactionClient} from "./firestore-rest-transaction-client.mjs";
import {createUserAccountActorBindingAdapter,assertFirebaseAuthUidDocumentId} from "./user-account-actor-binding.mjs";
import {requireAccountRecordScope,accountOwnsRecord,accountMayReadScopedRecord} from "./account-record-scope.mjs";
const PROJECT="brewmap-next",ORIGIN="https://firestore.googleapis.com";
const prefix="projects/"+PROJECT+"/databases/(default)/documents/";
const writable=Object.freeze({brewiq_calculation_requests:"request_id",brewiq_calculation_input_snapshots:"calculation_input_snapshot_id",brewiq_calculation_runs:"calculation_run_id",recommendation_snapshots:"recommendation_snapshot_id",prediction_snapshots:"prediction_snapshot_id"});
const fields=Object.freeze({...writable,bean_masters:"bean_id",purchase_records:"purchase_record_id",coffee_lots:"coffee_lot_id",brewing_devices:"device_id",recipes:"recipe_id",recipe_versions:"recipe_version_id",historical_brew_records:"historical_brew_id"});
const issued=new WeakMap();
const need=(x,c)=>{if(!x)throw Error(c);};
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
function path(c,i){need(Object.hasOwn(fields,c)&&id(i),"CALC_SERVER_PATH_FORBIDDEN");return c+"/"+i;}
function encode(v,nested=false){
 if(v===null)return {nullValue:null};
 if(typeof v==="string")return {stringValue:v};
 if(typeof v==="boolean")return {booleanValue:v};
 if(typeof v==="number"&&Number.isFinite(v))return Number.isSafeInteger(v)?{integerValue:String(v)}:{doubleValue:v};
 if(Array.isArray(v)){need(!nested,"CALC_SERVER_NESTED_ARRAY");return {arrayValue:{values:v.map(x=>encode(x,true))}};}
 if(v&&typeof v==="object"&&[Object.prototype,null].includes(Object.getPrototypeOf(v)))return {mapValue:{fields:encodeFields(v)}};
 throw Error("CALC_SERVER_VALUE_INVALID");
}
function encodeFields(v){return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]));}
function decode(v){
 need(v&&typeof v==="object"&&Object.keys(v).length===1,"CALC_SERVER_STORED_VALUE_INVALID");
 if(Object.hasOwn(v,"nullValue")&&(v.nullValue===null||v.nullValue==="NULL_VALUE"))return null;
 if(typeof v.stringValue==="string")return v.stringValue;
 if(typeof v.timestampValue==="string"&&Number.isFinite(Date.parse(v.timestampValue)))return v.timestampValue;
 if(typeof v.booleanValue==="boolean")return v.booleanValue;
 if(typeof v.integerValue==="string"&&/^-?\d+$/.test(v.integerValue)&&Number.isSafeInteger(Number(v.integerValue)))return Number(v.integerValue);
 if(typeof v.doubleValue==="number"&&Number.isFinite(v.doubleValue))return v.doubleValue;
 if(v.arrayValue&&Array.isArray(v.arrayValue.values??[]))return (v.arrayValue.values??[]).map(decode);
 if(v.mapValue)return decodeFields(v.mapValue.fields??{});
 throw Error("CALC_SERVER_STORED_VALUE_INVALID");
}
function decodeFields(f){need(f&&typeof f==="object"&&!Array.isArray(f),"CALC_SERVER_FIELDS_INVALID");return Object.fromEntries(Object.entries(f).map(([k,v])=>[k,decode(v)]));}
// Attestation is server configuration, not evidence of a deployed or verified environment.
export function createCalculationServerCandidate({projectId,enabled=false,readOnly=false,accountNativeCalculations=false,approval,getAccessToken,verifyCurrentUid,validateItem,verifyCandidateV2Identity,fetchImpl=globalThis.fetch}={}){
 need(enabled===true&&projectId===PROJECT&&approval?.projectId===PROJECT&&approval.rootMappingReviewed===true&&approval.iamReviewed===true&&approval.rulesReviewed===true&&approval.recoveryReviewed===true,"CALC_SERVER_DISABLED");
 need(typeof getAccessToken==="function"&&typeof verifyCurrentUid==="function"&&typeof validateItem==="function"&&typeof fetchImpl==="function","CALC_SERVER_DEPENDENCY_REQUIRED");
 const client=createFirestoreRestTransactionClient({projectId:PROJECT,apiRoot:ORIGIN+"/v1",getAccessToken,maxAttempts:1,fetchImpl:async(url,init)=>{
  const u=new URL(url);need(u.origin===ORIGIN&&u.pathname.startsWith("/v1/projects/"+PROJECT+"/databases/"),"CALC_SERVER_TARGET_INVALID");if(readOnly)need(!u.pathname.endsWith(":commit"),"CALC_HISTORY_WRITE_FORBIDDEN");return fetchImpl(url,{...init,redirect:"error"});
 }});
 const binding=createUserAccountActorBindingAdapter({transactionClient:client,writeMode:"disabled",verifyCandidateV2Identity,locators:{userAccountsByActorIdQuery:({actorId})=>({collectionId:"user_accounts",structuredQuery:{from:[{collectionId:"user_accounts"}],where:{fieldFilter:{field:{fieldPath:"actor_id"},op:"EQUAL",value:{stringValue:actorId}}}}})},mappers:{
 userAccountFromDocument:d=>({ownerUserId:d.fields?.owner_user_id?.stringValue,canonicalUserId:d.fields?.canonical_user_id?.stringValue,authUid:d.fields?.auth_uid?.stringValue,actorId:d.fields?.actor_id?.stringValue??null,lifecycleStatus:d.fields?.account_lifecycle_status?.stringValue}),
 actorMasterFromDocument:d=>({actorId:d.fields?.actor_id?.stringValue,actorType:d.fields?.actor_type?.stringValue,status:d.fields?.status?.stringValue}),mapActorBindingUpdate:()=>{throw Error("CALC_SERVER_IDENTITY_WRITE_FORBIDDEN");}
 }});
 const contexts=new WeakMap();
 const identity=Object.freeze({async verifiedUid(){return assertFirebaseAuthUidDocumentId(await verifyCurrentUid());},...(accountNativeCalculations?{async resolveAccountRecordScopeInTransaction(tx,uid){
  const state=contexts.get(tx);need(state&&!state.owner&&await identity.verifiedUid()===uid,"CALC_SERVER_IDENTITY_INVALID");
  const proof=requireAccountRecordScope(await binding.resolveAccountRecordScopeInTransaction({tx:state.rest,authUid:uid}),uid);
  state.owner=proof.ownerUserId;state.scope=proof;state.uid=uid;return proof;
 }}:{}),async resolveInTransaction(tx,uid){
  need(!accountNativeCalculations,"CALC_SERVER_ACTOR_ROUTE_DISABLED");
  const state=contexts.get(tx);need(state&&!state.owner&&await identity.verifiedUid()===uid,"CALC_SERVER_IDENTITY_INVALID");
  const proof=await binding.resolveOwnerActorInTransaction({tx:state.rest,authUid:uid,requirePersonActor:true});
  need(proof.authUid===uid&&proof.lifecycleStatus==="ACTIVE"&&proof.identityMappingVerified===true&&proof.actorOwnershipVerified===true&&proof.actorStatusVerified===true&&proof.oneToOneVerified===true&&id(proof.ownerActorId),"CALC_SERVER_OWNER_UNVERIFIED");
  state.owner=proof.ownerActorId;state.uid=uid;return {actorId:state.owner,lifecycleStatus:"ACTIVE",bindingVerified:true};
 }});
 const port=Object.freeze({async runTransaction(work){
  const result=await client.runTransaction(async rest=>{
   const state={rest,owner:null,uid:null,scope:null};const cache=new Map(),staged=new Set();let bytes=0;
   const tx=Object.freeze({async get(c,i){
    need(state.owner&&!staged.size,"CALC_SERVER_READ_FORBIDDEN");const p=path(c,i);
    if(!cache.has(p)){const doc=await rest.getDocument({documentPath:p});let record=null;
     if(doc!==null){need(doc.name===prefix+p,"CALC_SERVER_DOCUMENT_MISMATCH");record=decodeFields(doc.fields);need(record[fields[c]]===i,"CALC_SERVER_ID_MISMATCH");
      if(Object.hasOwn(writable,c))need(state.scope?accountOwnsRecord(record,state.scope,{requirePrivate:false}):record.owner_actor_id===state.owner,"CALC_SERVER_OWNER_MISMATCH");
      if(c==="recipes"||c==="historical_brew_records")need(state.scope?accountOwnsRecord(record,state.scope):record.access_scope==="private"&&record.owner_actor_id===state.owner,"CALC_SERVER_OWNER_MISMATCH");
      if(c==="purchase_records")need(state.scope?accountOwnsRecord(record,state.scope,{legacyField:"purchaser_actor_id",requirePrivate:false}):record.purchaser_actor_id===state.owner,"CALC_SERVER_OWNER_MISMATCH");
      if(c==="bean_masters"||c==="coffee_lots")need(state.scope?accountMayReadScopedRecord(record,state.scope):(record.access_scope==="catalog"&&record.owner_actor_id==null)||(record.access_scope==="private"&&record.owner_actor_id===state.owner),"CALC_SERVER_OWNER_MISMATCH");
     }cache.set(p,record);
    }return structuredClone(cache.get(p));
   },async listRequestIds(cursor){
    need(readOnly&&state.owner&&!staged.size&&(cursor===null||id(cursor)),"CALC_HISTORY_LIST_FORBIDDEN");
    const owners=state.scope?[["owner_user_id",state.owner],...(state.scope.legacyRecordOwnerId===null?[]:[["owner_actor_id",state.scope.legacyRecordOwnerId]])]:[["owner_actor_id",state.owner]];
    const ids=[];
    for(const [field,value] of owners){
     const docs=await rest.runQuery({collectionId:"brewiq_calculation_requests",structuredQuery:{from:[{collectionId:"brewiq_calculation_requests"}],where:{fieldFilter:{field:{fieldPath:field},op:"EQUAL",value:{stringValue:value}}},orderBy:[{field:{fieldPath:"__name__"},direction:"ASCENDING"}],limit:21,...(cursor?{startAt:{values:[{referenceValue:prefix+"brewiq_calculation_requests/"+cursor}],before:false}}:{})}});
     need(Array.isArray(docs)&&docs.length<=21,"CALC_HISTORY_LIST_INVALID");
     for(const doc of docs){const i=doc.name?.split("/").at(-1),r=decodeFields(doc.fields);need(id(i)&&doc.name===prefix+path("brewiq_calculation_requests",i)&&r.request_id===i&&r[field]===value&&(state.scope?accountOwnsRecord(r,state.scope,{requirePrivate:false}):true)&&validateItem("brewiq_calculation_requests",r)===true&&(!cursor||i>cursor),"CALC_HISTORY_LIST_INVALID");ids.push(i);}
    }
    need(new Set(ids).size===ids.length,"CALC_HISTORY_LIST_INVALID");return ids.sort().slice(0,21);
   },async create(c,i,r){
    need(!readOnly,"CALC_HISTORY_WRITE_FORBIDDEN");
    const p=path(c,i);need(state.owner&&Object.hasOwn(writable,c)&&cache.has(p)&&cache.get(p)===null&&!staged.has(p)&&r?.[writable[c]]===i&&(state.scope?r.owner_user_id===state.owner&&!Object.hasOwn(r,"owner_actor_id"):r.owner_actor_id===state.owner)&&validateItem(c,r)===true,"CALC_SERVER_CREATE_FORBIDDEN");
    const write={update:{name:prefix+p,fields:encodeFields(r)},currentDocument:{exists:false}};
    const n=new TextEncoder().encode(JSON.stringify(write)).byteLength;bytes+=n;need(n<=256*1024&&bytes<=1024*1024&&staged.size<3,"CALC_SERVER_WRITE_LIMIT");
    rest.stageWrite(write);staged.add(p);
   }});
   contexts.set(tx,state);
   try{const output=await work(tx);if(staged.size)need(state.owner&&await identity.verifiedUid()===state.uid,"CALC_SERVER_OWNER_UNVERIFIED");return output;}finally{contexts.delete(tx);}
  });if(readOnly)need(result.commit===null,"CALC_HISTORY_WRITE_FORBIDDEN");return result.result;
 }});
 issued.set(port,{identity,validateItem});
 return Object.freeze({port,authenticatedIdentity:identity,validateItem});
}
export function isCalculationServerCandidate(port,identity,validator){const p=issued.get(port);return !!p&&p.identity===identity&&p.validateItem===validator;}
