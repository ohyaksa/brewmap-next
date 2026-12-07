// Optional, versioned source evidence. Never changes normalized input or its hash.
// Only direct standard D is currently admitted to server execution. Do not
// pretend a native grinder conversion was verified or synthesize raw text.
import {createHash} from "node:crypto";
import {canonicalJson} from "../../brewiq/recipe-value.js";
const VERSION="BM-CALC-SOURCE-0.1.0";
const need=(v)=>{if(!v)throw Error("CALC_SOURCE_PROVENANCE_INVALID");};
const exact=(v,ks)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const num=(v,n)=>typeof v==="string"&&v.length<=32&&(n===null?v==="":/^\d+(?:\.\d+)?$/.test(v)&&Number(v)===n);
const digest=v=>createHash("sha256").update(canonicalJson(v),"utf8").digest("hex");
export function calculationSourceProvenance(plan,normalized){
 const raw=plan?.rawInputs;
 if(raw===undefined)return null;
 const a=plan.analysis,g=plan.grind,p=normalized.parameters;
 need(exact(raw,["doseG","contactWaterG","bypassWaterG","waterTempC","brewTimeSeconds","grinderSetting","stages"]));
 for(const [k,n] of [["doseG",a.doseG],["contactWaterG",a.contactWaterG],["bypassWaterG",a.bypassWaterG],["waterTempC",a.waterTempC],["brewTimeSeconds",a.brewTimeSeconds],["grinderSetting",g.standardD]])need(num(raw[k],n));
 need(g.choice==="standard_d"&&p.grind.effective.value===g.standardD&&Array.isArray(raw.stages)&&raw.stages.length===plan.stages.length&&raw.stages.length<=30);
 for(const [i,s] of raw.stages.entries()){const r=plan.stages[i];need(exact(s,["amountG","pourS","waitS"])&&num(s.amountG,r.addedG)&&num(s.pourS,r.pourS)&&num(s.waitS,r.waitS));}
 const value={version:VERSION,raw_values:structuredClone(raw),units:{doseG:"g",contactWaterG:"g",bypassWaterG:"g",waterTempC:"°C",brewTimeSeconds:"s",grinderSetting:"D",amountG:"g",pourS:"s",waitS:"s"},grind_conversion:{choice:"standard_d",basis:"direct_standard",native_scale:null,native_setting:null,standard_d:g.standardD,profile_version:null},mapping_id:normalized.mapping_id};
 return {...value,source_hash:digest(value)};
}
