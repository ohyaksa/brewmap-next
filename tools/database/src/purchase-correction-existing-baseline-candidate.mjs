// Read-only isolated preflight. Independent checkpoint receipt must come from
// a previously verified source, never be synthesized from the current DB.
import {createHash} from "node:crypto";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {verifyTrustedCorrectionCheckpoint,reviewIsolatedCorrectionCheckpoint,planIsolatedGenesis} from "./purchase-correction-checkpoint-candidate.mjs";
import {readCorrectionAudits} from "./purchase-correction-audit-candidate.mjs";
import {verifyCorrectionAnchor} from "./purchase-correction-integrity-candidate.mjs";
const need=(x,c="PREFLIGHT_INVALID")=>{if(!x)throw Error(c);};
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const hash=x=>createHash("sha256").update(canonicalJson(x),"utf8").digest("hex");
export function reviewIsolatedExistingPurchaseBaseline({mode,ownerUserId,records,unsupportedIds,complete,independentCheckpoint=null}){
 need(mode==="isolated_existing_baseline_test"&&id(ownerUserId)&&complete===true&&Array.isArray(records)&&records.length<=500&&Array.isArray(unsupportedIds)&&unsupportedIds.length<=500&&unsupportedIds.every(id),"PREFLIGHT_SCOPE_UNVERIFIED");
 const seen=new Set(unsupportedIds);need(seen.size===unsupportedIds.length);
 const saved=independentCheckpoint===null?null:verifyTrustedCorrectionCheckpoint(independentCheckpoint.payload,independentCheckpoint.trustedDigest);
 need(!saved||saved.ownerUserId===ownerUserId,"PREFLIGHT_OWNER_MISMATCH");
 const prior=new Map(saved?.entries.map(e=>[e.purchaseId,e])??[]);
 const results=[],candidates=[];
 for(const r of records){
  const key=r?.ctx?.record?.purchase_record_id;
  need(id(key)&&r.ctx.verifiedOwnerUserId===ownerUserId&&r.ctx.record.owner_user_id===ownerUserId&&!seen.has(key),"PREFLIGHT_SCOPE_UNVERIFIED");seen.add(key);
  const e=prior.get(key);prior.delete(key);
  try{
   need(r.snapshot?.complete===true,"PREFLIGHT_HISTORY_UNVERIFIED");
   const {events,view}=readCorrectionAudits(r.ctx,r.snapshot.rows);
   if(r.anchor!==null)verifyCorrectionAnchor(r.ctx,r.snapshot,r.anchor);
   need(saved&&e,"PREFLIGHT_INDEPENDENT_EVIDENCE_MISSING");
   need(e.originalHash===view.originalHash,"PREFLIGHT_ORIGINAL_CHANGED");
   if(r.anchor===null){
    need(e.revision===0&&events.length===0&&e.headHash===view.originalHash,"PREFLIGHT_NONZERO_HISTORY");
    // Reuse the established zero-baseline planner for this already verified
    // entry. The derived single-entry digest is not independent evidence:
    // the original complete checkpoint above has already been verified.
    const subset={...saved,entries:[e]};
    const plan=planIsolatedGenesis({mode:"isolated_checkpoint_test",payload:subset,trustedDigest:hash(subset),records:[r],complete:true});
    need(plan.status==="READY_FOR_REVIEW"&&plan.candidates.length===1,"PREFLIGHT_GENESIS_BLOCKED");
    candidates.push(plan.candidates[0]);results.push({purchaseId:key,status:"GENESIS_REVIEW_READY"});
   }else{
    const subset={...saved,entries:[e]};
    const reviewed=reviewIsolatedCorrectionCheckpoint({mode:"isolated_checkpoint_test",payload:subset,trustedDigest:hash(subset),records:[r],complete:true});
    need(reviewed.status==="READY_FOR_REVIEW",reviewed.issues[0]?.code??"PREFLIGHT_CHECKPOINT_BLOCKED");
    results.push({purchaseId:key,status:"EXISTING_HEAD_VERIFIED"});
   }
  }catch(error){results.push({purchaseId:key,status:"BLOCKED",reason:error.message});}
 }
 for(const key of prior.keys())results.push({purchaseId:key,status:"BLOCKED",reason:"PREFLIGHT_PURCHASE_MISSING_OR_UNSUPPORTED"});
 for(const purchaseId of unsupportedIds)results.push({purchaseId,status:"UNSUPPORTED_READ_ONLY"});
 const blocked=results.some(r=>r.status==="BLOCKED")||saved===null;
 return {status:blocked?"BLOCKED":"READY_FOR_REVIEW",writeCount:0,results,candidates:blocked?[]:candidates};
}
