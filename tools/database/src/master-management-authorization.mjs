// BM-DEC-MASTER-MANAGE-001. Accept ONLY a trusted server principal from
// verified Firebase Google token + live account + designated MASTER checks.
// Never accept this object from browser JSON, or infer role from email alone.
export const MASTER_REAUTH_MAX_AGE_SECONDS=600;
export function masterManagementAuthorized(p,masterUid,{sensitive=false,nowMs=Date.now()}={}){
 if(!p||typeof masterUid!=="string"||!masterUid||p.uid!==masterUid||
    p.signInProvider!=="google.com"||p.emailVerified!==true||
    p.liveAccountVerified!==true||p.disabled!==false||
    p.masterRoleVerified!==true||p.identityMappingVerified!==true)return false;
 if(!sensitive)return true;
 if(!Number.isSafeInteger(p.authTime)||p.authTime<0||!Number.isFinite(nowMs))return false;
 const age=Math.floor(nowMs/1000)-p.authTime;
 return age>=0&&age<=MASTER_REAUTH_MAX_AGE_SECONDS;
}
