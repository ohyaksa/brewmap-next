// Defense-in-depth commit boundary for the isolated B purchase composition.
// No live transport, IAM change, schema registration or production activation.
import {createHash} from "node:crypto";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {decode} from "./purchase-correction-library-custody-candidate.mjs";
import {requireAccountRecordScope} from "./account-record-scope.mjs";
import {correctionAnchorId,verifyCorrectionAnchor} from "./purchase-correction-integrity-candidate.mjs";
import {correctionAction,mapCorrectionAudit} from "./purchase-correction-audit-candidate.mjs";
import {purchaseRecords} from "./owner-library-form-mapping.mjs";
const root="projects/brewmap-next/databases/(default)/documents/";
const need=(v)=>{if(!v)throw Error("PURCHASE_COMMIT_SCOPE");};
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const hash=x=>createHash("sha256").update(canonicalJson(x),"utf8").digest("hex");
const plain=f=>Object.fromEntries(Object.entries(f).map(([k,v])=>[k,decode(v)]));
function index(writes,allowed){
 need(Array.isArray(writes)&&writes.length===Object.keys(allowed).length);
 const result=new Map();
 for(const w of writes){
  need(exact(w,["update","currentDocument"])&&exact(w.update,["name","fields"])&&typeof w.update.name==="string"&&w.update.name.startsWith(root)&&w.update.fields&&typeof w.update.fields==="object"&&!Array.isArray(w.update.fields));
  const parts=w.update.name.slice(root.length).split("/"),[collection,key]=parts;
  need(parts.length===2&&Object.hasOwn(allowed,collection)&&id(key)&&!result.has(collection));
  const row=plain(w.update.fields);need(row[allowed[collection]]===key);
  result.set(collection,{row,key,pre:w.currentDocument});
 }
 return result;
}
const headKeys=["format","id","ownerUserId","purchaseId","originalHash","revision","headHash"];
function checkHead(head,owner,purchase){
 need(exact(head,headKeys)&&head.format==="BM-PC-HEAD-1"&&head.id===correctionAnchorId(owner,purchase)&&head.ownerUserId===owner&&head.purchaseId===purchase&&hex(head.originalHash)&&hex(head.headHash)&&Number.isSafeInteger(head.revision)&&head.revision>=0&&head.revision<=100);
}
const createOnly=w=>need(same(w.pre,{exists:false}));
export async function assertIsolatedPurchaseCommitScope({kind,ownerUserId:owner,writes,validateDefinition,tx,createArgs}){
 need(["read","correct","create"].includes(kind)&&Array.isArray(writes));
 if(writes.length===0)return; // read-only or exact replay; domain service proves replay
 need(kind!=="read"&&id(owner)&&typeof validateDefinition==="function"&&typeof tx?.getDocument==="function");
 if(kind==="correct"){
  const rows=index(writes,{audit_events:"audit_event_id",isolated_correction_heads:"id"}),a=rows.get("audit_events"),h=rows.get("isolated_correction_heads"),r=a.row;
  createOnly(a);
  need(validateDefinition("AuditEvent",r)===true&&r.action===correctionAction&&r.entity_type==="PurchaseRecord"&&r.actor_id===null&&r.owner_user_id===owner&&id(r.entity_id));
  const event={ownerUserId:owner,purchaseId:r.entity_id,operationId:r.operation_id,revision:r.correction_revision,previousHash:r.previous_hash,before:r.before_snapshot,after:r.after_snapshot,reason:r.change_reason,occurredAt:r.occurred_at};
  need(same(mapCorrectionAudit(event),r));
  checkHead(h.row,owner,r.entity_id);
  need(exact(h.pre,["updateTime"])&&typeof h.pre.updateTime==="string"&&Number.isFinite(Date.parse(h.pre.updateTime)));
  const current=await tx.getDocument({documentPath:"isolated_correction_heads/"+h.key});
  need(current?.name===root+"isolated_correction_heads/"+h.key&&current.updateTime===h.pre.updateTime);
  const prior=plain(current.fields);checkHead(prior,owner,r.entity_id);
  need(h.row.revision===prior.revision+1&&event.revision===h.row.revision&&event.previousHash===prior.headHash&&h.row.originalHash===prior.originalHash&&h.row.headHash===hash(event));
 }else{
  const rows=index(writes,{vendors:"vendor_id",vendor_products:"vendor_product_id",purchase_records:"purchase_record_id",isolated_correction_heads:"id"});
  for(const w of rows.values())createOnly(w);
  const record=rows.get("purchase_records").row,vendor=rows.get("vendors").row,product=rows.get("vendor_products").row,head=rows.get("isolated_correction_heads").row;
  need(createArgs&&validateDefinition("PurchaseRecord",record)===true&&validateDefinition("Vendor",vendor)===true&&validateDefinition("VendorProduct",product)===true);
  const expected=purchaseRecords({owner,operationId:createArgs.operationId,input:createArgs.input,createdAt:record.created_at,accountOwned:true});
  need(same(record,expected.purchase)&&same(vendor,expected.vendor)&&same(product,expected.product));
  checkHead(head,owner,record.purchase_record_id);
  verifyCorrectionAnchor({record,vendor,product,verifiedOwnerUserId:owner},{complete:true,rows:[]},head);
 }
}
// Buffer the inner service writes until the independent route-bound scope
// check succeeds. The underlying transaction still performs the actual CAS.
export function createIsolatedPurchaseCommitGuard({client,uid,kind,resolveAccountRecordScope,validateDefinition,createArgs}){
 need(typeof client?.runTransaction==="function"&&["read","correct","create"].includes(kind));
 return {runTransaction:work=>client.runTransaction(async tx=>{
  const staged=[],owner=kind==="read"?null:requireAccountRecordScope(await resolveAccountRecordScope({tx,authUid:uid}),uid).ownerUserId;
  const result=await work({getDocument:x=>tx.getDocument(x),runQuery:x=>tx.runQuery(x),stageWrite:w=>{need(kind!=="read"&&staged.length<4);staged.push(structuredClone(w));}});
  await assertIsolatedPurchaseCommitScope({kind,ownerUserId:owner,writes:staged,validateDefinition,tx,createArgs});
  for(const w of staged)tx.stageWrite(w);
  return result;
 })};
}
