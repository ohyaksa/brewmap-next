// Loopback demo-only adapter. No production credentials or live endpoint.
import {createFirestoreRestTransactionClient} from "./firestore-rest-transaction-client.mjs";
import {createHistoricalFirestoreRestCore} from "./historical-brew-firestore-rest-core.mjs";
function fail(code){throw Error(code);}
export function createHistoricalFirestoreEmulatorAdapter({projectId,emulatorOrigin,verifyIdToken,validateDefinition,fetchImpl=globalThis.fetch,now=()=>new Date(),enabled=false,accountNative=false}={}){
 if(enabled!==true)fail("HISTORICAL_FIRESTORE_DISABLED");
 if(typeof projectId!=="string"||!/^demo-[a-z0-9-]+$/.test(projectId))fail("HISTORICAL_NON_DEMO_PROJECT_FORBIDDEN");
 const origin=new URL(emulatorOrigin);
 if(origin.protocol!=="http:"||!["127.0.0.1","localhost","[::1]"].includes(origin.hostname)||!origin.port||origin.username||origin.password||origin.pathname!=="/"||origin.search||origin.hash)fail("HISTORICAL_NON_LOOPBACK_TARGET_FORBIDDEN");
 if(typeof verifyIdToken!=="function"||typeof validateDefinition!=="function"||typeof fetchImpl!=="function"||typeof now!=="function")fail("HISTORICAL_SERVER_DEPENDENCY_REQUIRED");
 const databaseId="(default)",prefix="projects/"+projectId+"/databases/"+databaseId+"/documents/";
 const client=createFirestoreRestTransactionClient({projectId,databaseId,apiRoot:origin.origin+"/v1",getAccessToken:async()=>"owner",fetchImpl:async(url,init)=>{
  const u=new URL(url);
  if(u.origin!==origin.origin||!u.pathname.startsWith("/v1/projects/"+projectId+"/databases/"))fail("HISTORICAL_TARGET_MISMATCH");
  return fetchImpl(url,{...init,redirect:"error"});
 }});
 return createHistoricalFirestoreRestCore({projectId,databaseId,client,verifyIdToken,validateDefinition,now,allowCreate:true,accountNative});
}
