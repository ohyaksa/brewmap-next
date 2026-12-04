// Pure JSON backup contract for the 880 RC3 review candidate documents.
// External reference registries must be separately available and match pinned inputs.
// SHA-256 detects corruption, not identity/authenticity; trusted mapper comparison is required.
import {createHash} from "node:crypto";
import {CATALOG_REVIEW_ID_FIELDS as IDS} from "./vendor-catalog-rc3.mjs";
const FORMAT="BM-RC3-UNIFIED-CATALOG-BACKUP-1";
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
export const catalogBackupHash=x=>createHash("sha256").update(JSON.stringify(canonical(x))).digest("hex");
function must(ok,c){if(!ok)throw Error(c);}
const counts=collections=>Object.fromEntries(Object.entries(collections).map(([k,v])=>[k,v.length]));
function checkRows(collections,pkg,validateItem){
 must(collections&&Object.keys(collections).sort().join()===Object.keys(IDS).sort().join(),"UNIFIED_BACKUP_COLLECTIONS_INVALID");
 let total=0;
 for(const [col,rows] of Object.entries(collections)){
  must(Array.isArray(rows),"UNIFIED_BACKUP_ROWS_INVALID");
  const ids=new Set();
  for(const r of rows){must(r&&typeof r[IDS[col]]==="string"&&!ids.has(r[IDS[col]]),"UNIFIED_BACKUP_ID_INVALID");ids.add(r[IDS[col]]);if(validateItem)must(validateItem(col,r)===true,"UNIFIED_BACKUP_SCHEMA_INVALID");}
  total+=rows.length;
 }
 must(total===880&&total===pkg.recordCount,"UNIFIED_BACKUP_COUNT_INVALID");
 must(catalogBackupHash(collections)===pkg.sha256,"UNIFIED_BACKUP_MAPPER_MISMATCH");
}
export function createCatalogBackupEnvelope(pkg,collections){
 checkRows(collections,pkg);
 const payload={format:FORMAT,catalog_contract:pkg.contract,status:"COMPLETE_REVIEW_ONLY",publication_allowed:false,execution_allowed:false,record_count:pkg.recordCount,collection_counts:counts(collections),catalog_sha256:pkg.sha256,collections:structuredClone(collections)};
 return {...payload,backup_sha256:catalogBackupHash(payload)};
}
export function verifyCatalogBackupEnvelope(backup,pkg,validateItem){
 must(typeof validateItem==="function","UNIFIED_BACKUP_VALIDATOR_REQUIRED");
 must(backup&&typeof backup==="object"&&!Array.isArray(backup),"UNIFIED_BACKUP_INVALID");
 const {backup_sha256,...payload}=backup;
 must(typeof backup_sha256==="string"&&catalogBackupHash(payload)===backup_sha256,"UNIFIED_BACKUP_HASH_MISMATCH");
 must(Object.keys(payload).sort().join()===["format","catalog_contract","status","publication_allowed","execution_allowed","record_count","collection_counts","catalog_sha256","collections"].sort().join(),"UNIFIED_BACKUP_FIELDS_INVALID");
 must(payload.format===FORMAT&&payload.catalog_contract===pkg.contract&&payload.status==="COMPLETE_REVIEW_ONLY"&&payload.publication_allowed===false&&payload.execution_allowed===false&&payload.record_count===pkg.recordCount&&payload.catalog_sha256===pkg.sha256,"UNIFIED_BACKUP_CONTRACT_MISMATCH");
 checkRows(payload.collections,pkg,validateItem);
 must(catalogBackupHash(payload.collection_counts)===catalogBackupHash(counts(payload.collections)),"UNIFIED_BACKUP_COUNT_MANIFEST_MISMATCH");
 return structuredClone(payload.collections);
}
