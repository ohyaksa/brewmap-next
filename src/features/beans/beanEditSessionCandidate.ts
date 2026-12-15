export const beanEditScalars=["name","country","region","subregion","farm","producer","altitude","species","cooperative","mill"] as const;
type Scalar=typeof beanEditScalars[number];
export type BeanEditSnapshot=Record<Scalar,string>&{id:string;revision:string;varieties:string[];process:string[];sourceEvidenceRefs:string[]};
export type BeanEditChanges=Partial<Record<Scalar,string>&{varieties:string[];process:string[]}>;
export type BeanEditSource={url:string;capturedText:string};
export type BeanEditRequest={beanId:string;expectedRevision:string;operationId:string;changes:BeanEditChanges;source:BeanEditSource|null};
export type BeanEditSession={read:(id:string)=>Promise<BeanEditSnapshot>;save:(request:BeanEditRequest)=>Promise<{saved:true;snapshot:BeanEditSnapshot|null}>};
const id=(v:unknown)=>typeof v==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(v);
function snapshot(v:unknown,beanId:string):v is BeanEditSnapshot{
 if(!v||typeof v!=="object")return false;
 const r=v as BeanEditSnapshot;
 return r.id===beanId&&id(r.id)&&typeof r.revision==="string"&&/^[a-f0-9]{64}$/.test(r.revision)&&
  beanEditScalars.every(k=>typeof r[k]==="string")&&
  [r.varieties,r.process].every(x=>Array.isArray(x)&&x.every(s=>typeof s==="string"))&&Array.isArray(r.sourceEvidenceRefs)&&r.sourceEvidenceRefs.every(id);
}
// Isolated dispatch only; production URL and state are supplied by neither
// this session nor the editor panel.
export function createIsolatedBeanEditSession(o:{
 mode:"isolated_bean_edit_test";uid:string;currentUid:()=>string|null;
 getToken:()=>Promise<string>;dispatch:(r:Request)=>Promise<Response>;
}):BeanEditSession{
 if(o.mode!=="isolated_bean_edit_test"||!id(o.uid))throw Error("BEAN_EDIT_ISOLATION_REQUIRED");
 const scope=()=>{if(o.currentUid()!==o.uid)throw Error("BEAN_EDIT_AUTH_SCOPE_CHANGED");};
 async function send(action:"read"|"write",body:unknown){
  scope();const token=await o.getToken();scope();
  if(!token||/\s/.test(token))throw Error("BEAN_EDIT_AUTH_REQUIRED");
  const response=await o.dispatch(new Request("https://isolated.invalid/isolated/bean-edit/"+action,{
   method:"POST",headers:{Authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify(body)
  }));
  scope();const result=await response.json();scope();
  if(!response.ok)throw Error(response.status===409?"BEAN_EDIT_CONFLICT":"BEAN_EDIT_UNAVAILABLE");
  return result;
 }
 async function read(beanId:string){
  const result=await send("read",{beanId});if(!snapshot(result,beanId))throw Error("BEAN_EDIT_READBACK_INVALID");return result;
 }
 let busy=false;
 return {
  read,
  async save(request){
   if(busy)throw Error("BEAN_EDIT_BUSY");busy=true;
   try{
    const receipt=await send("write",request);
    if(receipt?.id!==request.beanId||receipt.status!=="UPDATED_ISOLATED"||receipt.refreshRequired!==true)throw Error("BEAN_EDIT_RECEIPT_INVALID");
    try{return {saved:true,snapshot:await read(request.beanId)};}
    catch{scope();return {saved:true,snapshot:null};}
   }finally{busy=false;}
  }
 };
}
