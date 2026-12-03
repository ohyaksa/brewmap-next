// Server-side logical transaction candidate. No network or production adapter.
// Explicit isolated test scope only; cannot publish or run recipes.
import {CATALOG_REVIEW_ID_FIELDS as IDS} from "./vendor-catalog-rc3.mjs";
import {validateNewRecordRc3} from "./bm-sdb-rc3-business-validator.mjs";
const fail=c=>{throw Error(c);};
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const copy=x=>JSON.parse(JSON.stringify(x));
export function createCatalogReviewWriter({mode,port,validateItem,buildPackage}={}){
 if(mode!=="isolated_test"||typeof port?.runTransaction!=="function"||typeof validateItem!=="function"||typeof buildPackage!=="function")fail("CATALOG_WRITER_DISABLED");
 // The trusted server constructs the package; callers cannot submit their own records.
 async function run(apply){
  const pkg=copy(buildPackage());
  if(pkg.contract!=="BM-RC3-GDERO-CATALOG-REVIEW-1"||pkg.status!=="REVIEW_ONLY"||pkg.writeCount!==0||pkg.executionReadyCount!==0||pkg.publicationReadyCount!==0)fail("CATALOG_PACKAGE_INVALID");
  if(Object.keys(pkg.collections).sort().join()!==Object.keys(IDS).sort().join())fail("CATALOG_COLLECTION_FORBIDDEN");
  const rows=[],index=new Map();
  for(const [col,items] of Object.entries(pkg.collections))for(const record of items){
   const id=record[IDS[col]],key=col+"/"+id;
   if(typeof id!=="string"||!id||index.has(key))fail("CATALOG_DUPLICATE_ID");
   if(validateItem(col,record)!==true)fail("CATALOG_SCHEMA_INVALID:"+key);
   if(col!=="recipe_versions"&&(record.access_scope!=="catalog"||record.owner_actor_id!==null))fail("CATALOG_SCOPE_INVALID");
   if(col==="recipes"&&record.catalog_status!=="pending_review"||col==="recipe_versions"&&(record.readiness_status!=="reference_only"||record.is_immutable!==true||record.pour_events.length!==0))fail("CATALOG_PUBLICATION_FORBIDDEN");
   if(validateNewRecordRc3(col,record,{trustedCatalogWriter:true}).length)fail("CATALOG_BUSINESS_INVALID:"+key);
   index.set(key,record);rows.push({col,id,key,record});
  }
  return port.runTransaction(async tx=>{
   const pending=[];let reused=0;
   const resolve=async(col,id)=>{const r=index.get(col+"/"+id)??await tx.get(col,id);if(!r)fail("CATALOG_REFERENCE_MISSING:"+col+"/"+id);return r;};
   // All existing/reference reads precede any staged creates.
   for(const {col,id,key,record:r} of rows){
    const old=await tx.get(col,id);
    if(old){if(!same(old,r))fail("CATALOG_EXISTING_CONFLICT:"+key);reused++;}else pending.push({col,id,record:r});
    for(const ev of r.source_evidence_refs??r.source_refs??[])await resolve("source_evidence",ev);
    if(col==="source_evidence")await resolve("sources",r.source_id);
    if(col==="vendor_products"){await resolve("vendors",r.vendor_id);if(r.bean_id)await resolve("bean_masters",r.bean_id);if(r.coffee_lot_id!==null||r.seller_sku!==null)fail("CATALOG_UNVERIFIED_LOT_OR_SKU");}
    if(col==="recipes"){
     const v=await resolve("recipe_versions",r.current_version_id);
     if(v.recipe_id!==id||!same(v.applicability_scope,r.applicability_scope))fail("CATALOG_VERSION_MISMATCH");
     const a=r.applicability_scope,b=await resolve("bean_masters",a.candidate_bean_id),p=await resolve("vendor_products",a.candidate_vendor_product_id);
     if(p.bean_id!==b.bean_id||a.legacy_reference_is_same_bean!==false)fail("CATALOG_BEAN_PRODUCT_MISMATCH");
     if(r.device_id)await resolve("brewing_devices",r.device_id);
     for(const d of a.device_candidates??[])await resolve("brewing_devices",d);
    }
    if(col==="recipe_versions"){const p=await resolve("recipes",r.recipe_id);if(p.current_version_id!==id)fail("CATALOG_RECIPE_MISMATCH");}
   }
   if(apply)for(const p of pending)await tx.create(p.col,p.id,p.record);
   return {status:"REVIEW_ONLY",candidateCount:rows.length,createCount:apply?pending.length:0,wouldCreateCount:pending.length,reusedCount:reused,publicationReadyCount:0,executionReadyCount:0};
  });
 }
 return Object.freeze({preview:()=>run(false),writeIsolatedTest:()=>run(true)});
}
