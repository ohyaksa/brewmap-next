import { describe, expect, it } from "vitest";
import { webcrypto } from "node:crypto";
import { createFirebaseAuthScopedSlice1PendingOperationStore } from "./slice1-pending-operation-store";
import {createIsolatedCorrectionRecovery} from "../beans/purchaseCorrectionRecoveryCandidate";
import type {CorrectionRequest,CorrectionSnapshot} from "../beans/purchaseCorrectionCandidate";
import {createIsolatedCorrectionSession} from "../beans/purchaseCorrectionSessionCandidate";

type RequestLike = {
  result?: any;
  error?: Error;
  onsuccess?: (()=>void)|null;
  onerror?: (()=>void)|null;
  onupgradeneeded?: (()=>void)|null;
  onblocked?: (()=>void)|null;
};

function clone<T>(value:T):T { return structuredClone(value); }

class FakeRequest implements RequestLike {
  result:any;
  error?:Error;
  onsuccess:(()=>void)|null=null;
  onerror:(()=>void)|null=null;
  onupgradeneeded:(()=>void)|null=null;
  onblocked:(()=>void)|null=null;
}

class FakeObjectStore {
  constructor(private transaction:FakeTransaction,private rows:Map<string,any>){}
  add(value:any) {
    return this.transaction.request(()=>{
      if(this.rows.has(value.operationId)){
        const error=new Error("ConstraintError");
        error.name="ConstraintError";
        throw error;
      }
      this.rows.set(value.operationId,clone(value));
      return value.operationId;
    });
  }
  get(key:string) { return this.transaction.request(()=>this.rows.has(key)?clone(this.rows.get(key)):undefined); }
  getAll() { return this.transaction.request(()=>[...this.rows.values()].map(clone)); }
  put(value:any) { return this.transaction.request(()=>{this.rows.set(value.operationId,clone(value));return value.operationId;}); }
  delete(key:string) { return this.transaction.request(()=>{this.rows.delete(key);return undefined;}); }
}

class FakeTransaction {
  oncomplete:(()=>void)|null=null;
  onerror:(()=>void)|null=null;
  onabort:(()=>void)|null=null;
  error:Error|null=null;
  private pending=0;
  private finished=false;
  constructor(private rows:Map<string,any>){}
  objectStore(){return new FakeObjectStore(this,this.rows);}
  request(action:()=>any) {
    const request=new FakeRequest();
    this.pending+=1;
    queueMicrotask(()=>{
      if(this.finished)return;
      try{request.result=action();request.onsuccess?.();}
      catch(error){
        request.error=error as Error;
        request.onerror?.();
        this.abort(error as Error);
      }finally{
        this.pending-=1;
        this.completeWhenIdle();
      }
    });
    return request;
  }
  abort(error=new Error("AbortError")){
    if(this.finished)return;
    this.error=error;this.finished=true;
    queueMicrotask(()=>this.onabort?.());
  }
  private completeWhenIdle(){
    if(this.finished||this.pending!==0)return;
    queueMicrotask(()=>{
      if(this.finished||this.pending!==0)return;
      this.finished=true;this.oncomplete?.();
    });
  }
}

class FakeDatabase {
  onversionchange:(()=>void)|null=null;
  objectStoreNames={contains:(name:string)=>this.state.stores.has(name)};
  constructor(private state:{stores:Map<string,Map<string,any>>}){}
  createObjectStore(name:string,{keyPath}:{keyPath:string}){
    if(keyPath!=="operationId")throw new Error("UNEXPECTED_KEY_PATH");
    this.state.stores.set(name,new Map());
  }
  transaction(){
    const rows=this.state.stores.get("pending_operations");
    if(!rows)throw new Error("OBJECT_STORE_NOT_FOUND");
    return new FakeTransaction(rows);
  }
  close(){}
}

class FakeIndexedDB {
  databases=new Map<string,{stores:Map<string,Map<string,any>>}>();
  open(name:string,_version:number){
    const request=new FakeRequest();
    queueMicrotask(()=>{
      let state=this.databases.get(name);
      const isNew=!state;
      if(!state){state={stores:new Map()};this.databases.set(name,state);}
      request.result=new FakeDatabase(state);
      if(isNew)request.onupgradeneeded?.();
      request.onsuccess?.();
    });
    return request;
  }
}

const beanRequest={
  kind:"bean.create" as const,
  input:{name:"Retry Bean",country:"Ethiopia",region:"Guji",farm:"",producer:"",varieties:"74110",process:"Honey",altitude:"1900"},
  createdAt:"2026-12-01T02:30:00.000Z"
};

function createStore(options:{
  indexedDBProvider:FakeIndexedDB;
  auth:{currentUser:{uid:string}|null};
  now?:()=>number;
}){
  return createFirebaseAuthScopedSlice1PendingOperationStore({
    auth:options.auth as any,
    indexedDBProvider:options.indexedDBProvider as any,
    cryptoProvider:webcrypto as any,
    now:options.now??(()=>1000)
  });
}

describe("Slice 1 durable pending operation store",()=>{
  it("persists the exact request, operation ID and timestamp across store recreation",async()=>{
    const indexedDBProvider=new FakeIndexedDB();
    const auth={currentUser:{uid:"firebase-user-a"}};
    const first=createStore({indexedDBProvider,auth,now:()=>1000});
    const prepared=await first.prepare("op_bean_001",beanRequest);
    expect(prepared.status).toBe("CREATED");
    expect(prepared.record.state).toBe("PREPARED");
    await first.markSubmitted(prepared.record.operationId,prepared.record.requestFingerprint);
    await first.close();

    const restarted=createStore({indexedDBProvider,auth,now:()=>3000});
    const recovered=await restarted.listRecoverable();
    expect(recovered).toHaveLength(1);
    expect(recovered[0].operationId).toBe("op_bean_001");
    expect(recovered[0].state).toBe("SUBMITTED");
    expect(recovered[0].request).toEqual(beanRequest);
    expect(recovered[0].requestFingerprint).toBe(prepared.record.requestFingerprint);
    await restarted.close();

    const scopedName=[...indexedDBProvider.databases.keys()][0];
    expect(scopedName).toMatch(/^brewmap-slice1-pending-v1-[0-9a-f]{64}$/);
    expect(scopedName).not.toContain("firebase-user-a");
    const stored=[...indexedDBProvider.databases.get(scopedName)!.stores.get("pending_operations")!.values()][0];
    expect(JSON.stringify(stored)).not.toContain("firebase-user-a");
  });

  it("isolates account namespaces and invalidates stale handles after account changes",async()=>{
    const indexedDBProvider=new FakeIndexedDB();
    const auth={currentUser:{uid:"firebase-user-a"}};
    const accountA=createStore({indexedDBProvider,auth});
    await accountA.prepare("op_bean_A",beanRequest);

    auth.currentUser={uid:"firebase-user-b"};
    await expect(accountA.listRecoverable()).rejects.toThrow("SLICE1_PENDING_AUTH_SCOPE_CHANGED");
    const accountB=createStore({indexedDBProvider,auth});
    expect(await accountB.listRecoverable()).toHaveLength(0);

    auth.currentUser={uid:"firebase-user-a"};
    const accountAAfterReload=createStore({indexedDBProvider,auth});
    const rows=await accountAAfterReload.listRecoverable();
    expect(rows).toHaveLength(1);
    expect(rows[0].operationId).toBe("op_bean_A");
    await accountA.close();
    await accountB.close();
    await accountAAfterReload.close();
  });

  it("reuses an identical operation record but rejects changed payload under the same operation ID",async()=>{
    const indexedDBProvider=new FakeIndexedDB();
    const auth={currentUser:{uid:"firebase-user-a"}};
    const store=createStore({indexedDBProvider,auth});
    const first=await store.prepare("op_same",beanRequest);
    const retry=await store.prepare("op_same",beanRequest);
    expect(retry.status).toBe("EXISTING");
    expect(retry.record.requestFingerprint).toBe(first.record.requestFingerprint);

    await expect(store.prepare("op_same",{
      ...beanRequest,input:{...beanRequest.input,country:"Colombia"}
    })).rejects.toThrow("SLICE1_PENDING_OPERATION_CONFLICT");
    await store.close();
  });

  it("removes an intent only after the caller confirms success and verifies the fingerprint",async()=>{
    const indexedDBProvider=new FakeIndexedDB();
    const auth={currentUser:{uid:"firebase-user-a"}};
    const store=createStore({indexedDBProvider,auth});
    const prepared=await store.prepare("op_remove",beanRequest);
    await expect(store.remove("op_remove","sha256:wrong")).rejects.toThrow("SLICE1_PENDING_RECORD_CHANGED");
    expect(await store.listRecoverable()).toHaveLength(1);
    await store.remove("op_remove",prepared.record.requestFingerprint);
    expect(await store.listRecoverable()).toHaveLength(0);
    await store.close();
  });

  it("discards only an intact PREPARED intent and refuses SUBMITTED or mismatched records",async()=>{
    const indexedDBProvider=new FakeIndexedDB();
    const auth={currentUser:{uid:"firebase-user-a"}};
    const store=createStore({indexedDBProvider,auth});

    const prepared=await store.prepare("op_discard_prepared",beanRequest);
    await expect(store.discardPrepared("op_discard_prepared","sha256:wrong"))
      .rejects.toThrow("SLICE1_PENDING_RECORD_CHANGED");
    expect(await store.listRecoverable()).toHaveLength(1);
    await store.discardPrepared("op_discard_prepared",prepared.record.requestFingerprint);
    expect(await store.listRecoverable()).toHaveLength(0);

    const submitted=await store.prepare("op_discard_submitted",beanRequest);
    await store.markSubmitted(submitted.record.operationId,submitted.record.requestFingerprint);
    await expect(store.discardPrepared("op_discard_submitted",submitted.record.requestFingerprint))
      .rejects.toThrow("SLICE1_PENDING_NOT_PREPARED");
    expect(await store.listRecoverable()).toHaveLength(1);
    await store.close();
  });

  it("fails closed on corrupt stored payload fingerprints",async()=>{
    const indexedDBProvider=new FakeIndexedDB();
    const auth={currentUser:{uid:"firebase-user-a"}};
    const store=createStore({indexedDBProvider,auth});
    await store.prepare("op_corrupt",beanRequest);
    const name=[...indexedDBProvider.databases.keys()][0];
    const rows=indexedDBProvider.databases.get(name)!.stores.get("pending_operations")!;
    const record=rows.get("op_corrupt");
    rows.set("op_corrupt",{...record,request:{...record.request,input:{...record.request.input,name:"Tampered"}}});
    await expect(store.listRecoverable()).rejects.toThrow("SLICE1_PENDING_FINGERPRINT_MISMATCH");
    await store.close();
  });

  it("rejects owner identity injection and requests without stable timestamps",async()=>{
    const indexedDBProvider=new FakeIndexedDB();
    const auth={currentUser:{uid:"firebase-user-a"}};
    const store=createStore({indexedDBProvider,auth});
    await expect(store.prepare("op_owner",{
      ...beanRequest,input:{...beanRequest.input,ownerUserId:"firebase-user-a"}
    } as any)).rejects.toThrow("SLICE1_PENDING_OWNER_INJECTION_REJECTED");
    await expect(store.prepare("op_timestamp",{
      kind:"recipe.create",input:{name:"Daily"},publishedAt:"not-a-date"
    } as any)).rejects.toThrow("SLICE1_PENDING_TIMESTAMP_INVALID");
    await store.close();
  });
});

describe("isolated correction recovery candidate",()=>{
 it("retains submitted exact intent after response loss or wrong receipt, then clears on exact replay",async()=>{
  const indexedDBProvider=new FakeIndexedDB(),auth={currentUser:{uid:"firebase-user-a"}};
  const opts={auth,indexedDBProvider:indexedDBProvider as any,cryptoProvider:webcrypto as any,namespace:"correction-candidate" as const};
  const req:CorrectionRequest={purchaseId:"purchase-1",operationId:"correct-1",expectedRevision:0,changes:{quantity:500,unit:"g",amount:"9000",currency:"KRW"},reason:"입력 정정",confirmed:true};
  const receipt={event:{purchaseId:req.purchaseId,operationId:req.operationId,revision:1,after:req.changes,reason:req.reason},view:{purchaseId:req.purchaseId,revision:2}};
  let attempts=0;
  const port={mode:"isolated_test" as const,submit:async(q:CorrectionRequest)=>{expect(q).toEqual(req);attempts++;if(attempts===1)throw Error("RESPONSE_LOST");if(attempts===2)return {...receipt,event:{...receipt.event,operationId:"wrong"}};return receipt;}};
  const first=createFirebaseAuthScopedSlice1PendingOperationStore(opts),a=createIsolatedCorrectionRecovery(first,port);
  const pending=await a.prepare(req,"2026-12-13T00:00:00Z");
  await expect(a.submit(pending.record)).rejects.toThrow("RESPONSE_LOST");
  await first.close();
  const restarted=createFirebaseAuthScopedSlice1PendingOperationStore(opts),b=createIsolatedCorrectionRecovery(restarted,port);
  const rows=await restarted.listRecoverable();expect(rows[0].state).toBe("SUBMITTED");expect(rows[0].request).toEqual(pending.record.request);
  await expect(b.submit(rows[0])).rejects.toThrow("CORRECTION_RECEIPT_MISMATCH");
  expect(await restarted.listRecoverable()).toHaveLength(1);
  await expect(b.submit(rows[0])).resolves.toEqual(receipt);expect(await restarted.listRecoverable()).toHaveLength(0);expect(attempts).toBe(3);
  await restarted.close();
 });
 it("keeps candidate operations separate from existing production and demo stores and rejects ID mismatch",async()=>{
  const indexedDBProvider=new FakeIndexedDB(),auth={currentUser:{uid:"firebase-user-a"}};
  const opts={auth,indexedDBProvider:indexedDBProvider as any,cryptoProvider:webcrypto as any};
  const request={kind:"purchase.correct" as const,input:{purchaseId:"purchase-1",operationId:"correct-1",expectedRevision:0,changes:{quantity:500,unit:"g" as const,amount:"0",currency:"KRW"},reason:"수정",confirmed:true as const},createdAt:"2026-12-13T00:00:00Z"};
  const normal=createFirebaseAuthScopedSlice1PendingOperationStore({...opts,namespace:"production"}),candidate=createFirebaseAuthScopedSlice1PendingOperationStore({...opts,namespace:"correction-candidate"});
  await expect(normal.prepare("correct-1",request)).rejects.toThrow("NAMESPACE_INVALID");
  await expect(candidate.prepare("different",request)).rejects.toThrow("OPERATION_CONFLICT");
  await expect(candidate.prepare("bean-1",beanRequest)).rejects.toThrow("NAMESPACE_INVALID");
  await candidate.prepare("correct-1",request);expect(await normal.listRecoverable()).toHaveLength(0);
  auth.currentUser={uid:"firebase-user-b"};
  await expect(candidate.listRecoverable()).rejects.toThrow("AUTH_SCOPE_CHANGED");
  const other=createFirebaseAuthScopedSlice1PendingOperationStore({...opts,namespace:"correction-candidate"});expect(await other.listRecoverable()).toHaveLength(0);
  await normal.close();await candidate.close();await other.close();
 });
});

it("composes authenticated correction session, exact retry and authoritative readback without stale stock",async()=>{
 const indexedDBProvider=new FakeIndexedDB(),auth={currentUser:{uid:"firebase-user-a"}};
 const store=createFirebaseAuthScopedSlice1PendingOperationStore({auth,indexedDBProvider:indexedDBProvider as any,cryptoProvider:webcrypto as any,namespace:"correction-candidate"});
 const form={id:"purchase-1",beanId:"bean-1",coffeeLotId:null,date:"2026-12-01",quantity:.25,unit:"kg",seller:"seller",product:"product",amount:"10000",currency:"KRW",roastDate:"",bestBefore:"",memo:""};
 const req:CorrectionRequest={purchaseId:form.id,operationId:"op-1",expectedRevision:0,changes:{quantity:500,unit:"g",amount:"9000",currency:"KRW"},reason:"수정",confirmed:true};
 let committed=false,writes=0,staleRead=false;
 const snapshot=():CorrectionSnapshot=>{
  const f=committed&&!staleRead?{...form,...req.changes}:form,revision=committed&&!staleRead?1:0,weightG=f.quantity*(f.unit==="kg"?1000:1),price=Number(f.amount);
  return {purchase:{id:f.id,beanId:f.beanId,form:f,weightG,price,currency:f.currency,pricePer100:price*100/weightG},inventory:{id:f.id,beanId:f.beanId,status:"user_recorded_review",weightG},correction:{revision,originalForm:form,latest:revision?{reason:req.reason,occurredAt:"2026-12-13T00:00:00Z"}:null}};
 };
 const session=createIsolatedCorrectionSession({mode:"isolated_test",uid:auth.currentUser.uid,currentUid:()=>auth.currentUser.uid,getToken:async()=>"synthetic-token",store,dispatch:async request=>{
  expect(request.headers.get("authorization")).toBe("Bearer synthetic-token");
  const body=await request.json();
  if(request.url.endsWith("/read")){expect(body).toEqual({purchaseId:form.id});return new Response(JSON.stringify(snapshot()));}
  expect(body).toEqual(req);writes++;
  if(!committed){committed=true;throw Error("RESPONSE_LOST");}
  return new Response(JSON.stringify({event:{purchaseId:form.id,operationId:req.operationId,revision:1,after:req.changes,reason:req.reason},view:{purchaseId:form.id,revision:1}}));
 }});
 expect((await session.read(form.id)).inventory.weightG).toBe(250);
 await expect(session.submit(req,"2026-12-13T00:00:00Z")).rejects.toThrow("RESPONSE_LOST");
 await expect(session.submit({...req,operationId:"new"},"2026-12-13T00:00:00Z")).rejects.toThrow("PENDING_EXISTS");
 expect((await session.pending(form.id)).length).toBe(1);
 staleRead=true;const result=await session.retry(form.id,req.operationId);
 expect(result.snapshot).toBeNull();expect((await session.pending(form.id)).length).toBe(0);
 await expect(session.read(form.id)).rejects.toThrow("CORRECTION_READBACK_INVALID");
 staleRead=false;expect((await session.read(form.id)).inventory.weightG).toBe(500);expect(writes).toBe(2);
 staleRead=true;await expect(session.read(form.id)).rejects.toThrow("CORRECTION_READBACK_INVALID");
 auth.currentUser={uid:"other"};await expect(session.read(form.id)).rejects.toThrow("AUTH_SCOPE_CHANGED");
 await store.close();
});
