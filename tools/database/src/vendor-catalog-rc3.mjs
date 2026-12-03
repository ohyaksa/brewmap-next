// RC3 catalog review mapper. A recipe-profile key is not a verified BeanMaster ID.
import {mapRecipeCandidate} from "./legacy-catalog-rc1.mjs";
const copy=x=>JSON.parse(JSON.stringify(x));
const fail=code=>{throw Error(code);};
const requireTrue=(v,c)=>{if(!v)fail(c);};
const text=x=>typeof x==="string"&&x.trim()===x&&x.length>0;
const id=x=>text(x)&&/^[A-Za-z0-9_-]+$/.test(x);
const scope={access_scope:"catalog",owner_actor_id:null};
const beanId=k=>"BM-CAND-BEAN-"+k;
const productId=k=>"BM-CAND-PRODUCT-"+k;
const vendorId="BM-CAND-VENDOR-GDERO";
const sourceId="BM-CAND-SRC-GDERO-SNAPSHOT";
const idFields={sources:"source_id",source_evidence:"evidence_id",vendors:"vendor_id",bean_masters:"bean_id",vendor_products:"vendor_product_id",recipes:"recipe_id",recipe_versions:"recipe_version_id"};
const fv=(x,ev)=>({source:{value:x??null,status:x==null?"not_stated":"source_reported",unit:null,raw_text:x??null,evidence_refs:x==null?[]:[ev]},effective:{value:null,status:"not_yet_recorded",unit:null,policy_id:null}});
function unique(rows,field){const result=new Map();for(const r of rows){requireTrue(id(r[field])&&!result.has(r[field]),"DUPLICATE_OR_INVALID_ID:"+field);result.set(r[field],r);}return result;}
export function mapVendorCatalogRc3({preferred,additional,fixture,crosswalk,cleverG2,cleverAdditional,createdAt}){
 requireTrue(preferred?.products?.length===8&&additional?.products?.length===5&&additional.write_count===0,"PRODUCT_COVERAGE_INVALID");
 requireTrue(typeof createdAt==="string"&&Number.isFinite(Date.parse(createdAt)),"CREATED_AT_REQUIRED");
 const existing=Object.keys(fixture.beans);requireTrue(existing.length===24,"LEGACY_COVERAGE_INVALID");
 const list=[...preferred.products.map(p=>({...p,activeKey:p.legacyProfileId,analogKey:p.legacyProfileId==="yirgacheffe_g2"?"yirgacheffe":p.legacyProfileId,separate:p.legacyProfileId==="yirgacheffe_g2"})),...additional.products.map(p=>({...p,activeKey:p.id,analogKey:p.referenceProfileId,separate:true}))];
 unique(list,"activeKey");
 requireTrue(list.every(p=>p.vendor==="커피그대로"&&p.sameBeanMasterConfirmed===false&&p.lotVerified===false&&p.sellerRoastLevel===null&&existing.includes(p.analogKey)&&text(p.productName)),"PRODUCT_REFERENCE_INVALID");
 requireTrue(list.filter(p=>p.separate).length===6&&list.every(p=>p.separate?!existing.includes(p.activeKey):existing.includes(p.activeKey)),"IDENTITY_COLLISION");
 const collections={sources:[],source_evidence:[],vendors:[],bean_masters:[],vendor_products:[],recipes:[],recipe_versions:[]};
 // A captured internal catalog snapshot is the actual mapping input, not a fresh
 // verification of the seller's original workbook or current website.
 const snapshotUrl="https://app.notion.com/p/42ae5a4ced898165b4d4fd3111d4f122";
 collections.sources.push({source_id:sourceId,publisher:"BrewMap catalog review",title:"커피그대로 상품 카탈로그 검토 스냅샷",url:snapshotUrl,source_type:"catalog_snapshot",source_directness:"secondary_review_snapshot",source_grade:"S5",...scope});
 collections.vendors.push({vendor_id:vendorId,vendor_name:"커피그대로",status:"pending_review",source_evidence_refs:[],created_at:createdAt,...scope});
 const links=[];
 for(const p of list){
  const ev="BM-CAND-EVD-GDERO-"+p.activeKey;
  collections.source_evidence.push({evidence_id:ev,source_id:sourceId,evidence_scope:"vendor_product_review",captured_text:JSON.stringify({productName:p.productName,region:p.region,variety:p.variety,process:p.process,decaffeination:p.decaffeination??null,sourceCode:p.sourceCode,sourceBasis:p.sourceBasis??preferred.source.basis,reportedSourceUrl:p.sourceUrl??null,reportedWorkbookSha256:preferred.source.reported_sha256}),verification_status:"review_snapshot_not_independently_verified",source_grade:"S5",url:snapshotUrl,...scope});
  const candidate=p.separate?beanId(p.activeKey):null;
  if(candidate){
   const country=p.country??(p.activeKey==="yirgacheffe_g2"?"에티오피아":null);
   collections.bean_masters.push({bean_id:candidate,canonical_name:p.productName,origin:{country:fv(country,ev),region:fv(p.region,ev)},variety:p.variety?[fv(p.variety,ev)]:[],process:p.process?[fv(p.process,ev)]:[],verification_status:"vendor_reported_review_required",source_evidence_refs:[ev],created_at:createdAt,status:"pending_review",...scope});
  }
  // No automatic association of the seven preferred products to legacy beans.
  collections.vendor_products.push({vendor_product_id:productId(p.activeKey),vendor_id:vendorId,product_name:p.productName,bean_id:candidate,coffee_lot_id:null,seller_sku:null,roast_level:fv(null,ev),package_weight_g:fv(null,ev),product_status:"pending_review",source_evidence_refs:[ev],created_at:createdAt,...scope});
  links.push({active_profile_id:p.activeKey,analog_profile_id:p.analogKey,candidate_bean_id:candidate,candidate_product_id:productId(p.activeKey),source_evidence_id:ev,identity_confirmed:false,publication_allowed:false});
 }
 const separate=links.filter(l=>l.candidate_bean_id);
 const recipeLinks=unique(crosswalk.recipes,"legacy_recipe_id");
 const derivedLinks=unique(crosswalk.derived,"candidate_id");
 for(const l of separate){
  const analog=fixture.beans[l.analog_profile_id],p=list.find(p=>p.activeKey===l.active_profile_id);
  const pairs=fixture.pairs.filter(x=>x.beanProfileId===l.analog_profile_id);
  requireTrue(pairs.length===3,"ANALOG_COVERAGE_INVALID");
  for(const pair of pairs){
   const raw=fixture.dripperPresets.find(x=>x.id===pair.presetId),d=derivedLinks.get(pair.id),r=recipeLinks.get(pair.presetId);
   requireTrue(raw&&d&&r&&JSON.stringify(d.candidate_device_ids)===JSON.stringify(r.candidate_device_ids),"ANALOG_REFERENCE_INVALID");
   const mapped=mapRecipeCandidate(raw,{source:fixture.source,kind:"derived",bean:analog,dripper:pair.dripperId});
   const rid="BM-CAND-RECIPE-"+l.active_profile_id+"__"+pair.dripperId,vid=rid+"-V1";
   const app={active_bean_profile_id:l.active_profile_id,candidate_bean_id:l.candidate_bean_id,candidate_vendor_product_id:l.candidate_product_id,legacy_bean_profile_id:l.analog_profile_id,legacy_reference_is_same_bean:false,device_candidates:copy(d.candidate_device_ids)};
   const refs=[...new Set([l.source_evidence_id,...r.source_matches.flatMap(x=>x.evidence_ids)])];
   collections.recipes.push({...mapped.recipe,recipe_id:rid,recipe_name:p.productName+" × "+pair.dripperId,device_id:d.candidate_device_ids.length===1?d.candidate_device_ids[0]:null,applicability_scope:app,source_refs:refs,current_version_id:vid,...scope});
   collections.recipe_versions.push({...mapped.version,recipe_id:rid,recipe_version_id:vid,applicability_scope:copy(app),data_provenance:{...mapped.version.data_provenance,derivation_basis:"analog_numeric_starting_point_only",source_preset_id:raw.id,analog_source_candidate_id:pair.id,legacy_kind:"analog_reference",legacy_id:pair.id},readiness_status:"reference_only"});
  }
 }
 for(const pack of [cleverG2,cleverAdditional]){
  const versions=unique(pack.recipe_versions,"recipe_version_id");
  for(const r of pack.recipes){
   const v=versions.get(r.current_version_id),l=separate.find(x=>x.active_profile_id===r.applicability_scope.active_bean_profile_id);
   requireTrue(v&&l&&v.recipe_id===r.recipe_id&&r.catalog_status==="pending_review"&&v.readiness_status==="reference_only"&&v.data_provenance.not_validated===true&&v.data_provenance.legacy_tasting_notes.length===0,"CLEVER_REFERENCE_INVALID");
   const app={...r.applicability_scope,candidate_bean_id:l.candidate_bean_id,candidate_vendor_product_id:l.candidate_product_id};
   collections.recipes.push({...copy(r),applicability_scope:app,source_refs:[...new Set([...r.source_refs,l.source_evidence_id])],...scope});
   collections.recipe_versions.push({...copy(v),applicability_scope:copy(app)});
  }
 }
 requireTrue(collections.recipes.length===78&&collections.recipe_versions.length===78,"RECIPE_COVERAGE_INVALID");
 for(const [col,rows] of Object.entries(collections))unique(rows,idFields[col]);
 return {contract:"BM-RC3-GDERO-CATALOG-REVIEW-1",status:"REVIEW_ONLY",writeCount:0,publicationReadyCount:0,executionReadyCount:0,links,collections};
}
export const CATALOG_REVIEW_ID_FIELDS=Object.freeze(idFields);
