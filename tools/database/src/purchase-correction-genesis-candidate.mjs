// Isolated wrapper of the existing account-native purchase creation flow.
// No production imports of this module, runtime flags, schema or routes.
import {createOwnerLibrary} from "./owner-library-worker.mjs";
import {requireAccountRecordScope} from "./account-record-scope.mjs";
import {purchaseRecords} from "./owner-library-form-mapping.mjs";
import {readCorrectionAudits,correctionAction} from "./purchase-correction-audit-candidate.mjs";
import {initialCorrectionAnchor,correctionAnchorId,verifyCorrectionAnchor} from "./purchase-correction-integrity-candidate.mjs";
import {createIsolatedCorrectionFirestorePort} from "./purchase-correction-server-candidate.mjs";
import {decode} from "./purchase-correction-library-custody-candidate.mjs";
import {canonicalJson} from "../../brewiq/recipe-value.js";
const ROOT="projects/brewmap-next/databases/(default)/documents/";
const need=(x,code="GENESIS_INVALID")=>{if(!x)throw Error(code);};
const equal=(a,b)=>canonicalJson(a)===canonicalJson(b);
const plain=f=>Object.fromEntries(Object.entries(f).map(([k,v])=>[k,decode(v)]));
const encode=v=>typeof v==="string"?{stringValue:v}:Number.isSafeInteger(v)?{integerValue:String(v)}:(()=>{throw Error("GENESIS_FIELD_INVALID");})();
export function createIsolatedAnchoredPurchaseCreator({mode,client,uid,resolveAccountRecordScope,validateDefinition,now}){
 need(mode==="isolated_purchase_genesis_test"&&typeof client?.runTransaction==="function"&&typeof resolveAccountRecordScope==="function"&&typeof validateDefinition==="function"&&typeof now==="function","GENESIS_ISOLATION_REQUIRED");
 return Object.freeze({createPurchase:args=>(client.runTransaction(async tx=>{
  const scope=requireAccountRecordScope(await resolveAccountRecordScope({tx,authUid:uid}),uid);
  const owner=scope.ownerUserId;
  const staged=[],readTx={getDocument:x=>tx.getDocument(x),runQuery:x=>tx.runQuery(x),stageWrite:w=>staged.push(w)};
  const bound={runTransaction:async work=>({result:await work(readTx)})};
  const library=createOwnerLibrary({client:bound,uid,resolveOwner:()=>{throw Error("ACTOR_LOOKUP_FORBIDDEN");},resolveAccountRecordScope:()=>scope,resolveAccountOwner:()=>scope,accountNativeLibrary:true,validateDefinition,now});
  const result=await library.createPurchase(args);
  if(result.replayed){
   need(staged.length===0,"GENESIS_REPLAY_WRITE");
   // Replays of historical records cannot silently create missing anchors.
   // Native replay verifies current complete history and anchor; legacy
   // replay remains outside this new correction-enabled creator.
   const proofPort=createIsolatedCorrectionFirestorePort({mode:"isolated_anchor_test",client:bound,uid,resolveAccountOwner:()=>scope,validateDefinition});
   await proofPort.runTransaction(async p=>{
    const ctx=await p.readVerifiedPurchase(result.id);
    const history=await p.readCompleteCorrectionHistory(ctx);
    const anchor=await p.readAnchor(correctionAnchorId(owner,result.id));
    verifyCorrectionAnchor(ctx,history,anchor);
   });
   need(staged.length===0,"GENESIS_REPLAY_WRITE");return result;
  }
  need(staged.length===3,"GENESIS_BATCH_INVALID");
  const purchaseWrite=staged.find(w=>w.update?.name===ROOT+"purchase_records/"+result.id);
  need(purchaseWrite);
  const record=plain(purchaseWrite.update.fields);
  const expected=purchaseRecords({owner,operationId:args.operationId,input:args.input,createdAt:record.created_at,accountOwned:true});
  const entries=[["vendors",expected.vendor.vendor_id,expected.vendor],["vendor_products",expected.product.vendor_product_id,expected.product],["purchase_records",expected.purchase.purchase_record_id,expected.purchase]];
  for(const [c,k,r] of entries){
   const name=ROOT+c+"/"+k,w=staged.find(x=>x.update?.name===name);
   need(w&&equal(w.currentDocument,{exists:false})&&equal(plain(w.update.fields),r),"GENESIS_BATCH_INVALID");
   need(await tx.getDocument({documentPath:c+"/"+k})===null,"GENESIS_ORIGINAL_EXISTS");
  }
  const ctx={record:expected.purchase,vendor:expected.vendor,product:expected.product,verifiedOwnerUserId:owner};
  const key=correctionAnchorId(owner,result.id),path="isolated_correction_heads/"+key;
  need(await tx.getDocument({documentPath:path})===null,"GENESIS_HEAD_EXISTS");
  const docs=await tx.runQuery({collectionId:"audit_events",structuredQuery:{from:[{collectionId:"audit_events"}],where:{compositeFilter:{op:"AND",filters:[["entity_id",result.id],["action",correctionAction]].map(([fieldPath,value])=>({fieldFilter:{field:{fieldPath},op:"EQUAL",value:{stringValue:value}}}))}},limit:1}});
  need(Array.isArray(docs)&&docs.length===0,"GENESIS_HISTORY_EXISTS");
  const history={complete:true,rows:[]},view=readCorrectionAudits(ctx,[]).view;
  const anchor=initialCorrectionAnchor(ctx,history,{mode:"isolated_verified_baseline",purchaseId:result.id,ownerUserId:owner,revision:0,originalHash:view.originalHash});
  // All reads precede all staged writes in the actual transaction.
  for(const w of staged)tx.stageWrite(w);
  tx.stageWrite({update:{name:ROOT+path,fields:Object.fromEntries(Object.entries(anchor).map(([k,v])=>[k,encode(v)]))},currentDocument:{exists:false}});
  return result;
 })).then(x=>x.result)});
}
