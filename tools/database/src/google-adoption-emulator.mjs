// Isolated Firestore Emulator candidate. Never mount in Runtime.
import {createFirestoreRestTransactionClient} from "./firestore-rest-transaction-client.mjs";
import {assertFirebaseAuthUidDocumentId,assertProvisioningRequestId} from "./user-account-actor-binding.mjs";
import {normalizeNewLoginId,deriveCandidateOwnerId} from "./identity-credential-policy-v2.mjs";
const fail=code=>{throw new Error(code);};
const str=(doc,key)=>doc?.fields?.[key]?.stringValue;
const nil=(doc,key)=>Object.hasOwn(doc?.fields?.[key]??{},"nullValue")&&[null,"NULL_VALUE"].includes(doc.fields[key].nullValue);
const stamp=(doc,key)=>typeof doc?.fields?.[key]?.timestampValue==="string"&&Number.isFinite(Date.parse(doc.fields[key].timestampValue));
const s=stringValue=>({stringValue}),n=()=>({nullValue:null}),i=x=>({integerValue:String(x)}),t=timestampValue=>({timestampValue});
export function createGoogleAdoptionEmulator({mode,projectId,emulatorOrigin,runId,keyBytes,fetchImpl=globalThis.fetch,now=()=>new Date()}={}){
 if(mode!=="isolated_test"||projectId!=="demo-brewmap-next"||typeof runId!=="string"||!/^[a-zA-Z0-9_-]{1,80}$/.test(runId)||typeof fetchImpl!=="function")fail("EMULATOR_ONLY");
 const origin=new URL(emulatorOrigin);
 if(origin.protocol!=="http:"||!["localhost","127.0.0.1","[::1]"].includes(origin.hostname)||!origin.port||origin.username||origin.password||origin.pathname!=="/"||origin.search||origin.hash)fail("EMULATOR_ONLY");
 const parent="identity_adoption_emulator_runs/"+runId,root="projects/"+projectId+"/databases/(default)/documents/";
 const client=createFirestoreRestTransactionClient({projectId,apiRoot:origin.origin+"/v1",getAccessToken:async()=>"owner",fetchImpl:(url,init)=>{
  const u=new URL(url);if(u.origin!==origin.origin||!u.pathname.startsWith("/v1/projects/"+projectId+"/databases/"))fail("EMULATOR_ONLY");
  return fetchImpl(url,{...init,redirect:"error"});
 }});
 const paths=(uid,owner,requestId)=>[parent+"/identity_crosswalks/"+uid,parent+"/user_accounts/"+owner,parent+"/user_accounts/"+owner+"/provisioning_requests/"+requestId];
 async function read(tx,p){const d=await tx.getDocument({documentPath:p});if(d!==null&&d.name!==root+p)fail("DOCUMENT_MISMATCH");return d;}
 async function matching(tx,collectionId,field,value){
  const docs=await tx.runQuery({parentDocumentPath:parent,collectionId,structuredQuery:{from:[{collectionId}],where:{fieldFilter:{field:{fieldPath:field},op:"EQUAL",value:s(value)}}}});
  for(const d of docs)if(!d.name?.startsWith(root+parent+"/"+collectionId+"/")||str(d,field)!==value)fail("QUERY_MISMATCH");
  return docs;
 }
 // principal and adminIntent are synthetic trusted test fixtures, never browser input.
 async function adopt({principal,adminIntent}={}){
  if(principal?.signInProvider!=="google.com"||principal.liveAccountVerified!==true||principal.disabled!==false||adminIntent?.authorized!==true||adminIntent.uid!==principal.uid)fail("PRINCIPAL_UNVERIFIED");
  const uid=assertFirebaseAuthUidDocumentId(principal.uid),canonical=normalizeNewLoginId(adminIntent.canonicalUserId);
  const owner=deriveCandidateOwnerId({loginId:canonical,keyBytes}),requestId=assertProvisioningRequestId(adminIntent.requestId);
  const [cp,ap,rp]=paths(uid,owner,requestId);
  const out=await client.runTransaction(async tx=>{
   const cross=await read(tx,cp),account=await read(tx,ap),receipt=await read(tx,rp);
   const byCanonical=await matching(tx,"user_accounts","canonical_user_id",canonical);
   const byUid=await matching(tx,"user_accounts","auth_uid",uid);
   const byOwner=await matching(tx,"identity_crosswalks","owner_user_id",owner);
   const common={auth_uid:s(uid),owner_user_id:s(owner)};
   if([cross,account,receipt].every(x=>x===null)){
    if(byCanonical.length||byUid.length||byOwner.length)fail("IDENTITY_CONFLICT");
    const time=t(now().toISOString());
    const records=[
      {...common,provisioning_request_id:s(requestId),created_at:time},
      {...common,canonical_user_id:s(canonical),internal_alias:n(),account_lifecycle_status:s("ACTIVE"),actor_id:n(),active_provisioning_request_id:n(),provisioning_lease_owner_id:n(),provisioning_lease_expires_at:n(),provisioning_lease_generation:i(0),created_at:time,updated_at:time},
      {...common,request_id:s(requestId),canonical_user_id:s(canonical),provisioning_kind:s("EXISTING_GOOGLE"),status:s("COMPLETED"),attempt_count:i(1),claim_generation:i(0),last_error_code:n(),created_at:time,updated_at:time,completed_at:time}
    ];
    [cp,ap,rp].forEach((p,j)=>tx.stageWrite({update:{name:root+p,fields:records[j]},currentDocument:{exists:false}}));
    return {status:"CREATED_IN_EMULATOR",ownerUserId:owner,actorProofRequired:true};
   }
   if(!cross||!account||!receipt||[cross,account,receipt].some(d=>str(d,"auth_uid")!==uid||str(d,"owner_user_id")!==owner)||
    str(cross,"provisioning_request_id")!==requestId||str(account,"canonical_user_id")!==canonical||str(receipt,"canonical_user_id")!==canonical||str(receipt,"request_id")!==requestId||
    str(account,"account_lifecycle_status")!=="ACTIVE"||str(receipt,"status")!=="COMPLETED"||str(receipt,"provisioning_kind")!=="EXISTING_GOOGLE"||!nil(account,"internal_alias")||
    !nil(account,"active_provisioning_request_id")||!nil(account,"provisioning_lease_owner_id")||!nil(account,"provisioning_lease_expires_at")||
    !stamp(cross,"created_at")||!stamp(account,"created_at")||!stamp(account,"updated_at")||!stamp(receipt,"completed_at")||
    [[byCanonical,ap],[byUid,ap],[byOwner,cp]].some(([list,p])=>list.length!==1||list[0].name!==root+p))fail("IDENTITY_CONFLICT");
   return {status:"REPLAY_IN_EMULATOR",ownerUserId:owner,actorProofRequired:true};
  });return Object.freeze({...out.result,committed:out.commit!==null});
 }
 async function inspect({uid,canonicalUserId,requestId}){
  const owner=deriveCandidateOwnerId({loginId:canonicalUserId,keyBytes});
  const p=paths(assertFirebaseAuthUidDocumentId(uid),owner,assertProvisioningRequestId(requestId));
  return (await client.runTransaction(async tx=>{const records=[];for(const path of p)records.push(await read(tx,path));return records;})).result;
 }
 return Object.freeze({adopt,inspect});
}
