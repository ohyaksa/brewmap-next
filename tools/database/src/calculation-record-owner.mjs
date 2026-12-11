// Calculation ownership is either the existing account ID or a verified
// historical record namespace. Never synthesize an Actor identity.
import {requireAccountRecordScope,accountOwnsRecord} from "./account-record-scope.mjs";
const id=x=>typeof x==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(x);
const need=(v,c)=>{if(!v)throw Error(c);};
export const hasCalculationIdentity=i=>typeof i?.resolveAccountRecordScopeInTransaction==="function"||typeof i?.resolveInTransaction==="function";
export async function resolveCalculationIdentity(identity,tx,uid){
 if(typeof identity.resolveAccountRecordScopeInTransaction==="function"){
  const accountOwner=requireAccountRecordScope(await identity.resolveAccountRecordScopeInTransaction(tx,uid),uid);
  return {accountOwner,owner:accountOwner.ownerUserId,field:"owner_user_id"};
 }
 const actor=await identity.resolveInTransaction(tx,uid);
 need(actor?.bindingVerified===true&&actor.lifecycleStatus==="ACTIVE"&&id(actor.actorId),"CALC_OWNER_UNVERIFIED");
 return {actor,owner:actor.actorId,field:"owner_actor_id"};
}
export function calculationRecordOwner(record,authority){
 if(authority.accountOwner){
  if(!accountOwnsRecord(record,authority.accountOwner,{requirePrivate:false}))return null;
  return Object.hasOwn(record,"owner_user_id")?{owner:authority.owner,field:"owner_user_id"}:{owner:authority.accountOwner.legacyRecordOwnerId,field:"owner_actor_id"};
 }
 return record?.owner_actor_id===authority.owner&&!Object.hasOwn(record,"owner_user_id")?{owner:authority.owner,field:"owner_actor_id"}:null;
}
export function sameCalculationOwner(record,ref){
 const other=ref.field==="owner_user_id"?"owner_actor_id":"owner_user_id";
 return !!record&&Object.hasOwn(record,ref.field)&&record[ref.field]===ref.owner&&!Object.hasOwn(record,other);
}
export function ownerFields(record){
 const native=Object.hasOwn(record,"owner_user_id"),legacy=Object.hasOwn(record,"owner_actor_id");
 need(native!==legacy,"CALC_OWNER_FIELDS_INVALID");
 const field=native?"owner_user_id":"owner_actor_id";
 need(id(record[field]),"CALC_OWNER_FIELDS_INVALID");
 return {[field]:record[field]};
}
