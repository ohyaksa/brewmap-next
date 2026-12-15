import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {mapPrivateBean} from "../src/owner-library-worker.mjs";
import {createIsolatedBeanEditor,createIsolatedBeanEditEndpoint} from "../src/bean-edit-candidate.mjs";
import {decode} from "../src/purchase-correction-library-custody-candidate.mjs";

const schema=JSON.parse(readFileSync(new URL("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC4.json",import.meta.url),"utf8"));
const ajv=new Ajv2020({strict:false});addFormats(ajv);ajv.addSchema(schema);
const definitions={Source:"#/properties/collections/properties/sources/items",SourceEvidence:"#/properties/collections/properties/source_evidence/items"};
const validateDefinition=(def,row)=>ajv.getSchema(schema.$id+(definitions[def]??"#/$defs/"+def))(row)===true;
const owner="usr1_"+"A".repeat(43),uid="synthetic-uid",now="2026-12-15T00:00:00.000Z",root="projects/brewmap-next/databases/(default)/documents/";
const encode=v=>v===null?{nullValue:null}:typeof v==="string"?{stringValue:v}:typeof v==="boolean"?{booleanValue:v}:typeof v==="number"?{doubleValue:v}:Array.isArray(v)?{arrayValue:{values:v.map(encode)}}:{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]))}};
const plain=d=>Object.fromEntries(Object.entries(d.fields).map(([k,v])=>[k,decode(v)]));
function fixture({enabled=true,catalog=false,legacy=false}={}){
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
 const editor=createIsolatedBeanEditor({mode:"isolated_bean_edit_test",enabled,uid,client,validateDefinition,now:()=>now,
  resolveAccountRecordScope:async({authUid})=>({authUid,ownerUserId:owner,lifecycleStatus:active?"ACTIVE":"SUSPENDED",identityMappingVerified:true,legacyRecordOwnerId:legacy?"old-reference":null,legacyRecordReferenceVerified:legacy})});
 return {editor,bean,path,docs,writes:()=>writes,abort:x=>{abort=x;},active:x=>{active=x;}};
}
test("private bean edit preserves ID, owner, original source, other fields and atomic evidence; stale edit is rejected",async()=>{
 const f=fixture(),r=await f.editor.read(f.bean.bean_id);
 const args={beanId:r.id,expectedRevision:r.revision,operationId:"edit",changes:{name:"Corrected name",country:"Kenya",varieties:["Bourbon","SL28"],process:[""],altitude:"1900"},source:{url:"https://example.invalid/bean",capturedText:"Synthetic reported source"}};
 const before=structuredClone(f.docs);f.abort(true);
 await assert.rejects(f.editor.edit(args),/SYNTHETIC_ABORT/);assert.deepEqual(f.docs,before);
 f.abort(false);assert.equal((await f.editor.edit(args)).id,r.id);
 const updated=plain(f.docs.get(f.path));
 assert.equal(updated.bean_id,f.bean.bean_id);assert.equal(updated.owner_user_id,owner);
 assert.equal(updated.created_at,f.bean.created_at);assert.deepEqual(updated.origin.region,f.bean.origin.region);
 assert.deepEqual(updated.origin.country.source,f.bean.origin.country.source);
 assert.equal(updated.origin.country.effective.value,"Kenya");
 assert.deepEqual(updated.variety[0].source,f.bean.variety[0].source);
 assert.equal(updated.process[0].effective.value,null);
 assert.equal(f.writes(),3);assert.equal(updated.source_evidence_refs.length,1);
 await assert.rejects(f.editor.edit(args),/BEAN_EDIT_CONFLICT/);assert.equal(f.writes(),3);
 const current=await f.editor.read(r.id);
 assert.deepEqual(current.varieties,["Bourbon","SL28"]);assert.notEqual(current.revision,r.revision);
 await assert.rejects(f.editor.edit({...args,expectedRevision:current.revision,changes:{varieties:[]},source:null}),/SOURCE_REMOVAL/);
});
test("disabled, shared catalog, revoked account and unauthorized owner cannot change a record; legacy retains the historical reference",async()=>{
 for(const f of [fixture({enabled:false}),fixture({catalog:true})]){await assert.rejects(f.editor.read(f.bean.bean_id));assert.equal(f.writes(),0);}
 const f=fixture({legacy:true}),r=await f.editor.read(f.bean.bean_id);
 f.active(false);await assert.rejects(f.editor.edit({beanId:r.id,expectedRevision:r.revision,operationId:"legacy",changes:{region:"Revised"}}),/ACCOUNT_RECORD_SCOPE/);
 f.active(true);await f.editor.edit({beanId:r.id,expectedRevision:r.revision,operationId:"legacy",changes:{region:"Revised"}});
 const row=plain(f.docs.get(f.path));assert.equal(row.owner_actor_id,"old-reference");assert.ok(!Object.hasOwn(row,"owner_user_id"));
 assert.equal(row.bean_id,r.id);
});
test("isolated edit endpoint is disabled by default and verifies the request principal on every call",async()=>{
 const f=fixture(),request=(body,token="signed")=>new Request("https://isolated.invalid/isolated/bean-edit/read",{
  method:"POST",headers:{"content-type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(body)
 });
 let authCalls=0;
 const options={mode:"isolated_bean_edit_endpoint_test",authenticate:async token=>{authCalls++;if(token!=="signed")throw Error("DENIED");return uid;},
  openEditor:async principal=>{assert.equal(principal,uid);return f.editor;}};
 assert.equal((await createIsolatedBeanEditEndpoint(options)(request({beanId:f.bean.bean_id}))).status,503);
 assert.equal(authCalls,0);
 const enabled=createIsolatedBeanEditEndpoint({...options,enabled:true});
 assert.equal((await enabled(request({beanId:f.bean.bean_id},"bad"))).status,401);
 assert.equal((await enabled(request({beanId:f.bean.bean_id,ownerUserId:owner}))).status,400);
 const result=await enabled(request({beanId:f.bean.bean_id}));assert.equal(result.status,200);assert.equal((await result.json()).id,f.bean.bean_id);
 assert.equal(authCalls,3);assert.equal(f.writes(),0);
});
