// DEC-07 isolated request-first review. Not a committed CalculationRequest,
// a persisted Snapshot, a production calculator, or a Host execution payload.
import {createHash} from "node:crypto";
import {canonicalJson,cloneJsonValue,deepFreeze} from "../../brewiq/recipe-value.js";
import {createAuthenticatedPlanLineageReview} from "./authenticated-plan-lineage-review.mjs";
export const INPUT_CANONICALIZATION_VERSION="BM-CALC-INPUT-CANONICAL-REVIEW-0.1.0";
const need=(ok,code)=>{if(!ok)throw Error(code);};
const id=v=>typeof v==="string"&&v.length>0&&v===v.trim();
const hash=x=>createHash("sha256").update(canonicalJson(x),"utf8").digest("hex");
const copy=x=>cloneJsonValue(x,"calculation input review");
export function hashNormalizedInput(normalizedInput){
 return hash({canonicalization_version:INPUT_CANONICALIZATION_VERSION,normalized_input:normalizedInput});
}
export function buildInput(lineage,revision){
 const native=lineage&&Object.hasOwn(lineage,"ownerUserId");
 need(lineage?.status==="REVIEW_ONLY"&&lineage.executionEligible===false&&(native?/^usr[12]_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(lineage.ownerUserId)&&!Object.hasOwn(lineage,"ownerActorId"):id(lineage.ownerActorId)),"CALC_LINEAGE_UNVERIFIED");
 const d=lineage.candidateSessionDraft,s=d.plan_snapshot;
 // Include all confirmed values, stage timing, verified purchase/lot lineage
 // and original mapping provenance. Null remains null. No raw Auth UID.
 const normalizedInput=deepFreeze(copy({mapping_id:lineage.mappingId,brew_method:"POUR_OVER",brew_type:d.brew_type,device_id:d.device_id,device_status:lineage.deviceStatus,parameters:s.parameters,pour_events:s.pour_events,verified_lineage:lineage.verifiedLineage,unallocated_time_s:lineage.unallocatedTimeS,...(lineage.verifiedRecipeSource?{verified_recipe_source:lineage.verifiedRecipeSource}:{})}));
 return deepFreeze({status:"INPUT_REVIEW_ONLY",executionEligible:false,...(native?{owner_user_id:lineage.ownerUserId}:{owner_actor_id:lineage.ownerActorId}),input_revision_no:revision,input_hash:hashNormalizedInput(normalizedInput),canonicalization_version:INPUT_CANONICALIZATION_VERSION,normalized_input:normalizedInput});
}
function bindOutput(kind,raw,input){
 const v=copy(raw);
 need(v&&typeof v==="object"&&!Array.isArray(v)&&v.status==="REVIEW_ONLY"&&v.executionEligible===false&&v.kind===kind&&id(v.engine_version)&&Object.hasOwn(v,"result"),"CALC_OUTPUT_REVIEW_INVALID");
 const field=Object.hasOwn(input,"owner_user_id")?"owner_user_id":"owner_actor_id",other=field==="owner_user_id"?"owner_actor_id":"owner_user_id";
 need(v.input_hash===input.input_hash&&v.input_revision_no===input.input_revision_no&&Object.hasOwn(v,field)&&v[field]===input[field]&&!Object.hasOwn(v,other),"CALC_OUTPUT_INPUT_MISMATCH");
 return deepFreeze(v);
}
export function createCalculationInputReview({mode,port,authenticatedIdentity,recommendationReview,predictionReview}={}){
 need(mode==="isolated_test"&&typeof recommendationReview==="function"&&typeof predictionReview==="function","CALC_REVIEW_DISABLED");
 const lineageReview=createAuthenticatedPlanLineageReview({mode,port,authenticatedIdentity});
 return Object.freeze({async review(request,{inputRevisionNo}={}){
  need(Number.isSafeInteger(inputRevisionNo)&&inputRevisionNo>=1,"CALC_INPUT_REVISION_INVALID");
  // Clone before any await; no client-provided hash or owner identity.
  const safeRequest=copy(request);
  const lineage=await lineageReview.review(safeRequest);
  const input=buildInput(lineage,inputRevisionNo);
  // Both calculators receive the exact same immutable input. The review
  // does not represent the adapters as committed Recommendation/Prediction records.
  const recommendation=bindOutput("recommendation",await recommendationReview(input),input);
  const prediction=bindOutput("prediction",await predictionReview(input),input);
  return deepFreeze({status:"REVIEW_ONLY",executionEligible:false,input,recommendation,prediction,missing:[...lineage.missing,"committed_calculation_request_and_run","production_metric_contract_and_adapters","same_transaction_commit_revalidation"]});
 }});
}
