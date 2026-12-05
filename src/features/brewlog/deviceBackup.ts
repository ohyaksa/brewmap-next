import {validateObservation} from "../brewiq/localCalibration";
import {readDeviceStageObservations} from "../brewmotion/actualStageReview";
// Browser-only preservation package. No Firebase tokens, global Actor, runtime
// command journals, unknown keys or other accounts. Recovery is explicit and
// restricted to validated, missing local observations/guide markers.
const FORMAT="BM-NEXT-DEVICE-BACKUP-1";
export const MAX_BACKUP_BYTES=8*1024*1024;
const MAX_ENTRIES=5000;
type StorageRead=Pick<Storage,"length"|"key"|"getItem">;
export type Category="preferences"|"guide"|"observation"|"stage"|"result";
type Entry={category:Category;id:string;raw:string};
type Payload={format:typeof FORMAT;createdAt:string;accountFingerprint:string;entries:Entry[]};
export type DeviceBackup={payload:Payload;sha256:string};
const categories:Category[]=["preferences","guide","observation","stage","result"];
const identifier=/^[-A-Za-z0-9_]{1,150}$/;
const hex=/^[a-f0-9]{64}$/;
const bytes=(x:string)=>new TextEncoder().encode(x);
const date=(x:unknown):x is string=>typeof x==="string"&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
function need(x:unknown):asserts x{if(!x)throw Error("BACKUP_INVALID");}
function exact(x:unknown,keys:string[]):boolean{return !!x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).sort().join(",")===[...keys].sort().join(",");}
function roots(uid:string){need(typeof uid==="string"&&uid.length>0&&uid.length<=128);const u=encodeURIComponent(uid),q="brewmap.quick-preferences.v1:"+u;return {preferences:q,guide:q+":guide-confirmed:",observation:"brewmap.calibration-local.v1:"+u+":",stage:"brewmap.runtime.v1:"+u+":stage-observation:",result:"brewmap.runtime.v1:"+u+":result:"};}
function entryKey(uid:string,e:Pick<Entry,"category"|"id">){const r=roots(uid);need(categories.includes(e.category));need(e.category==="preferences"?e.id==="":identifier.test(e.id));return r[e.category]+e.id;}
function recognized(uid:string,key:string):Omit<Entry,"raw">|null{
 const r=roots(uid);if(key===r.preferences)return {category:"preferences",id:""};
 for(const category of categories.slice(1)){if(key.startsWith(r[category])){const id=key.slice(r[category].length);if(identifier.test(id))return {category,id};}}
 return null;
}
async function digest(s:string,cryptoPort:SubtleCrypto){return Array.from(new Uint8Array(await cryptoPort.digest("SHA-256",bytes(s)))).map(n=>n.toString(16).padStart(2,"0")).join("");}
const fingerprint=(uid:string,port:SubtleCrypto)=>digest("BrewMap.DeviceBackup.v1\u0000"+uid,port);
const serialize=(p:Payload)=>JSON.stringify({format:p.format,createdAt:p.createdAt,accountFingerprint:p.accountFingerprint,entries:p.entries.map(e=>({category:e.category,id:e.id,raw:e.raw}))});
function snapshot(uid:string,storage:StorageRead):Entry[]{
 const rows:Entry[]=[];let size=0;const seen=new Set<string>();
 for(let i=0;i<storage.length;i++){const key=storage.key(i);if(!key)continue;const match=recognized(uid,key);if(!match)continue;need(!seen.has(key));seen.add(key);const raw=storage.getItem(key);need(raw!==null);size+=bytes(raw).length;need(size<=MAX_BACKUP_BYTES&&rows.length<MAX_ENTRIES);rows.push({...match,raw});}
 return rows.sort((a,b)=>entryKey(uid,a).localeCompare(entryKey(uid,b),"en"));
}
export async function createDeviceBackup(uid:string,storage:StorageRead,now=new Date(),cryptoPort=globalThis.crypto.subtle):Promise<DeviceBackup>{
 const entries=snapshot(uid,storage),createdAt=now.toISOString();
 const payload:Payload={format:FORMAT,createdAt,accountFingerprint:await fingerprint(uid,cryptoPort),entries};
 const sha256=await digest(serialize(payload),cryptoPort);
 // Detect intervening mutations during asynchronous hashing.
 need(JSON.stringify(entries)===JSON.stringify(snapshot(uid,storage)));
 const result={payload,sha256};need(bytes(JSON.stringify(result)).length<=MAX_BACKUP_BYTES);return result;
}
async function verifiedPackage(raw:string,uid:string,cryptoPort:SubtleCrypto){
 need(bytes(raw).length<=MAX_BACKUP_BYTES);
 const pkg=JSON.parse(raw) as DeviceBackup,p=pkg?.payload;
 need(exact(pkg,["payload","sha256"])&&typeof pkg.sha256==="string"&&hex.test(pkg.sha256)&&exact(p,["format","createdAt","accountFingerprint","entries"])&&p.format===FORMAT&&date(p.createdAt)&&typeof p.accountFingerprint==="string"&&hex.test(p.accountFingerprint)&&Array.isArray(p.entries)&&p.entries.length<=MAX_ENTRIES);
 const seen=new Set<string>();
 for(const e of p.entries){need(exact(e,["category","id","raw"])&&typeof e.id==="string"&&typeof e.raw==="string");const key=entryKey(uid,e);need(!seen.has(key));seen.add(key);}
 need(await digest(serialize(p),cryptoPort)===pkg.sha256);
 if(p.accountFingerprint!==await fingerprint(uid,cryptoPort))throw Error("BACKUP_ACCOUNT_MISMATCH");
 return pkg;
}
export async function inspectDeviceBackup(raw:string,uid:string,storage:Pick<Storage,"getItem">,cryptoPort=globalThis.crypto.subtle){
 const {payload:p}=await verifiedPackage(raw,uid,cryptoPort);
 const counts={preferences:0,guide:0,observation:0,stage:0,result:0};let missing=0,identical=0,conflict=0,invalidJson=0;
 for(const e of p.entries){counts[e.category]++;try{JSON.parse(e.raw);}catch{invalidJson++;}const old=storage.getItem(entryKey(uid,e));if(old===null)missing++;else if(old===e.raw)identical++;else conflict++;}
 return {createdAt:p.createdAt,counts,total:p.entries.length,missing,identical,conflict,invalidJson};
}

// Restorable scope deliberately excludes live result journals (including saved
// receipts), preference references, authentication and command state.
function recoverable(uid:string,e:Entry):boolean{
 try{
  const value=JSON.parse(e.raw);
  if(e.category==="observation")return validateObservation(value).id===e.id;
  if(e.category==="guide")return /^[-A-Za-z0-9_]{1,100}$/.test(e.id)&&exact(value,["beanKey","at"])&&typeof value.beanKey==="string"&&value.beanKey.length>0&&value.beanKey.length<=512&&date(value.at);
  if(e.category==="stage"){
   const key=entryKey(uid,e),view={length:1,key:(i:number)=>i===0?key:null,getItem:(k:string)=>k===key?e.raw:null};
   const result=readDeviceStageObservations(uid,view);
   return result.invalid===0&&result.records.length===1&&result.records[0].sessionId===e.id;
  }
  return false;
 }catch{return false;}
}
function recoveryPlan(uid:string,pkg:DeviceBackup,storage:Pick<Storage,"getItem">){
 const entries:{key:string;raw:string}[]=[];let identical=0,conflict=0,excluded=0;
 for(const e of pkg.payload.entries){
  if(!recoverable(uid,e)){excluded++;continue;}
  const key=entryKey(uid,e),old=storage.getItem(key);
  if(old===null)entries.push({key,raw:e.raw});
  else if(old===e.raw)identical++;
  else conflict++;
 }
 return {entries,identical,conflict,excluded};
}
export async function previewDeviceRecovery(raw:string,uid:string,storage:Pick<Storage,"getItem">,cryptoPort=globalThis.crypto.subtle){
 const pkg=await verifiedPackage(raw,uid,cryptoPort),plan=recoveryPlan(uid,pkg,storage);
 return {missing:plan.entries.length,identical:plan.identical,conflict:plan.conflict,excluded:plan.excluded};
}
// User must close other BrewMap tabs before recovery; localStorage cannot
// offer cross-tab transactions. Recheck synchronously before each write.
// A quota error may leave already-added records, never roll back existing data.
export async function recoverMissingDeviceRecords(raw:string,uid:string,storage:Pick<Storage,"getItem"|"setItem">,isCurrentAccount:()=>boolean,cryptoPort=globalThis.crypto.subtle){
 const pkg=await verifiedPackage(raw,uid,cryptoPort);
 if(!isCurrentAccount())throw Error("BACKUP_ACCOUNT_CHANGED");
 const p=recoveryPlan(uid,pkg,storage);
 let added=0,skipped=0,failed=false;
 for(const e of p.entries){
  if(!isCurrentAccount()){failed=true;break;}
  try{
   if(storage.getItem(e.key)!==null){skipped++;continue;}
   storage.setItem(e.key,e.raw);
   if(storage.getItem(e.key)!==e.raw){failed=true;break;}
   added++;
  }catch{failed=true;break;}
 }
 return {added,skipped,failed,remaining:p.entries.length-added-skipped,identical:p.identical,conflict:p.conflict,excluded:p.excluded};
}
