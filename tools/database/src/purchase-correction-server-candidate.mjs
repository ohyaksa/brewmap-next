// Isolated Firestore adapter. The injected client MUST be a test-scoped transport.
// No Runtime import, production endpoint, credentials, or owner from HTTP body.
import {readCorrectionAudits,correctionAction,correctionId,createIsolatedPurchaseCorrectionService,projectCorrectionPurchase} from "./purchase-correction-audit-candidate.mjs";
import {correctionAnchorId,verifyCorrectionAnchor,initialCorrectionAnchor,createIsolatedAnchoredCorrectionService} from "./purchase-correction-integrity-candidate.mjs";
import {canonicalJson} from "../../brewiq/recipe-value.js";
const HEADS="isolated_correction_heads";
const LOGICAL="projects/brewmap-next/databases/(default)/documents/";
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const need=(x,code="CORRECTION_SERVER_INVALID")=>{if(!x)throw Error(code);};
const S=stringValue=>({stringValue});
export function createIsolatedCorrectionFirestorePort({mode,client,uid,resolveAccountOwner,validateDefinition}){
 need(["isolated_test","isolated_anchor_test"].includes(mode)&&typeof client?.runTransaction==="function"&&id(uid)&&typeof resolveAccountOwner==="function"&&typeof validateDefinition==="function","CORRECTION_ISOLATION_REQUIRED");
 const encodeCorrection=v=>{
  if(v===null)return {nullValue:null};
  if(typeof v==="string")return S(v);
  if(typeof v==="boolean")return {booleanValue:v};
  if(typeof v==="number"&&Number.isFinite(v))return Number.isSafeInteger(v)?{integerValue:String(v)}:{doubleValue:v};
  if(Array.isArray(v))return {arrayValue:{values:v.map(encodeCorrection)}};
  need(v&&typeof v==="object");return {mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encodeCorrection(x)]))}};
 };
 const decodeCorrection=v=>{
  need(v&&Object.keys(v).length===1);
  if(Object.hasOwn(v,"nullValue"))return null;
  if(typeof v.stringValue==="string")return v.stringValue;
  if(typeof v.timestampValue==="string")return v.timestampValue;
  if(typeof v.booleanValue==="boolean")return v.booleanValue;
  if(Object.hasOwn(v,"integerValue")){const k=Number(v.integerValue);need(Number.isSafeInteger(k));return k;}
  if(typeof v.doubleValue==="number"){need(Number.isFinite(v.doubleValue));return v.doubleValue;}
  if(v.arrayValue)return (v.arrayValue.values??[]).map(decodeCorrection);
  if(v.mapValue)return Object.fromEntries(Object.entries(v.mapValue.fields??{}).map(([k,x])=>[k,decodeCorrection(x)]));
  throw Error("CORRECTION_EMULATOR_VALUE");
 };
 function correctionDocument(d,c,k,key,def){
  need(id(k)&&d?.name===LOGICAL+c+"/"+k);
  const r=Object.fromEntries(Object.entries(d.fields).map(([k,v])=>[k,decodeCorrection(v)]));
  need(r[key]===k&&validateDefinition(def,r));return r;
 }

 const anchored=mode==="isolated_anchor_test";
 const getHead=async(tx,k)=>{
  const d=await tx.getDocument({documentPath:HEADS+"/"+k});
  if(d===null)return null;
  need(d.name===LOGICAL+HEADS+"/"+k&&typeof d.updateTime==="string"&&d.fields);
  return {value:Object.fromEntries(Object.entries(d.fields).map(([key,v])=>[key,decodeCorrection(v)])),updateTime:d.updateTime};
 };
 const listNative=async()=>(await client.runTransaction(async tx=>{
  const proof=await resolveAccountOwner({tx,authUid:uid});
  need(proof?.authUid===uid&&proof.lifecycleStatus==="ACTIVE"&&proof.identityMappingVerified===true&&id(proof.ownerUserId));
  const query=async(collectionId,filters,limit)=>tx.runQuery({collectionId,structuredQuery:{from:[{collectionId}],where:filters.length===1?filters[0]:{compositeFilter:{op:"AND",filters}},limit}});
  const eq=(fieldPath,value)=>({fieldFilter:{field:{fieldPath},op:"EQUAL",value:S(value)}});
  const docs=await query("purchase_records",[eq("owner_user_id",proof.ownerUserId)],21);
  need(Array.isArray(docs)&&docs.length<=21);
  // Bounded rehearsal: never return a partial list as complete. This is NOT
  // a whole-account inventory query: legacy and selected purchases are not editable.
  if(docs.length===21)return {scope:"account-native-only",complete:false,projections:[],unsupportedIds:[]};
  const projections=[],unsupportedIds=[],seen=new Set();
  for(const d of docs){
   const k=d.name.split("/").at(-1),record=correctionDocument(d,"purchase_records",k,"purchase_record_id","PurchaseRecord");
   need(!seen.has(k)&&record.owner_user_id===proof.ownerUserId&&!Object.hasOwn(record,"purchaser_actor_id"));seen.add(k);
   if(record.user_reported_form?.format!=="BM-SLICE1-PURCHASE-FORM-1"||record.roast_batch_id!==null||record.vendor_product_profile_version_id){unsupportedIds.push(k);continue;}
   const get=async(c,k,key,def)=>correctionDocument(await tx.getDocument({documentPath:c+"/"+k}),c,k,key,def);
   const vendor=await get("vendors",record.vendor_id,"vendor_id","Vendor"),product=await get("vendor_products",record.vendor_product_id,"vendor_product_id","VendorProduct");
   const ctx={record,vendor,product,verifiedOwnerUserId:proof.ownerUserId};
   const audits=await query("audit_events",[eq("entity_id",k),eq("action",correctionAction)],101);
   need(Array.isArray(audits)&&audits.length<=100);
   const rows=audits.map(x=>correctionDocument(x,"audit_events",x.name.split("/").at(-1),"audit_event_id","AuditEvent"));
   const history={complete:true,rows};
   if(anchored)verifyCorrectionAnchor(ctx,history,(await getHead(tx,correctionAnchorId(ctx.verifiedOwnerUserId,k)))?.value??null);
   projections.push(projectCorrectionPurchase(ctx,history));
  }
  return {scope:"account-native-only",complete:true,projections,unsupportedIds};
 })).result;
  const result={mode,listNative,runTransaction:async work=>(await client.runTransaction(async tx=>{
   let context,historyRead=false,staged=false,history,headRead=false,head;
   const readVerifiedPurchase=async purchaseId=>{
    need(!context&&id(purchaseId));
    const proof=await resolveAccountOwner({tx,authUid:uid});
    need(proof?.authUid===uid&&proof.lifecycleStatus==="ACTIVE"&&proof.identityMappingVerified===true&&id(proof.ownerUserId));
    const get=async(c,k,key,def)=>correctionDocument(await tx.getDocument({documentPath:c+"/"+k}),c,k,key,def);
    const record=await get("purchase_records",purchaseId,"purchase_record_id","PurchaseRecord");
    need(record.owner_user_id===proof.ownerUserId&&!Object.hasOwn(record,"purchaser_actor_id"));
    const vendor=await get("vendors",record.vendor_id,"vendor_id","Vendor");
    const product=await get("vendor_products",record.vendor_product_id,"vendor_product_id","VendorProduct");
    context={record,vendor,product,verifiedOwnerUserId:proof.ownerUserId};return context;
   };
   const readCompleteCorrectionHistory=async ctx=>{
    need(ctx===context&&!historyRead&&!staged);
    const q={from:[{collectionId:"audit_events"}],where:{compositeFilter:{op:"AND",filters:[["entity_id",ctx.record.purchase_record_id],["action",correctionAction]].map(([fieldPath,value])=>({fieldFilter:{field:{fieldPath},op:"EQUAL",value:S(value)}}))}},limit:101};
    const docs=await tx.runQuery({collectionId:"audit_events",structuredQuery:q});
    need(Array.isArray(docs)&&docs.length<=100);
    const rows=docs.map(d=>correctionDocument(d,"audit_events",d.name.split("/").at(-1),"audit_event_id","AuditEvent"));
    readCorrectionAudits(ctx,rows);historyRead=true;history={complete:true,rows};return history;
   };
   const createAuditOnly=async(k,row,pre)=>{
    need(context&&historyRead&&!staged&&pre?.exists===false&&Object.keys(pre).length===1&&validateDefinition("AuditEvent",row));
    need(row.owner_user_id===context.verifiedOwnerUserId&&row.entity_id===context.record.purchase_record_id&&row.action===correctionAction&&row.actor_id===null&&k===correctionId(row.owner_user_id,row.entity_id,row.correction_revision));
    need(await tx.getDocument({documentPath:"audit_events/"+k})===null);
    tx.stageWrite({update:{name:LOGICAL+"audit_events/"+k,fields:encodeCorrection(row).mapValue.fields},currentDocument:{exists:false}});staged=true;
   };
   const readAnchor=async k=>{
    need(anchored&&context&&historyRead&&!staged&&!headRead&&k===correctionAnchorId(context.verifiedOwnerUserId,context.record.purchase_record_id));
    head=await getHead(tx,k);headRead=true;return head?.value??null;
   };
   const stageAuditAndAnchor=async({audit,expectedAnchor,nextAnchor})=>{
    need(anchored&&headRead&&head&&canonicalJson(head.value)===canonicalJson(expectedAnchor));
    verifyCorrectionAnchor(context,history,expectedAnchor);
    verifyCorrectionAnchor(context,{complete:true,rows:[...history.rows,audit]},nextAnchor);
    need(nextAnchor.revision===expectedAnchor.revision+1&&nextAnchor.id===expectedAnchor.id);
    await createAuditOnly(audit.audit_event_id,audit,{exists:false});
    tx.stageWrite({update:{name:LOGICAL+HEADS+"/"+nextAnchor.id,fields:encodeCorrection(nextAnchor).mapValue.fields},currentDocument:{updateTime:head.updateTime}});
   };
   // Provisioning is a separate test-fixture-only capability, never an endpoint.
   const createInitialAnchor=async baseline=>{
    need(anchored&&headRead&&head===null&&!staged);
    const value=initialCorrectionAnchor(context,history,baseline);
    tx.stageWrite({update:{name:LOGICAL+HEADS+"/"+value.id,fields:encodeCorrection(value).mapValue.fields},currentDocument:{exists:false}});staged=true;return value;
   };
   return work(anchored?{readVerifiedPurchase,readCompleteCorrectionHistory,readAnchor,stageAuditAndAnchor,createInitialAnchor}:{readVerifiedPurchase,readCompleteCorrectionHistory,createAuditOnly});
  })).result};
  return result;

}
// Fetch-style test endpoint, never mounted in production Runtime.
// Authentication is rechecked for EACH request by an injected trusted verifier.
const json=(status,body)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const publicErrors=new Map([["CORRECTION_REVISION_CONFLICT",409],["CORRECTION_REPLAY_CONFLICT",409],["CORRECTION_USAGE_UNVERIFIED",422],["CORRECTION_NO_CHANGE",422],["CORRECTION_INVALID",400],["LIBRARY_FORM_INVALID",400]]);
export function createIsolatedCorrectionEndpoint({mode,enabled=false,authenticate,openPort,validateDefinition,now}){
 need(["isolated_test","isolated_anchor_test"].includes(mode),"CORRECTION_ISOLATION_REQUIRED");
 return async request=>{
  if(enabled!==true)return json(503,{error:"CORRECTION_DISABLED"});
  const pathname=new URL(request.url).pathname;
  if(request.method!=="POST"||!["/isolated/correction/read","/isolated/correction/write","/isolated/correction/list-native","/isolated/correction/read-mixed"].includes(pathname))return json(404,{error:"NOT_FOUND"});
  const match=/^Bearer ([^\s]{1,8192})$/.exec(request.headers.get("authorization")??"");
  if(!match)return json(401,{error:"AUTH_REQUIRED"});
  let uid;
  try{uid=await authenticate(match[1]);need(id(uid));}catch{return json(401,{error:"AUTH_REQUIRED"});}
  let body;
  try{need((request.headers.get("content-type")??"").split(";")[0].trim()==="application/json");const raw=await request.text();need(raw.length<=8192);body=JSON.parse(raw);
   need(pathname.endsWith("/list-native")||pathname.endsWith("/read-mixed")?exact(body,[]):pathname.endsWith("/read")?exact(body,["purchaseId"]):exact(body,["purchaseId","operationId","expectedRevision","changes","reason","confirmed"]));
   if(!pathname.endsWith("/list-native")&&!pathname.endsWith("/read-mixed"))need(id(body.purchaseId));
  }catch{return json(400,{error:"CORRECTION_REQUEST_INVALID"});}
  try{
   const port=await openPort(uid);need(port?.mode===mode,"CORRECTION_ISOLATION_REQUIRED");
   if(pathname.endsWith("/list-native"))return json(200,await port.listNative());
   if(pathname.endsWith("/read-mixed"))return json(200,await port.readMixed());
   const service=(mode==="isolated_anchor_test"?createIsolatedAnchoredCorrectionService:createIsolatedPurchaseCorrectionService)({port,validateAudit:r=>validateDefinition("AuditEvent",r),now});
   if(pathname.endsWith("/read"))return json(200,await service.readProjection(body.purchaseId));
   const result=await service.correct(body);
   // The client receives the exact event receipt but no owner identity/hash.
   const {purchaseId,operationId,revision,after,reason,occurredAt}=result.event;
   return json(200,{replayed:result.replayed,event:{purchaseId,operationId,revision,after,reason,occurredAt},view:{purchaseId:result.view.purchaseId,revision:result.view.revision}});
  }catch(error){const code=error?.message,status=publicErrors.get(code);if(status)return json(status,{error:code});if(["ABORTED","FAILED_PRECONDITION"].includes(error?.status))return json(409,{error:"CORRECTION_TRANSACTION_RETRY_REQUIRED"});return json(403,{error:"CORRECTION_UNAVAILABLE"});}
 };
}
