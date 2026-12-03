// Production candidate for a trusted Node server; not a deployed endpoint.
// Do not import in a browser, or use the Hosting deployment service account.
// The caller must provide Firebase Admin Auth and a dedicated server OAuth provider.
// This module does not provision credentials, change IAM/Rules, or enable billing.
import {createFirestoreRestTransactionClient} from "./firestore-rest-transaction-client.mjs";
import {createHistoricalFirestoreRestCore} from "./historical-brew-firestore-rest-core.mjs";
const PROJECT="brewmap-next";
const ORIGIN="https://firestore.googleapis.com";
function fail(code){throw Error(code);}
export function createHistoricalFirestoreProductionCandidate({projectId,adminAuth,getAccessToken,validateDefinition,fetchImpl=globalThis.fetch,now=()=>new Date(),enabled=false,createEnabled=false,serverApproval}={}){
 if(enabled!==true)fail("HISTORICAL_PRODUCTION_DISABLED");
 if(projectId!==PROJECT)fail("HISTORICAL_PROJECT_MISMATCH");
 // These are explicit server configuration approvals, not proof of live verification.
 if(serverApproval?.projectId!==PROJECT||serverApproval?.trustedServerVerified!==true||serverApproval?.iamReviewed!==true||serverApproval?.rulesReviewed!==true)fail("HISTORICAL_PRODUCTION_BOUNDARY_NOT_APPROVED");
 if(createEnabled===true&&serverApproval?.importAndRecoveryReviewed!==true)fail("HISTORICAL_PRODUCTION_CREATE_NOT_APPROVED");
 if(typeof adminAuth?.verifyIdToken!=="function"||typeof getAccessToken!=="function"||typeof validateDefinition!=="function"||typeof fetchImpl!=="function")fail("HISTORICAL_PRODUCTION_DEPENDENCY_REQUIRED");
 const client=createFirestoreRestTransactionClient({projectId,databaseId:"(default)",apiRoot:ORIGIN+"/v1",getAccessToken,fetchImpl:async(url,init)=>{
  const u=new URL(url);
  if(u.origin!==ORIGIN||!u.pathname.startsWith("/v1/projects/"+PROJECT+"/databases/"))fail("HISTORICAL_PRODUCTION_TARGET_MISMATCH");
  // No commit transport is permitted in read-only mode, even if called by mistake.
  if(createEnabled!==true&&u.pathname.endsWith(":commit"))fail("HISTORICAL_PRODUCTION_CREATE_DISABLED");
  return fetchImpl(url,{...init,redirect:"error"});
 }});
 const verifyIdToken=async token=>{
  // Firebase Admin verifyIdToken(token, true) verifies signature, project,
  // expiration and checks disabled/revoked status. No caller-supplied UID.
  const claims=await adminAuth.verifyIdToken(token,true);
  if(!claims||claims.aud!==PROJECT||claims.iss!=="https://securetoken.google.com/"+PROJECT||typeof claims.uid!=="string"||claims.uid!==claims.sub)fail("HISTORICAL_AUTH_PROJECT_MISMATCH");
  return {uid:claims.uid};
 };
 const core=createHistoricalFirestoreRestCore({projectId,client,verifyIdToken,validateDefinition,now,allowCreate:createEnabled===true});
 return Object.freeze({
  previewPackage:core.previewPackage,
  listRecords:core.listRecords,
  importPackage:args=>{if(createEnabled!==true)fail("HISTORICAL_PRODUCTION_CREATE_DISABLED");return core.importPackage(args);}
 });
}
