// RC3 equipment review mapper: preserve registry IDs, no operational publication.
import {validateNewRecordRc3} from "./bm-sdb-rc3-business-validator.mjs";
const clone=x=>structuredClone(x);
const must=(ok,c)=>{if(!ok)throw Error(c);};
const scope={access_scope:"catalog",owner_actor_id:null};
const SOURCE="BM-EQUIP-SRC-APPENDIX-B-20261203";
const URL="https://app.notion.com/p/42ae5a4ced8981aba47ad446da78cb8d";
const POLICY="BM-D-20261203-review";
const fv=(v=null,ev=null)=>({source:{value:v,status:v===null?"not_stated":"source_reported",unit:null,raw_text:v===null?null:JSON.stringify(v),evidence_refs:ev?[ev]:[]},effective:{value:null,status:"not_yet_recorded",unit:null,policy_id:null}});
const meta={
 "DEV-BLUE-BOTTLE-DRIPPER":{manufacturer:"Blue Bottle Coffee",category:"dripper",filter:"bluebottle_flatbed_40_rib_single_outlet"},
 "DEV-HARIO-V60-CLASSIC":{manufacturer:"HARIO",category:"dripper",filter:"hario_v60_60_degree_conical_ribbed_filter",size:["01","02"]},
 "DEV-KALITA-WAVE-185":{manufacturer:"Kalita",category:"dripper",filter:"kalita_wave_flatbed_wave_filter_three_outlet",size:"185"},
 "DEV-KALITA-WAVE-155":{manufacturer:"Kalita",category:"dripper",filter:"kalita_wave_flatbed_wave_filter_three_outlet",size:"155"},
 "DEV-HARIO-SWITCH":{manufacturer:"HARIO",category:"dripper"},
 "DEV-CLEVER-DRIPPER":{manufacturer:"Clever",category:"dripper"},
 "DEV-AEROPRESS":{manufacturer:"AeroPress",category:"brewer"},
 "DEV-MOKA-POT":{manufacturer:null,category:"brewer"}
};
export const EQUIPMENT_ID_FIELDS=Object.freeze({sources:"source_id",source_evidence:"evidence_id",brewing_devices:"device_id",grinders:"grinder_id",grinder_conversion_profiles:"conversion_profile_id"});
export function mapEquipmentRc3({referenceIndex,cleverReference,conversionSpec,createdAt},validateItem){
 must(typeof validateItem==="function"&&Number.isFinite(Date.parse(createdAt)),"EQUIPMENT_INPUT_INVALID");
 const legacy=referenceIndex.brewing_devices;
 must(legacy.length===8&&cleverReference.brewing_devices.length===2,"EQUIPMENT_REGISTRY_COUNT");
 const sources=[{source_id:SOURCE,publisher:"BrewMap project",title:"부록 B — 장비 및 그라인더 환산표 보존 기록",url:URL,source_type:"internal_review_snapshot",source_directness:"review_snapshot",source_grade:"S5",...scope}];
 const source_evidence=[];
 function evidence(id,details){const ev="BM-EQUIP-EVD-"+id;source_evidence.push({evidence_id:ev,source_id:SOURCE,evidence_scope:"equipment_review",captured_text:JSON.stringify(details),verification_status:"review_snapshot_not_independently_verified",source_grade:"S5",url:URL,...scope});return ev;}
 const devices=legacy.map(r=>{
  const m=meta[r.device_id];must(m,"EQUIPMENT_UNKNOWN_REGISTRY_ID");
  const ev=evidence(r.device_id,{reference:r,review_metadata:m});
  return {...clone(r),device_category:m.category,manufacturer:m.manufacturer,model:r.device_name,size:fv(m.size??null,m.size?ev:null),material:fv(),filter_family:m.filter??"not_yet_recorded",status:"pending_registration",legacy_registry_status:r.status,source_evidence_refs:[ev]};
 });
 for(const d of cleverReference.brewing_devices)devices.push(clone(d));
 const crosswalk=[
  {choice:"bluebottle",legacy_device_id:"blue_bottle_pourover",device_ids:["DEV-BLUE-BOTTLE-DRIPPER"],requires_model_selection:false},
  {choice:"hario",legacy_device_id:"hario_v60",device_ids:["DEV-HARIO-V60-CLASSIC"],requires_model_selection:false},
  {choice:"kalita",legacy_device_id:"kalita_wave",device_ids:["DEV-KALITA-WAVE-155","DEV-KALITA-WAVE-185"],requires_model_selection:true},
  {choice:"clever_s",legacy_device_id:null,device_ids:["DEV-CLEVER-DRIPPER-S"],requires_model_selection:false},
  {choice:"clever_l",legacy_device_id:null,device_ids:["DEV-CLEVER-DRIPPER-L"],requires_model_selection:false}
 ];
 const grinders=[],grinder_conversion_profiles=[];
 const row=(n,d,method)=>({native_grinder_setting:n,raw_d:d,brewmap_standard_d:Math.floor(d+0.5),...(method?{brew_method:method}:{})});
 const interp=(n,a)=>{for(let i=1;i<a.length;i++){const [x,d]=a[i-1],[y,e]=a[i];if(n>=x&&n<=y)return d+(n-x)/(y-x)*(e-d);}throw Error("EQUIPMENT_EXTRAPOLATION");};
 for(const p of conversionSpec.profiles){
  const ev=evidence(p.id,{policy:POLICY,basis:p.basis,reference_urls:p.reference_urls,anchors:p.anchors??null,scope:p.scope});
  let rows=[],anchors=[];
  if(p.id==="encore_original"){rows=Array.from({length:40},(_,i)=>row(i+1,i+1));}
  else if(p.id==="feima_600n"){
   for(const a of p.anchors){const [method,min,max,dmin,dmax]=a;anchors.push(row(min,dmin,method),row(max,dmax,method));for(let n=min;n<=max;n+=0.5)rows.push(row(n,dmin+(n-min)/(max-min)*(dmax-dmin),method));}
  }else{
   anchors=p.anchors.map(([n,d])=>row(n,d));
   for(let n=p.min;n<=p.max;n++)rows.push(row(n,interp(n,p.anchors)));
  }
  must(rows.length===p.row_count,"EQUIPMENT_ROW_COUNT");
  const grinder_id="BM-GRINDER-"+p.id;
  grinders.push({grinder_id,manufacturer:p.manufacturer,model:p.model,adjustment_scale:p.id,setting_min:p.min,setting_max:p.max,setting_step:p.step,status:"pending_registration",source_evidence_refs:[ev],supported_conversion_range_only:true});
  grinder_conversion_profiles.push({conversion_profile_id:"BM-GRIND-CONV-"+p.id+"-V1",grinder_id,version:1,created_at:createdAt,native_grinder_scale:p.id,conversion_method:p.id==="encore_original"?"identity_mapping":"piecewise_linear",source_confidence:p.basis,rows,anchors,source_evidence_refs:[ev],calibration_context:{policy_id:POLICY,scope:p.scope,physical_psd_equivalence:false,extrapolation_allowed:false,method_required:p.id==="feima_600n",rounding:"half_up",historical_auto_conversion:false}});
 }
 const collections={sources,source_evidence,brewing_devices:devices,grinders,grinder_conversion_profiles};
 const lookup=new Map(Object.entries(collections).flatMap(([col,rs])=>rs.map(r=>[col+"/"+r[EQUIPMENT_ID_FIELDS[col]],r])));
 must(lookup.size===Object.values(collections).reduce((n,rs)=>n+rs.length,0),"EQUIPMENT_DUPLICATE_ID");
 for(const [col,rs] of Object.entries(collections))for(const r of rs){
  must(validateItem(col,r)===true,"EQUIPMENT_SCHEMA_INVALID:"+col);
  if(col==="grinder_conversion_profiles")must(validateNewRecordRc3(col,r,{trustedCatalogWriter:true,resolve:(c,id)=>lookup.get(c+"/"+id),requiresBrewMethod:r.native_grinder_scale==="feima_600n"}).length===0,"EQUIPMENT_PROFILE_BUSINESS_INVALID");
 }
 must(grinders.length===4&&grinder_conversion_profiles.reduce((n,p)=>n+p.rows.length,0)===110,"EQUIPMENT_PROFILE_COUNT");
 must(crosswalk.every(c=>c.device_ids.every(id=>lookup.has("brewing_devices/"+id))),"EQUIPMENT_CROSSWALK_INVALID");
 return {contract:"BM-RC3-EQUIPMENT-REVIEW-1",status:"REVIEW_ONLY",writeCount:0,executionReadyCount:0,publicationReadyCount:0,collections,crosswalk,standardD:{min:1,max:40,handDripDefault:14,handDripRecommended:[10,20],physicalParticleSize:false},excludedModels:clone(conversionSpec.excludedModels)};
}
export function resolveEquipmentChoice(pkg,choice,deviceId=null){
 const c=pkg.crosswalk.find(x=>x.choice===choice);
 if(!c)return null;
 if(deviceId===null)return c.requires_model_selection?null:c.device_ids[0];
 return c.device_ids.includes(deviceId)?deviceId:null;
}
