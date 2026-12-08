// Isolated administrative credential/lifecycle candidate. No production route,
// new database state, record deletion, or role grant. Actual Master proof and
// target binding proof are injected trusted server ports, not browser claims.
import {normalizeNewLoginId,validateNewPassword,deriveCandidateOwnerId} from "../../database/src/identity-credential-policy-v2.mjs";
import {assertFirebaseAuthUidDocumentId} from "../../database/src/user-account-actor-binding.mjs";
import {createFirebaseAdminAuthProvisioningAdapter} from "./firebase-admin-auth-adapter.js";
const loop=/^(127\.0\.0\.1|localhost):\d+$/;
const status=s=>Object.freeze({status:s});
const keys=(v,k)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join(",")===k.sort().join(",");
export function createIsolatedMemberLifecycle({mode,auth,masterUid,keyBytes,getVerifiedMaster,resolveVerifiedTarget}={}){
 const host=process.env.FIREBASE_AUTH_EMULATOR_HOST;
 if(mode!=="isolated_test"||auth?.app?.options?.projectId!=="demo-brewmap-next"||process.env.GCLOUD_PROJECT!=="demo-brewmap-next"||!loop.test(host??"")||!(keyBytes instanceof Uint8Array)||keyBytes.byteLength!==32||typeof getVerifiedMaster!=="function"||typeof resolveVerifiedTarget!=="function"||typeof auth?.revokeRefreshTokens!=="function")throw Error("LIFECYCLE_EMULATOR_ONLY");
 const master=assertFirebaseAuthUidDocumentId(masterUid),key=Uint8Array.from(keyBytes),adapter=createFirebaseAdminAuthProvisioningAdapter({auth});
 const trusted=p=>p?.uid===master&&p.signInProvider==="google.com"&&p.liveAccountVerified===true&&p.disabled===false&&p.masterRoleVerified===true&&p.mfaVerified===true&&p.recentAuthenticationVerified===true&&p.actorOwnershipVerified===true;
 let busy=false;
 async function apply(input){
  if(!["RESET_PASSWORD","SUSPEND","REACTIVATE"].includes(input?.action)||!keys(input,input.action==="RESET_PASSWORD"?["action","userId","temporaryPassword"]:["action","userId"]))return status("INVALID_REQUEST");
  if(busy)return status("BUSY");
  busy=true;
  try{
   if(!trusted(await getVerifiedMaster()))return status("MASTER_VERIFICATION_REQUIRED");
   let id;
   try{
    id=normalizeNewLoginId(input.userId);
    if(input.action==="RESET_PASSWORD"){validateNewPassword(input.temporaryPassword);if(input.temporaryPassword.length!==6||Array.from(input.temporaryPassword).length!==6)throw Error("PASSWORD");}
   }catch{return status("INVALID_CREDENTIAL_POLICY");}
   const owner=deriveCandidateOwnerId({loginId:id,keyBytes:key}),alias="id-"+Buffer.from(id,"utf8").toString("hex")+"@brewmap.local";
   const t=await resolveVerifiedTarget({canonicalUserId:id,ownerUserId:owner});
   // Target verifier must resolve an existing unique completed password
   // account and Actor. No target UID, role, alias or owner is accepted from UI.
   if(t?.canonicalUserId!==id||t.ownerUserId!==owner||t.internalAlias!==alias||t.lifecycleStatus!=="ACTIVE"||t.passwordAccountVerified!==true||t.identityMappingVerified!==true||t.actorOwnershipVerified!==true||t.oneToOneVerified!==true||t.memberRoleVerified!==true||t.authUid===master)return status("TARGET_UNVERIFIED");
   const uid=assertFirebaseAuthUidDocumentId(t.authUid),live=await adapter.getUserByUid(uid);
   if(!live||live.uid!==uid||live.email!==alias||typeof live.disabled!=="boolean")return status("TARGET_UNVERIFIED");
   if(!trusted(await getVerifiedMaster()))return status("MASTER_VERIFICATION_REQUIRED");
   if(process.env.GCLOUD_PROJECT!=="demo-brewmap-next"||process.env.FIREBASE_AUTH_EMULATOR_HOST!==host)return status("TARGET_UNVERIFIED");
   if(input.action==="RESET_PASSWORD"&&live.disabled)return status("ACCOUNT_DISABLED");
   // Exact target verified before one provider submission. Never retry a
   // password mutation automatically after an ambiguous response.
   let updated;
   try{
    if(input.action==="RESET_PASSWORD")updated=await auth.updateUser(uid,{password:input.temporaryPassword});
    else updated=await adapter.setDisabled({uid,disabled:input.action==="SUSPEND"});
   }catch{return status("PROVIDER_RESULT_UNKNOWN");}
   if(updated?.uid!==uid||updated.email!==alias)return status("PROVIDER_RESULT_UNKNOWN");
   let confirmed;
   try{confirmed=await adapter.getUserByUid(uid);}catch{return status("PROVIDER_RESULT_UNKNOWN");}
   if(!confirmed||confirmed.uid!==uid||confirmed.email!==alias||confirmed.disabled!==(input.action==="SUSPEND"))return status("PROVIDER_RESULT_UNKNOWN");
   // Invalidate refresh tokens on reset/stop. A live account check is still
   // required on every private runtime call; this alone is not a token gate.
   if(input.action!=="REACTIVATE"){
    try{await auth.revokeRefreshTokens(uid);}catch{return status("PROVIDER_CHANGED_REVOCATION_PENDING");}
   }
   return status(input.action==="RESET_PASSWORD"?"PASSWORD_RESET":input.action==="SUSPEND"?"ACCOUNT_SUSPENDED":"ACCOUNT_REACTIVATED");
  }catch{return status("TARGET_UNVERIFIED");}
  finally{busy=false;}
 }
 return Object.freeze({apply});
}
