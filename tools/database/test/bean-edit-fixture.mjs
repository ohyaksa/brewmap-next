import assert from "node:assert/strict";
import schema from "../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC4.json" with {type:"json"};
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {mapPrivateBean} from "../src/owner-library-worker.mjs";
import {createIsolatedBeanEditor} from "../src/bean-edit-candidate.mjs";
import {decode} from "../src/purchase-correction-library-custody-candidate.mjs";

const ajv=new Ajv2020({strict:false});addFormats(ajv);ajv.addSchema(schema);
const definitions={Source:"#/properties/collections/properties/sources/items",SourceEvidence:"#/properties/collections/properties/source_evidence/items"};
const validateDefinition=(def,row)=>ajv.getSchema(schema.$id+(definitions[def]??"#/$defs/"+def))(row)===true;
export const owner="usr1_"+"A".repeat(43),uid="synthetic-uid",now="2026-12-15T00:00:00.000Z",root="projects/brewmap-next/databases/(default)/documents/";
const encode=v=>v===null?{nullValue:null}:typeof v==="string"?{stringValue:v}:typeof v==="boolean"?{booleanValue:v}:typeof v==="number"?{doubleValue:v}:Array.isArray(v)?{arrayValue:{values:v.map(encode)}}:{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]))}};
export const plain=d=>Object.fromEntries(Object.entries(d.fields).map(([k,v])=>[k,decode(v)]));
export function fixture({enabled=true,catalog=false,legacy=false}={}){
 const bean=mapPrivateBean({owner:legacy?"old-reference":owner,ownerField:legacy?"owner_actor_id":"owner_user_id",operationId:"bean",createdAt:now,input:{name:"Synthetic bean",country:"Ethiopia",region:"Koke",farm:"",producer:"",varieties:"Heirloom",process:"Honey",altitude:"1800"}});
 if(catalog){bean.access_scope="catalog";delete bean.owner_user_id;bean.owner_actor_id=null;}
 const path="bean_masters/"+bean.bean_id;
 const docs=new Map([[path,{name:root+path,fields:encode(bean).mapValue.fields,updateTime:now}]]);
 let writes=0,abort=false,active=true,tail=Promise.resolve();
 const client={runTransaction(work){const run=tail.then(async()=>{
  const staged=[];
  const result=await work({getDocument:async({documentPath})=>{assert.equal(staged.length,0);return structuredClone(docs.get(documentPath)??null);},stageWrite:w=>staged.push(w)});
  if(staged.length){
   if(abort)throw Error("SYNTHETIC_ABORT");
   const next=new Map(docs);
   for(const w of staged){
    const key=w.update.name.slice(root.length),old=next.get(key);
    if(w.currentDocument.exists===false){assert.ok(!old);next.set(key,{...w.update,updateTime:now});}
    else{assert.equal(w.currentDocument.updateTime,old.updateTime);assert.deepEqual(w.updateMask.fieldPaths,Object.keys(w.update.fields));next.set(key,{...old,fields:{...old.fields,...w.update.fields},updateTime:"2026-12-15T00:00:01.000Z"});}
   }
   docs.clear();for(const [key,doc] of next)docs.set(key,doc);writes+=staged.length;
  }
  return {result};
 });tail=run.catch(()=>{});return run;}};
 const scope=async({authUid})=>({authUid,ownerUserId:owner,lifecycleStatus:active?"ACTIVE":"SUSPENDED",identityMappingVerified:true,legacyRecordOwnerId:legacy?"old-reference":null,legacyRecordReferenceVerified:legacy});
 const editor=createIsolatedBeanEditor({mode:"isolated_bean_edit_test",enabled,uid,client,validateDefinition,now:()=>now,resolveAccountRecordScope:scope});
 return {client,scope,validateDefinition,editor,bean,path,docs,writes:()=>writes,abort:x=>{abort=x;},active:x=>{active=x;}};
}
