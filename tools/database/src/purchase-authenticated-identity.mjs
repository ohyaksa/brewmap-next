// Auth Emulator token lookup plus existing canonical UID/Actor resolver.
// Only loopback demo project; no production authentication adapter.
import {createUserAccountActorBindingAdapter,assertFirebaseAuthUidDocumentId} from "./user-account-actor-binding.mjs";
import {deriveCandidateOwnerId} from "./identity-credential-policy-v2.mjs";
const must=(ok,c)=>{if(!ok)throw Error(c);};
export function createPurchaseAuthenticatedIdentity({mode,projectId,authEmulatorOrigin,getIdToken,port,candidateV2KeyBytes,accountNative=false}={}){
 must(mode==="isolated_test"&&projectId==="demo-brewmap-next"&&typeof getIdToken==="function"&&typeof port?.runTransaction==="function","PURCHASE_AUTH_DISABLED");
 const o=new URL(authEmulatorOrigin);
 must(o.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(o.hostname)&&o.port&&!o.username&&!o.password&&o.pathname==="/"&&!o.search&&!o.hash,"PURCHASE_AUTH_NON_LOOPBACK");
 if(candidateV2KeyBytes!==undefined)must(candidateV2KeyBytes instanceof Uint8Array&&candidateV2KeyBytes.byteLength>=32,"CANDIDATE_V2_KEY_INVALID");
 const key=candidateV2KeyBytes===undefined?null:Uint8Array.from(candidateV2KeyBytes);
 const adapter=createUserAccountActorBindingAdapter({transactionClient:port,writeMode:"disabled",...(key?{verifyCandidateV2Identity:({canonicalUserId,ownerUserId})=>deriveCandidateOwnerId({loginId:canonicalUserId,keyBytes:key})===ownerUserId}:{}),locators:{
  userAccountsByActorIdQuery:({actorId})=>({collectionId:"user_accounts",structuredQuery:{from:[{collectionId:"user_accounts"}],where:{fieldFilter:{field:{fieldPath:"actor_id"},op:"EQUAL",value:{stringValue:actorId}}}}})
 },mappers:{
  userAccountFromDocument:d=>({ownerUserId:d.fields.owner_user_id?.stringValue,canonicalUserId:d.fields.canonical_user_id?.stringValue,authUid:d.fields.auth_uid?.stringValue,actorId:d.fields.actor_id?.stringValue??null,lifecycleStatus:d.fields.account_lifecycle_status?.stringValue}),
  actorMasterFromDocument:d=>({actorId:d.fields.actor_id?.stringValue,actorType:d.fields.actor_type?.stringValue,status:d.fields.status?.stringValue}),
  mapActorBindingUpdate:()=>{throw Error("PURCHASE_AUTH_READ_ONLY");}
 }});
 async function verifiedUid(){
  const token=await getIdToken();must(typeof token==="string"&&token.length>0&&token.length<20000,"PURCHASE_AUTH_TOKEN_REQUIRED");
  const r=await fetch(o.origin+"/identitytoolkit.googleapis.com/v1/accounts:lookup?key=demo-api-key",{method:"POST",redirect:"error",headers:{"content-type":"application/json"},body:JSON.stringify({idToken:token})});
  must(r.ok,"PURCHASE_AUTH_TOKEN_REJECTED");const p=await r.json();
  must(Array.isArray(p.users)&&p.users.length===1&&p.users[0].disabled!==true,"PURCHASE_AUTH_USER_INVALID");
  return assertFirebaseAuthUidDocumentId(p.users[0].localId);
 }
 async function resolveHostIdentityInTransaction(tx,uid){
  must(tx?.identityTransaction,"PURCHASE_IDENTITY_TRANSACTION_REQUIRED");
  const p=await adapter.resolveOwnerActorInTransaction({tx:tx.identityTransaction,authUid:uid,requirePersonActor:true});
  must(p.authUid===uid&&p.identityMappingVerified===true&&p.actorOwnershipVerified===true&&p.actorStatusVerified===true&&p.oneToOneVerified===true,"PURCHASE_AUTH_PROOF_INVALID");
  return p;
 }
 async function resolveInTransaction(tx,uid){const p=await resolveHostIdentityInTransaction(tx,uid);return {actorId:p.ownerActorId,lifecycleStatus:p.lifecycleStatus,bindingVerified:true};}
 async function resolveLegacyRecordOwnerInTransaction(tx,uid){
  must(tx?.identityTransaction&&await verifiedUid()===uid,"PURCHASE_IDENTITY_TRANSACTION_REQUIRED");
  return adapter.resolveLegacyRecordOwnerInTransaction({tx:tx.identityTransaction,authUid:uid});
 }
 async function resolveAccountRecordScopeInTransaction(tx,uid){
  must(tx?.identityTransaction&&await verifiedUid()===uid,"PURCHASE_IDENTITY_TRANSACTION_REQUIRED");
  return adapter.resolveAccountRecordScopeInTransaction({tx:tx.identityTransaction,authUid:uid});
 }
 return Object.freeze(accountNative?{verifiedUid,resolveAccountRecordScopeInTransaction}:{verifiedUid,resolveInTransaction,resolveHostIdentityInTransaction,resolveLegacyRecordOwnerInTransaction});
}
