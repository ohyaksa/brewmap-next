// Read only, exact legacy key shape from PR #32. Never disclose identifiers.
export function inspectLocalActor(read:()=>string|null):"PRESENT"|"MISSING"|"INVALID"{
 try{
  const raw=read();if(raw===null)return "MISSING";
  const d=JSON.parse(raw);
  if(!d||typeof d!=="object"||Array.isArray(d)||Object.keys(d).sort().join(",")!=="actor,schema_version"||d.schema_version!==1)return "INVALID";
  if(d.actor===null)return "MISSING";
  const a=d.actor;
  if(!a||typeof a!=="object"||Array.isArray(a)||Object.keys(a).sort().join(",")!=="created_at,display_name,local_actor_id"||typeof a.local_actor_id!=="string"||!/^local_[A-Za-z0-9_-]+$/.test(a.local_actor_id)||typeof a.display_name!=="string"||!a.display_name.trim()||a.display_name!==a.display_name.trim()||typeof a.created_at!=="string"||!Number.isFinite(Date.parse(a.created_at))||new Date(a.created_at).toISOString()!==a.created_at)return "INVALID";
  return "PRESENT";
 }catch{return "INVALID";}
}
