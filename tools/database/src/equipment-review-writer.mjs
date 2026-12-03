// Isolated equipment writer. Create-only; never overwrite thin or live registry records.
import {createHash} from "node:crypto";
import {mapEquipmentRc3,EQUIPMENT_ID_FIELDS as IDS} from "./equipment-catalog-rc3.mjs";
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const hash=x=>createHash("sha256").update(JSON.stringify(canonical(x))).digest("hex");
const must=(ok,c)=>{if(!ok)throw Error(c);};
const key=(c,id)=>c+"/"+id;
export function createEquipmentReviewWriter({mode,port,input,validateItem}={}){
 must(mode==="isolated_test"&&typeof port?.runTransaction==="function"&&typeof validateItem==="function","EQUIPMENT_WRITER_DISABLED");
 const pkg=mapEquipmentRc3(structuredClone(input),validateItem);
 const rows=Object.entries(pkg.collections).flatMap(([col,rs])=>rs.map(r=>({col,id:r[IDS[col]],r})));
 const idx=new Map(rows.map(x=>[key(x.col,x.id),x]));
 const external=new Map([...input.referenceIndex.sources,...input.cleverReference.sources].map(r=>[key("sources",r.source_id),{col:"sources",id:r.source_id,r}]));
 for(const r of [...input.referenceIndex.source_evidence,...input.cleverReference.source_evidence])external.set(key("source_evidence",r.evidence_id),{col:"source_evidence",id:r.evidence_id,r});
 const needed=new Set();
 function ref(c,id){if(id==null)return;const k=key(c,id);must(idx.has(k)||external.has(k),"EQUIPMENT_REF_UNKNOWN:"+k);if(!idx.has(k))needed.add(k);}
 for(const {col,r} of rows){
  for(const e of r.source_evidence_refs??[])ref("source_evidence",e);
  if(col==="source_evidence")ref("sources",r.source_id);
  if(col==="grinder_conversion_profiles")ref("grinders",r.grinder_id);
  if(col==="brewing_devices"){
   ref("brewing_devices",r.parent_reference_device_id);
   for(const fv of [r.size,r.material])for(const p of ["source","effective"])for(const e of fv?.[p]?.evidence_refs??[])ref("source_evidence",e);
  }
 }
 for(const k of [...needed]){const x=external.get(k);if(x.col==="source_evidence")ref("sources",x.r.source_id);}
 async function run(apply){
  return port.runTransaction(async tx=>{
   for(const k of needed){const x=external.get(k),old=await tx.get(x.col,x.id);must(old!==null&&hash(old)===hash(x.r),"EQUIPMENT_EXTERNAL_REFERENCE_INVALID:"+k);}
   const pending=[];
   for(const x of rows){const old=await tx.get(x.col,x.id);if(old===null)pending.push(x);else must(hash(old)===hash(x.r),"EQUIPMENT_EXISTING_CONFLICT:"+key(x.col,x.id));}
   if(apply)for(const x of pending)await tx.create(x.col,x.id,x.r);
   return {status:"REVIEW_ONLY",recordCount:rows.length,createdCount:apply?pending.length:0,wouldCreateCount:pending.length,reusedCount:rows.length-pending.length,packageSha256:hash(pkg.collections),publicationAllowed:false,executionAllowed:false};
  });
 }
 return Object.freeze({preview:()=>run(false),writeIsolatedTest:()=>run(true)});
}
