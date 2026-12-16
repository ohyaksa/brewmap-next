// Test-only, synthetic transactions over the actual B runtime, account scope,
// library projections and mixed reader. No external service/address/credentials.
import assert from "node:assert/strict";
import schema from "../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC4.json" with {type:"json"};
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {createOwnerLibrary,mapPrivateBean,mapPrivateLot} from "../src/owner-library-worker.mjs";
import {productRegistrationRecords} from "../src/owner-library-product-mapping.mjs";
import {purchaseRecords,purchaseFormView} from "../src/owner-library-form-mapping.mjs";
import {createIsolatedBPurchaseCorrectionRuntime} from "../src/purchase-correction-b-runtime-candidate.mjs";
import {initialCorrectionAnchor,correctionAnchorId} from "../src/purchase-correction-integrity-candidate.mjs";
import {readCorrectionAudits} from "../src/purchase-correction-audit-candidate.mjs";
const ajv=new Ajv2020({strict:false});addFormats(ajv);ajv.addSchema(schema);
const validateDefinition=(def,row)=>ajv.getSchema(schema.$id+"#/$defs/"+def)?.(row)===true;
export const uid="synthetic-correction-uid";
const owner="usr1_"+"A".repeat(43),legacy="synthetic-old-reference",now="2026-12-15T00:00:00.000Z";
const root="projects/brewmap-next/databases/(default)/documents/";
const encode=v=>v===null?{nullValue:null}:typeof v==="string"?{stringValue:v}:typeof v==="boolean"?{booleanValue:v}:typeof v==="number"?Number.isSafeInteger(v)?{integerValue:String(v)}:{doubleValue:v}:Array.isArray(v)?{arrayValue:{values:v.map(encode)}}:{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]))}};
export function fixture(){
 const records=new Map(),put=(path,row)=>records.set(path,{name:root+path,fields:encode(row).mapValue.fields,updateTime:now});
 const bean=mapPrivateBean({owner,ownerField:"owner_user_id",operationId:"bean",createdAt:now,input:{name:"Synthetic correction bean",country:"",region:"",farm:"",producer:"",varieties:"",process:"",altitude:""}});
 put("bean_masters/"+bean.bean_id,bean);
 const lot=mapPrivateLot({owner,operationId:"lot",createdAt:now,accountOwned:true,input:{beanId:bean.bean_id,code:"LOT synthetic",harvestYear:"2026",harvestPeriod:"",producerLotRef:"",processingLotRef:"",process:""}});
 put("coffee_lots/"+lot.coffee_lot_id,lot);
 const registered=productRegistrationRecords({owner,operationId:"product",createdAt:now,accountOwned:true,input:{beanId:bean.bean_id,vendorId:null,vendorName:"Registered vendor",productName:"Registered product",sku:"",packageWeightG:250,roastLevel:"",originGrade:"",cuppingNotes:""}});
 for(const [c,k,r] of [["vendors","vendor_id",registered.vendor],["vendor_products","vendor_product_id",registered.product],["vendor_product_profile_versions","vendor_product_profile_version_id",registered.profile]])put(c+"/"+r[k],r);

 const input={beanId:bean.bean_id,coffeeLotId:null,date:"2026-12-01",quantity:200,unit:"g",seller:"Synthetic vendor",product:"Synthetic direct purchase",amount:"20000",currency:"KRW",roastDate:"",bestBefore:"",memo:""};
 const made=purchaseRecords({owner,operationId:"direct",input,createdAt:now,accountOwned:true});
 const prior=purchaseRecords({owner:legacy,operationId:"legacy",input:{...input,quantity:100,amount:"8000",product:"Synthetic legacy purchase"},createdAt:now});
 for(const p of [made,prior]){
  put("purchase_records/"+p.purchase.purchase_record_id,p.purchase);
  put("vendors/"+p.vendor.vendor_id,p.vendor);
  put("vendor_products/"+p.product.vendor_product_id,p.product);
 }
 const purchaseId=made.purchase.purchase_record_id,ctx={record:made.purchase,vendor:made.vendor,product:made.product,verifiedOwnerUserId:owner};
 const baseline=readCorrectionAudits(ctx,[]).view,headPath="isolated_correction_heads/"+correctionAnchorId(owner,purchaseId);
 put(headPath,initialCorrectionAnchor(ctx,{complete:true,rows:[]},{mode:"isolated_verified_baseline",purchaseId,ownerUserId:owner,revision:0,originalHash:baseline.originalHash}));
 let commits=0,fail=false,active=true,tail=Promise.resolve();
 const client={runTransaction(work){
  const run=tail.then(async()=>{
   const staged=[];
   const result=await work({
    getDocument:async({documentPath})=>{assert.equal(staged.length,0);return structuredClone(records.get(documentPath)??null);},
    runQuery:async({collectionId,structuredQuery:q})=>{
     assert.equal(staged.length,0);assert.equal(q.from[0].collectionId,collectionId);
     const filters=q.where?.compositeFilter?.filters??(q.where?[q.where]:[]);
     const start=q.startAt?.values[0]?.referenceValue;
     return [...records.entries()].filter(([p,d])=>p.startsWith(collectionId+"/")&&(!start||d.name>start)&&filters.every(({fieldFilter:f})=>d.fields[f.field.fieldPath]?.stringValue===f.value.stringValue))
      .sort(([a],[b])=>a<b?-1:a>b?1:0).slice(0,q.limit).map(([,d])=>structuredClone(d));
    },
    stageWrite:w=>staged.push(w)
   });
   if(staged.length){
    if(fail)throw Error("SYNTHETIC_ATOMIC_ABORT");
    const next=new Map(records);
    assert.ok([1,2,3,4].includes(staged.length));
    if(staged.length===1)assert.match(staged[0].update.name.slice(root.length),/^(purchase_records|coffee_lots|vendor_product_profile_versions)\//);
    const collections=staged.map(w=>w.update.name.slice(root.length).split("/")[0]);
    const selectedRoast=staged.length===2&&collections.includes("purchase_records")&&collections.includes("roast_batches");
    const productCreate=collections.includes("vendor_products")&&collections.includes("vendor_product_profile_versions")&&collections.every(c=>["vendors","vendor_products","vendor_product_profile_versions"].includes(c));
    if(staged.length===3)assert.ok(productCreate);
    if(staged.length===4)assert.deepEqual(new Set(staged.map(w=>w.update.name.slice(root.length).split("/")[0])),new Set(["vendors","vendor_products","purchase_records","isolated_correction_heads"]));
    for(const w of staged){
     const path=w.update.name.slice(root.length),old=next.get(path);
     if(staged.length===1||staged.length===4||selectedRoast||productCreate||path.startsWith("audit_events/")){assert.deepEqual(w.currentDocument,{exists:false});assert.ok(!old);}
     else{assert.ok(path.startsWith("isolated_correction_heads/"));assert.ok(old);assert.equal(w.currentDocument.updateTime,old.updateTime);}
     next.set(path,{...structuredClone(w.update),updateTime:new Date(Date.parse(now)+commits+1).toISOString()});
    }
    records.clear();for(const [k,v] of next)records.set(k,v);commits++;
   }
   return {result};
  });tail=run.catch(()=>{});return run;
 }};
 const scope=async({authUid})=>({authUid,ownerUserId:owner,lifecycleStatus:active?"ACTIVE":"SUSPENDED",identityMappingVerified:true,legacyRecordOwnerId:legacy,legacyRecordReferenceVerified:true});
 const runtime=createIsolatedBPurchaseCorrectionRuntime({mode:"isolated_b_runtime_test",readEnabled:true,writeEnabled:true,roastEnabled:true,
  authenticate:async token=>{assert.equal(token,"signed");return uid;},client,
  resolveAccountOwner:scope,resolveLegacyRecordOwner:scope,resolveAccountRecordScope:scope,validateDefinition,now:()=>now});
 const library=createOwnerLibrary({client,uid,accountNativeLibrary:true,resolveOwner:()=>{throw Error("ACTOR_LOOKUP_FORBIDDEN");},resolveAccountOwner:scope,resolveLegacyRecordOwner:scope,resolveAccountRecordScope:scope,validateDefinition,now:()=>Date.parse(now)});
 const originals=structuredClone([...records.entries()].filter(([p])=>p!==headPath));
 return {client,scope,validateDefinition,library,beanId:bean.bean_id,lotId:lot.coffee_lot_id,registeredProductId:registered.product.vendor_product_id,purchaseId,headPath,records,originals,input,dispatch:runtime.dispatch,
  originalForm:purchaseFormView(made.purchase,made.vendor,made.product),commits:()=>commits,
  fail:v=>{fail=v;},active:v=>{active=v;},removeAnchor:()=>records.delete(headPath)};
}
