// Personal library backup rehearsal with verified legacy record references. No auth credential export,
// legacy account migration, live endpoint, file destination or restore writer.
import {requireAccountRecordScope,accountOwnsRecord} from "./account-record-scope.mjs";
import {createBackupPackage,verifyBackupPackage} from "./backup-package.js";
import {createHash} from "node:crypto";
import {canonicalJson} from "../../brewiq/recipe-value.js";
import {hashNormalizedInput,INPUT_CANONICALIZATION_VERSION} from "./calculation-input-review.mjs";
import {historicalContentHash,historicalRecordId} from "./historical-brew-import-rc2.mjs";
import {decode,createIsolatedLibraryCustody,reviewIsolatedLibraryCustody} from "./purchase-correction-library-custody-candidate.mjs";
import {cutoverProvenanceId,createIsolatedCutoverTransaction} from "./purchase-correction-cutover-transaction-candidate.mjs";
const ROOT="projects/brewmap-next/databases/(default)/documents/";
const need=(x,code="PERSONAL_BACKUP_INVALID")=>{if(!x)throw Error(code);};
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const specs={
 bean_masters:["bean_id","BeanMaster",true],coffee_lots:["coffee_lot_id","CoffeeLot",true],vendors:["vendor_id","Vendor",true],
 vendor_products:["vendor_product_id","VendorProduct",true],vendor_product_profile_versions:["vendor_product_profile_version_id","VendorProductProfileVersion",true],
 sources:["source_id","Source",true],source_evidence:["evidence_id","SourceEvidence",true],roast_batches:["roast_batch_id","RoastBatch",true],
 purchase_records:["purchase_record_id","PurchaseRecord",false],recipes:["recipe_id","Recipe",true],recipe_versions:["recipe_version_id","RecipeVersion",false],
 audit_events:["audit_event_id","AuditEvent",false],brew_sessions:["brew_session_id","BrewSession",false],extraction_measurements:["measurement_id","ExtractionMeasurement",false],
 isolated_correction_heads:["id",null,false],
 isolated_correction_cutovers:["id",null,false]
};
const names=Object.keys(specs);
const preSpecs={...specs,tasting_evaluations:["evaluation_id","TastingEvaluation",false],
 default_value_policies:["policy_id","collection:default_value_policies",false],parameter_definitions:["parameter_id","ParameterDefinition",false],
 vendor_grade_scheme_versions:["vendor_grade_scheme_version_id","VendorGradeSchemeVersion",true],
 sources:["source_id","collection:sources",true],source_evidence:["evidence_id","collection:source_evidence",true],
 recipes:["recipe_id","collection:recipes",true],recipe_versions:["recipe_version_id","collection:recipe_versions",false],
 brewing_devices:["device_id","collection:brewing_devices",false],grinders:["grinder_id","Grinder",false],
 grinder_conversion_profiles:["conversion_profile_id","GrinderConversionProfile",false],brew_guides:["brew_guide_id","BrewGuide",false],
 historical_brew_records:["historical_brew_id","HistoricalBrewRecord",true],brew_environment_snapshots:["environment_snapshot_id","BrewEnvironmentSnapshot",false],
 coffee_notes:["coffee_note_id","CoffeeNote",false],coffee_note_session_links:["coffee_note_session_link_id","CoffeeNoteSessionLink",false],
 blend_profile_families:["blend_profile_family_id","BlendProfileFamily",false],blend_profile_versions:["blend_profile_version_id","BlendProfileVersion",false],
 brewiq_calculation_requests:["request_id","BrewIQCalculationRequest",false],brewiq_calculation_input_snapshots:["calculation_input_snapshot_id","BrewIQCalculationInputSnapshot",false],
 brewiq_calculation_runs:["calculation_run_id","BrewIQCalculationRun",false],
 prediction_snapshots:["prediction_snapshot_id","PredictionSnapshot",false],recommendation_snapshots:["recommendation_snapshot_id","RecommendationSnapshot",false]};
const preChildren=new Set(["coffee_note_session_links","blend_profile_versions","brew_environment_snapshots"]);
const preReferenceKinds=new Set(["brewing_devices","grinders","grinder_conversion_profiles","brew_guides","default_value_policies","parameter_definitions"]);
const preReferenceKeys={
 default_value_policies:"policy_id version scope rule",
 parameter_definitions:"parameter_id label category data_type canonical_unit description default_edit_mode is_extensible allowed_values",
 brewing_devices:"device_id device_family device_name device_category manufacturer model size material dimensions_cm origin_country capacity_servings filter_family brew_method status",
 grinders:"grinder_id manufacturer model burr_type adjustment_scale setting_min setting_max setting_step calibration_profile status source_evidence_refs",
 grinder_conversion_profiles:"conversion_profile_id grinder_id version created_at source_evidence_refs native_grinder_scale conversion_method source_confidence rows anchors calibration_context",
 brew_guides:"brew_guide_id guide_name guide_type publisher source_id recipe_refs evidence_refs source_grade status version device_id applicability_scope published_at source_applicability device_compatibility"
};
const preReference=(c,r)=>preReferenceKinds.has(c)&&r&&Object.keys(r).every(k=>preReferenceKeys[c].split(" ").includes(k));
const calcCollections=new Set(["brewiq_calculation_requests","brewiq_calculation_input_snapshots","brewiq_calculation_runs","prediction_snapshots","recommendation_snapshots"]);
const preNames=Object.keys(preSpecs);
const outsidePreScope=Object.freeze({
 actors:"IDENTITY_MAPPING_EXTERNAL_NO_EXPORT",
 backup_manifests:"INDEPENDENT_CUSTODY_METADATA_EXTERNAL",
 recipe_import_batches:"OWNER_MAPPING_NOT_ESTABLISHED",
 recipe_search_snapshots:"OWNER_MAPPING_NOT_ESTABLISHED"
});
export function reviewPreCutoverCollectionScope({schemaCollections}){
 need(Array.isArray(schemaCollections)&&new Set(schemaCollections).size===schemaCollections.length&&schemaCollections.every(id),"PRE_CUTOVER_SCHEMA_SCOPE_INVALID");
 const declared=preNames.filter(c=>!c.startsWith("isolated_correction_"));
 const classified=[...declared,...Object.keys(outsidePreScope)].sort();
 need(canonicalJson([...schemaCollections].sort())===canonicalJson(classified),"PRE_CUTOVER_UNCLASSIFIED_COLLECTION");
 return {status:"PARTIAL_REVIEW_REQUIRED",declared:[...declared].sort(),outside:{...outsidePreScope},candidateOnly:preNames.filter(c=>c.startsWith("isolated_correction_"))};
}
const provenanceCollection="isolated_correction_cutovers";
const baseNames=names.filter(c=>c!==provenanceCollection);
const plain=fields=>Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,decode(v)]));
const catalogKinds=new Set(["bean_masters","coffee_lots","vendors","vendor_products","vendor_product_profile_versions","sources","source_evidence"]);
const legacyField=c=>c==="purchase_records"?"purchaser_actor_id":c==="audit_events"?"actor_id":c==="tasting_evaluations"?"evaluator_id":"owner_actor_id";
const catalog=(c,r,pre=false)=>pre&&preReference(c,r)||(catalogKinds.has(c)||pre&&c==="vendor_grade_scheme_versions")&&r.access_scope==="catalog"&&r.owner_actor_id===null&&!Object.hasOwn(r,"owner_user_id");
const calcRefFields={request_id:"brewiq_calculation_requests",calculation_input_snapshot_id:"brewiq_calculation_input_snapshots",calculation_run_id:"brewiq_calculation_runs",recommendation_snapshot_id:"recommendation_snapshots",prediction_snapshot_id:"prediction_snapshots"};
function nestedRefs(c,r,add){
 const isSession=c==="brew_sessions",isInput=c==="brewiq_calculation_input_snapshots";
 if(!isSession&&!isInput)return;
 const plan=isSession?r.plan_snapshot:r.normalized_input, lineage=isInput?plan?.verified_lineage:null;
 const component=x=>{add("bean_masters",x.bean_id,true);add("coffee_lots",x.coffee_lot_id);add("purchase_records",x.purchase_record_id);};
 if(isSession){
  add("bean_masters",plan?.selected_bean_id);
  add("recipe_versions",plan?.recipe_version_ref);
  for(const key of r.extraction_measurement_ids??[])add("extraction_measurements",key,true);
  for(const key of r.environment_snapshot_ids??[])add("brew_environment_snapshots",key,true);
  if(plan?.calculation_result_ref)for(const [k,kind] of Object.entries(calcRefFields))add(kind,plan.calculation_result_ref[k],!["recommendation_snapshot_id","prediction_snapshot_id"].includes(k));
 }
 if(lineage?.brew_type==="single")component(lineage);
 const blend=isSession?plan?.blend_snapshot:lineage?.blend_snapshot;
 if(blend!=null){
  need(Array.isArray(blend.components),"PRE_CUTOVER_NESTED_BLEND");
  add("blend_profile_versions",blend.blend_profile_version_id);
  for(const x of blend.components)component(x);
 }
 const recipe=plan?.verified_recipe_source;
 if(recipe){add("recipes",recipe.recipe_id);add("recipe_versions",recipe.recipe_version_id);add("historical_brew_records",recipe.historical_brew_id);}
}
function checkNested(c,r,maps){
 const isSession=c==="brew_sessions",isInput=c==="brewiq_calculation_input_snapshots";
 if(!isSession&&!isInput)return;
 const plan=isSession?r.plan_snapshot:r.normalized_input,lineage=isInput?plan?.verified_lineage:null;
 const component=x=>{
  need(maps.bean_masters.has(x.bean_id),"PRE_CUTOVER_NESTED_BEAN");
  if(x.coffee_lot_id!=null)need(maps.coffee_lots.get(x.coffee_lot_id)?.bean_id===x.bean_id,"PRE_CUTOVER_NESTED_LOT");
  if(x.purchase_record_id!=null){const p=maps.purchase_records.get(x.purchase_record_id);need(p&&p.bean_id===x.bean_id&&(p.coffee_lot_id??null)===(x.coffee_lot_id??null),"PRE_CUTOVER_NESTED_PURCHASE");}
 };
 if(lineage?.brew_type==="single")component(lineage);
 if(isSession&&r.bean_id!=null)component(r);
 const blend=isSession?plan?.blend_snapshot:lineage?.blend_snapshot;
 if(blend!=null){
  const xs=blend.components,seen=new Set();
  need(Array.isArray(xs)&&xs.length>=2&&xs.length<=3&&Number.isFinite(blend.total_dose_g)&&blend.total_dose_g>0,"PRE_CUTOVER_NESTED_BLEND");
  let ratio=0,dose=0;
  for(const x of xs){
   need(id(x.component_id)&&!seen.has(x.component_id)&&Number.isSafeInteger(x.applied_ratio_bp)&&x.applied_ratio_bp>0&&Number.isFinite(x.planned_dose_g)&&x.planned_dose_g>0&&Math.abs(x.planned_dose_g-blend.total_dose_g*x.applied_ratio_bp/10000)<=0.050000001,"PRE_CUTOVER_NESTED_BLEND");
   seen.add(x.component_id);ratio+=x.applied_ratio_bp;dose+=x.planned_dose_g;component(x);
  }
  need(ratio===10000&&Math.abs(dose-blend.total_dose_g)<1e-8,"PRE_CUTOVER_NESTED_BLEND_TOTAL");
 }
 const recipe=plan?.verified_recipe_source;
 if(recipe?.recipe_id&&recipe.recipe_version_id)need(maps.recipe_versions.get(recipe.recipe_version_id)?.recipe_id===recipe.recipe_id,"PRE_CUTOVER_NESTED_RECIPE");
 if(recipe?.kind==="recommended_private_history"||recipe?.historical_brew_id!=null){
  const h=maps.historical_brew_records.get(recipe.historical_brew_id);
  need(h&&recipe.kind==="recommended_private_history"&&recipe.candidate_id==="history:"+h.historical_brew_id&&recipe.source_revision===h.record_content_sha256&&recipe.source_document_sha256===h.source_document_sha256,"PRE_CUTOVER_HISTORY_SOURCE");
 }
 if(isInput&&r.canonicalization_version===INPUT_CANONICALIZATION_VERSION)need(hashNormalizedInput(plan)===r.input_hash,"PRE_CUTOVER_NESTED_INPUT_HASH");
 if(isSession){
  if(plan?.selected_bean_id!=null)need(plan.selected_bean_id===r.bean_id,"PRE_CUTOVER_NESTED_SELECTED_BEAN");
  if(plan?.recipe_version_ref!=null)need(plan.recipe_version_ref===r.recipe_version_id,"PRE_CUTOVER_NESTED_RECIPE");
  if(recipe?.recipe_version_id!=null)need(recipe.recipe_version_id===r.recipe_version_id,"PRE_CUTOVER_NESTED_RECIPE");
  for(const key of r.extraction_measurement_ids??[])need(maps.extraction_measurements.get(key)?.brew_session_id===r.brew_session_id,"PRE_CUTOVER_NESTED_MEASUREMENT");
  for(const key of r.environment_snapshot_ids??[])need(maps.brew_environment_snapshots.get(key)?.brew_session_id===r.brew_session_id,"PRE_CUTOVER_ENVIRONMENT_LINK");
  const ref=plan?.calculation_result_ref;
  if(ref){
   const input=maps.brewiq_calculation_input_snapshots.get(ref.calculation_input_snapshot_id);
   const request=maps.brewiq_calculation_requests.get(ref.request_id);
   need(input&&request&&request.calculation_input_snapshot_id===ref.calculation_input_snapshot_id,"PRE_CUTOVER_NESTED_CALC");
   for(const [k,kind] of Object.entries(calcRefFields)){
    if(ref[k]==null){need(["recommendation_snapshot_id","prediction_snapshot_id"].includes(k),"PRE_CUTOVER_NESTED_CALC");continue;}
    const x=maps[kind].get(ref[k]);
    need(x&&Object.hasOwn(x,"owner_user_id")===Object.hasOwn(r,"owner_user_id")&&x.request_id===ref.request_id&&x.calculation_input_snapshot_id===ref.calculation_input_snapshot_id,"PRE_CUTOVER_NESTED_CALC");
    for(const key of ["input_hash","input_revision_no"])if(kind!=="brewiq_calculation_requests")need(x[key]===ref[key],"PRE_CUTOVER_NESTED_CALC_HASH");
    if(["prediction_snapshots","recommendation_snapshots"].includes(kind))need(x.calculation_run_id===ref.calculation_run_id,"PRE_CUTOVER_NESTED_CALC_RUN");
   }
   const l=input.normalized_input?.verified_lineage;
   if(l){
    need(l.brew_type===r.brew_type,"PRE_CUTOVER_NESTED_LINEAGE");
    if(l.brew_type==="single")need(["bean_id","coffee_lot_id","purchase_record_id"].every(k=>(l[k]??null)===(r[k]??null)),"PRE_CUTOVER_NESTED_LINEAGE");
    if(l.brew_type==="blend")need(canonicalJson(l.blend_snapshot)===canonicalJson(blend),"PRE_CUTOVER_NESTED_LINEAGE");
   }
  }
 }
}
function references(c,r,pre=false){
 const out=[],add=(kind,key,required=false)=>{need(key==null?!required:id(key),"PERSONAL_BACKUP_REFERENCE_INVALID");if(key!=null)out.push([kind,key]);};
 if(["coffee_lots","vendor_products","roast_batches","purchase_records","brew_sessions"].includes(c)){add("bean_masters",r.bean_id,c==="coffee_lots");if(c!=="coffee_lots")add("coffee_lots",r.coffee_lot_id);}
 if(c==="vendor_products"||c==="purchase_records")add("vendors",r.vendor_id,true);
 if(["vendor_product_profile_versions","roast_batches","purchase_records"].includes(c))add("vendor_products",r.vendor_product_id,c==="vendor_product_profile_versions");
 if(c==="purchase_records"){add("vendor_product_profile_versions",r.vendor_product_profile_version_id);add("roast_batches",r.roast_batch_id);}
 if(c==="source_evidence")add("sources",r.source_id,true);
 if(c==="recipes"){add("recipe_versions",r.current_version_id,true);if(pre){for(const key of r.source_refs??[])add("source_evidence",key,true);}else need((r.source_refs??[]).length===0,"PERSONAL_BACKUP_RECIPE_SOURCE_PENDING");}
 if(c==="recipe_versions")add("recipes",r.recipe_id,true);
 if(c==="brew_sessions"){add("purchase_records",r.purchase_record_id);add("recipe_versions",r.recipe_version_id);if(pre)add("blend_profile_versions",r.blend_profile_version_id);else need(r.blend_profile_version_id==null,"PERSONAL_BACKUP_UNSUPPORTED_BLEND");}
 if(c==="extraction_measurements"){add("brew_sessions",r.brew_session_id,true);add("extraction_measurements",r.supersedes_measurement_id);}
 if(pre&&c==="extraction_measurements")add("tasting_evaluations",r.measurement_protocol?.evaluation_id);
 if(pre&&["tasting_evaluations","brew_environment_snapshots"].includes(c))add("brew_sessions",r.brew_session_id,true);
 if(pre&&c==="coffee_notes"){
  add("bean_masters",r.bean_id);add("coffee_lots",r.coffee_lot_id);add("purchase_records",r.purchase_record_id);add("blend_profile_versions",r.blend_profile_version_id);
 }
 if(pre&&c==="coffee_note_session_links"){add("coffee_notes",r.coffee_note_id,true);add("brew_sessions",r.brew_session_id,true);}
 if(pre&&c==="blend_profile_versions"){
  add("blend_profile_families",r.blend_profile_family_id,true);
  for(const x of r.components){add("bean_masters",x.bean_id,true);add("coffee_lots",x.coffee_lot_id);add("recipe_versions",x.input_recipe_version_id);}
  for(const k of r.input_recipe_version_refs??[])add("recipe_versions",k,true);
 }
 if(pre&&calcCollections.has(c)){
  if(c!=="brewiq_calculation_requests")add("brewiq_calculation_requests",r.request_id,c==="brewiq_calculation_input_snapshots"||c==="brewiq_calculation_runs");
  if(c!=="brewiq_calculation_input_snapshots")add("brewiq_calculation_input_snapshots",r.calculation_input_snapshot_id,c==="brewiq_calculation_requests"||c==="brewiq_calculation_runs");
  if(c==="prediction_snapshots"||c==="recommendation_snapshots")add("brewiq_calculation_runs",r.calculation_run_id);
  if(c==="prediction_snapshots"){add("recommendation_snapshots",r.recommendation_snapshot_id);add("brew_sessions",r.brew_session_id);add("recipe_versions",r.recipe_version_id);}
 }
 if(c==="audit_events"){need(r.action==="PURCHASE_CORRECTION_V1"&&r.actor_id===null,"PERSONAL_BACKUP_UNSUPPORTED_AUDIT");add("purchase_records",r.entity_id,true);}
 if(c==="isolated_correction_heads")add("purchase_records",r.purchaseId,true);
 if(c===provenanceCollection){
  for(const key of [...r.eligiblePurchaseIds,...r.unsupportedIds])add("purchase_records",key,true);
 }
 if(pre){
  const grind=x=>{if(x){add("grinders",x.grinder_id,true);add("grinder_conversion_profiles",x.conversion_profile_id);}};
  const devices=x=>{for(const key of x?.compatible_device_ids??[])add("brewing_devices",key,true);};
  if(c==="brew_sessions"){add("brewing_devices",r.device_id,true);add("grinders",r.grinder_id);grind(r.plan_snapshot?.grind_context);}
  if(c==="brewiq_calculation_input_snapshots"){add("brewing_devices",r.normalized_input?.device_id);grind(r.normalized_input?.grind_context);}
  if(c==="recipes"){add("brewing_devices",r.device_id);devices(r.device_compatibility);for(const key of r.brew_guide_ids??[])add("brew_guides",key,true);}
  if(c==="recipe_versions")grind(r.grind_context);
  if(c==="brew_guides"){
   add("sources",r.source_id,true);add("brewing_devices",r.device_id);devices(r.device_compatibility);
   for(const key of r.evidence_refs??[])add("source_evidence",key,true);
   // A guide may refer to public recipes outside the personal scope.
   // Their preservation is not claimed by this partial package.
  }
  if(c==="grinder_conversion_profiles")add("grinders",r.grinder_id,true);
  if(c==="vendor_grade_scheme_versions")add("vendors",r.vendor_id,true);
  // Only explicit typed field-value and parameter references; do not
  // reinterpret arbitrary labels, parameter names or raw user text as IDs.
  const walk=(v,depth=0)=>{
   need(depth<=40,"PRE_CUTOVER_REFERENCE_DEPTH");
   if(!v||typeof v!=="object")return;
   if(!Array.isArray(v)){
    if(v.source&&v.effective&&typeof v.source==="object"&&typeof v.effective==="object"&&Object.hasOwn(v.source,"value")&&Object.hasOwn(v.effective,"value")){
     add("default_value_policies",v.effective.policy_id);
     for(const part of [v.source,v.effective])for(const key of part.evidence_refs??[])add("source_evidence",key,true);
    }
    if(Object.hasOwn(v,"parameter_id")&&c!=="parameter_definitions")add("parameter_definitions",v.parameter_id,true);
   }
   for(const x of Object.values(v))walk(x,depth+1);
  };
  walk(r);
  nestedRefs(c,r,add);
 }
 for(const key of r.source_evidence_refs??[])add("source_evidence",key,true);
 return out;
}
function verifyScope(rows,scope,validateDefinition,pre=false){
 const owner=scope.ownerUserId,activeNames=pre?preNames:names,activeSpecs=pre?preSpecs:specs;
 // Older verified backup packages do not have a cutover collection. Keep
 // their exact bytes/receipt valid, but include provenance when it exists.
 need(rows&&baseNames.every(c=>Array.isArray(rows[c]))&&(!pre||preNames.filter(c=>c!==provenanceCollection).every(c=>Array.isArray(rows[c])))&&Object.keys(rows).every(c=>activeNames.includes(c))&&
  (!Object.hasOwn(rows,provenanceCollection)||Array.isArray(rows[provenanceCollection])),"PERSONAL_BACKUP_SCOPE_INVALID");
 const maps={};
 for(const c of activeNames){
  const [key,def,priv]=activeSpecs[c],m=new Map();
  const records=rows[c]??[];
  need(records.length<=500);
  for(const d of records){
   need(d&&Object.keys(d).length===2&&typeof d.relativePath==="string");
   const r=plain(d.fields),k=r[key];
   need(id(k)&&d.relativePath===c+"/"+k&&!m.has(k),"PERSONAL_BACKUP_DOCUMENT_INVALID");
   need(!def||validateDefinition(def,r)===true,"PERSONAL_BACKUP_SCHEMA_INVALID:"+c);
   if(c==="isolated_correction_heads")need(r.ownerUserId===owner);
   else if(c===provenanceCollection){
    const validIds=a=>Array.isArray(a)&&a.every(id)&&new Set(a).size===a.length;
    need(records.length===1&&r.id===cutoverProvenanceId(owner)&&r.ownerUserId===owner&&r.format==="BM-PC-CUTOVER-PROVENANCE-TEST-1"&&
     r.historicalAbsence==="NOT_ESTABLISHED"&&id(r.manifestId)&&/^[a-f0-9]{64}$/.test(r.receiptSha256)&&
     validIds(r.eligiblePurchaseIds)&&validIds(r.unsupportedIds)&&new Set([...r.eligiblePurchaseIds,...r.unsupportedIds]).size===r.eligiblePurchaseIds.length+r.unsupportedIds.length&&
     r.verifiedReadProof?.correctionRoutesDisabled===true&&r.verifiedReadProof?.sameReadSnapshot===true,"PERSONAL_BACKUP_CUTOVER_INVALID");
   }
   else if(pre&&preChildren.has(c))need(!Object.hasOwn(r,"owner_actor_id")&&!Object.hasOwn(r,"owner_user_id"),"PRE_CUTOVER_CHILD_SCOPE");
   else if(c==="recipe_versions"||c==="extraction_measurements")need(!Object.hasOwn(r,"owner_actor_id")&&(!Object.hasOwn(r,"owner_user_id")||r.owner_user_id===owner),"PERSONAL_BACKUP_FOREIGN_CHILD");
   else if(c==="audit_events")need(r.owner_user_id===owner&&r.actor_id===null&&!Object.hasOwn(r,"owner_actor_id"),"PERSONAL_BACKUP_UNSUPPORTED_AUDIT");
   else if(pre&&preReferenceKinds.has(c))need(preReference(c,r),"PRE_CUTOVER_REFERENCE_SCOPE");
   else need(catalog(c,r)||accountOwnsRecord(r,scope,{legacyField:legacyField(c),requirePrivate:priv}),"PERSONAL_BACKUP_FOREIGN_RECORD");
   m.set(k,r);
  }
  maps[c]=m;
 }
 const reachable=new Set(),visit=(c,k)=>{
  const tag=c+"/"+k;if(reachable.has(tag))return;
  const r=maps[c]?.get(k);need(r,"PERSONAL_BACKUP_EXTERNAL_OR_MISSING_REFERENCE");reachable.add(tag);
  for(const [kind,ref] of references(c,r,pre))visit(kind,ref);
 };
 for(const [c,m] of Object.entries(maps))for(const [k,r] of m){
  if(c==="recipe_versions"){need(maps.recipes.has(r.recipe_id)&&!catalog("recipes",maps.recipes.get(r.recipe_id)));}
  if(c==="extraction_measurements"){
   const session=maps.brew_sessions.get(r.brew_session_id);need(session&&accountOwnsRecord(session,scope,{requirePrivate:false}));
   need(Object.hasOwn(r,"owner_user_id")||scope.legacyRecordReferenceVerified&&session.owner_actor_id===scope.legacyRecordOwnerId&&!Object.hasOwn(session,"owner_user_id"),"PERSONAL_BACKUP_MEASUREMENT_OWNER_UNVERIFIED");
  }
  if(pre&&c==="historical_brew_records"){
   const ns=r.owner_user_id??r.owner_actor_id;
   need(r.record_origin==="historical_import"&&r.record_status==="historical"&&r.execution_eligible===false&&r.linked_brew_session_id===null&&r.hash_contract==="BM-HISTORICAL-CANONICAL-JSON-V1"&&r.recorded_date===r.content?.recorded_date&&historicalContentHash(r.content)===r.record_content_sha256&&historicalRecordId(ns,r.source_document_sha256,r.content.source_record_key)===r.historical_brew_id,"PRE_CUTOVER_HISTORY_INTEGRITY");
  }
  if(pre&&c==="brew_environment_snapshots")need(accountOwnsRecord(maps.brew_sessions.get(r.brew_session_id),scope,{requirePrivate:false}),"PRE_CUTOVER_ENVIRONMENT_OWNER");
  if(pre&&c==="coffee_note_session_links"){
   const note=maps.coffee_notes.get(r.coffee_note_id),session=maps.brew_sessions.get(r.brew_session_id);
   need(accountOwnsRecord(note,scope,{requirePrivate:false})&&accountOwnsRecord(session,scope,{requirePrivate:false}),"PRE_CUTOVER_NOTE_LINK_OWNER");
  }
  if(pre&&c==="blend_profile_versions"){
   const family=maps.blend_profile_families.get(r.blend_profile_family_id);
   need(accountOwnsRecord(family,scope,{requirePrivate:false})&&(!r.created_by_actor_id||scope.legacyRecordReferenceVerified&&r.created_by_actor_id===scope.legacyRecordOwnerId)&&r.components.reduce((sum,x)=>sum+x.ratio_bp,0)===10000,"PRE_CUTOVER_BLEND_SCOPE");
   for(const x of r.components)if(x.coffee_lot_id!=null)need(maps.coffee_lots.get(x.coffee_lot_id)?.bean_id===x.bean_id,"PRE_CUTOVER_BLEND_LOT");
  }
  if(pre&&calcCollections.has(c)){
   const request=c==="brewiq_calculation_requests"?r:maps.brewiq_calculation_requests.get(r.request_id);
   const input=c==="brewiq_calculation_input_snapshots"?r:maps.brewiq_calculation_input_snapshots.get(r.calculation_input_snapshot_id);
   const run=c==="brewiq_calculation_runs"?r:maps.brewiq_calculation_runs.get(r.calculation_run_id);
   if(r.request_id&&c!=="brewiq_calculation_requests")need(request&&Object.hasOwn(request,"owner_user_id")===Object.hasOwn(r,"owner_user_id"),"PRE_CUTOVER_CALC_OWNER");
   if(input&&request)need(input.request_id===request.request_id&&request.calculation_input_snapshot_id===input.calculation_input_snapshot_id,"PRE_CUTOVER_CALC_INPUT");
   if(input&&r.input_hash!==undefined)need(r.input_hash===input.input_hash&&r.input_revision_no===input.input_revision_no,"PRE_CUTOVER_CALC_HASH");
   if(run&&c!=="brewiq_calculation_runs")need(run.request_id===r.request_id&&run.calculation_input_snapshot_id===r.calculation_input_snapshot_id&&run.input_hash===r.input_hash&&run.input_revision_no===r.input_revision_no,"PRE_CUTOVER_CALC_RUN");
   if(c==="prediction_snapshots"&&r.recommendation_snapshot_id!=null){const rec=maps.recommendation_snapshots.get(r.recommendation_snapshot_id);need(rec&&rec.request_id===r.request_id&&rec.calculation_run_id===r.calculation_run_id,"PRE_CUTOVER_PREDICTION_LINK");}
  }
  if(pre&&c==="tasting_evaluations"){
   const session=maps.brew_sessions.get(r.brew_session_id);
   need(session&&accountOwnsRecord(session,scope,{requirePrivate:false})&&accountOwnsRecord(r,scope,{legacyField:"evaluator_id",requirePrivate:false})&&Object.hasOwn(r,"owner_user_id")===Object.hasOwn(session,"owner_user_id"),"PRE_CUTOVER_EVALUATION_OWNER");
  }
  if(pre&&c==="extraction_measurements"&&r.measurement_protocol?.evaluation_id!=null)need(maps.tasting_evaluations.get(r.measurement_protocol.evaluation_id)?.brew_session_id===r.brew_session_id,"PRE_CUTOVER_EVALUATION_LINK");
  if(pre){
   const g=c==="recipe_versions"?r.grind_context:c==="brew_sessions"?r.plan_snapshot?.grind_context:c==="brewiq_calculation_input_snapshots"?r.normalized_input?.grind_context:null;
   if(g?.conversion_profile_id!=null){const p=maps.grinder_conversion_profiles.get(g.conversion_profile_id);need(p&&p.grinder_id===g.grinder_id&&(g.conversion_profile_version==null||p.version===g.conversion_profile_version),"PRE_CUTOVER_GRIND_PROFILE_LINK");}
   checkNested(c,r,maps);
  }
  if(!catalog(c,r,pre))visit(c,k);
 }
 for(const [c,m] of Object.entries(maps))for(const [k,r] of m)if(catalog(c,r,pre))need(reachable.has(c+"/"+k),"PERSONAL_BACKUP_UNREFERENCED_CATALOG");
 for(const r of maps.recipes.values())need(maps.recipe_versions.get(r.current_version_id)?.recipe_id===r.recipe_id);
 for(const r of maps.purchase_records.values()){
  const product=maps.vendor_products.get(r.vendor_product_id),lot=maps.coffee_lots.get(r.coffee_lot_id),profile=maps.vendor_product_profile_versions.get(r.vendor_product_profile_version_id),roast=maps.roast_batches.get(r.roast_batch_id);
  need(!product||product.vendor_id===r.vendor_id&&product.bean_id===r.bean_id,"PERSONAL_BACKUP_PRODUCT_MISMATCH");
  need(!lot||lot.bean_id===r.bean_id);need(!profile||profile.vendor_product_id===r.vendor_product_id);
  need(!roast||roast.bean_id===r.bean_id&&roast.vendor_product_id===r.vendor_product_id);
 }
 for(const r of maps[provenanceCollection].values()){
  for(const purchaseId of r.eligiblePurchaseIds)need([...maps.isolated_correction_heads.values()].some(h=>h.purchaseId===purchaseId&&h.ownerUserId===owner),"PERSONAL_BACKUP_CUTOVER_HEAD_MISSING");
 }
}
export async function collectIsolatedPersonalLibrary({mode,client,uid,resolveAccountRecordScope,validateDefinition,createdAt,backupId}){
 need(mode==="isolated_personal_library_test"&&typeof client?.runTransaction==="function"&&typeof resolveAccountRecordScope==="function"&&typeof validateDefinition==="function","PERSONAL_BACKUP_ISOLATION_REQUIRED");
 const captured=(await client.runTransaction(async tx=>{
  const scope=requireAccountRecordScope(await resolveAccountRecordScope({tx,authUid:uid}),uid);
  const rows=await collectPersonalRows(tx,scope,validateDefinition,false);
  return {owner:scope.ownerUserId,backup:createBackupPackage({recordsByCollection:rows,schemaVersion:"RC4-native-test-only",createdAt,backupId})};
 })).result;
 const saved=createIsolatedLibraryCustody({mode:"isolated_library_custody_test",backup:captured.backup,expectedOwner:captured.owner,complete:true});
 return {...saved,owner:captured.owner};
}
async function collectPersonalRows(tx,scope,validateDefinition,pre){
  const owner=scope.ownerUserId,activeNames=pre?preNames:names,rows=Object.fromEntries(activeNames.map(c=>[c,[]]));
  const query=async(c,fieldPath,value)=>{
   const docs=await tx.runQuery({collectionId:c,structuredQuery:{from:[{collectionId:c}],where:{fieldFilter:{field:{fieldPath},op:"EQUAL",value:{stringValue:value}}},limit:101}});
   need(Array.isArray(docs)&&docs.length<=100,"PERSONAL_BACKUP_LIMIT");
   return docs.map(d=>{need(d.name?.startsWith(ROOT+c+"/")&&d.fields);return {relativePath:d.name.slice(ROOT.length),fields:d.fields};});
  };
  const seen=new Set();
  const append=(c,rs)=>{for(const row of rs){need(row.relativePath.startsWith(c+"/"));if(seen.has(row.relativePath)){
   const existing=rows[c].find(x=>x.relativePath===row.relativePath);need(JSON.stringify(existing.fields)===JSON.stringify(row.fields),"PERSONAL_BACKUP_DUPLICATE_CONFLICT");continue;
  }seen.add(row.relativePath);rows[c].push(row);need(rows[c].length<=500,"PERSONAL_BACKUP_LIMIT");}};
  for(const c of activeNames)if(c!=="recipe_versions"&&!(pre&&(preChildren.has(c)||preReferenceKinds.has(c)))){
   append(c,await query(c,["isolated_correction_heads",provenanceCollection].includes(c)?"ownerUserId":"owner_user_id",owner));
   if(scope.legacyRecordOwnerId!==null&&!["isolated_correction_heads",provenanceCollection,"extraction_measurements"].includes(c))append(c,await query(c,legacyField(c),scope.legacyRecordOwnerId));
  }
  for(const r of rows.recipes)append("recipe_versions",await query("recipe_versions","recipe_id",plain(r.fields).recipe_id));
  if(pre){
   for(const r of rows.coffee_notes)append("coffee_note_session_links",await query("coffee_note_session_links","coffee_note_id",plain(r.fields).coffee_note_id));
   for(const r of rows.blend_profile_families)append("blend_profile_versions",await query("blend_profile_versions","blend_profile_family_id",plain(r.fields).blend_profile_family_id));
   for(const r of rows.brewiq_calculation_requests){
    const requestId=plain(r.fields).request_id;
    for(const c of calcCollections)if(c!=="brewiq_calculation_requests")append(c,await query(c,"request_id",requestId));
   }
  }
  for(const r of rows.brew_sessions){
   append("extraction_measurements",await query("extraction_measurements","brew_session_id",plain(r.fields).brew_session_id));
   if(pre){
    append("tasting_evaluations",await query("tasting_evaluations","brew_session_id",plain(r.fields).brew_session_id));
    append("brew_environment_snapshots",await query("brew_environment_snapshots","brew_session_id",plain(r.fields).brew_session_id));
    append("coffee_note_session_links",await query("coffee_note_session_links","brew_session_id",plain(r.fields).brew_session_id));
    append("prediction_snapshots",await query("prediction_snapshots","brew_session_id",plain(r.fields).brew_session_id));
   }
  }
  // Only follow references from collected personal rows. Never enumerate or
  // export the whole catalog; foreign private references stop the export.
  const expanded=new Set();
  const expand=async(c,row)=>{
   if(expanded.has(row.relativePath))return;expanded.add(row.relativePath);
   const r=plain(row.fields);
   for(const [kind,key] of references(c,r,pre)){
    const path=kind+"/"+key;
    let found=rows[kind].find(x=>x.relativePath===path);
    if(!found){
     need(catalogKinds.has(kind)||pre&&preReferenceKinds.has(kind),"PERSONAL_BACKUP_EXTERNAL_OR_MISSING_REFERENCE");
     const d=await tx.getDocument({documentPath:path});
     need(d?.name===ROOT+path&&catalog(kind,plain(d.fields),pre),"PERSONAL_BACKUP_FOREIGN_REFERENCE");
     found={relativePath:path,fields:d.fields};append(kind,[found]);
    }
    await expand(kind,found);
   }
  };
  for(const c of activeNames)for(const row of rows[c])await expand(c,row);
  for(const c of activeNames)rows[c].sort((a,b)=>a.relativePath<b.relativePath?-1:a.relativePath>b.relativePath?1:0);
  verifyScope(rows,scope,validateDefinition,pre);
  // No empty extra field on an older account: keep its existing backup
  // representation compatible, including deterministic independent receipts.
  if(rows[provenanceCollection].length===0)delete rows[provenanceCollection];
  return rows;
}
export function reviewIsolatedPersonalLibrary({mode,bytes,trustedReceipt,expectedOwner,verifiedScope,authenticatedUid,validateDefinition}){
 need(mode==="isolated_personal_library_test"&&typeof validateDefinition==="function");
 const result=reviewIsolatedLibraryCustody({mode:"isolated_library_custody_test",bytes,trustedReceipt,expectedOwner});
 const scope=verifiedScope===undefined?{ownerUserId:expectedOwner,legacyRecordOwnerId:null,legacyRecordReferenceVerified:false}:requireAccountRecordScope(verifiedScope,authenticatedUid);
 need(scope.ownerUserId===expectedOwner,"PERSONAL_BACKUP_SCOPE_INVALID");
 verifyScope(result.backup.payload.records_by_collection,scope,validateDefinition);
 return result;
}


// A separate, deliberately NOT release-ready pre-cutover package. It must
// never satisfy the post-cutover checkpoint or operational initialize gate.
// This stage also covers structured note, blend and calculation collections;
// Known nested runtime links are checked; other collections and operational completeness remain unreviewed.
const preMode="isolated_pre_cutover_backup_test";
const preSchema="RC4-pre-cutover-partial-v5-test-only";
const preFormat="BM-PRE-CUTOVER-PARTIAL-TEST-5";
const preReceiptFormat="BM-PRE-CUTOVER-RECEIPT-TEST-1";
const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const forbidden=()=>{throw Error("PRE_CUTOVER_READ_ONLY");};
function verifyPrePair(backup,cutover,scope,validateDefinition){
 need(verifyBackupPackage(backup).valid&&backup.payload.schema_version===preSchema,"PRE_CUTOVER_BACKUP_INVALID");
 const rows=backup.payload.records_by_collection;
 verifyScope(rows,scope,validateDefinition,true);
 need(rows.isolated_correction_heads.length===0&&rows.audit_events.length===0&&
  !(rows.isolated_correction_cutovers??[]).length,"PRE_CUTOVER_EXISTING_HISTORY");
 need(cutover.format==="BM-PC-CUTOVER-1"&&cutover.ownerUserId===scope.ownerUserId&&
  cutover.manifestId===backup.manifest.backup_manifest_id&&cutover.createdAt===backup.manifest.created_at&&
  cutover.historicalAbsence==="NOT_ESTABLISHED"&&cutover.verifiedReadProof?.sameReadSnapshot===true&&cutover.verifiedReadProof?.correctionRoutesDisabled===true&&
  Array.isArray(cutover.entries)&&Array.isArray(cutover.unsupportedIds),"PRE_CUTOVER_PAIR_INVALID");
 const ids=[...cutover.entries.map(e=>e.purchaseId),...cutover.unsupportedIds].sort();
 const byCollection=c=>new Map(rows[c].map(d=>[d.relativePath.slice(c.length+1),plain(d.fields)]));
 const purchases=byCollection("purchase_records"),vendors=byCollection("vendors"),products=byCollection("vendor_products");
 need(canonicalJson(ids)===canonicalJson([...purchases.keys()].sort()),"PRE_CUTOVER_PURCHASE_SCOPE_MISMATCH");
 for(const e of cutover.entries){
  const p=purchases.get(e.purchaseId);
  need(p&&canonicalJson(e.context)===canonicalJson({record:p,vendor:vendors.get(p.vendor_id),product:products.get(p.vendor_product_id),verifiedOwnerUserId:scope.ownerUserId}),"PRE_CUTOVER_ORIGINAL_MISMATCH");
 }
}
export async function captureIsolatedPreCutoverBackup({mode,client,uid,resolveAccountRecordScope,readVerifiedDeployment,validateDefinition,createdAt,backupId}){
 need(mode===preMode&&typeof client?.runTransaction==="function"&&[resolveAccountRecordScope,readVerifiedDeployment,validateDefinition].every(x=>typeof x==="function"),"PRE_CUTOVER_ISOLATION_REQUIRED");
 return (await client.runTransaction(async tx=>{
  // Conservative isolated rehearsal ceiling, not a production quota claim.
  let calls=0,returnedDocuments=0;
  const count=async work=>{need(++calls<=1000,"PRE_CUTOVER_READ_CALL_LIMIT");const result=await work();returnedDocuments+=Array.isArray(result)?result.length:result==null?0:1;need(returnedDocuments<=5000,"PRE_CUTOVER_READ_DOCUMENT_LIMIT");return result;};
  const readTx=Object.freeze({getDocument:args=>count(()=>tx.getDocument(args)),runQuery:args=>count(()=>tx.runQuery(args)),stageWrite:forbidden});
  const scope=requireAccountRecordScope(await resolveAccountRecordScope({tx:readTx,authUid:uid}),uid);
  const before=await readVerifiedDeployment();
  const deployment=async()=>{const current=await readVerifiedDeployment();need(canonicalJson(current)===canonicalJson(before),"PRE_CUTOVER_DEPLOYMENT_CHANGED");return current;};
  const rows=await collectPersonalRows(readTx,scope,validateDefinition,true);
  const backup=createBackupPackage({recordsByCollection:rows,schemaVersion:preSchema,createdAt,backupId});
  const service=createIsolatedCutoverTransaction({mode:"isolated_cutover_transaction_test",client:{runTransaction:async work=>({result:await work(readTx)})},uid,
   resolveAccountRecordScope:async args=>{const actual=requireAccountRecordScope(await resolveAccountRecordScope(args),uid);need(canonicalJson(actual)===canonicalJson(scope),"PRE_CUTOVER_SCOPE_CHANGED");return actual;},
   readVerifiedDeployment:deployment,loadIndependentReceipt:forbidden,authorizeInitialization:forbidden,validateDefinition,now:()=>createdAt});
  const cutover=await service.capture({manifestId:backupId});
  verifyPrePair(backup,JSON.parse(cutover.bytes),scope,validateDefinition);
  const bytes=Buffer.from(JSON.stringify({format:preFormat,ownerUserId:scope.ownerUserId,scopeStatus:"PARTIAL_REVIEW_REQUIRED",cutoverSha256:cutover.receipt.fileSha256,backup}),"utf8");
  need(bytes.length<=32*1024*1024,"PRE_CUTOVER_SIZE_LIMIT");
  const receipt={format:preReceiptFormat,manifestId:backupId,createdAt,fileSha256:sha(bytes)};
  return {bytes,receipt,cutoverBytes:cutover.bytes,cutoverReceipt:cutover.receipt,scopeStatus:"PARTIAL_REVIEW_REQUIRED",readUsage:{calls,returnedDocuments},writeCount:0};
 })).result;
}
export function reviewIsolatedPreCutoverBackup({mode,bytes,trustedReceipt,cutoverBytes,trustedCutoverReceipt,verifiedScope,authenticatedUid,validateDefinition}){
 need(mode===preMode&&typeof validateDefinition==="function"&&Buffer.isBuffer(bytes)&&Buffer.isBuffer(cutoverBytes)&&bytes.length<=32*1024*1024&&cutoverBytes.length<=16*1024*1024,"PRE_CUTOVER_ISOLATION_REQUIRED");
 const scope=requireAccountRecordScope(verifiedScope,authenticatedUid);
 need(exact(trustedReceipt,["format","manifestId","createdAt","fileSha256"])&&trustedReceipt.format===preReceiptFormat&&sha(bytes)===trustedReceipt.fileSha256,"PRE_CUTOVER_RECEIPT_INVALID");
 need(exact(trustedCutoverReceipt,["format","manifestId","createdAt","fileSha256"])&&trustedCutoverReceipt.format==="BM-PC-CUTOVER-RECEIPT-1"&&sha(cutoverBytes)===trustedCutoverReceipt.fileSha256,"PRE_CUTOVER_EVIDENCE_INVALID");
 const e=JSON.parse(bytes),c=JSON.parse(cutoverBytes);
 need(exact(e,["format","ownerUserId","scopeStatus","cutoverSha256","backup"])&&e.format===preFormat&&e.ownerUserId===scope.ownerUserId&&e.scopeStatus==="PARTIAL_REVIEW_REQUIRED"&&e.cutoverSha256===trustedCutoverReceipt.fileSha256&&
  [trustedReceipt,trustedCutoverReceipt].every(r=>r.manifestId===e.backup.manifest.backup_manifest_id&&r.createdAt===e.backup.manifest.created_at),"PRE_CUTOVER_PAIR_INVALID");
 verifyPrePair(e.backup,c,scope,validateDefinition);
 return {status:"PARTIAL_REVIEW_REQUIRED",writeCount:0,recordCounts:e.backup.manifest.record_counts,historicalAbsence:"NOT_ESTABLISHED"};
}


// Recheck the independently retained partial bytes against the current
// read-only transaction. Matching evidence does not authorize initialization.
// This helper never returns a complete-backup or approval status.
export async function recheckIsolatedPreCutoverSnapshot({bytes,trustedReceipt,cutoverBytes,trustedCutoverReceipt,verifiedScope,authenticatedUid,...captureArgs}){
 need(captureArgs.uid===authenticatedUid&&captureArgs.backupId===trustedReceipt?.manifestId&&captureArgs.createdAt===trustedReceipt?.createdAt,"PRE_CUTOVER_RECHECK_CONTEXT");
 reviewIsolatedPreCutoverBackup({mode:captureArgs.mode,bytes,trustedReceipt,cutoverBytes,trustedCutoverReceipt,verifiedScope,authenticatedUid,validateDefinition:captureArgs.validateDefinition});
 const current=await captureIsolatedPreCutoverBackup(captureArgs);
 need(current.bytes.equals(bytes)&&current.cutoverBytes.equals(cutoverBytes),"PRE_CUTOVER_SNAPSHOT_CHANGED");
 return {status:"PARTIAL_SNAPSHOT_MATCHED",initializationEligible:false,writeCount:0};
}
