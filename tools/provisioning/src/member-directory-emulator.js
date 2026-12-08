// Isolated read-only directory and trusted target resolver. No production API,
// account mutations, credential disclosure or access grant.
import {createFirestoreRestTransactionClient} from "../../database/src/firestore-rest-transaction-client.mjs";
import {createUserAccountActorBindingAdapter,assertFirebaseAuthUidDocumentId,assertProvisioningRequestId} from "../../database/src/user-account-actor-binding.mjs";
import {inspectCandidateIdentity,deriveStoredOwnerId} from "../../database/src/identity-v2-account-proof.mjs";
import {normalizeNewLoginId} from "../../database/src/identity-credential-policy-v2.mjs";
const loop=/^(127\.0\.0\.1|localhost):\d+$/;
const str=(d,k)=>d?.fields?.[k]?.stringValue;
const nil=(d,k)=>Object.hasOwn(d?.fields?.[k]??{},"nullValue")&&[null,"NULL_VALUE"].includes(d.fields[k].nullValue);
const need=(v)=>{if(!v)throw Error("MEMBER_DIRECTORY_UNVERIFIED");};
const where=(field,value)=>({collectionId:"user_accounts",structuredQuery:{from:[{collectionId:"user_accounts"}],where:{fieldFilter:{field:{fieldPath:field},op:"EQUAL",value:{stringValue:value}}},limit:2}});
export function createIsolatedMemberDirectory({mode,auth,masterUid,keyBytes,getVerifiedMaster,fetchImpl=globalThis.fetch}={}){
 const project="demo-brewmap-next",host=process.env.FIRESTORE_EMULATOR_HOST,authHost=process.env.FIREBASE_AUTH_EMULATOR_HOST;
 if(mode!=="isolated_test"||auth?.app?.options?.projectId!==project||process.env.GCLOUD_PROJECT!==project||!loop.test(host??"")||!loop.test(authHost??"")||!(keyBytes instanceof Uint8Array)||keyBytes.byteLength!==32||typeof getVerifiedMaster!=="function")throw Error("DIRECTORY_EMULATOR_ONLY");
 const root="projects/"+project+"/databases/(default)/documents",origin="http://"+host,key=Uint8Array.from(keyBytes),master=assertFirebaseAuthUidDocumentId(masterUid);
 const trusted=p=>p?.uid===master&&p.signInProvider==="google.com"&&p.liveAccountVerified===true&&p.disabled===false&&p.masterRoleVerified===true&&p.mfaVerified===true&&p.recentAuthenticationVerified===true&&p.actorOwnershipVerified===true;
 async function assertMaster(){need(trusted(await getVerifiedMaster())&&process.env.GCLOUD_PROJECT===project&&process.env.FIRESTORE_EMULATOR_HOST===host&&process.env.FIREBASE_AUTH_EMULATOR_HOST===authHost);}
 const client=createFirestoreRestTransactionClient({projectId:project,apiRoot:origin+"/v1",getAccessToken:async()=>"owner",fetchImpl:(url,init)=>{const u=new URL(url);need(u.origin===origin&&u.pathname.startsWith("/v1/projects/"+project+"/databases/")&&/:(beginTransaction|batchGet|runQuery|rollback)$/.test(u.pathname));return fetchImpl(url,{...init,redirect:"error"});}});
 const binding=createUserAccountActorBindingAdapter({transactionClient:client,writeMode:"disabled",verifyCandidateV2Identity:async({canonicalUserId,ownerUserId})=>deriveStoredOwnerId({canonicalUserId,keyBytes:key})===ownerUserId,
 locators:{userAccountsByActorIdQuery:({actorId})=>where("actor_id",actorId)},mappers:{userAccountFromDocument:d=>({ownerUserId:str(d,"owner_user_id"),canonicalUserId:str(d,"canonical_user_id"),authUid:str(d,"auth_uid"),actorId:str(d,"actor_id")??null,lifecycleStatus:str(d,"account_lifecycle_status")}),actorMasterFromDocument:d=>({actorId:str(d,"actor_id"),actorType:str(d,"actor_type"),status:str(d,"status")}),mapActorBindingUpdate:()=>{throw Error("READ_ONLY");}}});
 async function inspect(tx,account){
  const id=str(account,"canonical_user_id"),owner=deriveStoredOwnerId({canonicalUserId:id,keyBytes:key}),uid=assertFirebaseAuthUidDocumentId(str(account,"auth_uid"));
  need(account.name===root+"/user_accounts/"+owner&&str(account,"owner_user_id")===owner&&uid!==master);
  // New demo password alias only. Historical/unknown alias and Google
  // adoption are deliberately not treated as ordinary members.
  need(normalizeNewLoginId(id)===id);
  const alias="id-"+Buffer.from(id,"utf8").toString("hex")+"@brewmap.local";
  need(str(account,"internal_alias")===alias&&["active_provisioning_request_id","provisioning_lease_owner_id","provisioning_lease_expires_at"].every(k=>nil(account,k)));
  const crosswalk=await tx.getDocument({documentPath:"identity_crosswalks/"+uid}),requestId=assertProvisioningRequestId(str(crosswalk,"provisioning_request_id"));
  need(uid==="bma1_"+requestId.slice(4));
  const request=await tx.getDocument({documentPath:"user_accounts/"+owner+"/provisioning_requests/"+requestId});
  need(!Object.hasOwn(request?.fields??{},"provisioning_kind")&&Number.isFinite(Date.parse(request?.fields?.completed_at?.timestampValue??"")));
  const canonicalMatches=await tx.runQuery(where("canonical_user_id",id)),uidMatches=await tx.runQuery(where("auth_uid",uid)),aliasMatches=await tx.runQuery(where("internal_alias",alias));
  need(aliasMatches.length===1&&aliasMatches[0].name===account.name);
  const proof=inspectCandidateIdentity({verifiedUid:uid,keyBytes:key,documentsRoot:root,snapshot:{account,crosswalk,request,canonicalMatches,uidMatches}});
  need(proof.ownerUserId===owner);
  const mapping=await binding.resolveIdentityMappingInTransaction({tx,authUid:uid});
  need(mapping.identityMappingVerified===true&&mapping.ownerUserId===owner&&mapping.accountLifecycleStatus==="ACTIVE");
  let linked=false;
  if(mapping.actorIdCandidate!==null){
   const p=await binding.resolveOwnerActorInTransaction({tx,authUid:uid,requirePersonActor:true});
   need(p.ownerUserId===owner&&p.actorOwnershipVerified===true&&p.oneToOneVerified===true);
   linked=true;
  }else need(nil(account,"actor_id"));
  return {canonicalUserId:id,ownerUserId:owner,internalAlias:alias,authUid:uid,lifecycleStatus:"ACTIVE",passwordAccountVerified:true,identityMappingVerified:true,actorOwnershipVerified:linked,oneToOneVerified:linked,memberRoleVerified:true};
 }
 async function liveProof(t){const live=await auth.getUser(t.authUid);need(live?.uid===t.authUid&&live.email===t.internalAlias&&typeof live.disabled==="boolean");return live.disabled;}
 async function list(...args){
  if(args.length)throw Error("DIRECTORY_NO_CLIENT_QUERY");
  await assertMaster();
  const scan=await client.runTransaction(async tx=>{
   const docs=await tx.runQuery({collectionId:"user_accounts",structuredQuery:{from:[{collectionId:"user_accounts"}],orderBy:[{field:{fieldPath:"__name__"},direction:"ASCENDING"}],limit:51}});
   need(Array.isArray(docs)&&docs.length<=51);
   const candidates=[];let unverified=0;
   for(const d of docs.slice(0,50)){
    if(str(d,"auth_uid")===master)continue;
    try{candidates.push(await inspect(tx,d));}catch{unverified++;}
   }
   return {candidates,unverified,truncated:docs.length>50};
  });
  need(scan.commit===null);
  const members=[];let unverified=scan.result.unverified;
  for(const t of scan.result.candidates){
   try{const disabled=await liveProof(t);members.push({userId:t.canonicalUserId,status:disabled?"SUSPENDED":t.actorOwnershipVerified?"ACTIVE":"ACTOR_LINK_PENDING",actorLinked:t.actorOwnershipVerified});}catch{unverified++;}
  }
  await assertMaster();
  return Object.freeze({members:Object.freeze(members.map(Object.freeze)),unverifiedCount:unverified,truncated:scan.result.truncated});
 }
 // Trusted server-to-server port, never expose this identity-bearing result
 // directly in a member-management UI. Target must be fully Actor-linked.
 async function resolveVerifiedTarget({canonicalUserId,ownerUserId}={}){
  await assertMaster();
  need(normalizeNewLoginId(canonicalUserId)===canonicalUserId&&deriveStoredOwnerId({canonicalUserId,keyBytes:key})===ownerUserId);
  const out=await client.runTransaction(async tx=>inspect(tx,await tx.getDocument({documentPath:"user_accounts/"+ownerUserId})));
  need(out.commit===null&&out.result.actorOwnershipVerified===true);
  await liveProof(out.result);await assertMaster();
  return Object.freeze(out.result);
 }
 return Object.freeze({list,resolveVerifiedTarget});
}
