// Personal library backup rehearsal with verified legacy record references. No auth credential export,
// legacy account migration, live endpoint, file destination or restore writer.
import {requireAccountRecordScope,accountOwnsRecord} from "./account-record-scope.mjs";
import {createBackupPackage} from "./backup-package.js";
import {decode,createIsolatedLibraryCustody,reviewIsolatedLibraryCustody} from "./purchase-correction-library-custody-candidate.mjs";
import {cutoverProvenanceId} from "./purchase-correction-cutover-transaction-candidate.mjs";
const ROOT="projects/brewmap-next/databases/(default)/documents/";
const need=(x,code="PERSONAL_BACKUP_INVALID")=>{if(!x)throw Error(code);};
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const specs={
 bean_masters:["bean_id","BeanMaster",true],coffee_lots:["coffee_lot_id","CoffeeLot",true],vendors:["vendor_id","Vendor",true],
 vendor_products:["vendor_product_id","VendorProduct",true],vendor_product_profile_versions:["vendor_product_profile_version_id","VendorProductProfileVersion",true],
 sources:["source_id","Source",true],source_evidence:["evidence_id","SourceEvidence",true],roast_batches:["roast_batch_id","RoastBatch",true],
 purchase_records:["purchase_record_id","PurchaseRecord",false],recipes:["recipe_id","Recipe",true],recipe_versions:["recipe_version_id","RecipeVersion",false],
 audit_events:["audit_event_id","AuditEvent",false],brew_sessions:["brew_session_id","BrewSession",false],extraction_measurements:["measurement_id","ExtractionMeasurement",false],
 isolated_correction_heads:["id",null,false],
 isolated_correction_cutovers:["id",null,false]
};
const names=Object.keys(specs);
const provenanceCollection="isolated_correction_cutovers";
const baseNames=names.filter(c=>c!==provenanceCollection);
const plain=fields=>Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,decode(v)]));
const catalogKinds=new Set(["bean_masters","coffee_lots","vendors","vendor_products","vendor_product_profile_versions","sources","source_evidence"]);
const legacyField=c=>c==="purchase_records"?"purchaser_actor_id":c==="audit_events"?"actor_id":"owner_actor_id";
const catalog=(c,r)=>catalogKinds.has(c)&&r.access_scope==="catalog"&&r.owner_actor_id===null&&!Object.hasOwn(r,"owner_user_id");
function references(c,r){
 const out=[],add=(kind,key,required=false)=>{need(key==null?!required:id(key),"PERSONAL_BACKUP_REFERENCE_INVALID");if(key!=null)out.push([kind,key]);};
 if(["coffee_lots","vendor_products","roast_batches","purchase_records","brew_sessions"].includes(c)){add("bean_masters",r.bean_id,c==="coffee_lots");if(c!=="coffee_lots")add("coffee_lots",r.coffee_lot_id);}
 if(c==="vendor_products"||c==="purchase_records")add("vendors",r.vendor_id,true);
 if(["vendor_product_profile_versions","roast_batches","purchase_records"].includes(c))add("vendor_products",r.vendor_product_id,c==="vendor_product_profile_versions");
 if(c==="purchase_records"){add("vendor_product_profile_versions",r.vendor_product_profile_version_id);add("roast_batches",r.roast_batch_id);}
 if(c==="source_evidence")add("sources",r.source_id,true);
 if(c==="recipes"){add("recipe_versions",r.current_version_id,true);need((r.source_refs??[]).length===0,"PERSONAL_BACKUP_RECIPE_SOURCE_PENDING");}
 if(c==="recipe_versions")add("recipes",r.recipe_id,true);
 if(c==="brew_sessions"){add("purchase_records",r.purchase_record_id);add("recipe_versions",r.recipe_version_id);need(r.blend_profile_version_id==null,"PERSONAL_BACKUP_UNSUPPORTED_BLEND");}
 if(c==="extraction_measurements"){add("brew_sessions",r.brew_session_id,true);add("extraction_measurements",r.supersedes_measurement_id);}
 if(c==="audit_events"){need(r.action==="PURCHASE_CORRECTION_V1"&&r.actor_id===null,"PERSONAL_BACKUP_UNSUPPORTED_AUDIT");add("purchase_records",r.entity_id,true);}
 if(c==="isolated_correction_heads")add("purchase_records",r.purchaseId,true);
 if(c===provenanceCollection){
  for(const key of [...r.eligiblePurchaseIds,...r.unsupportedIds])add("purchase_records",key,true);
 }
 for(const key of r.source_evidence_refs??[])add("source_evidence",key,true);
 return out;
}
function verifyScope(rows,scope,validateDefinition){
 const owner=scope.ownerUserId;
 // Older verified backup packages do not have a cutover collection. Keep
 // their exact bytes/receipt valid, but include provenance when it exists.
 need(rows&&baseNames.every(c=>Array.isArray(rows[c]))&&Object.keys(rows).every(c=>names.includes(c))&&
  (!Object.hasOwn(rows,provenanceCollection)||Array.isArray(rows[provenanceCollection])),"PERSONAL_BACKUP_SCOPE_INVALID");
 const maps={};
 for(const c of names){
  const [key,def,priv]=specs[c],m=new Map();
  const records=rows[c]??[];
  need(records.length<=500);
  for(const d of records){
   need(d&&Object.keys(d).length===2&&typeof d.relativePath==="string");
   const r=plain(d.fields),k=r[key];
   need(id(k)&&d.relativePath===c+"/"+k&&!m.has(k)&&(!def||validateDefinition(def,r)===true));
   if(c==="isolated_correction_heads")need(r.ownerUserId===owner);
   else if(c===provenanceCollection){
    const validIds=a=>Array.isArray(a)&&a.every(id)&&new Set(a).size===a.length;
    need(records.length===1&&r.id===cutoverProvenanceId(owner)&&r.ownerUserId===owner&&r.format==="BM-PC-CUTOVER-PROVENANCE-TEST-1"&&
     r.historicalAbsence==="NOT_ESTABLISHED"&&id(r.manifestId)&&/^[a-f0-9]{64}$/.test(r.receiptSha256)&&
     validIds(r.eligiblePurchaseIds)&&validIds(r.unsupportedIds)&&new Set([...r.eligiblePurchaseIds,...r.unsupportedIds]).size===r.eligiblePurchaseIds.length+r.unsupportedIds.length&&
     r.verifiedReadProof?.correctionRoutesDisabled===true&&r.verifiedReadProof?.sameReadSnapshot===true,"PERSONAL_BACKUP_CUTOVER_INVALID");
   }
   else if(c==="recipe_versions"||c==="extraction_measurements")need(!Object.hasOwn(r,"owner_actor_id")&&(!Object.hasOwn(r,"owner_user_id")||r.owner_user_id===owner),"PERSONAL_BACKUP_FOREIGN_CHILD");
   else if(c==="audit_events")need(r.owner_user_id===owner&&r.actor_id===null&&!Object.hasOwn(r,"owner_actor_id"),"PERSONAL_BACKUP_UNSUPPORTED_AUDIT");
   else need(catalog(c,r)||accountOwnsRecord(r,scope,{legacyField:legacyField(c),requirePrivate:priv}),"PERSONAL_BACKUP_FOREIGN_RECORD");
   m.set(k,r);
  }
  maps[c]=m;
 }
 const reachable=new Set(),visit=(c,k)=>{
  const tag=c+"/"+k;if(reachable.has(tag))return;
  const r=maps[c]?.get(k);need(r,"PERSONAL_BACKUP_EXTERNAL_OR_MISSING_REFERENCE");reachable.add(tag);
  for(const [kind,ref] of references(c,r))visit(kind,ref);
 };
 for(const [c,m] of Object.entries(maps))for(const [k,r] of m){
  if(c==="recipe_versions"){need(maps.recipes.has(r.recipe_id)&&!catalog("recipes",maps.recipes.get(r.recipe_id)));}
  if(c==="extraction_measurements"){
   const session=maps.brew_sessions.get(r.brew_session_id);need(session&&accountOwnsRecord(session,scope,{requirePrivate:false}));
   need(Object.hasOwn(r,"owner_user_id")||scope.legacyRecordReferenceVerified&&session.owner_actor_id===scope.legacyRecordOwnerId&&!Object.hasOwn(session,"owner_user_id"),"PERSONAL_BACKUP_MEASUREMENT_OWNER_UNVERIFIED");
  }
  if(!catalog(c,r))visit(c,k);
 }
 for(const [c,m] of Object.entries(maps))for(const [k,r] of m)if(catalog(c,r))need(reachable.has(c+"/"+k),"PERSONAL_BACKUP_UNREFERENCED_CATALOG");
 for(const r of maps.recipes.values())need(maps.recipe_versions.get(r.current_version_id)?.recipe_id===r.recipe_id);
 for(const r of maps.purchase_records.values()){
  const product=maps.vendor_products.get(r.vendor_product_id),lot=maps.coffee_lots.get(r.coffee_lot_id),profile=maps.vendor_product_profile_versions.get(r.vendor_product_profile_version_id),roast=maps.roast_batches.get(r.roast_batch_id);
  need(!product||product.vendor_id===r.vendor_id&&product.bean_id===r.bean_id,"PERSONAL_BACKUP_PRODUCT_MISMATCH");
  need(!lot||lot.bean_id===r.bean_id);need(!profile||profile.vendor_product_id===r.vendor_product_id);
  need(!roast||roast.bean_id===r.bean_id&&roast.vendor_product_id===r.vendor_product_id);
 }
 for(const r of maps[provenanceCollection].values()){
  for(const purchaseId of r.eligiblePurchaseIds)need([...maps.isolated_correction_heads.values()].some(h=>h.purchaseId===purchaseId&&h.ownerUserId===owner),"PERSONAL_BACKUP_CUTOVER_HEAD_MISSING");
 }
}
export async function collectIsolatedPersonalLibrary({mode,client,uid,resolveAccountRecordScope,validateDefinition,createdAt,backupId}){
 need(mode==="isolated_personal_library_test"&&typeof client?.runTransaction==="function"&&typeof resolveAccountRecordScope==="function"&&typeof validateDefinition==="function","PERSONAL_BACKUP_ISOLATION_REQUIRED");
 const captured=(await client.runTransaction(async tx=>{
  const scope=requireAccountRecordScope(await resolveAccountRecordScope({tx,authUid:uid}),uid);
  const owner=scope.ownerUserId,rows=Object.fromEntries(names.map(c=>[c,[]]));
  const query=async(c,fieldPath,value)=>{
   const docs=await tx.runQuery({collectionId:c,structuredQuery:{from:[{collectionId:c}],where:{fieldFilter:{field:{fieldPath},op:"EQUAL",value:{stringValue:value}}},limit:101}});
   need(Array.isArray(docs)&&docs.length<=100,"PERSONAL_BACKUP_LIMIT");
   return docs.map(d=>{need(d.name?.startsWith(ROOT+c+"/")&&d.fields);return {relativePath:d.name.slice(ROOT.length),fields:d.fields};});
  };
  const seen=new Set();
  const append=(c,rs)=>{for(const row of rs){need(row.relativePath.startsWith(c+"/"));if(seen.has(row.relativePath)){
   const existing=rows[c].find(x=>x.relativePath===row.relativePath);need(JSON.stringify(existing.fields)===JSON.stringify(row.fields),"PERSONAL_BACKUP_DUPLICATE_CONFLICT");continue;
  }seen.add(row.relativePath);rows[c].push(row);need(rows[c].length<=500,"PERSONAL_BACKUP_LIMIT");}};
  for(const c of names)if(c!=="recipe_versions"){
   append(c,await query(c,["isolated_correction_heads",provenanceCollection].includes(c)?"ownerUserId":"owner_user_id",owner));
   if(scope.legacyRecordOwnerId!==null&&!["isolated_correction_heads",provenanceCollection,"extraction_measurements"].includes(c))append(c,await query(c,legacyField(c),scope.legacyRecordOwnerId));
  }
  for(const r of rows.recipes)append("recipe_versions",await query("recipe_versions","recipe_id",plain(r.fields).recipe_id));
  for(const r of rows.brew_sessions)append("extraction_measurements",await query("extraction_measurements","brew_session_id",plain(r.fields).brew_session_id));
  // Only follow references from collected personal rows. Never enumerate or
  // export the whole catalog; foreign private references stop the export.
  const expanded=new Set();
  const expand=async(c,row)=>{
   if(expanded.has(row.relativePath))return;expanded.add(row.relativePath);
   const r=plain(row.fields);
   for(const [kind,key] of references(c,r)){
    const path=kind+"/"+key;
    let found=rows[kind].find(x=>x.relativePath===path);
    if(!found){
     need(catalogKinds.has(kind),"PERSONAL_BACKUP_EXTERNAL_OR_MISSING_REFERENCE");
     const d=await tx.getDocument({documentPath:path});
     need(d?.name===ROOT+path&&catalog(kind,plain(d.fields)),"PERSONAL_BACKUP_FOREIGN_REFERENCE");
     found={relativePath:path,fields:d.fields};append(kind,[found]);
    }
    await expand(kind,found);
   }
  };
  for(const c of names)for(const row of rows[c])await expand(c,row);
  for(const c of names)rows[c].sort((a,b)=>a.relativePath<b.relativePath?-1:a.relativePath>b.relativePath?1:0);
  verifyScope(rows,scope,validateDefinition);
  // No empty extra field on an older account: keep its existing backup
  // representation compatible, including deterministic independent receipts.
  if(rows[provenanceCollection].length===0)delete rows[provenanceCollection];
  return {owner,backup:createBackupPackage({recordsByCollection:rows,schemaVersion:"RC4-native-test-only",createdAt,backupId})};
 })).result;
 const saved=createIsolatedLibraryCustody({mode:"isolated_library_custody_test",backup:captured.backup,expectedOwner:captured.owner,complete:true});
 return {...saved,owner:captured.owner};
}
export function reviewIsolatedPersonalLibrary({mode,bytes,trustedReceipt,expectedOwner,verifiedScope,authenticatedUid,validateDefinition}){
 need(mode==="isolated_personal_library_test"&&typeof validateDefinition==="function");
 const result=reviewIsolatedLibraryCustody({mode:"isolated_library_custody_test",bytes,trustedReceipt,expectedOwner});
 const scope=verifiedScope===undefined?{ownerUserId:expectedOwner,legacyRecordOwnerId:null,legacyRecordReferenceVerified:false}:requireAccountRecordScope(verifiedScope,authenticatedUid);
 need(scope.ownerUserId===expectedOwner,"PERSONAL_BACKUP_SCOPE_INVALID");
 verifyScope(result.backup.payload.records_by_collection,scope,validateDefinition);
 return result;
}
