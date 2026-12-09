// Browser-only bridge to the existing BREWMAP_JSON_BACKUP_V1 contract.
import {createLocalActorStore,LOCAL_ACTOR_STORAGE_KEY} from "./local-actor-store.mjs";
const section="client_local_state";
function canonical(value){
 if(Array.isArray(value))return value.map(canonical);
 if(value!==null&&typeof value==="object")return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));
 return value;
}
export async function exportLocalActorBackup({storage,now=()=>new Date(),cryptoPort=globalThis.crypto}={}){
 const store=createLocalActorStore({storage:{getItem:k=>storage.getItem(k),setItem:()=>{throw Error("BACKUP_WRITE_FORBIDDEN");}}});
 const snapshot=store.exportSnapshot(),createdAt=new Date(now()).toISOString();
 const payload=canonical({format:"BREWMAP_JSON_BACKUP_V1",schema_version:"1.1.0",created_at:createdAt,records_by_collection:{[section]:[{record_type:"BREWMAP_LOCAL_ACTOR_STORE_V1",storage_key:LOCAL_ACTOR_STORAGE_KEY,snapshot}]}});
 const hash=await cryptoPort.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(payload)));
 if(JSON.stringify(snapshot)!==JSON.stringify(store.exportSnapshot()))throw Error("ACTOR_CHANGED_DURING_BACKUP");
 return {manifest:{backup_manifest_id:cryptoPort.randomUUID(),created_at:createdAt,backup_format:"JSON",checksum_algorithm:"SHA-256",file_checksum:Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join(""),record_counts:{[section]:1},backup_status:"DRY_RUN_ONLY"},payload};
}
