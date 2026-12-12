import type {UserPorts} from "../../../tools/slice1-firestore-demo/src/create-slice1-domain-runtime.mjs";
import {createProductionScreenRepository,productionScreenEnabled,firstLibrarySaveConfigured,firstLibrarySaveRepository} from "./productionScreenRepository";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useAuth } from "../../auth/AuthProvider";
import { firebaseAuth, firebaseDb, firebaseDemoEmulatorEnabled } from "../../firebase";
import { createFirebaseAuthScopedSlice1PendingOperationStore, type Slice1PendingOperationStore } from "./slice1-pending-operation-store";
import type { BeanMasterView, CoffeeLotView, PurchaseRecordView, RecipeView, RecipeVersionView, Slice1ScreenRepository } from "./slice1Types";
import type { RecipeInput } from "../recipes/recipeValidation";

type RuntimeState = { repository:Slice1ScreenRepository|null; pendingStore:Slice1PendingOperationStore|null; loading:boolean; error:string; retry:()=>void };
type RepositoryState = { ownerUid:string; value:Slice1ScreenRepository; pendingStore:Slice1PendingOperationStore };
type RuntimeError = { ownerUid:string; message:string };
const Context = createContext<RuntimeState>({repository:null,pendingStore:null,loading:false,error:"",retry:()=>undefined});
function messageOf(error:unknown):string {
 const code=(error as {code?:string}|null)?.code;
 if(code==="AUTH_UID_REQUIRED"||code==="BREWMAP_AUTHENTICATION_REQUIRED")return "로그인해야 저장할 수 있습니다.";
 if(code==="IDENTITY_MAPPING_NOT_UNIQUE"||code==="ACCOUNT_NOT_FOUND")return "Demo IdentityCrosswalk / USER_ACCOUNT 연결이 없습니다. 안내된 Demo 시드 절차를 실행해 주세요.";
 if(code==="IDENTITY_MAPPING_MISMATCH")return "인증 계정과 소유자 연결이 일치하지 않아 저장을 차단했습니다.";
 if(code==="ACCOUNT_STATE_NOT_ACTIVE"||code==="ACCOUNT_STATE_UNKNOWN")return "계정 상태가 ACTIVE가 아니거나 확인되지 않아 저장을 차단했습니다.";
 if(code==="permission-denied"||code==="firestore/permission-denied")return "Firestore Emulator Rules에서 접근을 거부했습니다.";
 return error instanceof Error?error.message:"저장소 연결에 실패했습니다.";
}
function toVersion(parentName:string,item:Record<string,any>):RecipeVersionView {
 const snapshot=(item.snapshot&&typeof item.snapshot==="object"?item.snapshot:item) as Partial<RecipeInput> & {publishedAt?:string};
 // Project only approved RecipeInput fields. Firestore owner, parent, version,
 // immutability and provenance metadata must never flow back into an editable form.
 return {
  name:parentName,
  brewMethod:String(snapshot.brewMethod??""),
  doseG:String(snapshot.doseG??""),
  contactWaterG:String(snapshot.contactWaterG??""),
  bypassWaterG:String(snapshot.bypassWaterG??""),
  waterTempC:String(snapshot.waterTempC??""),
  brewTimeSeconds:String(snapshot.brewTimeSeconds??""),
  grinderSetting:String(snapshot.grinderSetting??""),
  grinderScale:String(snapshot.grinderScale??""),
  equipmentNote:String(snapshot.equipmentNote??""),
  id:String(item.id),
  versionNo:Number(item.versionNumber),
  publishedAt:String(snapshot.publishedAt??item.publishedAt??"")
 };
}
function purchaseView(x:Record<string,any>):PurchaseRecordView {
 return {id:x.id,beanId:x.beanId,coffeeLotId:x.coffeeLotId??null,date:x.date??"",quantity:Number(x.quantity??0),unit:x.unit??"g",seller:x.seller??"",product:x.product??"",amount:x.amount??"",currency:x.currency??"KRW",roastDate:x.roastDate??"",bestBefore:x.bestBefore??"",memo:x.memo??""};
}
function screenRepository(domain:UserPorts):Slice1ScreenRepository {
 return {
  async listBeans():Promise<BeanMasterView[]> {
   return (await domain.listBeans()).map((x:any)=>({id:x.id,name:x.name??"",country:x.country??"",region:x.region??"",farm:x.farm??"",producer:x.producer??"",varieties:x.varieties??"",process:x.process??"",altitude:x.altitude??""}));
  },
  async createBean(input,operationId,createdAt) {
   const saved=await domain.createBean({...input,id:operationId,createdAt});
   return {id:saved.id,name:saved.name??"",country:saved.country??"",region:saved.region??"",farm:saved.farm??"",producer:saved.producer??"",varieties:saved.varieties??"",process:saved.process??"",altitude:saved.altitude??""};
  },
  async listLots(beanId):Promise<CoffeeLotView[]> {
   return (await domain.listLots(beanId)).map((x:any)=>({id:x.id,beanId:x.beanId,code:x.code??"",harvestYear:x.harvestYear??"",cropSeason:x.cropSeason??"",variety:x.variety??"",process:x.process??""}));
  },
  async listPurchases(beanId):Promise<PurchaseRecordView[]> {
   return (await domain.listPurchases(beanId)).map(purchaseView);
  },
  async listAllPurchases() {
   return (await domain.listAllPurchases()).map(purchaseView);
  },
  async createPurchase(input,operationId,createdAt) {
   const saved=await domain.createPurchase({...input,id:operationId,coffeeLotId:input.coffeeLotId||null,createdAt});
   return purchaseView(saved);
  },
  async listRecipes():Promise<RecipeView[]> {
   return (await domain.listRecipes()).map((x:any)=>({id:x.id,name:x.name,versions:x.versions.map((v:any)=>toVersion(x.name,v))}));
  },
  async createRecipe(input,operationId,publishedAt) {
   const {name,...snapshot}=input;
   const result=await domain.createRecipe({id:operationId,name:name.trim(),createdAt:publishedAt},{...snapshot,publishedAt},operationId);
   return {id:result.parent.id,name:result.parent.name,versions:[toVersion(result.parent.name,result.version)]};
  },
  async appendRecipeVersion(recipeId,input,operationId,publishedAt) {
   const {name,...snapshot}=input;
   const result=await domain.appendRecipeVersion(recipeId,{...snapshot,publishedAt},operationId);
   return toVersion(name,result);
  }
 };
}
export function Slice1RuntimeProvider({children}:{children:ReactNode}) {
 const {user}=useAuth();
 const authUid=user?.uid??null;
 const [repositoryState,setRepositoryState]=useState<RepositoryState|null>(null);
 const [loadingOwnerUid,setLoadingOwnerUid]=useState<string|null>(null);
 const [runtimeError,setRuntimeError]=useState<RuntimeError|null>(null);
 const [retryKey,setRetryKey]=useState(0);
 const retry=useCallback(()=>setRetryKey((v)=>v+1),[]);
 useEffect(()=>{
  let active=true;
  let scopedPendingStore:Slice1PendingOperationStore|null=null;
  setRepositoryState(null);setRuntimeError(null);
  const db = firebaseDb;
  const production=!firebaseDemoEmulatorEnabled&&productionScreenEnabled();
  const firstProduction=!firebaseDemoEmulatorEnabled&&!production&&firstLibrarySaveConfigured();
  const anyProduction=production||firstProduction;
  if(!authUid||!firebaseAuth||(!anyProduction&&(!firebaseDemoEmulatorEnabled||!db))){setLoadingOwnerUid(null);return;}
  setLoadingOwnerUid(authUid);
  try {
   scopedPendingStore=createFirebaseAuthScopedSlice1PendingOperationStore({auth:firebaseAuth,namespace:anyProduction?"production":"demo"});
  } catch (reason) {
   setLoadingOwnerUid(null);
   setRuntimeError({ownerUid:authUid,message:messageOf(reason)});
   return;
  }
  if(anyProduction){
   const current=firebaseAuth.currentUser;
   if(!current||current.uid!==authUid){setLoadingOwnerUid(null);void scopedPendingStore?.close();return;}
   const full=createProductionScreenRepository(current);
   const repository=firstProduction?firstLibrarySaveRepository(full):full;
   void repository.listBeans().then(()=>{if(!active)return;setRepositoryState({ownerUid:authUid,value:repository,pendingStore:scopedPendingStore!});setLoadingOwnerUid(null);setRuntimeError(null);}).catch((reason:unknown)=>{void scopedPendingStore?.close();if(active){setLoadingOwnerUid(null);setRuntimeError({ownerUid:authUid,message:messageOf(reason)});}});
   return ()=>{active=false;void scopedPendingStore?.close();};
  }
  void import("../../../tools/slice1-firestore-demo/src/create-slice1-domain-runtime.mjs")
   .then(({createSlice1DomainRuntime})=>{
    const domain=createSlice1DomainRuntime({db:db!}).forAuthUid(authUid);
    return domain.probe().then(()=>domain);
   })
   .then((domain)=>{if(!active){void scopedPendingStore?.close();return;}setRepositoryState({ownerUid:authUid,value:screenRepository(domain),pendingStore:scopedPendingStore!});setLoadingOwnerUid(null);setRuntimeError(null);})
   .catch((reason:unknown)=>{void scopedPendingStore?.close();if(!active)return;setRepositoryState(null);setLoadingOwnerUid(null);setRuntimeError({ownerUid:authUid,message:messageOf(reason)});});
  return ()=>{active=false;void scopedPendingStore?.close();};
 },[authUid,retryKey]);
 // Do not expose a repository created for the previous auth session, even for
 // the render before the auth-change effect runs.
 const repository=authUid&&repositoryState?.ownerUid===authUid?repositoryState.value:null;
 const pendingStore=authUid&&repositoryState?.ownerUid===authUid?repositoryState.pendingStore:null;
 const loading=Boolean(authUid&&loadingOwnerUid===authUid);
 const error=authUid&&runtimeError?.ownerUid===authUid?runtimeError.message:"";
 const value=useMemo(()=>({repository,pendingStore,loading,error,retry}),[repository,pendingStore,loading,error,retry]);
 return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useSlice1Runtime(){return useContext(Context);}
