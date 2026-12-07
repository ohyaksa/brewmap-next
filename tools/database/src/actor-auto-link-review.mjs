// B option: isolated read-only onboarding review. Not a login endpoint,
// registration writer, role grant, or proof that legacy data are absent.
// Only trusted test adapters supply verified principal and reviewed intent.
// Reuse the authoritative resolver; no parallel owner-resolution algorithm.
import {assertFirebaseAuthUidDocumentId} from "./user-account-actor-binding.mjs";
const result=(status)=>Object.freeze({status,writeCount:0,executionEligible:false});
const blocked=()=>result("BLOCKED");
const safeActorId=id=>typeof id==="string"&&/^local_[A-Za-z0-9_-]{1,144}$/.test(id);
function approved(i,uid,provider){
 return i?.approved===true&&i.authUid===uid&&i.provider===provider&&
  ((provider==="google.com"&&i.kind==="EXISTING_GOOGLE")||(provider==="password"&&i.kind==="ADMIN_ISSUED"));
}
export function createIsolatedActorAutoLinkReview({mode,projectId,transactionClient,binding,getVerifiedPrincipal,readApprovedIntent}={}){
 if(mode!=="isolated_test"||projectId!=="demo-brewmap-next"||
 typeof transactionClient?.runTransaction!=="function"||
 typeof binding?.resolveIdentityMappingInTransaction!=="function"||
 typeof binding?.resolveOwnerActorInTransaction!=="function"||
 typeof getVerifiedPrincipal!=="function"||typeof readApprovedIntent!=="function")throw Error("AUTO_LINK_REVIEW_DISABLED");
 // No browser parameters accepted. In particular, no supplied UID/Actor/role.
 async function review(...args){
  if(args.length)throw Error("AUTO_LINK_REVIEW_NO_CLIENT_INPUT");
  try{
   const p=await getVerifiedPrincipal();
   if(p?.liveAccountVerified!==true||p.disabled!==false||!["google.com","password"].includes(p.signInProvider))return blocked();
   const uid=assertFirebaseAuthUidDocumentId(p.uid),provider=p.signInProvider;
   const out=await transactionClient.runTransaction(async tx=>{
    // Enforce a read-only transaction façade. The existing identity resolver
    // only needs reads, not the underlying writer or its staging interface.
    const readOnly=Object.freeze({getDocument:q=>tx.getDocument(q),runQuery:q=>tx.runQuery(q)});
    let identity;
    try{identity=await binding.resolveIdentityMappingInTransaction({tx:readOnly,authUid:uid});}
    catch(e){
     if(e?.message!=="IDENTITY_CROSSWALK_NOT_FOUND")return blocked();
     const intent=await readApprovedIntent({authUid:uid,provider});
     // Missing crosswalk is NOT proof of a new user. Existing Google adoption
     // preflight must still reconcile all accounts and receipt(s).
     return approved(intent,uid,provider)?result("ACCOUNT_PREFLIGHT_REQUIRED"):blocked();
    }
    if(identity?.authUid!==uid||identity.identityMappingVerified!==true||identity.accountLifecycleStatus!=="ACTIVE")return blocked();
    if(identity.actorIdCandidate){
     const proof=await binding.resolveOwnerActorInTransaction({tx:readOnly,authUid:uid,requirePersonActor:true});
     if(proof?.authUid!==uid||proof.ownerUserId!==identity.ownerUserId||proof.ownerActorId!==identity.actorIdCandidate||
      proof.lifecycleStatus!=="ACTIVE"||proof.identityMappingVerified!==true||proof.actorOwnershipVerified!==true||
      proof.actorStatusVerified!==true||proof.oneToOneVerified!==true)return blocked();
     return result("LINK_VERIFIED");
    }
    const intent=await readApprovedIntent({authUid:uid,provider});
    if(!approved(intent,uid,provider)||intent.ownerUserId!==identity.ownerUserId)return blocked();
    const evidence=intent.actorEvidence;
    // Evidence is operator-reviewed, not a claim made by a device. A valid
    // checksum alone is not ownership proof; an empty browser is not absence.
    if(evidence?.authUid!==uid||evidence.ownerUserId!==identity.ownerUserId||
       evidence.inventoryReviewed!==true||evidence.backupVerified!==true||evidence.ownershipVerified!==true)return result("ACTOR_EVIDENCE_REQUIRED");
    if(evidence.kind==="EXISTING_LOCAL"&&safeActorId(evidence.localActorId)){
     const actorId=evidence.localActorId;
     const existing=await readOnly.getDocument({documentPath:"actors/"+actorId});
     const bindings=await readOnly.runQuery({collectionId:"user_accounts",structuredQuery:{from:[{collectionId:"user_accounts"}],where:{fieldFilter:{field:{fieldPath:"actor_id"},op:"EQUAL",value:{stringValue:actorId}}}}});
     if(existing!==null||!Array.isArray(bindings)||bindings.length!==0)return blocked();
     return result("PRESERVE_LOCAL_ACTOR_LINK_REVIEW");
    }
    if(evidence.kind==="NEW_ACTOR"&&evidence.noExistingActorVerified===true&&evidence.localActorId===null)
     return result("FIRST_ACTOR_ISSUANCE_REVIEW");
    return result("ACTOR_EVIDENCE_REQUIRED");
   });
   const again=await getVerifiedPrincipal();
   if(again?.uid!==uid||again.signInProvider!==provider||again.liveAccountVerified!==true||again.disabled!==false||out.commit!==null)return blocked();
   return out.result;
  }catch{return blocked();}
 }
 return Object.freeze({review});
}
