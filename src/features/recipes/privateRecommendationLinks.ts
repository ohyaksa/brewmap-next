// Private review links are loaded locally by the signed-in user. The returned
// history records MUST come from the verified owner-scoped endpoint. A link
// cannot supply a rating, mass, canonical bean/device ID or execution authority.
import type {HistoryRecord} from "../brewlog/BrewLogPage";
import type {ReviewedConditionLink} from "./recommendationCandidates";
import type {Component} from "./recipeSimilarity";
export const COLOMBIA_RECORDED_KEY="recorded:colombia_supremo";
const KOKE="legacy:ethiopia_koke_honey";
const hash=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const object=(v:unknown):Record<string,unknown>|null=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
type BoundHistory=HistoryRecord&{source_document_sha256?:string;record_content_sha256?:string;content:HistoryRecord["content"]&{source_record_key?:string}};
export function bindPrivateReviewLinks(value:unknown,records:readonly HistoryRecord[]){
 const p=object(value);
 if(!p||!["BM-HISTORY-LABEL-LINK-0.1.0-review","BM-HISTORY-LABEL-LINK-0.2.0-review"].includes(String(p.version))||p.status!=="PRIVATE_REVIEW_ONLY"||p.owner_actor_id!==null||!hash(p.source_document_sha256)||!Array.isArray(p.links)||p.links.length>100)throw Error("INVALID_LINK_PACKAGE");
 const confirmation=object(p.identity_confirmation);
 const aliasConfirmed=p.version==="BM-HISTORY-LABEL-LINK-0.2.0-review"&&confirmation?.decision_id==="BM-NEXT-ROOM200-KOKE-ALIAS-20261203"&&confirmation.source==="user_confirmation"&&confirmation.seller==="커피그대로"&&confirmation.product_name==="에티오피아 코케 허니"&&confirmation.scope==="this_private_history_only"&&confirmation.purchase_or_lot_verified===false;
 const sourceHash=p.source_document_sha256;
 const byKey=new Map<string,BoundHistory>();
 for(const r of records as readonly BoundHistory[]){
  if(r.source_document_sha256!==sourceHash)continue;
  const key=r.content.source_record_key;
  if(typeof key!=="string"||!hash(r.record_content_sha256)||byKey.has(key))throw Error("HISTORY_IDENTITY_UNVERIFIED");
  byKey.set(key,r);
 }
 const links=new Map<string,ReviewedConditionLink>(),keys=new Set<string>();let matched=0;
 for(const raw of p.links){
  const e=object(raw),key=e?.source_record_key;
  if(!e||typeof key!=="string"||!hash(e.record_content_sha256)||keys.has(key))throw Error("INVALID_LINK_ENTRY");
  keys.add(key);
  const r=byKey.get(key);if(!r)continue;
  if(r.record_content_sha256!==e.record_content_sha256)throw Error("LINK_CONTENT_HASH_MISMATCH");
  matched++;
  if(e.status!=="LABEL_REFERENCE_REVIEW_READY")continue;
  const c=r.content,dose=c.dose.value,k=c.components_recorded.koke_g,co=c.components_recorded.colombia_g;
  const device=({"Blue Bottle":"bluebottle","HARIO V60":"hario","HARIO V60 플라스틱":"hario"} as Record<string,string>)[c.device_label_raw??""];
  if(!device||device!==e.device_family||e.bean_label_raw!==c.bean_label_raw||e.device_label_raw!==c.device_label_raw||c.dose.unit!=="g"||typeof dose!=="number"||!Number.isFinite(dose)||dose<=0)throw Error("LINK_CONDITION_MISMATCH");
  let expected:Component[];
  if(c.bean_label_raw==="코케 허니"&&k===dose&&co===null)expected=[{beanKey:KOKE,ratioBp:10000}];
  // User-confirmed alias for this private review package only. Do not populate
  // missing component measurements or treat the label as lot verification.
  else if(aliasConfirmed&&c.bean_label_raw==="코케/코체레"&&k===null&&co===null&&e.composition_basis==="user_confirmed_alias_single_label_total_dose")expected=[{beanKey:KOKE,ratioBp:10000}];
  else if(c.bean_label_raw==="코케 허니 + 콜롬비아 슈프리모"&&typeof k==="number"&&typeof co==="number"&&Number.isFinite(k)&&Number.isFinite(co)&&k>0&&co>0&&Math.abs(k+co-dose)<1e-8){
   const bp=Math.round(k/dose*10000);if(bp<=0||bp>=10000)throw Error("INVALID_BLEND");expected=[{beanKey:KOKE,ratioBp:bp},{beanKey:COLOMBIA_RECORDED_KEY,ratioBp:10000-bp}];
  }else throw Error("LINK_COMPOSITION_UNVERIFIED");
  if(!Array.isArray(e.components)||e.components.length!==expected.length||!expected.every((x,i)=>{const y=object((e.components as unknown[])[i]);return y?.beanKey===x.beanKey&&y.ratioBp===x.ratioBp;}))throw Error("LINK_COMPOSITION_MISMATCH");
  if(links.has(r.historical_brew_id))throw Error("DUPLICATE_HISTORY_ID");
  links.set(r.historical_brew_id,{recordId:r.historical_brew_id,beanScope:{kind:"exact",components:expected},deviceFamily:device,compatibility:"family_reference"});
 }
 if(!matched)throw Error("NO_MATCHING_PRIVATE_HISTORY");
 return {links,matched,ready:links.size};
}
