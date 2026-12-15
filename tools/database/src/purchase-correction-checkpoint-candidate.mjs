// Isolated review contract; no live backup destination, signing key, schema,
 // automatic initialization, or operational write capability.
import {createHash} from "node:crypto";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {readCorrectionAudits} from "./purchase-correction-audit-candidate.mjs";
import {correctionAnchorId,verifyCorrectionAnchor,initialCorrectionAnchor} from "./purchase-correction-integrity-candidate.mjs";
const need=(ok,code="CHECKPOINT_INVALID")=>{if(!ok)throw Error(code);};
const hash=x=>createHash("sha256").update(canonicalJson(x),"utf8").digest("hex");
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const date=x=>typeof x==="string"&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const sort=(a,b)=>a.purchaseId<b.purchaseId?-1:a.purchaseId>b.purchaseId?1:0;
function checkedEntries(owner,entries){
 need(id(owner)&&Array.isArray(entries)&&entries.length<=500);
 const seen=new Set();
 for(const e of entries){
  need(exact(e,["purchaseId","originalHash","revision","headHash"])&&id(e.purchaseId)&&!seen.has(e.purchaseId)&&hex(e.originalHash)&&hex(e.headHash)&&Number.isSafeInteger(e.revision)&&e.revision>=0&&e.revision<=100&&(e.revision!==0||e.originalHash===e.headHash));
  seen.add(e.purchaseId);
 }
 return [...entries].sort(sort);
}
function checkpoint(owner,entries,createdAt){
 need(date(createdAt));
 return {format:"BM-PC-CHECKPOINT-1",ownerUserId:owner,createdAt,entries:checkedEntries(owner,entries)};
}
// The digest must be independently retained by the operator, not read from
// the same mutable DB or supplied by an ordinary client.
export function verifyTrustedCorrectionCheckpoint(payload,trustedDigest){
 need(hex(trustedDigest)&&exact(payload,["format","ownerUserId","createdAt","entries"])&&payload.format==="BM-PC-CHECKPOINT-1","CHECKPOINT_UNTRUSTED");
 const canonical=checkpoint(payload.ownerUserId,payload.entries,payload.createdAt);
 need(canonicalJson(canonical)===canonicalJson(payload)&&hash(canonical)===trustedDigest,"CHECKPOINT_UNTRUSTED");
 return canonical;
}
function snapshotIndex(owner,records){
 need(Array.isArray(records)&&records.length<=500);
 const out=new Map();
 for(const r of records){
  need(r?.ctx?.verifiedOwnerUserId===owner&&r.snapshot?.complete===true,"CHECKPOINT_SCOPE_UNVERIFIED");
  const {events,view}=readCorrectionAudits(r.ctx,r.snapshot.rows);
  need(!out.has(view.purchaseId));
  out.set(view.purchaseId,{...r,events,view});
 }
 return out;
}
export function captureIsolatedCorrectionCheckpoint({mode,ownerUserId,records,complete,createdAt}){
 need(mode==="isolated_checkpoint_test"&&complete===true,"CHECKPOINT_SCOPE_UNVERIFIED");
 const rows=snapshotIndex(ownerUserId,records);
 const entries=[...rows.values()].map(r=>{
  const {anchor}=verifyCorrectionAnchor(r.ctx,r.snapshot,r.anchor);
  return {purchaseId:anchor.purchaseId,originalHash:anchor.originalHash,revision:anchor.revision,headHash:anchor.headHash};
 });
 const payload=checkpoint(ownerUserId,entries,createdAt);
 return {payload,digest:hash(payload)};
}
// Review only: no writes, no repair, no automatic acceptance of new IDs.
export function reviewIsolatedCorrectionCheckpoint({mode,payload,trustedDigest,records,complete}){
 need(mode==="isolated_checkpoint_test"&&complete===true,"CHECKPOINT_SCOPE_UNVERIFIED");
 const saved=verifyTrustedCorrectionCheckpoint(payload,trustedDigest),current=snapshotIndex(saved.ownerUserId,records);
 const issues=[],verified=[];
 for(const e of saved.entries){
  const r=current.get(e.purchaseId);
  if(!r){issues.push({purchaseId:e.purchaseId,code:"PURCHASE_MISSING"});continue;}
  current.delete(e.purchaseId);
  try{
   const {anchor}=verifyCorrectionAnchor(r.ctx,r.snapshot,r.anchor);
   need(anchor.originalHash===e.originalHash,"ORIGINAL_CHANGED");
   need(anchor.revision>=e.revision,"REVISION_ROLLBACK");
   const prior=e.revision===0?anchor.originalHash:hash(r.events[e.revision-1]);
   need(prior===e.headHash,"CHECKPOINT_PREFIX_CHANGED");
   verified.push({purchaseId:e.purchaseId,revision:anchor.revision});
  }catch(error){issues.push({purchaseId:e.purchaseId,code:error.message});}
 }
 for(const key of current.keys())issues.push({purchaseId:key,code:"NEW_PURCHASE_REVIEW_REQUIRED"});
 return {status:issues.length?"BLOCKED":"READY_FOR_REVIEW",writeCount:0,verified,issues};
}
// Genesis plan only. A trusted pre-correction external checkpoint must have
// independently established the full eligible ID set and zero-history facts.
export function planIsolatedGenesis({mode,payload,trustedDigest,records,complete}){
 need(mode==="isolated_checkpoint_test"&&complete===true,"CHECKPOINT_SCOPE_UNVERIFIED");
 const saved=verifyTrustedCorrectionCheckpoint(payload,trustedDigest),current=snapshotIndex(saved.ownerUserId,records);
 const issues=[],candidates=[];
 for(const e of saved.entries){
  const r=current.get(e.purchaseId);
  if(!r){issues.push({purchaseId:e.purchaseId,code:"PURCHASE_MISSING"});continue;}
  current.delete(e.purchaseId);
  try{
   need(e.revision===0&&r.view.revision===0&&e.originalHash===r.view.originalHash,"BASELINE_NOT_GENESIS");
   need(r.anchor===null,"ANCHOR_ALREADY_PRESENT");
   const anchor=initialCorrectionAnchor(r.ctx,r.snapshot,{mode:"isolated_verified_baseline",ownerUserId:saved.ownerUserId,purchaseId:e.purchaseId,revision:0,originalHash:e.originalHash});
   need(anchor.id===correctionAnchorId(saved.ownerUserId,e.purchaseId));
   candidates.push(anchor);
  }catch(error){issues.push({purchaseId:e.purchaseId,code:error.message});}
 }
 for(const key of current.keys())issues.push({purchaseId:key,code:"UNVERIFIED_PURCHASE"});
 return {status:issues.length?"BLOCKED":"READY_FOR_REVIEW",writeCount:0,candidates:issues.length?[]:candidates,issues};
}
