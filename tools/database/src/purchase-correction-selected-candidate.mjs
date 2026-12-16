// Existing scoped library selection is reused; only the correction-excluded
// FORM-2 purchase is added. No legacy writer or anchor fabrication.
import {createOwnerLibrary} from "./owner-library-worker.mjs";
import {createIsolatedMixedCorrectionReader} from "./purchase-correction-mixed-read-candidate.mjs";
import {selectedPurchaseForm,selectedPurchaseRecord,newSelectedRoast} from "./owner-library-product-mapping.mjs";
import {requireAccountRecordScope,accountMayReadScopedRecord} from "./account-record-scope.mjs";
import {decode} from "./correction-firestore-value.mjs";
import {canonicalJson} from "../../brewiq/recipe-value.js";
const root="projects/brewmap-next/databases/(default)/documents/";
const need=(v)=>{if(!v)throw Error("SELECTED_PURCHASE_SCOPE");};
const exact=(v,ks)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const id=v=>typeof v==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(v);
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const plain=d=>Object.fromEntries(Object.entries(d.fields).map(([k,v])=>[k,decode(v)]));
export function createIsolatedSelectedPurchasePort(o){
 const {client,uid,resolveAccountRecordScope,validateDefinition,now,roastEnabled=false}=o;
 const bind=tx=>({runTransaction:async work=>({result:await work(tx)})});
 const library=tx=>createOwnerLibrary({...o,client:bind(tx),uid,accountNativeLibrary:true,resolveOwner:()=>{throw Error("ACTOR_LOOKUP_FORBIDDEN");},now:()=>Date.parse(now())});
 const collect=async(lib,kind)=>{
  let cursor=null;const rows=[];
  for(let page=0;page<25;page++){
   const r=await lib.list(kind,cursor);need(Array.isArray(r.records)&&r.records.length<=20);rows.push(...r.records);
   if(r.nextCursor===null){need(new Set(rows.map(x=>x.id)).size===rows.length);return rows;}
   need(id(r.nextCursor)&&(cursor===null||r.nextCursor>cursor));cursor=r.nextCursor;
  }throw Error("PURCHASE_OPTIONS_LIMIT");
 };
 return Object.freeze({
  options:beanId=>client.runTransaction(async tx=>{
   need(id(beanId));
   const ro={getDocument:x=>tx.getDocument(x),runQuery:x=>tx.runQuery(x),stageWrite:()=>{throw Error("READ_ONLY");}};
   const lib=library(ro);
   const lots=(await collect(lib,"lots")).filter(x=>x.beanId===beanId).map(x=>({id:x.id,beanId:x.beanId,code:x.code}));
   const products=[...await collect(lib,"products"),...await collect(lib,"catalogProducts")].filter(x=>x.beanId===beanId).map(x=>({id:x.id,beanId:x.beanId,name:x.label,vendorName:x.vendorName,lotId:x.lotId,profileVersionId:x.profileVersionId,packageWeightG:x.packageWeightG}));
   need(new Set(products.map(x=>x.id)).size===products.length);
   const roasts=roastEnabled?(await collect(lib,"roasts")).filter(x=>x.beanId===beanId).map(x=>({id:x.id,beanId:x.beanId,productId:x.productId,lotId:x.lotId,roasterName:x.roasterName,roastDate:x.roastDate,roastLevel:x.roastLevel?.value??"",batchCode:x.batchCode})):[];
   return {beanId,lots,products,roasts,roastEnabled};
  }).then(r=>r.result),
  create:args=>client.runTransaction(async tx=>{
   selectedPurchaseForm(args.input);need(!Object.hasOwn(args.input,"roast")||roastEnabled===true);
   const staged=[],ro={getDocument:x=>tx.getDocument(x),runQuery:x=>tx.runQuery(x),stageWrite:()=>{throw Error("READ_ONLY");}};
   const existing=await createIsolatedMixedCorrectionReader({...o,mode:"isolated_anchor_test",client:bind(ro)})();
   need(existing.complete===true);
   const scope=requireAccountRecordScope(await resolveAccountRecordScope({tx,authUid:uid}),uid);
   const lib=library({...ro,stageWrite:w=>{need(staged.length<2);staged.push(structuredClone(w));}});
   const result=await lib.createSelectedPurchase(args);
   if(result.replayed){need(staged.length===0);return result;}
   const newRoast=args.input.roast?.mode==="new";
   need(existing.purchases.length<500&&staged.length===(newRoast?2:1));
   const w=staged.find(x=>x.update?.name===root+"purchase_records/"+result.id);need(w);need(exact(w,["update","currentDocument"])&&exact(w.update,["name","fields"])&&same(w.currentDocument,{exists:false})&&w.update.name===root+"purchase_records/"+result.id);
   const row=plain(w.update);
   const get=async(c,k,def,key)=>{
    need(id(k));const d=await tx.getDocument({documentPath:c+"/"+k});need(d?.name===root+c+"/"+k);
    const r=plain(d);need(r[key]===k&&validateDefinition(def,r)===true&&accountMayReadScopedRecord(r,scope));return r;
   };
   const product=await get("vendor_products",args.input.vendorProductId,"VendorProduct","vendor_product_id");
   const vendor=await get("vendors",product.vendor_id,"Vendor","vendor_id");
   const profile=args.input.profileVersionId?await get("vendor_product_profile_versions",args.input.profileVersionId,"VendorProductProfileVersion","vendor_product_profile_version_id"):null;
   let roastBatch=null;
   if(args.input.roast?.mode==="existing")roastBatch=await get("roast_batches",args.input.roast.id,"RoastBatch","roast_batch_id");
   if(newRoast){
    roastBatch=newSelectedRoast({owner:scope.ownerUserId,purchaseId:result.id,input:args.input,createdAt:row.created_at,accountOwned:true});
    const write=staged.find(x=>x.update?.name===root+"roast_batches/"+roastBatch.roast_batch_id);
    need(write&&exact(write,["update","currentDocument"])&&exact(write.update,["name","fields"])&&same(write.currentDocument,{exists:false})&&validateDefinition("RoastBatch",roastBatch)===true&&same(plain(write.update),roastBatch));
   }
   const expected=selectedPurchaseRecord({owner:scope.ownerUserId,...args,createdAt:row.created_at,vendor,product,profile,roastBatch,accountOwned:true,legacyRecordOwnerId:scope.legacyRecordOwnerId});
   need(row.purchase_record_id===result.id&&validateDefinition("PurchaseRecord",row)===true&&same(row,expected));
   for(const write of staged)tx.stageWrite(write);return result;
  }).then(r=>r.result)
 });
}
