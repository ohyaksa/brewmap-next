// Isolated Firestore Emulator candidate. Never mount in Runtime.
import {createFirestoreRestTransactionClient} from "./firestore-rest-transaction-client.mjs";
import {createGoogleAdoptionTransaction} from "./google-adoption-transaction.mjs";
const fail=code=>{throw new Error(code);};
export function createGoogleAdoptionEmulator({mode,projectId,emulatorOrigin,runId,keyBytes,fetchImpl=globalThis.fetch,now=()=>new Date()}={}){
 if(mode!=="isolated_test"||projectId!=="demo-brewmap-next"||typeof runId!=="string"||!/^[a-zA-Z0-9_-]{1,80}$/.test(runId)||typeof fetchImpl!=="function")fail("EMULATOR_ONLY");
 const origin=new URL(emulatorOrigin);
 if(origin.protocol!=="http:"||!["localhost","127.0.0.1","[::1]"].includes(origin.hostname)||!origin.port||origin.username||origin.password||origin.pathname!=="/"||origin.search||origin.hash)fail("EMULATOR_ONLY");
 const parent="identity_adoption_emulator_runs/"+runId;
 const client=createFirestoreRestTransactionClient({projectId,apiRoot:origin.origin+"/v1",getAccessToken:async()=>"owner",fetchImpl:(url,init)=>{
  const u=new URL(url);if(u.origin!==origin.origin||!u.pathname.startsWith("/v1/projects/"+projectId+"/databases/"))fail("EMULATOR_ONLY");
  return fetchImpl(url,{...init,redirect:"error"});
 }});
 const core=createGoogleAdoptionTransaction({client,projectId,parent,keyBytes,now});
 return Object.freeze({inspect:core.inspect,async adopt(input){const r=await core.adopt(input);return Object.freeze({...r,status:r.status+"_IN_EMULATOR"});}});
}
