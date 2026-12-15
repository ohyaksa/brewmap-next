// B-only composition for isolated UI/REST integration. No import by the
// production Runtime, no production flags, and no A fallback.
import {createIsolatedCorrectionEndpoint,createIsolatedCorrectionFirestorePort} from "./purchase-correction-server-candidate.mjs";
import {createIsolatedMixedCorrectionReader} from "./purchase-correction-mixed-read-candidate.mjs";
import {createIsolatedAnchoredPurchaseCreator} from "./purchase-correction-genesis-candidate.mjs";

const mode="isolated_anchor_test";
const unavailable=()=>new Response(JSON.stringify({error:"CORRECTION_DISABLED"}),{
 status:503,headers:{"content-type":"application/json","cache-control":"no-store"}
});
export function createIsolatedBPurchaseCorrectionRuntime({
 mode:requestedMode,readEnabled=false,writeEnabled=false,authenticate,client,
 resolveAccountOwner,resolveLegacyRecordOwner,resolveAccountRecordScope,validateDefinition,now
}){
 if(requestedMode!=="isolated_b_runtime_test")throw Error("CORRECTION_ISOLATION_REQUIRED");
 if(writeEnabled===true&&readEnabled!==true)throw Error("CORRECTION_READERS_REQUIRED");
 const openPort=uid=>{
  const options={mode,client,uid,resolveAccountOwner,validateDefinition};
  return {...createIsolatedCorrectionFirestorePort(options),readMixed:createIsolatedMixedCorrectionReader({
   ...options,resolveLegacyRecordOwner,resolveAccountRecordScope,now
  })};
 };
 const endpoint=createIsolatedCorrectionEndpoint({mode,enabled:readEnabled===true,authenticate,openPort,validateDefinition,now});
 return Object.freeze({
  dispatch:request=>{
   // Default closed before authentication. Read-only rehearsal cannot write.
   if(readEnabled!==true||new URL(request.url).pathname==="/isolated/correction/write"&&writeEnabled!==true)return unavailable();
   return endpoint(request);
  },
  // The caller must retain the verified UID from the existing auth flow.
  // Route wiring for authenticated production purchases remains separate.
  createPurchaseForVerifiedUid:(uid,args)=>{
   if(writeEnabled!==true)throw Error("CORRECTION_DISABLED");
   return createIsolatedAnchoredPurchaseCreator({mode:"isolated_purchase_genesis_test",client,uid,
    resolveAccountRecordScope,validateDefinition,now:()=>Date.parse(now())
   }).createPurchase(args);
  }
 });
}
