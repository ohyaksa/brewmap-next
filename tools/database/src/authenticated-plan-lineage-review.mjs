// Isolated, read-only plan lineage integration. No Host Create or database writer.
import {resolveRecipeSource} from "./verified-recipe-source.mjs";
import {resolvePurchaseBrewLineageInTransaction} from "./purchase-brew-lineage.mjs";
import {requireAccountRecordScope} from "./account-record-scope.mjs";
import {reviewManualPourSnapshot} from "../../host-session-client/src/plan-snapshot-mapping-review.mjs";
const need=(ok,code)=>{if(!ok)throw Error(code);};
const exact=(x,ks)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
function freeze(x){if(x&&typeof x==="object"){for(const v of Object.values(x))freeze(v);Object.freeze(x);}return x;}
export function createAuthenticatedPlanLineageReview({mode,port,authenticatedIdentity}={}){
 need(mode==="isolated_test"&&typeof port?.runTransaction==="function"&&typeof authenticatedIdentity?.verifiedUid==="function"&&(typeof authenticatedIdentity?.resolveInTransaction==="function"||typeof authenticatedIdentity?.resolveAccountRecordScopeInTransaction==="function"),"PLAN_LINEAGE_REVIEW_DISABLED");
 return Object.freeze({async review(request){
  need(exact(request,["confirmation","stageOrigin","plan","deviceId","selection"]),"PLAN_LINEAGE_REQUEST_INVALID");
  const input=structuredClone(request);
  need(input.plan?.analysis?.doseG===input.selection?.totalDoseG,"PLAN_LINEAGE_DOSE_MISMATCH");
  const uid=await authenticatedIdentity.verifiedUid();
  return port.runTransaction(async tx=>{
   if(typeof authenticatedIdentity.resolveAccountRecordScopeInTransaction==="function"){
    const accountOwner=requireAccountRecordScope(await authenticatedIdentity.resolveAccountRecordScopeInTransaction(tx,uid),uid);
    return reviewPlanLineageInTransaction({tx,accountOwner,input});
   }
   const actor=await authenticatedIdentity.resolveInTransaction(tx,uid);
   need(actor.bindingVerified===true&&actor.lifecycleStatus==="ACTIVE","PLAN_LINEAGE_ACTOR_UNVERIFIED");
   return reviewPlanLineageInTransaction({tx,actor,input});
  });
 }});
}

// Internal trusted read path; caller resolves the actor in this same transaction.
export async function reviewPlanLineageInTransaction({tx,actor,accountOwner,input}){
 const account=accountOwner===undefined?null:requireAccountRecordScope(accountOwner);
 need(account?actor===undefined:actor?.bindingVerified===true&&actor.lifecycleStatus==="ACTIVE","PLAN_LINEAGE_ACTOR_UNVERIFIED");
 need(exact(input,["confirmation","stageOrigin","plan","deviceId","selection"]),"PLAN_LINEAGE_REQUEST_INVALID");
 need(input.plan?.analysis?.doseG===input.selection?.totalDoseG,"PLAN_LINEAGE_DOSE_MISMATCH");
   const lineage=await resolvePurchaseBrewLineageInTransaction({tx,...(account?{accountOwner:account}:{ownerActorId:actor.actorId}),selection:input.selection});
   const firstBean=lineage.brew_type==="single"?lineage.bean_id:lineage.blend_snapshot.components[0].bean_id;
   const recipeSource=await resolveRecipeSource({tx,...(account?{accountOwner:account}:{owner:actor.actorId}),source:input.plan?.analysis?.source,deviceId:input.deviceId});
   if(recipeSource)need(input.confirmation==="CONFIRMED_RECIPE_INPUT"&&input.stageOrigin==="explicit_manual"&&(input.plan.grind?.choice==="standard_d"||input.plan.standardDConfirmed===true),"RECIPE_SOURCE_CONFIRMATION_REQUIRED");
   // Only after server origin verification, reuse the numeric manual mapper.
   // The verified source itself remains bound separately to the input hash.
   const plan=recipeSource?{...input.plan,analysis:{...input.plan.analysis,source:{kind:"manual"}}}:input.plan;
   const mapped=reviewManualPourSnapshot({mode:"isolated_review",confirmation:recipeSource?"CONFIRMED_MANUAL_INPUT":input.confirmation,stageOrigin:input.stageOrigin,plan,deviceId:input.deviceId,selectedBeanId:firstBean});
   const device=await tx.get("brewing_devices",input.deviceId);
   need(device?.device_id===input.deviceId,"PLAN_LINEAGE_DEVICE_NOT_FOUND");
   const snapshot=structuredClone(mapped.candidateSessionDraft.plan_snapshot);
   if(lineage.brew_type==="blend"){
    // Existing SessionBlendSnapshot contract, exact verified component lineage.
    delete snapshot.selected_bean_id;
    snapshot.blend_snapshot=structuredClone(lineage.blend_snapshot);
   }
   const missing=mapped.missing.filter(x=>x!=="verified_catalog_and_owner_lineage");
   // The approved Host input forbids additional top-level fields. Single
   // purchase/lot references have no approved nested mapping: keep them in
   // the review result, do not silently drop or invent a persisted location.
   if(lineage.brew_type==="single"&&(lineage.purchase_record_id!==null||lineage.coffee_lot_id!==null))missing.push("single_purchase_lot_physical_mapping");
   if(device.status!=="active")missing.push("device_activation");
   return freeze({status:"REVIEW_ONLY",executionEligible:false,mappingId:mapped.mappingId,...(account?{ownerUserId:account.ownerUserId}:{ownerActorId:actor.actorId}),deviceStatus:device.status??null,verifiedLineage:lineage,...(recipeSource?{verifiedRecipeSource:recipeSource}:{}),unallocatedTimeS:mapped.unallocatedTimeS,missing,candidateSessionDraft:{brew_type:lineage.brew_type,device_id:input.deviceId,plan_snapshot:snapshot}});
}
