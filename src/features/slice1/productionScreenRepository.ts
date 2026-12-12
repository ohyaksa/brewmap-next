import type {User} from "firebase/auth";
import type {BeanMasterView,PurchaseRecordView,CoffeeLotView,RecipeView,RecipeVersionView,Slice1ScreenRepository,RegisteredProduct,RegisteredVendor,RoastBatchView,SellerProfileFieldView,SellerEvidenceView} from "./slice1Types";
import {firebaseAuth} from "../../firebase";
import {validateRecipeInput} from "../recipes/recipeValidation";
const ENDPOINT="https://brewmap-runtime.ohchanwuk.workers.dev";
export const productionScreenEnabled=()=>import.meta.env.VITE_BREWMAP_RUNTIME_UI_ENABLED==="true"&&import.meta.env.VITE_BREWMAP_RUNTIME_API_URL===ENDPOINT&&import.meta.env.VITE_BREWMAP_LIBRARY_SCREEN_ENABLED==="true";
// First save rollout: independent of full Runtime and product write UI.
export function firstLibrarySaveUiEnabled({origin,emulator,flag,readFlag,runtimeFlag,libraryFlag}:{origin:string;emulator:boolean;flag?:string;readFlag?:string;runtimeFlag?:string;libraryFlag?:string}){
 return !emulator&&origin==="https://ohyaksa.github.io"&&flag==="true"&&readFlag==="true"&&runtimeFlag==="false"&&libraryFlag==="false";
}
export const firstLibrarySaveConfigured=()=>firstLibrarySaveUiEnabled({origin:window.location.origin,emulator:false,flag:import.meta.env.VITE_BREWMAP_FIRST_LIBRARY_SAVE_UI_ENABLED,readFlag:import.meta.env.VITE_BREWMAP_LIBRARY_READ_UI_ENABLED,runtimeFlag:import.meta.env.VITE_BREWMAP_RUNTIME_UI_ENABLED,libraryFlag:import.meta.env.VITE_BREWMAP_LIBRARY_SCREEN_ENABLED});
export const productionLibraryScreenEnabled=()=>productionScreenEnabled()||firstLibrarySaveConfigured();
export function firstLibrarySaveRepository(repo:Slice1ScreenRepository):Slice1ScreenRepository{
 return Object.freeze({listBeans:repo.listBeans,createBean:repo.createBean,listLots:repo.listLots,listPurchases:repo.listPurchases,listAllPurchases:repo.listAllPurchases,createPurchase:repo.createPurchase,listCatalogBeans:repo.listCatalogBeans,listInventoryInputs:repo.listInventoryInputs,listRecipes:repo.listRecipes,createRecipe:repo.createRecipe,appendRecipeVersion:repo.appendRecipeVersion});
}
const id=(v:unknown):v is string=>typeof v==="string"&&/^[-A-Za-z0-9_]{1,150}$/.test(v);
const requireValue=(v:unknown)=>{if(!v)throw Error("운영 저장소 응답을 검증할 수 없습니다.");};
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const text=(v:unknown)=>typeof v==="string"?v:typeof v==="number"&&Number.isFinite(v)?String(v):"";
const val=(v:unknown)=>plain(v)?text(v.value):"";
const names=["name","brewMethod","doseG","contactWaterG","bypassWaterG","waterTempC","brewTimeSeconds","grinderSetting","grinderScale","equipmentNote"];
const purchaseStrings=["beanId","date","unit","seller","product","amount","currency","roastDate","bestBefore","memo"];
function purchase(v:unknown):PurchaseRecordView{
 if(!plain(v)||!id(v.id)||!purchaseStrings.every(k=>typeof v[k]==="string")||!id(v.beanId)||!(v.coffeeLotId===null||id(v.coffeeLotId))||typeof v.quantity!=="number"||!Number.isFinite(v.quantity)||v.quantity<=0||!["g","kg"].includes(String(v.unit)))throw Error("구매 원본 양식 확인 실패");
 return Object.fromEntries([["id",v.id],["quantity",v.quantity],["coffeeLotId",v.coffeeLotId],...purchaseStrings.map(k=>[k,v[k]])]) as PurchaseRecordView;
}
function version(v:unknown):RecipeVersionView{
 if(!plain(v)||!id(v.id)||!names.every(k=>typeof v[k]==="string")||typeof v.versionNo!=="number"||!Number.isSafeInteger(v.versionNo)||v.versionNo<1||typeof v.publishedAt!=="string"||!Number.isFinite(Date.parse(v.publishedAt)))throw Error("레시피 원본 양식 확인 실패");
 const r=Object.fromEntries([["id",v.id],["versionNo",v.versionNo],["publishedAt",v.publishedAt],...names.map(k=>[k,v[k]])]) as RecipeVersionView;
 requireValue(!validateRecipeInput(r));return r;
}
function recipe(v:unknown):RecipeView{
 if(!plain(v)||!id(v.id)||typeof v.name!=="string"||!Array.isArray(v.versions)||v.versions.length===0||v.versions.length>100)throw Error("레시피 버전 확인 실패");
 const versions=v.versions.map(version);requireValue(versions.every((x,i)=>x.versionNo===i+1&&x.name===v.name));return {id:v.id,name:v.name,versions};
}
function bean(r:Record<string,unknown>):BeanMasterView{
 if(!id(r.id)||typeof r.label!=="string")throw Error("원두 기록 확인 실패");
 return {id:r.id,name:r.label,country:val(r.country),region:val(r.region),farm:val(r.farm),producer:val(r.producer),varieties:Array.isArray(r.varieties)?r.varieties.map(val).filter(Boolean).join(", "):"",process:Array.isArray(r.process)?r.process.map(val).filter(Boolean).join(", "):"",altitude:val(r.altitude),...(val(r.subregion)?{subregion:val(r.subregion)}:{}),...(val(r.cooperative)?{cooperative:val(r.cooperative)}:{}),...(val(r.mill)?{mill:val(r.mill)}:{}),...(val(r.species)?{species:val(r.species)}:{})};
}
export function createProductionScreenRepository(user:User,{fetchImpl=globalThis.fetch,currentUid=()=>firebaseAuth?.currentUser?.uid??null}: {fetchImpl?:typeof fetch;currentUid?:()=>string|null}={}):Slice1ScreenRepository {
 const check=()=>{if(currentUid()!==user.uid)throw Error("로그인 계정이 변경되었습니다.");};
 async function request(path:string,body?:unknown){
  check();const token=await user.getIdToken();check();
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),20000);
  try{
   const response=await fetchImpl(ENDPOINT+path,{method:body===undefined?"GET":"POST",headers:{Authorization:"Bearer "+token,...(body===undefined?{}:{"Content-Type":"application/json"})},...(body===undefined?{}:{body:JSON.stringify(body)}),credentials:"omit",cache:"no-store",redirect:"error",signal:abort.signal});
   const r=await response.json();check();
   if(path==="/v1/library/product-profiles"&&response.status===409&&r.status==="REJECTED_NO_WRITE"&&r.error==="PROFILE_SLOT_CONFLICT"&&plain(body)&&plain(body.input)&&r.operationId===body.operationId&&r.expectedProfileId===body.input.expectedProfileId)throw Object.assign(Error("다른 기기에서 이미 새 상품 프로필 버전을 등록했습니다. 최신 버전을 확인하세요."),{code:"PROFILE_SLOT_CONFLICT_NO_WRITE"});
   if(!response.ok||r.status!=="VERIFIED")throw Error(response.status===409?"기존 저장 요청과 내용이 다릅니다. 원래 입력으로 다시 확인하세요.":"운영 저장소 연결 또는 권한을 확인하세요. 저장 요청은 복구 목록에 유지됩니다.");
   return r;
  }finally{clearTimeout(timer);}
 }
 async function list(kind:string,onPage?:(page:Record<string,unknown>)=>void){
  const records:Record<string,unknown>[]=[];const seen=new Set<string>(),cursors=new Set<string>();let cursor:string|null=null;
  for(let page=0;page<100;page++){
   const q=new URLSearchParams({kind});if(cursor)q.set("cursor",cursor);
   const r=await request("/v1/library?"+q);onPage?.(r);
   if(!Array.isArray(r.records)||r.records.length>20||!(r.nextCursor===null||id(r.nextCursor)))throw Error("운영 목록 형식 오류");
   for(const v of r.records){if(!plain(v)||!id(v.id)||seen.has(v.id))throw Error("운영 목록 중복 또는 형식 오류");seen.add(v.id);records.push(v);}
   if(r.nextCursor===null)return records;
   if(cursors.has(r.nextCursor))throw Error("운영 목록 페이지 반복");cursors.add(r.nextCursor);cursor=r.nextCursor;
  }
  throw Error("운영 목록 한도 초과 · 부분 목록을 사용하지 않습니다.");
 }
 return {
  listBeans:async()=> (await list("beans")).map(bean),
  createBean:async(input,operationId)=>{const r=await request("/v1/library/beans",{operationId,input});if(!id(r.id))throw Error("원두 등록 응답 오류");if(r.duplicateCandidate===true)throw Object.assign(Error("완전히 동일한 원두 입력 후보가 있어 새로 저장하지 않았습니다. 기존 원두를 확인하고 선택하세요."),{code:"BEAN_DUPLICATE_CANDIDATE_NO_WRITE",candidateId:r.id});return {...input,id:r.id,name:input.name.trim()};},
  listLots:async(beanId):Promise<CoffeeLotView[]>=> (await list("lots")).filter(r=>r.beanId===beanId).map(r=>({id:String(r.id),beanId,code:text(r.code),harvestYear:val(r.harvestYear),cropSeason:val(r.harvestPeriod),variety:"",process:val(r.process)})),
  listAllPurchases:async()=> (await list("purchases")).filter(r=>r.form!==null).map(r=>purchase(r.form)),
  listPurchases:async(beanId)=> (await list("purchases")).filter(r=>r.beanId===beanId&&r.form!==null).map(r=>purchase(r.form)),
  createPurchase:async(input,operationId)=>{const r=await request("/v1/library/purchases",{operationId,input:{...input,coffeeLotId:input.coffeeLotId??null}});const saved=purchase(r.form);requireValue(saved.id===r.id&&saved.beanId===input.beanId);return saved;},
  listInventoryInputs:async()=>{
   const [purchases,usage]=await Promise.all([list("inventoryPurchases"),list("inventoryUsage")]);
   const positiveOrNull=(v:unknown):v is number|null=>v===null||typeof v==="number"&&Number.isFinite(v)&&v>0;
   return {purchases:purchases.map(r=>{if(!id(r.id)||!(r.beanId===null||id(r.beanId))||typeof r.status!=="string"||!positiveOrNull(r.weightG))throw Error("재고 구매 자료 검증 실패");return {id:r.id,beanId:r.beanId,status:r.status,weightG:r.weightG};}),usage:usage.map(r=>{if(!id(r.id)||!(r.beanId===null||id(r.beanId))||!(r.purchaseId===null||id(r.purchaseId))||!positiveOrNull(r.doseG))throw Error("재고 추출 자료 검증 실패");return {id:r.id,beanId:r.beanId,purchaseId:r.purchaseId,doseG:r.doseG};})};
  },
  listCatalogBeans:async()=> (await list("catalogBeans")).map(bean),
  listProductLibrary:async()=>{
   let flags:{productWriteEnabled:boolean;selectedPurchaseWriteEnabled:boolean;profileWriteEnabled:boolean;lotWriteEnabled:boolean;roastWriteEnabled:boolean}|null=null;
   const [rows,vendorRows,catalogResult]=await Promise.all([list("products",page=>{
    const c=page.productCapabilities;if(!plain(c)||typeof c.productWriteEnabled!=="boolean"||typeof c.selectedPurchaseWriteEnabled!=="boolean")throw Error("상품 등록 서버 기능 확인 실패");
    const next={productWriteEnabled:c.productWriteEnabled,selectedPurchaseWriteEnabled:c.selectedPurchaseWriteEnabled,profileWriteEnabled:c.profileWriteEnabled===true,lotWriteEnabled:c.lotWriteEnabled===true,roastWriteEnabled:c.roastWriteEnabled===true};
    if(flags&&(flags.productWriteEnabled!==next.productWriteEnabled||flags.selectedPurchaseWriteEnabled!==next.selectedPurchaseWriteEnabled||flags.profileWriteEnabled!==next.profileWriteEnabled||flags.lotWriteEnabled!==next.lotWriteEnabled||flags.roastWriteEnabled!==next.roastWriteEnabled))throw Error("상품 등록 서버 설정이 변경되었습니다.");
    flags=next;
   }),list("vendors"),list("catalogProducts").then(rows=>({rows,error:false})).catch(()=>({rows:[] as Record<string,unknown>[],error:true}))]);
   if(!flags)throw Error("상품 등록 서버 기능 확인 실패");
   const vendors:RegisteredVendor[]=vendorRows.map(r=>{if(!id(r.id)||typeof r.label!=="string")throw Error("판매처 목록 오류");return {id:r.id,name:r.label};});
   const products:RegisteredProduct[]=[...rows,...catalogResult.rows].map(r=>{
    if(!id(r.id)||typeof r.label!=="string"||!(r.beanId===null||id(r.beanId))||!(r.lotId===null||id(r.lotId))||!id(r.vendorId)||typeof r.vendorName!=="string"||!(r.profileVersionId===null||id(r.profileVersionId)))throw Error("상품 목록 오류");
    const profileDetails:Record<string,SellerProfileFieldView>={};
    if(plain(r.profileDetails))for(const [k,v] of Object.entries(r.profileDetails)){if(plain(v)&&typeof v.value==="string"&&v.value.length<=2000&&(v.sourceStatus===null||typeof v.sourceStatus==="string")&&(v.effectiveStatus===null||typeof v.effectiveStatus==="string")&&(v.unit===null||typeof v.unit==="string"))Object.defineProperty(profileDetails,k,{value:{value:v.value,sourceStatus:v.sourceStatus,effectiveStatus:v.effectiveStatus,unit:v.unit},enumerable:true});}
    const evidence:SellerEvidenceView[]=Array.isArray(r.evidence)?r.evidence.filter(v=>plain(v)&&id(v.id)&&typeof v.url==="string"&&typeof v.excerpt==="string"&&typeof v.verificationStatus==="string").slice(0,3).map(v=>({id:v.id,url:v.url,excerpt:v.excerpt,verificationStatus:v.verificationStatus})):[];
    return {id:r.id,name:r.label,profileStatus:typeof r.profileStatus==="string"?r.profileStatus:null,profileDetails,evidence,evidenceCount:typeof r.evidenceCount==="number"&&Number.isSafeInteger(r.evidenceCount)&&r.evidenceCount>=0?r.evidenceCount:0,beanId:r.beanId,lotId:r.lotId,vendorId:r.vendorId,vendorName:r.vendorName,profileVersionId:r.profileVersionId,packageWeightG:typeof r.packageWeightG==="number"&&Number.isFinite(r.packageWeightG)&&r.packageWeightG>0?r.packageWeightG:null,roastLevel:text(r.roastLevel),originGrade:text(r.originGrade),cuppingNotes:text(r.cuppingNotes),accessScope:r.accessScope==="catalog"?"catalog":"private",profileVersionNo:typeof r.profileVersionNo==="number"&&Number.isSafeInteger(r.profileVersionNo)&&r.profileVersionNo>0?r.profileVersionNo:null,sku:text(r.sku)};
   });
   const capabilities=flags as {productWriteEnabled:boolean;selectedPurchaseWriteEnabled:boolean;profileWriteEnabled:boolean;lotWriteEnabled:boolean;roastWriteEnabled:boolean};
   let roasts:RoastBatchView[]=[],roastError=false;
   if(capabilities.roastWriteEnabled)try{roasts=(await list("roasts")).map(r=>{if(!id(r.id)||!id(r.beanId)||!id(r.productId)||!(r.lotId===null||id(r.lotId))||typeof r.roasterName!=="string"||typeof r.roastDate!=="string")throw Error("로스팅 배치 목록 오류");return {id:r.id,beanId:r.beanId,productId:r.productId,lotId:r.lotId,roasterName:r.roasterName,roastDate:r.roastDate,roastLevel:text(r.roastLevel),batchCode:text(r.batchCode)};});}catch{roastError=true;}
   return {products,vendors,roasts,roastError,catalogError:catalogResult.error,...(flags as {productWriteEnabled:boolean;selectedPurchaseWriteEnabled:boolean;profileWriteEnabled:boolean;lotWriteEnabled:boolean;roastWriteEnabled:boolean})};
  },
  createLot:async(input,operationId)=>{const r=await request("/v1/library/lots",{operationId,input});if(!id(r.id)||typeof r.duplicateCandidate!=="boolean")throw Error("LOT 등록 응답 오류");return {id:r.id,duplicateCandidate:r.duplicateCandidate};},
  createProduct:async(input,operationId)=>{const r=await request("/v1/library/products",{operationId,input});if(!id(r.id)||!id(r.profileVersionId))throw Error("상품 등록 응답 오류");return {id:r.id,profileVersionId:r.profileVersionId,duplicateCandidate:r.duplicateCandidate===true};},
  appendProductProfile:async(input,operationId)=>{const r=await request("/v1/library/product-profiles",{operationId,input});if(r.id!==input.productId||!id(r.profileVersionId)||!Number.isSafeInteger(r.version)||r.version<2)throw Error("상품 프로필 응답 오류");return {id:r.id,profileVersionId:r.profileVersionId,version:r.version};},
  createSelectedPurchase:async(input,operationId)=>{const r=await request("/v1/library/selected-purchases",{operationId,input});const saved=purchase(r.form);requireValue(saved.id===r.id&&saved.beanId===input.purchase.beanId);return saved;},
  listRecipes:async()=> (await list("recipes")).filter(r=>r.form!==null).map(r=>recipe(r.form)),
  createRecipe:async(input,operationId,publishedAt)=>{const r=await request("/v1/library/recipes",{operationId,input,publishedAt,parentId:null});const v=version(r.form);if(!id(r.id)||v.versionNo!==1)throw Error("레시피 등록 응답 오류");return {id:r.id,name:v.name,versions:[v]};},
  appendRecipeVersion:async(parentId,input,operationId,publishedAt)=>{const r=await request("/v1/library/recipes",{operationId,input,publishedAt,parentId});requireValue(r.id===parentId);return version(r.form);}
 };
}
