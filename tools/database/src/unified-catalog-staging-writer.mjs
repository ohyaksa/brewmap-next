// RC3 staged catalog writer for isolated test only. Receipts are test-control
// documents, not BM-SDB entities. No publication or production path.
import {createHash} from "node:crypto";
import {mapEquipmentRc3,EQUIPMENT_ID_FIELDS} from "./equipment-catalog-rc3.mjs";
import {createCatalogBackupEnvelope,verifyCatalogBackupEnvelope} from "./unified-catalog-backup-rc3.mjs";
import {mapUnifiedCatalogRc3} from "./unified-catalog-rc3.mjs";
import {CATALOG_REVIEW_ID_FIELDS as IDS} from "./vendor-catalog-rc3.mjs";
const RECEIPTS="staging_receipts";
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const hash=x=>createHash("sha256").update(JSON.stringify(canonical(x))).digest("hex");
const same=(a,b)=>hash(a)===hash(b);
const fail=c=>{throw Error(c);};
const must=(ok,c)=>{if(!ok)fail(c);};
const key=(col,id)=>col+"/"+id;
export function createUnifiedCatalogStagingWriter({mode,port,input,validateItem,restoreBackup=null,equipmentReview=false}={}){
 must(mode==="isolated_test"&&typeof port?.runTransaction==="function"&&typeof validateItem==="function","UNIFIED_WRITER_DISABLED");
 const pkg=mapUnifiedCatalogRc3(structuredClone(input),validateItem);
 // Restore uses the actual backup rows, after exact contract and integrity validation.
 if(restoreBackup!==null)pkg.collections=verifyCatalogBackupEnvelope(restoreBackup,pkg,validateItem);
 const index=new Map(Object.entries(pkg.collections).flatMap(([col,rows])=>rows.map(r=>[key(col,r[IDS[col]]),{col,id:r[IDS[col]],r}])));
 const equipment=equipmentReview===true?mapEquipmentRc3(structuredClone(input),validateItem):null;
 const equipmentEntries=equipment?Object.entries(equipment.collections).flatMap(([col,rs])=>rs.map(r=>[key(col,r[EQUIPMENT_ID_FIELDS[col]]),{col,id:r[EQUIPMENT_ID_FIELDS[col]],r}])):[];
 const external=new Map();
 for(const [col,rows] of [["brewing_devices",equipment?[]:[...input.referenceIndex.brewing_devices,...input.cleverReference.brewing_devices]],["sources",[...input.referenceIndex.sources,...input.cleverReference.sources]],["source_evidence",[...input.referenceIndex.source_evidence,...input.cleverReference.source_evidence]]]){
  for(const r of rows){const id=r[IDS[col]??"device_id"],k=key(col,id);must(!external.has(k)&&!index.has(k),"UNIFIED_EXTERNAL_ID_COLLISION");external.set(k,{col,id,r});}
 }
 for(const [k,x] of equipmentEntries){must(!external.has(k)&&!index.has(k),"UNIFIED_EQUIPMENT_ID_COLLISION");external.set(k,x);}
 function refs({col,r}){
  const out=[];
  const add=(c,id)=>{if(id!=null)out.push(key(c,id));};
  for(const ev of r.source_refs??r.source_evidence_refs??[])add("source_evidence",ev);
  if(col==="source_evidence")add("sources",r.source_id);
  if(col==="vendor_products"){add("vendors",r.vendor_id);add("bean_masters",r.bean_id);}
  if(col==="recipes"){const a=r.applicability_scope;add("brewing_devices",r.device_id);for(const d of a.device_candidates??[])add("brewing_devices",d);add("bean_masters",a.candidate_bean_id);add("vendor_products",a.candidate_vendor_product_id);add("recipe_versions",r.current_version_id);add("recipes",a.parent_recipe_id);}
  if(col==="recipe_versions"){add("recipes",r.recipe_id);add("recipe_versions",r.data_provenance.parent_recipe_version_id);add("recipe_versions",r.data_provenance.reference_analog_recipe_version_id);}
  return [...new Set(out)];
 }
 // Order recipe/version pairs by declared parent and analog dependency, keeping
 // each pair atomic. Original mapper order is not a dependency order.
 const versions=new Map(pkg.collections.recipe_versions.map(v=>[v.recipe_version_id,v]));
 const recipeById=new Map(pkg.collections.recipes.map(r=>[r.recipe_id,r]));
 const pairs=[],seen=new Set(),visiting=new Set();
 function visit(r){
  if(seen.has(r.recipe_id))return;
  must(!visiting.has(r.recipe_id),"UNIFIED_DEPENDENCY_CYCLE");visiting.add(r.recipe_id);
  const v=versions.get(r.current_version_id);
  const parents=[r.applicability_scope.parent_recipe_id,...[v.data_provenance.parent_recipe_version_id,v.data_provenance.reference_analog_recipe_version_id].filter(Boolean).map(id=>versions.get(id)?.recipe_id)];
  for(const id of parents.filter(Boolean)){must(recipeById.has(id),"UNIFIED_PARENT_MISSING");visit(recipeById.get(id));}
  visiting.delete(r.recipe_id);seen.add(r.recipe_id);pairs.push([index.get(key("recipes",r.recipe_id)),index.get(key("recipe_versions",v.recipe_version_id))]);
 }
 for(const r of pkg.collections.recipes)visit(r);
 const batches=[[...index.values()].filter(x=>!["recipes","recipe_versions"].includes(x.col)),...Array.from({length:Math.ceil(pairs.length/150)},(_,i)=>pairs.slice(i*150,(i+1)*150).flat())];
 const planIds=batches.map(rows=>rows.map(x=>key(x.col,x.id)));
 const planHash=hash(equipment?{planIds,equipmentHash:hash(equipment.collections)}:planIds);
 const marker=(i)=>({receipt_id:"batch_"+(i+1),contract:pkg.contract,package_sha256:pkg.sha256,plan_sha256:planHash,batch:i+1,record_count:batches[i].length,content_sha256:hash(batches[i].map(x=>x.r)),status:"STAGED_REVIEW_ONLY"});
 const finalMarker={receipt_id:"complete",contract:pkg.contract,package_sha256:pkg.sha256,plan_sha256:planHash,record_count:pkg.recordCount,batch_count:batches.length,status:"COMPLETE_REVIEW_ONLY",publication_allowed:false,execution_allowed:false};
 const rowBatch=new Map(batches.flatMap((rs,i)=>rs.map(x=>[key(x.col,x.id),i])));
 for(const [k,x] of index)for(const dep of refs(x)){must(index.has(dep)||external.has(dep),"UNIFIED_REFERENCE_UNKNOWN:"+dep);if(index.has(dep))must(rowBatch.get(dep)<=rowBatch.get(k),"UNIFIED_DEPENDENCY_ORDER:"+dep);}
 const neededExternal=[...new Set([...equipmentEntries.map(([k])=>k),...[...index.values()].flatMap(refs).filter(k=>external.has(k))])];
 // Verify referenced evidence's source as well, without inventing source facts.
 for(const k of [...neededExternal]){const e=external.get(k);if(e.col==="source_evidence"){const s=key("sources",e.r.source_id);must(external.has(s),"UNIFIED_EXTERNAL_SOURCE_MISSING");if(!neededExternal.includes(s))neededExternal.push(s);}}
 async function exactRead(tx,x,required){
  const old=await tx.get(x.col,x.id);
  if(old!==null)must(same(old,x.r),"UNIFIED_EXISTING_CONFLICT:"+key(x.col,x.id));
  else must(!required,"UNIFIED_REQUIRED_RECORD_MISSING:"+key(x.col,x.id));
  return old;
 }
 async function readReceipts(tx){
  const done=[];let gap=false;
  for(let i=0;i<batches.length;i++){
   const expected=marker(i),actual=await tx.get(RECEIPTS,expected.receipt_id);
   if(actual===null){gap=true;done.push(false);}else{must(!gap&&same(actual,expected),"UNIFIED_RECEIPT_CONFLICT");done.push(true);}
  }
  const f=await tx.get(RECEIPTS,"complete");
  if(f!==null)must(done.every(Boolean)&&same(f,finalMarker),"UNIFIED_FINAL_RECEIPT_CONFLICT");
  return {done,complete:f!==null};
 }
 async function checkAll(tx,state){
  for(const k of neededExternal)await exactRead(tx,external.get(k),true);
  let existing=0;
  for(const [k,x] of index)if(await exactRead(tx,x,state.done[rowBatch.get(k)]))existing++;
  return existing;
 }
 async function inspect(){
  return port.runTransaction(async tx=>{const state=await readReceipts(tx),existing=await checkAll(tx,state);
   return {status:state.complete?"COMPLETE_REVIEW_ONLY":"STAGING_INCOMPLETE",recordCount:pkg.recordCount,existingCount:existing,remainingCount:pkg.recordCount-existing,completedBatches:state.done.filter(Boolean).length,packageSha256:pkg.sha256,publicationAllowed:false,executionAllowed:false};});
 }
 async function stage(){
  await inspect(); // global no-write preflight; each subsequent batch rechecks its own data/dependencies
  let created=0,receiptsCreated=0;
  for(let i=0;i<batches.length;i++){
   const result=await port.runTransaction(async tx=>{
    const state=await readReceipts(tx);
    must(state.done.slice(0,i).every(Boolean),"UNIFIED_PREVIOUS_BATCH_INCOMPLETE");
    const pending=[],local=new Set(batches[i].map(x=>key(x.col,x.id))),dependencies=new Set();
    for(const x of batches[i]){
     if(await exactRead(tx,x,state.done[i])===null)pending.push(x);
     for(const k of refs(x))if(!local.has(k))dependencies.add(k);
    }
    for(const k of dependencies)await exactRead(tx,index.get(k)??external.get(k),true);
    if(state.done[i])return {created:0,receipt:0};
    for(const x of pending)await tx.create(x.col,x.id,x.r);
    const m=marker(i);await tx.create(RECEIPTS,m.receipt_id,m);
    return {created:pending.length,receipt:1};
   });
   created+=result.created;receiptsCreated+=result.receipt;
  }
  const finalized=await port.runTransaction(async tx=>{
   const state=await readReceipts(tx);must(state.done.every(Boolean),"UNIFIED_BATCHES_INCOMPLETE");
   must(await checkAll(tx,state)===pkg.recordCount,"UNIFIED_FINAL_COUNT_MISMATCH");
   if(state.complete)return 0;
   await tx.create(RECEIPTS,"complete",finalMarker);return 1;
  });
  return {...await inspect(),createdCount:created,receiptsCreated:receiptsCreated+finalized};
 }
 // Capture actual persisted values in one consistent transaction, not regenerated data.
 async function backup(){
  return port.runTransaction(async tx=>{
   const state=await readReceipts(tx);
   must(state.complete,"UNIFIED_BACKUP_INCOMPLETE");
   must(await checkAll(tx,state)===pkg.recordCount,"UNIFIED_BACKUP_COUNT_MISMATCH");
   const collections={};
   for(const [col,rs] of Object.entries(pkg.collections)){
    collections[col]=[];
    for(const r of rs)collections[col].push(await exactRead(tx,index.get(key(col,r[IDS[col]])),true));
   }
   return createCatalogBackupEnvelope(pkg,collections);
  });
 }
 // Receipt cannot authorize publication; even complete means only reviewed storage.
 return Object.freeze({inspect,stage,backup,plan:Object.freeze(batches.map((r,i)=>Object.freeze({batch:i+1,recordCount:r.length,sha256:marker(i).content_sha256}))),packageSha256:pkg.sha256});
}
