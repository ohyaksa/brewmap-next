// Shared test-only IndexedDB fixture. No browser or production writes.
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

export class FakeIndexedDB {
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
