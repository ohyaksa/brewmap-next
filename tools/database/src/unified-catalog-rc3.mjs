// Full RC3 catalog integration dry-run. No write authority or production locator.
import {mapBeanCandidate,mapRecipeCandidate} from "./legacy-catalog-rc1.mjs";
import {reconcileLegacyCatalog} from "./catalog-reference-rc1.mjs";
import {mapVendorCatalogRc3,CATALOG_REVIEW_ID_FIELDS as IDS} from "./vendor-catalog-rc3.mjs";
import {validateNewRecordRc3} from "./bm-sdb-rc3-business-validator.mjs";
import {createHash} from "node:crypto";
const copy=x=>JSON.parse(JSON.stringify(x));
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const hash=x=>createHash("sha256").update(JSON.stringify(canonical(x))).digest("hex");
const requireTrue=(x,c)=>{if(!x)throw Error(c);};
const scope={access_scope:"catalog",owner_actor_id:null};
function index(rows,key){const m=new Map();for(const r of rows){requireTrue(typeof r[key]==="string"&&r[key].length&&!m.has(r[key]),"CATALOG_ID_COLLISION:"+key);m.set(r[key],r);}return m;}
export function mapUnifiedCatalogRc3(input,validateItem){
 requireTrue(typeof validateItem==="function","VALIDATOR_REQUIRED");
 const {fixture,crosswalk,referenceIndex,cleverReference,cleverDerived,createdAt}=input;
 const before=hash(input);
 const check=(col,r)=>validateItem(col,r)===true?[]:["SCHEMA_INVALID"];
 const reconciliation=reconcileLegacyCatalog({fixture,crosswalk,referenceIndex,createdAt,validateItem:check});
 requireTrue(reconciliation.schemaReadyCount===112&&reconciliation.writeCount===0,"LEGACY_RECONCILIATION_FAILED");
 const vendor=mapVendorCatalogRc3(input),collections=copy(vendor.collections);
 const oldBeans=index(crosswalk.beans,"legacy_id"),oldRecipes=index(crosswalk.recipes,"legacy_recipe_id"),oldPairs=index(crosswalk.derived,"candidate_id");
 const identities=[];
 for(const [key,raw] of Object.entries(fixture.beans)){
  const link=oldBeans.get(key);
  // Reuse only the existing REVIEW registry ID; do not create a second identity or update production.
  collections.bean_masters.push({...mapBeanCandidate(raw,{source:fixture.source,createdAt}),bean_id:link.candidate_bean_id,source_evidence_refs:copy(link.source_evidence_refs),...scope});
  identities.push({active_profile_id:key,candidate_bean_id:link.candidate_bean_id,disposition:"REUSE_REVIEW_REGISTRY_ID",production_identity_verified:false});
 }
 for(const l of vendor.links.filter(x=>x.candidate_bean_id))identities.push({active_profile_id:l.active_profile_id,candidate_bean_id:l.candidate_bean_id,disposition:"INDEPENDENT_REVIEW_ID",production_identity_verified:false});
 const beanLinks=index(identities,"active_profile_id");
 const unresolvedSources=[];
 function legacyRecipe(raw,pair=null){
  const link=oldRecipes.get(raw.id),bean=pair?fixture.beans[pair.beanProfileId]:null;
  requireTrue(link&&(!pair||oldPairs.has(pair.id)),"LEGACY_RECIPE_LINK_MISSING");
  const mapped=mapRecipeCandidate(raw,{source:fixture.source,kind:pair?"derived":"original",bean,dripper:pair?.dripperId??null});
  const ids=pair?oldPairs.get(pair.id).candidate_device_ids:link.candidate_device_ids;
  const app={...mapped.recipe.applicability_scope,device_candidates:copy(ids),...(pair?{candidate_bean_id:beanLinks.get(pair.beanProfileId).candidate_bean_id,active_bean_profile_id:pair.beanProfileId}:{})};
  const refs=[...new Set(link.source_matches.flatMap(x=>x.evidence_ids))];
  const r={...mapped.recipe,device_id:ids.length===1?ids[0]:null,applicability_scope:app,source_refs:refs,...scope};
  const v={...mapped.version,applicability_scope:copy(app)};
  for(const s of link.source_matches.filter(x=>x.evidence_ids.length===0))unresolvedSources.push({recipe_id:r.recipe_id,url:s.url,status:"unmatched"});
  collections.recipes.push(r);collections.recipe_versions.push(v);
 }
 for(const raw of [...fixture.dripperPresets,...fixture.baristaPresets])legacyRecipe(raw);
 for(const pair of fixture.pairs)legacyRecipe(fixture.dripperPresets.find(x=>x.id===pair.presetId),pair);
 for(const pack of [cleverReference,cleverDerived]){
  const versions=index(pack.recipe_versions,"recipe_version_id");
  for(const r of pack.recipes){
   const v=versions.get(r.current_version_id);requireTrue(v&&v.recipe_id===r.recipe_id,"CLEVER_VERSION_MISSING");
   const key=r.applicability_scope.legacy_bean_profile_id;
   const app={...r.applicability_scope,...(key?{active_bean_profile_id:key,candidate_bean_id:beanLinks.get(key)?.candidate_bean_id}:{})};
   requireTrue(!key||app.candidate_bean_id,"CLEVER_BEAN_MISSING");
   collections.recipes.push({...copy(r),applicability_scope:app});collections.recipe_versions.push({...copy(v),applicability_scope:copy(app)});
  }
 }
 const ix=Object.fromEntries(Object.entries(collections).map(([col,rows])=>[col,index(rows,IDS[col])]));
 const dev=index([...referenceIndex.brewing_devices,...cleverReference.brewing_devices],"device_id");
 const sources=index([...referenceIndex.sources,...cleverReference.sources,...collections.sources],"source_id");
 const evidence=index([...referenceIndex.source_evidence,...cleverReference.source_evidence,...collections.source_evidence],"evidence_id");
 for(const e of evidence.values())requireTrue(sources.has(e.source_id),"SOURCE_MISSING:"+e.evidence_id);
 for(const [col,rows] of Object.entries(collections))for(const r of rows){
  requireTrue(validateItem(col,r)===true,"SCHEMA_INVALID:"+col+"/"+r[IDS[col]]);
  requireTrue(validateNewRecordRc3(col,r,{trustedCatalogWriter:true}).length===0,"BUSINESS_INVALID:"+col+"/"+r[IDS[col]]);
  for(const ev of r.source_refs??r.source_evidence_refs??[])requireTrue(evidence.has(ev),"EVIDENCE_MISSING:"+ev);
 }
 const coverage={originalPourOver:0,derivedPourOver:0,originalClever:0,derivedClever:0};
 const byBean=new Map(identities.map(x=>[x.active_profile_id,{pourOver:0,clever:0}]));
 for(const r of collections.recipes){
  const v=ix.recipe_versions.get(r.current_version_id),a=r.applicability_scope,key=a.active_bean_profile_id;
  requireTrue(v&&v.recipe_id===r.recipe_id&&hash(v.applicability_scope)===hash(a)&&v.readiness_status==="reference_only"&&v.is_immutable===true&&v.pour_events.length===0&&r.catalog_status==="pending_review","RECIPE_CONTRACT_INVALID:"+r.recipe_id);
  if(r.device_id)requireTrue(dev.has(r.device_id),"DEVICE_MISSING");
  for(const did of a.device_candidates??[])requireTrue(dev.has(did),"DEVICE_CANDIDATE_MISSING");
  if(key){requireTrue(byBean.has(key)&&ix.bean_masters.has(a.candidate_bean_id)&&beanLinks.get(key).candidate_bean_id===a.candidate_bean_id,"BEAN_LINK_INVALID");if(a.candidate_vendor_product_id)requireTrue(ix.vendor_products.get(a.candidate_vendor_product_id)?.bean_id===a.candidate_bean_id&&a.legacy_reference_is_same_bean===false,"PRODUCT_LINK_INVALID");}
  if(a.parent_recipe_id)requireTrue(ix.recipes.has(a.parent_recipe_id),"PARENT_RECIPE_MISSING");
  if(v.data_provenance.parent_recipe_version_id)requireTrue(ix.recipe_versions.has(v.data_provenance.parent_recipe_version_id),"PARENT_VERSION_MISSING");
  if(v.data_provenance.reference_analog_recipe_version_id)requireTrue(ix.recipe_versions.has(v.data_provenance.reference_analog_recipe_version_id),"ANALOG_VERSION_MISSING");
  const clever=r.recipe_family==="clever_immersion_then_percolation";
  if(key){coverage[clever?"derivedClever":"derivedPourOver"]++;byBean.get(key)[clever?"clever":"pourOver"]++;}
  else coverage[clever?"originalClever":"originalPourOver"]++;
 }
 requireTrue(identities.length===30&&collections.bean_masters.length===30&&collections.recipes.length===411&&collections.recipe_versions.length===411&&JSON.stringify(coverage)===JSON.stringify({originalPourOver:16,derivedPourOver:90,originalClever:5,derivedClever:300}),"CATALOG_COVERAGE_INVALID");
 requireTrue([...byBean.values()].every(x=>x.pourOver===3&&x.clever===10),"PER_BEAN_COVERAGE_INVALID");
 for(const p of collections.vendor_products){requireTrue(ix.vendors.has(p.vendor_id)&&(!p.bean_id||ix.bean_masters.has(p.bean_id))&&p.coffee_lot_id===null,"PRODUCT_REFERENCE_INVALID");}
 const recordCount=Object.values(collections).reduce((n,r)=>n+r.length,0);
 requireTrue(recordCount===880&&hash(input)===before,"CATALOG_INPUT_OR_COUNT_INVALID");
 // Batch plan only: recipe/version pairs kept together. All records stay non-executable.
 // Before actual writes require a durable staging/publication gate and recovery manifest.
 const masterRows=Object.entries(collections).filter(([c])=>!["recipes","recipe_versions"].includes(c)).flatMap(([collection,rs])=>rs.map(r=>({collection,id:r[IDS[collection]]})));
 const pairs=collections.recipes.map(r=>[{collection:"recipes",id:r.recipe_id},{collection:"recipe_versions",id:r.current_version_id}]);
 const batches=[masterRows,...Array.from({length:Math.ceil(pairs.length/150)},(_,i)=>pairs.slice(i*150,(i+1)*150).flat())];
 requireTrue(batches.every(b=>b.length<=300)&&batches.flat().length===recordCount,"BATCH_PLAN_INVALID");
 return {contract:"BM-RC3-UNIFIED-CATALOG-REVIEW-1",status:"REVIEW_ONLY",writeCount:0,publicationReadyCount:0,executionReadyCount:0,recordCount,coverage,identities,perBean:Object.fromEntries(byBean),unresolvedSources,externalReferenceCounts:{devices:dev.size,sources:sources.size-collections.sources.length,evidence:evidence.size-collections.source_evidence.length},collections,batchPlan:batches.map((records,i)=>({batch:i+1,records,sha256:hash(records)})),sha256:hash(collections),sourceUnchanged:true};
}
