// Candidate-only catalog reference reconciliation. No persistence or authority.
// The source v1.1.2 is a review baseline, not the final v1.1.3/production registry.
import { runLegacyCatalogRc1 } from "./legacy-catalog-rc1.mjs";
function uniqueIndex(rows,key){
 if(!Array.isArray(rows))throw Error("REFERENCE_INDEX_INVALID");
 const map=new Map();
 for(const row of rows){
  const id=row?.[key];
  if(typeof id!=="string"||!id||map.has(id))throw Error("REFERENCE_ID_INVALID_OR_DUPLICATED:"+key);
  map.set(id,row);
 }
 return map;
}
function assert(condition,code){if(!condition)throw Error(code);}
const copy=x=>JSON.parse(JSON.stringify(x));
export function reconcileLegacyCatalog({fixture,referenceIndex,crosswalk,createdAt,validateItem}){
 assert(crosswalk?.status==="REVIEW_REQUIRED","CROSSWALK_NOT_REVIEW_ONLY");
 assert(referenceIndex?.source?.legacy_blob_sha===fixture?.source?.blob_sha&&crosswalk?.source?.legacy_blob_sha===fixture?.source?.blob_sha,"SOURCE_REVISION_MISMATCH");
 const beans=uniqueIndex(referenceIndex.bean_masters,"bean_id"),devices=uniqueIndex(referenceIndex.brewing_devices,"device_id"),sources=uniqueIndex(referenceIndex.sources,"source_id"),evidence=uniqueIndex(referenceIndex.source_evidence,"evidence_id"),priorRecipes=uniqueIndex(referenceIndex.recipes,"recipe_id");
 const beanLinks=uniqueIndex(crosswalk.beans,"legacy_id"),recipeLinks=uniqueIndex(crosswalk.recipes,"legacy_recipe_id"),derivedLinks=uniqueIndex(crosswalk.derived,"candidate_id");
 const rawRecipes=uniqueIndex([...fixture.dripperPresets,...fixture.baristaPresets],"id");
 assert(beanLinks.size===Object.keys(fixture.beans).length&&recipeLinks.size===rawRecipes.size&&derivedLinks.size===fixture.pairs.length,"CROSSWALK_COVERAGE_MISMATCH");
 const validateSourceLinks=(links,urls)=>{
  assert(Array.isArray(links),"SOURCE_LINKS_MISSING");
  const exact=new Set(urls.filter(Boolean)),seen=new Set();
  for(const l of links){
   assert(exact.has(l.url)&&!seen.has(l.url),"SOURCE_URL_NOT_EXACT");
   seen.add(l.url);
   const expected=[...sources.values()].filter(s=>s.url===l.url).map(s=>s.source_id).sort();
   assert(JSON.stringify([...l.source_ids].sort())===JSON.stringify(expected),"SOURCE_ID_MISMATCH");
   const expectedEvidence=[...evidence.values()].filter(e=>expected.includes(e.source_id)).map(e=>e.evidence_id).sort();
   assert(JSON.stringify([...l.evidence_ids].sort())===JSON.stringify(expectedEvidence),"SOURCE_EVIDENCE_MISMATCH");
  }
  assert(seen.size===exact.size,"SOURCE_URL_COVERAGE_MISMATCH");
 };
 const allowedDevices={bluebottle:["DEV-BLUE-BOTTLE-DRIPPER"],hario:["DEV-HARIO-V60-CLASSIC"],kalita:["DEV-KALITA-WAVE-155","DEV-KALITA-WAVE-185"],hario_switch:["DEV-HARIO-SWITCH"],special_solo_dripper_melodrip:[]};
 const validatedBeanLinks=[];
 for(const [id,raw] of Object.entries(fixture.beans)){
  const l=beanLinks.get(id),old=beans.get(id);
  assert(l?.candidate_bean_id===id&&old?.canonical_name===raw.name,"BEAN_IDENTITY_MISMATCH");
  assert(l.identity_status==="same_id_and_name_candidate","BEAN_IDENTITY_UNVERIFIED");
  assert(JSON.stringify(l.source_evidence_refs)===JSON.stringify(old.source_evidence_refs),"BEAN_EVIDENCE_REFERENCE_MISMATCH");
  for(const eid of l.source_evidence_refs??[])assert(evidence.has(eid),"BEAN_EVIDENCE_MISSING");
  validateSourceLinks(l.legacy_source_matches,raw.sourceUrls??[]);
  validatedBeanLinks.push({legacy_id:id,existing_candidate_bean_id:id,disposition:"REUSE_ID_REVIEW_FACTS",write_allowed:false});
 }
 const validatedRecipes=[];
 for(const [id,raw] of rawRecipes){
  const l=recipeLinks.get(id);
  assert(l&&l.execution_ready===false&&l.recipe_equivalence==="not_established","RECIPE_PUBLICATION_FORBIDDEN");
  let expected=allowedDevices[raw.dripper]??[];
  if(raw.dripper==="kalita"){
   const model=raw.dripperModel??"";
   if(/\b155\b/.test(model)&&!/\b185\b/.test(model))expected=["DEV-KALITA-WAVE-155"];
   if(/\b185\b/.test(model)&&!/\b155\b/.test(model))expected=["DEV-KALITA-WAVE-185"];
  }
  assert(JSON.stringify([...l.candidate_device_ids].sort())===JSON.stringify([...expected].sort()),"DEVICE_MODEL_CROSSWALK_MISMATCH");
  for(const did of expected)assert(devices.has(did),"DEVICE_ID_MISSING");
  assert(l.special_equipment===(raw.requiresSpecialEquipment===true),"SPECIAL_EQUIPMENT_MISMATCH");
  validateSourceLinks(l.source_matches,[raw.sourceUrl,raw.secondarySourceUrl,...(raw.sourceUrls??[])]);
  const evds=new Set(l.source_matches.flatMap(s=>s.evidence_ids));
  const overlap=[...priorRecipes.values()].filter(p=>p.source_refs?.some(eid=>evds.has(eid))).map(p=>p.recipe_id).sort();
  assert(JSON.stringify([...l.prior_recipe_ids_sharing_source].sort())===JSON.stringify(overlap),"PRIOR_RECIPE_EVIDENCE_MISMATCH");
  validatedRecipes.push({legacy_recipe_id:id,candidate_device_ids:copy(expected),candidate_evidence_ids:[...evds].sort(),prior_recipe_ids_sharing_source:overlap,disposition:"REVIEW_EQUIVALENCE_AND_FIELDS",selected_device_id:null,execution_ready:false,write_allowed:false});
 }
 const validatedDerived=[];
 for(const p of fixture.pairs){
  const l=derivedLinks.get(p.id),parent=recipeLinks.get(p.presetId);
  assert(l?.legacy_bean_id===p.beanProfileId&&l.candidate_bean_id===p.beanProfileId&&beans.has(p.beanProfileId)&&l.source_preset_id===p.presetId,"DERIVED_REFERENCE_MISMATCH");
  assert(JSON.stringify(l.candidate_device_ids)===JSON.stringify(parent.candidate_device_ids)&&l.execution_ready===false,"DERIVED_DEVICE_MISMATCH");
  validatedDerived.push({candidate_id:p.id,existing_candidate_bean_id:p.beanProfileId,source_preset_id:p.presetId,candidate_device_ids:copy(l.candidate_device_ids),execution_ready:false,write_allowed:false});
 }
 const migration=runLegacyCatalogRc1({fixture,createdAt,validateItem});
 assert(migration.rejectedCount===0&&migration.writeCount===0,"MIGRATION_SCHEMA_REJECTED");
 // Map candidate IDs to existing IDs for review only. Do not create a second BeanMaster,
 // replace an existing fact, or promote an old record on matching names/URLs alone.
 return {mode:"DRY_RUN_ONLY",status:"REVIEW_REQUIRED",schemaReadyCount:migration.readyForReviewCount,beanLinks:validatedBeanLinks,originalLinks:validatedRecipes,derivedLinks:validatedDerived,writeCount:0,publicationReadyCount:0,executionReadyCount:0,sourceFingerprint:migration.sourceFingerprint,sourceUnchanged:migration.sourceUnchanged};
}
