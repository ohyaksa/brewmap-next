// Native-only personal library backup rehearsal. No auth credential export,
// legacy account migration, live endpoint, file destination or restore writer.
import {requireAccountRecordScope} from "./account-record-scope.mjs";
import {createBackupPackage} from "./backup-package.js";
import {decode,createIsolatedLibraryCustody,reviewIsolatedLibraryCustody} from "./purchase-correction-library-custody-candidate.mjs";
const ROOT="projects/brewmap-next/databases/(default)/documents/";
const need=(x,code="PERSONAL_BACKUP_INVALID")=>{if(!x)throw Error(code);};
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const specs={
 bean_masters:["bean_id","BeanMaster",true],coffee_lots:["coffee_lot_id","CoffeeLot",true],vendors:["vendor_id","Vendor",true],
 vendor_products:["vendor_product_id","VendorProduct",true],vendor_product_profile_versions:["vendor_product_profile_version_id","VendorProductProfileVersion",true],
 sources:["source_id","Source",true],source_evidence:["evidence_id","SourceEvidence",true],roast_batches:["roast_batch_id","RoastBatch",true],
 purchase_records:["purchase_record_id","PurchaseRecord",false],recipes:["recipe_id","Recipe",true],recipe_versions:["recipe_version_id","RecipeVersion",false],
 audit_events:["audit_event_id","AuditEvent",false],brew_sessions:["brew_session_id","BrewSession",false],extraction_measurements:["measurement_id","ExtractionMeasurement",false],
 isolated_correction_heads:["id",null,false]
};
const names=Object.keys(specs);
const plain=fields=>Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,decode(v)]));
function verifyScope(rows,owner,validateDefinition){
 need(rows&&Object.keys(rows).length===names.length&&names.every(c=>Array.isArray(rows[c])),"PERSONAL_BACKUP_SCOPE_INVALID");
 const maps={};
 for(const c of names){
  const [key,def,priv]=specs[c],m=new Map();
  need(rows[c].length<=500);
  for(const d of rows[c]){
   need(d&&Object.keys(d).length===2&&typeof d.relativePath==="string");
   const record=plain(d.fields),k=record[key];
   need(id(k)&&d.relativePath===c+"/"+k&&!m.has(k)&&(!def||validateDefinition(def,record)===true));
   if(c==="isolated_correction_heads")need(record.ownerUserId===owner);
   else if(c==="recipe_versions")need(!Object.hasOwn(record,"owner_actor_id")&&(!Object.hasOwn(record,"owner_user_id")||record.owner_user_id===owner));
   else need(record.owner_user_id===owner&&!Object.hasOwn(record,"owner_actor_id")&&!Object.hasOwn(record,"purchaser_actor_id")&&(!priv||record.access_scope==="private"),"PERSONAL_BACKUP_FOREIGN_RECORD");
   m.set(k,record);
  }
  maps[c]=m;
 }
 const ref=(c,k,required=false)=>need(k==null?!required:id(k)&&maps[c].has(k),"PERSONAL_BACKUP_EXTERNAL_OR_MISSING_REFERENCE");
 for(const [c,m] of Object.entries(maps))for(const record of m.values()){
  if(["coffee_lots","vendor_products","roast_batches","purchase_records","brew_sessions"].includes(c)){ref("bean_masters",record.bean_id,c==="coffee_lots");ref("coffee_lots",c!=="coffee_lots"?record.coffee_lot_id:null);}
  if(c==="vendor_products"||c==="purchase_records")ref("vendors",record.vendor_id,true);
  if(["vendor_product_profile_versions","roast_batches","purchase_records"].includes(c))ref("vendor_products",record.vendor_product_id,c==="vendor_product_profile_versions");
  if(c==="purchase_records"){ref("vendor_product_profile_versions",record.vendor_product_profile_version_id);ref("roast_batches",record.roast_batch_id);}
  if(c==="source_evidence")ref("sources",record.source_id,true);
  if(c==="recipes")ref("recipe_versions",record.current_version_id,true);
  if(c==="recipe_versions")ref("recipes",record.recipe_id,true);
  if(c==="brew_sessions"){ref("purchase_records",record.purchase_record_id);ref("recipe_versions",record.recipe_version_id);need(record.blend_profile_version_id==null,"PERSONAL_BACKUP_UNSUPPORTED_BLEND");}
  if(c==="extraction_measurements"){ref("brew_sessions",record.brew_session_id,true);ref("extraction_measurements",record.supersedes_measurement_id);}
  if(c==="audit_events")need(record.action==="PURCHASE_CORRECTION_V1"&&record.actor_id===null&&maps.purchase_records.has(record.entity_id),"PERSONAL_BACKUP_UNSUPPORTED_AUDIT");
  if(c==="isolated_correction_heads")ref("purchase_records",record.purchaseId,true);
  for(const key of record.source_evidence_refs??[])ref("source_evidence",key,true);
 }
 // Each recipe's current version belongs to that parent, not merely any ID.
 for(const r of maps.recipes.values())need(maps.recipe_versions.get(r.current_version_id)?.recipe_id===r.recipe_id);
}
export async function collectIsolatedPersonalLibrary({mode,client,uid,resolveAccountRecordScope,validateDefinition,createdAt,backupId}){
 need(mode==="isolated_personal_library_test"&&typeof client?.runTransaction==="function"&&typeof resolveAccountRecordScope==="function"&&typeof validateDefinition==="function","PERSONAL_BACKUP_ISOLATION_REQUIRED");
 const captured=(await client.runTransaction(async tx=>{
  const scope=requireAccountRecordScope(await resolveAccountRecordScope({tx,authUid:uid}),uid);
  need(scope.legacyRecordOwnerId===null,"PERSONAL_BACKUP_LEGACY_SCOPE_PENDING");
  const owner=scope.ownerUserId,rows=Object.fromEntries(names.map(c=>[c,[]]));
  const query=async(c,fieldPath,value)=>{
   const docs=await tx.runQuery({collectionId:c,structuredQuery:{from:[{collectionId:c}],where:{fieldFilter:{field:{fieldPath},op:"EQUAL",value:{stringValue:value}}},limit:101}});
   need(Array.isArray(docs)&&docs.length<=100,"PERSONAL_BACKUP_LIMIT");
   return docs.map(d=>{need(d.name?.startsWith(ROOT+c+"/")&&d.fields);return {relativePath:d.name.slice(ROOT.length),fields:d.fields};});
  };
  for(const c of names)if(c!=="recipe_versions")rows[c]=await query(c,c==="isolated_correction_heads"?"ownerUserId":"owner_user_id",owner);
  for(const r of rows.recipes)rows.recipe_versions.push(...await query("recipe_versions","recipe_id",plain(r.fields).recipe_id));
  for(const c of names)rows[c].sort((a,b)=>a.relativePath<b.relativePath?-1:a.relativePath>b.relativePath?1:0);
  verifyScope(rows,owner,validateDefinition);
  return {owner,backup:createBackupPackage({recordsByCollection:rows,schemaVersion:"RC4-native-test-only",createdAt,backupId})};
 })).result;
 const saved=createIsolatedLibraryCustody({mode:"isolated_library_custody_test",backup:captured.backup,expectedOwner:captured.owner,complete:true});
 return {...saved,owner:captured.owner};
}
export function reviewIsolatedPersonalLibrary({mode,bytes,trustedReceipt,expectedOwner,validateDefinition}){
 need(mode==="isolated_personal_library_test"&&typeof validateDefinition==="function");
 const result=reviewIsolatedLibraryCustody({mode:"isolated_library_custody_test",bytes,trustedReceipt,expectedOwner});
 verifyScope(result.backup.payload.records_by_collection,expectedOwner,validateDefinition);
 return result;
}
