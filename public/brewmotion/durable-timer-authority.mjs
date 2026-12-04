// Durable exact Timer operation request for reload/ambiguous response recovery.
// Only the existing server authority can confirm the transition.
const need=(v,c)=>{if(!v)throw Error(c);};
export function createDurableTimerAuthority({authority,sessionId,store,withLock,assertScope}={}){
 need(typeof authority?.readLifecycle==="function"&&typeof authority?.commitTransition==="function"&&typeof store?.load==="function"&&typeof store?.save==="function"&&typeof withLock==="function"&&typeof assertScope==="function"&&typeof sessionId==="string"&&sessionId,"TIMER_JOURNAL_PROVIDER_REQUIRED");
 const valid=q=>q&&q.sessionId===sessionId&&["START","PAUSE","RESUME","STOP"].includes(q.command)&&typeof q.operationId==="string"&&q.operationId&&Number.isSafeInteger(q.expectedSequence)&&q.expectedSequence>=0;
 const same=(a,b)=>valid(a)&&valid(b)&&["sessionId","command","operationId","expectedSequence"].every(k=>a[k]===b[k]);
 async function load(){assertScope();const q=await store.load();assertScope();need(q===null||valid(q),"TIMER_JOURNAL_INVALID");return q;}
 async function save(q){assertScope();await store.save(q);assertScope();}
 async function recover(){
  return withLock(async()=>{
   const pending=await load();if(!pending)return false;
   const result=await authority.readLifecycle({sessionId});assertScope();
   need(result?.verification==="SERVER_CONFIRMED"&&result.sessionId===sessionId&&Array.isArray(result.events),"TIMER_JOURNAL_UNVERIFIED");
   const matched=result.events.find(e=>e.operationId===pending.operationId);
   if(matched){
    need(matched.sessionId===sessionId&&matched.type===pending.command&&matched.sequence===pending.expectedSequence+1&&matched.authority==="SERVER_CONFIRMED","TIMER_JOURNAL_CONFLICT");
   }else{
    need(result.authoritativeLastSequence===pending.expectedSequence,"TIMER_JOURNAL_CONFLICT");
    const r=await authority.commitTransition(pending);assertScope();
    need(r?.verification==="SERVER_CONFIRMED"&&same(r,pending)&&r.event?.operationId===pending.operationId&&r.event?.sequence===pending.expectedSequence+1&&r.event?.authority==="SERVER_CONFIRMED","TIMER_JOURNAL_UNVERIFIED");
   }
   await save(null);return true;
  });
 }
 return Object.freeze({recover,hasPending:()=>withLock(async()=>!!await load()),async readLifecycle(q){assertScope();const r=await authority.readLifecycle(q);assertScope();return r;},commitTransition(q){
  return withLock(async()=>{
   need(valid(q),"TIMER_JOURNAL_INVALID");const old=await load();need(old===null||same(old,q),"TIMER_JOURNAL_RECOVERY_REQUIRED");
   await save(q);
   const r=await authority.commitTransition(q);assertScope();
   // Retain exact operation until the caller verifies/reconciles the lifecycle.
   return r;
  });
 }});
}
