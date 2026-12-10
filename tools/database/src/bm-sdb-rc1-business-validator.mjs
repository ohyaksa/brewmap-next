// RC1 review-only business checks. Not an authorization or Firestore Writer.
// Run only after JSON Schema validation, and inject trusted transaction-bound context.
// Unimplemented full reference/owner/lineage/correction/restore contracts remain fail-closed at integration gate.
export function validateNewRecord(collection, record, context={}) {
  const errors=[]; const fail=(code,path)=>errors.push({code,path});
  const id=v=>typeof v==="string"&&v.length>0&&v===v.trim();
  const number=v=>typeof v==="number"&&Number.isFinite(v);
  const owner=context.ownerActorId;
  const accountMode=Object.hasOwn(context,"ownerUserId");
  const accountValid=()=>/^usr[12]_[A-Za-z0-9_-]{43}$/.test(context.ownerUserId??"");
  const accountOwned=(r,legacyField="owner_actor_id")=>accountValid()&&r?.owner_user_id===context.ownerUserId&&!Object.hasOwn(r,legacyField);
  const permittedReference=r=>r&&(accountMode?(r.access_scope==="catalog"&&r.owner_actor_id===null&&!Object.hasOwn(r,"owner_user_id")||r.access_scope==="private"&&(accountOwned(r)||id(context.legacyRecordOwnerId)&&r.owner_actor_id===context.legacyRecordOwnerId&&!Object.hasOwn(r,"owner_user_id"))):r.access_scope==="catalog"||r.access_scope==="private"&&r.owner_actor_id===owner);
  const resolve=(col,key,path)=>{
    if(!id(key)){fail("REFERENCE_ID_INVALID",path);return null}
    if(typeof context.resolve!=="function"){fail("REFERENCE_RESOLVER_REQUIRED",path);return null}
    const found=context.resolve(col,key);
    if(!found||typeof found!=="object"){fail("REFERENCE_NOT_FOUND",path);return null}
    return found;
  };
  const isOwned=(r,field,path)=>{if(!id(owner)||r?.[field]!==owner)fail("OWNER_MISMATCH",path)};
  const ownedSession=(r,path)=>{if(accountMode){if(!(accountOwned(r)||accountValid()&&id(context.legacyRecordOwnerId)&&r?.owner_actor_id===context.legacyRecordOwnerId&&!Object.hasOwn(r,"owner_user_id")))fail("OWNER_MISMATCH",path);}else isOwned(r,"owner_actor_id",path);};
  const scoped=new Set(["bean_masters","coffee_lots","vendors","vendor_products","sources","source_evidence","recipes","vendor_product_profile_versions","vendor_grade_scheme_versions"]);
  if(!record||typeof record!=="object"||Array.isArray(record))return [{code:"RECORD_INVALID",path:""}];
  if(scoped.has(collection)){
    if(record.access_scope==="private"){
      if(accountMode&&["bean_masters","vendors","vendor_products","recipes","coffee_lots","vendor_product_profile_versions","sources","source_evidence"].includes(collection)){
        if(!accountOwned(record))fail("OWNER_MISMATCH","owner_user_id");
      }else isOwned(record,"owner_actor_id","owner_actor_id");
    }
    else if(record.access_scope==="catalog"){if(context.trustedCatalogWriter!==true)fail("CATALOG_WRITE_FORBIDDEN","access_scope");if(record.owner_actor_id!=null)fail("CATALOG_OWNER_NOT_ALLOWED","owner_actor_id")}
    else fail("ACCESS_SCOPE_REQUIRED","access_scope");
  }
  if(collection==="purchase_records"){
    if(accountMode){if(!accountOwned(record,"purchaser_actor_id"))fail("OWNER_MISMATCH","owner_user_id");}
    else isOwned(record,"purchaser_actor_id","purchaser_actor_id");
    const product=resolve("vendor_products",record.vendor_product_id,"vendor_product_id");
    const vendor=resolve("vendors",record.vendor_id,"vendor_id");
    if(product&&product.vendor_id!==record.vendor_id)fail("PRODUCT_VENDOR_MISMATCH","vendor_product_id");
    for(const [r,p] of [[product,"vendor_product_id"],[vendor,"vendor_id"]])if(r&&!permittedReference(r))fail("REFERENCE_SCOPE_FORBIDDEN",p);
    const price=record.purchase_price?.effective?.value;
    const sourcePrice=record.purchase_price?.source?.value;
    if((price!=null||sourcePrice!=null)&&!(typeof record.currency==="string"&&/^[A-Z]{3}$/.test(record.currency)))fail("PRICE_CURRENCY_REQUIRED","currency");
    if(price!=null&&(!number(price)||price<0))fail("PRICE_INVALID","purchase_price.effective.value");
    const weight=record.purchased_weight_g?.effective?.value;
    if(weight!=null&&(!number(weight)||weight<=0))fail("WEIGHT_INVALID","purchased_weight_g.effective.value");
    if(record.coffee_lot_id!=null){const lot=resolve("coffee_lots",record.coffee_lot_id,"coffee_lot_id");if(lot&&lot.bean_id!==record.bean_id)fail("LOT_BEAN_MISMATCH","coffee_lot_id");if(lot&&!permittedReference(lot))fail("REFERENCE_SCOPE_FORBIDDEN","coffee_lot_id")}
    if(record.vendor_product_profile_version_id!=null){const p=resolve("vendor_product_profile_versions",record.vendor_product_profile_version_id,"vendor_product_profile_version_id");if(p&&p.vendor_product_id!==record.vendor_product_id)fail("PROFILE_PRODUCT_MISMATCH","vendor_product_profile_version_id");if(p&&!permittedReference(p))fail("REFERENCE_SCOPE_FORBIDDEN","vendor_product_profile_version_id")}
  }
  if(collection==="tasting_evaluations"){
    if(accountMode&&!accountOwned(record,"evaluator_id"))fail("OWNER_MISMATCH","owner_user_id");
    const s=resolve("brew_sessions",record.brew_session_id,"brew_session_id");if(s)ownedSession(s,"brew_session_id");
    const score=["acidity","sweetness","bitterness","body","balance","overall_rating","clean_cup","clarity","perceived_strength","texture","uniformity"];
    let entered=false;
    for(const [k,v] of Object.entries(record.fields??{})){
      const x=v?.value;
      if(x!=null&&(typeof x!=="string"||x.trim()!=="")&&(!Array.isArray(x)||x.length>0))entered=true;
      if(score.includes(k)&&x!=null&&(!number(x)||x<0||x>5||Math.abs(x*10-Math.round(x*10))>1e-8))fail("SENSORY_PRECISION_INVALID","fields."+k+".value")
    }
    if(!entered)fail("EMPTY_EVALUATION","fields");
  }
  if(collection==="brew_sessions"){
    isOwned(record,"owner_actor_id","owner_actor_id");
    const device=resolve("brewing_devices",record.device_id,"device_id");
    if(device&&(device.device_id!==record.device_id||device.status!=="active"))fail("DEVICE_NOT_ACTIVE","device_id");
    if(record.recipe_version_id!=null&&record.plan_snapshot?.recipe_version_ref!==record.recipe_version_id)fail("RECIPE_VERSION_MISMATCH","plan_snapshot.recipe_version_ref");
    if(record.brew_type==="blend"){
      const b=record.plan_snapshot?.blend_snapshot, parts=b?.components;
      if(!Array.isArray(parts)||parts.length<2||parts.length>3)fail("BLEND_COMPONENTS_INVALID","plan_snapshot.blend_snapshot");
      else {
        let ratio=0,dose=0;const ids=new Set();
        for(let i=0;i<parts.length;i++){
          const p=parts[i],path="plan_snapshot.blend_snapshot.components."+i;
          if(!id(p.component_id)||ids.has(p.component_id))fail("BLEND_COMPONENT_ID_INVALID",path);
          ids.add(p.component_id);
          if(!Number.isInteger(p.applied_ratio_bp)||p.applied_ratio_bp<=0||p.applied_ratio_bp>10000)fail("BLEND_RATIO_INVALID",path);
          else ratio+=p.applied_ratio_bp;
          if(!number(p.planned_dose_g)||p.planned_dose_g<=0)fail("BLEND_DOSE_INVALID",path);
          else dose+=p.planned_dose_g;
          const bean=resolve("bean_masters",p.bean_id,path+".bean_id");
          if(bean&&bean.access_scope!=="catalog"&&!(bean.access_scope==="private"&&bean.owner_actor_id===owner))fail("REFERENCE_SCOPE_FORBIDDEN",path+".bean_id");
          if(p.purchase_record_id!=null){const pr=resolve("purchase_records",p.purchase_record_id,path+".purchase_record_id");if(pr){isOwned(pr,"purchaser_actor_id",path);if(pr.bean_id!==p.bean_id||(p.coffee_lot_id!=null&&pr.coffee_lot_id!==p.coffee_lot_id))fail("BLEND_PURCHASE_MISMATCH",path)}}
          if(p.coffee_lot_id!=null){const lot=resolve("coffee_lots",p.coffee_lot_id,path+".coffee_lot_id");if(lot&&lot.bean_id!==p.bean_id)fail("LOT_BEAN_MISMATCH",path);if(lot&&lot.access_scope!=="catalog"&&!(lot.access_scope==="private"&&lot.owner_actor_id===owner))fail("REFERENCE_SCOPE_FORBIDDEN",path+".coffee_lot_id")}
        }
        if(ratio!==10000)fail("BLEND_RATIO_SUM_INVALID","plan_snapshot.blend_snapshot.components");
        if(!number(b.total_dose_g)||Math.abs(dose-b.total_dose_g)>1e-8)fail("BLEND_DOSE_SUM_INVALID","plan_snapshot.blend_snapshot.total_dose_g");
      }
    } else if(record.brew_type==="single"&&record.plan_snapshot?.blend_snapshot!=null)fail("SINGLE_BLEND_CONFLICT","plan_snapshot.blend_snapshot");
  }
  if(collection==="extraction_measurements"){
    if(accountMode&&!accountOwned(record))fail("OWNER_MISMATCH","owner_user_id");
    const s=resolve("brew_sessions",record.brew_session_id,"brew_session_id");if(s)ownedSession(s,"brew_session_id");
    for(const [k,m] of Object.entries(record.measurements??{})){
      const p="measurements."+k;
      if(m?.status==="estimated")fail("ESTIMATE_NOT_ACTUAL",p);
      if(["not_measured","not_recorded","not_applicable"].includes(m?.status)&&m.value!==null)fail("UNAVAILABLE_VALUE_MUST_BE_NULL",p);
      if(k==="tds"&&m?.status==="measured"&&(!number(m.value)||m.value<0||m.value>100||m.unit!=="%"||m.method!=="refractometer"))fail("TDS_MEASUREMENT_INVALID",p);
      if(k==="beverage_mass"&&m?.status==="measured"&&(!number(m.value)||m.value<0||m.unit!=="g"||m.method!=="scale"))fail("BEVERAGE_MASS_INVALID",p);
      if(k==="ey"&&m?.status!=="not_measured"&&m?.status!=="not_recorded"&&m?.status!=="not_applicable"&&(m?.status!=="calculated"||!number(m.value)||m.value<0||m.unit!=="%"||!id(m.formula_version)||!Array.isArray(m.input_measurement_refs)||m.input_measurement_refs.length===0))fail("EY_LINEAGE_REQUIRED",p);
    }
  }
  if(collection==="grinder_conversion_profiles"){
    if(context.trustedCatalogWriter!==true)fail("CATALOG_WRITE_FORBIDDEN","grinder_id");
    const g=resolve("grinders",record.grinder_id,"grinder_id");if(g&&g.grinder_id!==record.grinder_id)fail("GRINDER_REFERENCE_MISMATCH","grinder_id");
    const keys=new Set();for(const [i,r] of (record.rows??[]).entries()){
      const k=JSON.stringify([r.native_grinder_setting,r.brew_method??null]);
      if(keys.has(k))fail("DUPLICATE_GRINDER_SETTING","rows."+i);keys.add(k);
      if(!number(r.raw_d)||r.raw_d<1||r.raw_d>40||r.brewmap_standard_d!==Math.floor(r.raw_d+0.5))fail("GRINDER_D_ROUNDING_INVALID","rows."+i);
      if(context.requiresBrewMethod===true&&!id(r.brew_method))fail("GRINDER_METHOD_REQUIRED","rows."+i);
    }
  }
  if(collection==="recipe_versions"&&["ready","ready_with_defaults"].includes(record.readiness_status)){
    const p=record.parameters??{};
    for(const k of ["dose","water_total","water_temperature","grind","target_total_time","brew_ratio"]){
      const v=p[k]?.effective?.value;if(v==null)fail("RECIPE_VALUE_REQUIRED","parameters."+k);
      if(["dose","water_total","target_total_time"].includes(k)&&(!number(v)||v<=0))fail("RECIPE_POSITIVE_VALUE_REQUIRED","parameters."+k);
    }
    if(!Array.isArray(record.pour_events))fail("RECIPE_EVENTS_REQUIRED","pour_events");
    if(record.is_immutable!==true)fail("RECIPE_IMMUTABILITY_REQUIRED","is_immutable");
  }
  if(collection==="prediction_snapshots"||collection==="recommendation_snapshots"){
    if(accountMode){if(!accountOwned(record))fail("OWNER_MISMATCH","owner_user_id");}
    else isOwned(record,"owner_actor_id","owner_actor_id");
    const pair=["request_id","calculation_input_snapshot_id","input_revision_no","input_hash","calculation_run_id"];
    const expected=context.calculationPair;
    if(!expected||pair.some(k=>record[k]===undefined||record[k]!==expected[k]))fail("CALCULATION_PAIR_MISMATCH","");
    if(collection==="prediction_snapshots"){
      if(!Array.isArray(record.predicted_outputs?.metrics))fail("METRIC_LIST_REQUIRED","predicted_outputs.metrics");
      for(const [i,m] of (record.predicted_outputs?.metrics??[]).entries()){
        if(m.candidate_id!=null&&(!id(record.recommendation_snapshot_id)||context.recommendationSnapshotId!==record.recommendation_snapshot_id||!Array.isArray(context.candidateIds)||!context.candidateIds.includes(m.candidate_id)))fail("CANDIDATE_MEMBERSHIP_INVALID","predicted_outputs.metrics."+i);
        if(typeof m.value==="number"&&context.approvedMetric?.(m)!==true)fail("METRIC_NOT_APPROVED","predicted_outputs.metrics."+i);
      }
    }
  }
  const implemented=new Set([...scoped,"purchase_records","tasting_evaluations","brew_sessions","extraction_measurements","grinder_conversion_profiles","recipe_versions","prediction_snapshots","recommendation_snapshots"]);
  if(!implemented.has(collection))fail("WRITER_CONTRACT_NOT_IMPLEMENTED",collection);
  return errors;
}
