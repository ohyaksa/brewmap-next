// Private BeanMaster edit rehearsal. The existing ID, owner and relationships
// are retained. This module is not mounted by the production Runtime.
import {createHash} from "node:crypto";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {accountOwnsRecord,requireAccountRecordScope} from "./account-record-scope.mjs";
import {mapPrivateBean} from "./owner-library-worker.mjs";
import {decode} from "./purchase-correction-library-custody-candidate.mjs";

const root="projects/brewmap-next/databases/(default)/documents/";
const id=v=>typeof v==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(v);
const need=(ok,code="BEAN_EDIT_INVALID")=>{if(!ok)throw Error(code);};
const hash=v=>createHash("sha256").update(canonicalJson(v),"utf8").digest("hex");
const originFields={country:"country",region:"region",subregion:"subregion",farm:"farm",producer:"producer",altitude:"altitude_m",cooperative:"cooperative",mill:"mill"};
const editableKeys=["name",...Object.keys(originFields),"varieties","process","species"];
const text=v=>typeof v==="string"&&v.length<=200&&v===v.trim();
const encode=v=>{
 if(v===null)return {nullValue:null};
 if(typeof v==="string")return {stringValue:v};
 if(typeof v==="boolean")return {booleanValue:v};
 if(typeof v==="number"&&Number.isFinite(v))return Number.isSafeInteger(v)?{integerValue:String(v)}:{doubleValue:v};
 if(Array.isArray(v))return {arrayValue:{values:v.map(encode)}};
 need(v&&typeof v==="object");return {mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]))}};
};
const fields=v=>encode(v).mapValue.fields;
const scalar=v=>typeof v==="string"||typeof v==="number"?String(v):"";
const revision=doc=>hash([doc.updateTime,doc.fields]);
function fieldValue(value,old){
 const effective={value:value||null,status:value?"user_override":"not_yet_recorded",unit:null,policy_id:null};
 return {source:old?.source??{value:value||null,status:value?"user_entered":"not_yet_recorded",unit:null,raw_text:value||null,evidence_refs:[]},effective};
}
function readView(doc,r){
 return {id:r.bean_id,revision:revision(doc),name:r.canonical_name,
  ...Object.fromEntries(Object.entries(originFields).map(([k,v])=>[k,scalar(r.origin?.[v]?.effective?.value)])),
  species:scalar(r.species?.effective?.value),
  varieties:(r.variety??[]).map(v=>scalar(v.effective?.value)),
  process:(r.process??[]).map(v=>scalar(v.effective?.value)),
  sourceEvidenceRefs:[...r.source_evidence_refs]
 };
}
function validateChanges(changes){
 need(changes&&typeof changes==="object"&&!Array.isArray(changes)&&Object.keys(changes).every(k=>editableKeys.includes(k)));
 for(const [key,value] of Object.entries(changes)){
  if(key==="varieties"||key==="process"){
   need(Array.isArray(value)&&value.length<=20&&value.every(text));
  }else need(text(value)&&(key!=="name"||value.length>0));
 }
}
function sourceRecords(source,owner,beanId,operationId){
 if(source===null||source===undefined)return null;
 need(source&&Object.keys(source).length===2&&typeof source.url==="string"&&source.url.length<=2048&&
  typeof source.capturedText==="string"&&source.capturedText===source.capturedText.trim()&&source.capturedText.length>0&&source.capturedText.length<=2000);
 const url=new URL(source.url);
 need(["https:","http:"].includes(url.protocol)&&!url.username&&!url.password&&source.url===source.url.trim());
 const suffix=hash([owner,beanId,operationId]),sourceId="BM-SOURCE-BEAN-"+suffix,evidenceId="BM-EVIDENCE-BEAN-"+suffix;
 const scope={access_scope:"private",owner_user_id:owner};
 return {
  source:{source_id:sourceId,publisher:"user_reported",title:"BeanMaster reference",url:source.url,source_type:"user_reported_bean_url",source_directness:"user_supplied_excerpt",source_grade:"S5",...scope},
  evidence:{evidence_id:evidenceId,source_id:sourceId,evidence_scope:"bean_master",captured_text:source.capturedText,verification_status:"user_reported_unverified",source_grade:"S5",url:source.url,...scope}
 };
}
export function createIsolatedBeanEditor({mode,enabled=false,client,uid,resolveAccountRecordScope,validateDefinition,now}){
 need(mode==="isolated_bean_edit_test"&&id(uid)&&typeof client?.runTransaction==="function"&&
  [resolveAccountRecordScope,validateDefinition,now].every(f=>typeof f==="function"),"BEAN_EDIT_ISOLATION_REQUIRED");
 async function load(tx,beanId){
  need(id(beanId));
  const scope=requireAccountRecordScope(await resolveAccountRecordScope({tx,authUid:uid}),uid);
  const doc=await tx.getDocument({documentPath:"bean_masters/"+beanId});
  need(doc?.name===root+"bean_masters/"+beanId&&typeof doc.updateTime==="string"&&doc.fields,"BEAN_EDIT_NOT_FOUND");
  const record=Object.fromEntries(Object.entries(doc.fields).map(([k,v])=>[k,decode(v)]));
  need(record.bean_id===beanId&&validateDefinition("BeanMaster",record)===true&&accountOwnsRecord(record,scope)&&record.status==="active","BEAN_EDIT_FORBIDDEN");
  return {doc,record,scope};
 }
 const transact=async work=>{need(enabled===true,"BEAN_EDIT_DISABLED");return (await client.runTransaction(work)).result;};
 return Object.freeze({
  read:beanId=>transact(async tx=>{const {doc,record}=await load(tx,beanId);return readView(doc,record);}),
  edit:({beanId,expectedRevision,operationId,changes,source=null})=>transact(async tx=>{
   validateChanges(changes);need(id(operationId)&&/^[a-f0-9]{64}$/.test(expectedRevision));
   const {doc,record,scope}=await load(tx,beanId);
   need(revision(doc)===expectedRevision,"BEAN_EDIT_CONFLICT");
   // Reuse the original registration validation for the scalar input space.
   const scalarInput={name:changes.name??record.canonical_name,country:"",region:"",farm:"",producer:"",varieties:"",process:"",altitude:""};
   for(const [k,v] of Object.entries(changes))if(typeof v==="string")scalarInput[k]=v;
   mapPrivateBean({owner:scope.ownerUserId,ownerField:"owner_user_id",operationId,input:scalarInput,createdAt:now()});
   const next=structuredClone(record),updates={};
   if(Object.hasOwn(changes,"name")&&changes.name!==record.canonical_name){next.canonical_name=changes.name;updates.canonical_name=encode(changes.name);}
   // Preserve the exact Firestore source bytes and untouched fields; change
   // only the selected effective values. Blank input is explicitly unknown.
   for(const [input,key] of Object.entries(originFields)){
    if(!Object.hasOwn(changes,input))continue;
    const old=record.origin?.[key];if(scalar(old?.effective?.value)===changes[input])continue;
    const value=fieldValue(changes[input],old);next.origin??={};next.origin[key]=value;
    updates.origin??=structuredClone(doc.fields.origin??{mapValue:{fields:{}}});
    updates.origin.mapValue.fields??={};
    const raw=encode(value);
    if(old)raw.mapValue.fields.source=structuredClone(doc.fields.origin.mapValue.fields[key].mapValue.fields.source);
    updates.origin.mapValue.fields[key]=raw;
   }
   for(const [input,key] of [["varieties","variety"],["process","process"]]){
    if(!Object.hasOwn(changes,input))continue;
    const previous=record[key]??[];
    // Do not erase a previously captured source by shortening the list.
    need(changes[input].length>=previous.length,"BEAN_EDIT_SOURCE_REMOVAL_FORBIDDEN");
    if(canonicalJson(changes[input])===canonicalJson(previous.map(v=>scalar(v.effective?.value))))continue;
    next[key]=changes[input].map((v,i)=>fieldValue(v,previous[i]));
    updates[key]={arrayValue:{values:next[key].map((v,i)=>{
     if(previous[i]&&scalar(previous[i].effective?.value)===changes[input][i]){
      next[key][i]=previous[i];return structuredClone(doc.fields[key].arrayValue.values[i]);
     }
     const raw=encode(v);
     if(previous[i])raw.mapValue.fields.source=structuredClone(doc.fields[key].arrayValue.values[i].mapValue.fields.source);
     return raw;
    })}};
   }
   if(Object.hasOwn(changes,"species")&&scalar(record.species?.effective?.value)!==changes.species){
    next.species=fieldValue(changes.species,record.species);updates.species=encode(next.species);
    if(record.species)updates.species.mapValue.fields.source=structuredClone(doc.fields.species.mapValue.fields.source);
   }
   const refs=sourceRecords(source,scope.ownerUserId,beanId,operationId);
   const creates=[];
   if(refs){
    for(const [collection,definition,key,row] of [["sources","Source","source_id",refs.source],["source_evidence","SourceEvidence","evidence_id",refs.evidence]]){
     need(validateDefinition(definition,row)===true&&await tx.getDocument({documentPath:collection+"/"+row[key]})===null,"BEAN_EDIT_EVIDENCE_CONFLICT");
     creates.push({update:{name:root+collection+"/"+row[key],fields:fields(row)},currentDocument:{exists:false}});
    }
    next.source_evidence_refs=[...record.source_evidence_refs,refs.evidence.evidence_id];
    updates.source_evidence_refs=encode(next.source_evidence_refs);
   }
   need(Object.keys(updates).length>0,"BEAN_EDIT_NO_CHANGE");
   const updatedAt=now();need(typeof updatedAt==="string"&&Number.isFinite(Date.parse(updatedAt))&&new Date(updatedAt).toISOString()===updatedAt);
   next.updated_at=updatedAt;next.verification_status="user_reported_unverified";
   updates.updated_at=encode(updatedAt);updates.verification_status=encode(next.verification_status);
   need(validateDefinition("BeanMaster",next)===true,"BEAN_EDIT_SCHEMA_INVALID");
   for(const w of creates)tx.stageWrite(w);
   tx.stageWrite({update:{name:doc.name,fields:updates},updateMask:{fieldPaths:Object.keys(updates)},currentDocument:{updateTime:doc.updateTime}});
   return {id:beanId,status:"UPDATED_ISOLATED",refreshRequired:true};
  })
 });
}

// Authenticated, HTTP-shaped test dispatch. No client-supplied owner or
// revision bypass, and no auth or database access while disabled.
export function createIsolatedBeanEditEndpoint({mode,enabled=false,authenticate,openEditor}){
 need(mode==="isolated_bean_edit_endpoint_test","BEAN_EDIT_ISOLATION_REQUIRED");
 const json=(status,body)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
 return async request=>{
  if(enabled!==true)return json(503,{error:"BEAN_EDIT_DISABLED"});
  const pathname=new URL(request.url).pathname;
  if(request.method!=="POST"||!["/isolated/bean-edit/read","/isolated/bean-edit/write"].includes(pathname))return json(404,{error:"NOT_FOUND"});
  const match=/^Bearer ([^\s]{1,8192})$/.exec(request.headers.get("authorization")??"");
  let uid;try{need(match);uid=await authenticate(match[1]);need(id(uid));}catch{return json(401,{error:"AUTH_REQUIRED"});}
  let body;
  try{
   need(request.headers.get("content-type")?.split(";")[0].trim()==="application/json");
   const raw=await request.text();need(raw.length<=16384);body=JSON.parse(raw);
   const keys=pathname.endsWith("/read")?["beanId"]:["beanId","expectedRevision","operationId","changes","source"];
   need(body&&typeof body==="object"&&!Array.isArray(body)&&Object.keys(body).length===keys.length&&keys.every(k=>Object.hasOwn(body,k))&&id(body.beanId));
  }catch{return json(400,{error:"BEAN_EDIT_REQUEST_INVALID"});}
  try{
   const editor=await openEditor(uid);
   return json(200,pathname.endsWith("/read")?await editor.read(body.beanId):await editor.edit(body));
  }catch(error){
   if(error?.message==="BEAN_EDIT_CONFLICT"||["ABORTED","FAILED_PRECONDITION"].includes(error?.status))return json(409,{error:"BEAN_EDIT_CONFLICT"});
   return json(403,{error:"BEAN_EDIT_UNAVAILABLE"});
  }
 };
}
