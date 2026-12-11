// Transaction-bound account ownership. Historical references authorize only
// matching retained records, never an Actor identity or a new Actor creation.
const memberId=x=>typeof x==="string"&&/^usr[12]_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(x);
const reference=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
export function requireAccountRecordScope(p,uid=p?.authUid){
 if(!p||typeof uid!=="string"||!uid||p.authUid!==uid||p.lifecycleStatus!=="ACTIVE"||p.identityMappingVerified!==true||!memberId(p.ownerUserId)||
    !(p.legacyRecordOwnerId===null&&p.legacyRecordReferenceVerified===false||reference(p.legacyRecordOwnerId)&&p.legacyRecordReferenceVerified===true))throw Error("ACCOUNT_RECORD_SCOPE_UNVERIFIED");
 return Object.freeze({authUid:uid,ownerUserId:p.ownerUserId,lifecycleStatus:"ACTIVE",identityMappingVerified:true,legacyRecordOwnerId:p.legacyRecordOwnerId,legacyRecordReferenceVerified:p.legacyRecordReferenceVerified});
}
export function accountOwnsRecord(r,p,{legacyField="owner_actor_id",requirePrivate=true}={}){
 return !!r&&(!requirePrivate||r.access_scope==="private")&&(
    r.owner_user_id===p.ownerUserId&&!Object.hasOwn(r,legacyField)||
    p.legacyRecordReferenceVerified===true&&p.legacyRecordOwnerId!==null&&r[legacyField]===p.legacyRecordOwnerId&&!Object.hasOwn(r,"owner_user_id"));
}
export function accountMayReadScopedRecord(r,p){
 return !!r&&(r.access_scope==="catalog"&&r.owner_actor_id==null&&!Object.hasOwn(r,"owner_user_id")||accountOwnsRecord(r,p));
}
