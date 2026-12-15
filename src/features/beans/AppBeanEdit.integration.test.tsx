// @vitest-environment jsdom
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import type {Slice1ScreenRepository} from "../slice1/slice1Types";
import type {BeanEditSnapshot} from "./beanEditSessionCandidate";
// @ts-expect-error Reuse the existing server-side isolated fixture (no TS declarations).
import {fixture,uid,plain} from "../../../tools/database/test/bean-edit-fixture.mjs";
// @ts-expect-error Existing isolated server endpoint has no TS declarations.
import {createIsolatedBeanEditEndpoint} from "../../../tools/database/src/bean-edit-candidate.mjs";
import App from "../../App";

const state=vi.hoisted(()=>({
 demo:true,auth:{currentUser:{uid:"synthetic-uid",email:"fixture@example.invalid",getIdToken:vi.fn(async()=>"signed")} as {uid:string;email:string;getIdToken:()=>Promise<string>}|null},
 repo:null as Slice1ScreenRepository|null
}));
vi.mock("../../firebase",()=>({get firebaseDemoEmulatorEnabled(){return state.demo;},firebaseAuth:state.auth,firebaseDb:null,firebaseApp:null}));
vi.mock("../../auth/AuthProvider",()=>({useAuth:()=>({user:state.auth.currentUser,loading:false,logout:vi.fn()})}));
vi.mock("../slice1/Slice1RuntimeProvider",()=>({useSlice1Runtime:()=>({repository:state.repo,pendingStore:null,loading:false,error:"",retry:vi.fn()})}));
// These unrelated screens are not part of this isolated connection test.
vi.mock("../../auth/AccountActorStatus",()=>({default:()=>null}));
vi.mock("../dashboard/QuickBrewHome",()=>({default:()=>null}));
vi.mock("../brewlog/OwnerLibraryPanel",()=>({default:()=>null,ownerLibraryConfigured:()=>false}));

beforeEach(()=>{state.demo=true;state.auth.currentUser={uid,email:"fixture@example.invalid",getIdToken:vi.fn(async()=>"signed")};vi.spyOn(window,"scrollTo").mockImplementation(()=>{});});
afterEach(()=>{cleanup();vi.restoreAllMocks();state.repo=null;});
function setup(){
 const f=fixture(),beanId:string=f.bean.bean_id;
 const links={
  purchase:{id:"purchase-linked",beanId,coffeeLotId:"lot-linked",date:"2026-12-01",quantity:200,unit:"g",seller:"Fixture seller",product:"Fixture purchase",amount:"12000",currency:"KRW",roastDate:"",bestBefore:"",memo:""},
  recipe:{id:"recipe-linked",beanId},brew:{id:"brew-linked",beanId,purchaseId:"purchase-linked"}
 };
 // Sentinel documents share the real isolated transaction fixture: the editor
 // must leave all linked records byte-for-byte unchanged.
 for(const [collection,value] of Object.entries(links))f.docs.set(collection+"/"+value.id,{fields:structuredClone(value)});
 const beforeLinks=Array.from((f.docs as Map<string,unknown>).entries()).filter(([path])=>path!==f.path);
 const listBeans=vi.fn(async()=>{
  const row=plain(f.docs.get(f.path)),view:BeanEditSnapshot=await f.editor.read(beanId);
  return [{id:row.bean_id,name:view.name,country:view.country,region:view.region,farm:view.farm,producer:view.producer,
    varieties:view.varieties.join(", "),process:view.process.join(", "),altitude:view.altitude}];
 });
 const catalog={id:"catalog-only",name:"Shared fixture",country:"",region:"",farm:"",producer:"",varieties:"",process:"",altitude:""};
 const listLots=vi.fn(async(id:string)=>id===beanId?[{id:"lot-linked",beanId,code:"FIXTURE LOT",harvestYear:"",cropSeason:"",variety:"",process:""}]:[]);
 const listPurchases=vi.fn(async(id:string)=>id===beanId?[links.purchase]:[]);
 state.repo={listBeans,listLots,listPurchases,listCatalogBeans:async()=>[catalog],createBean:vi.fn(),createPurchase:vi.fn(),listRecipes:vi.fn(async()=>[]),createRecipe:vi.fn(),appendRecipeVersion:vi.fn()};
 const endpoint=createIsolatedBeanEditEndpoint({mode:"isolated_bean_edit_endpoint_test",enabled:true,
  authenticate:async(token:string)=>{if(token!=="signed")throw Error("DENIED");return uid;},
  openEditor:async(principal:string)=>{if(principal!==uid)throw Error("DENIED");return f.editor;}});
 const dispatch=vi.fn((request:Request):Promise<Response>=>endpoint(request));
 return {f,beanId,links,beforeLinks,listBeans,listLots,listPurchases,dispatch};
}
async function choosePrivate(){
 fireEvent.click(screen.getByRole("button",{name:"원두 관리"}));
 fireEvent.click(await screen.findByRole("button",{name:/Synthetic bean/}));
}
function editor(){return within(screen.getByRole("region",{name:"원두 정보 수정"}));}

it("actual App private detail saves via the existing endpoint and refreshes the retained bean and purchase/LOT links; cancel is zero-write",async()=>{
 const x=setup();render(<App isolatedBeanEdit={{enabled:true,dispatch:x.dispatch}}/>);
 await choosePrivate();
 fireEvent.click(await editor().findByRole("button",{name:"원두 정보 수정"}));
 await editor().findByDisplayValue("Koke");
 fireEvent.change(editor().getByLabelText("산지"),{target:{value:"Discard me"}});
 fireEvent.click(editor().getByRole("button",{name:"수정 취소"}));
 expect(x.f.writes()).toBe(0);expect(x.dispatch).toHaveBeenCalledTimes(1);
 fireEvent.click(editor().getByRole("button",{name:"원두 정보 수정"}));
 await editor().findByDisplayValue("Koke");
 fireEvent.change(editor().getByLabelText("원두명"),{target:{value:"Updated synthetic bean"}});
 fireEvent.change(editor().getByLabelText("산지"),{target:{value:"Updated region"}});
 fireEvent.click(editor().getByRole("button",{name:"원두 정보 저장"}));
 await editor().findByText("원두 수정 저장 확인");
 await screen.findByRole("button",{name:/Updated synthetic bean/});
 await screen.findByText("FIXTURE LOT");
 await waitFor(()=>expect(x.listPurchases).toHaveBeenCalledTimes(2));
 expect(x.listLots).toHaveBeenCalledTimes(2);expect(x.listBeans).toHaveBeenCalledTimes(2);
 expect(x.dispatch).toHaveBeenCalledTimes(4);
 expect(x.f.writes()).toBe(1);
 expect((await x.f.editor.read(x.beanId)).region).toBe("Updated region");
 expect(plain(x.f.docs.get(x.f.path)).bean_id).toBe(x.beanId);
 expect(Array.from((x.f.docs as Map<string,unknown>).entries()).filter(([path])=>path!==x.f.path)).toEqual(x.beforeLinks);
 fireEvent.click(editor().getByRole("button",{name:"수정 취소"}));
 fireEvent.click(editor().getByRole("button",{name:"원두 정보 수정"}));
 await editor().findByDisplayValue("Updated region");
});

it("fails closed on rejected save and re-reads the original without losing links",async()=>{
 const x=setup();render(<App isolatedBeanEdit={{enabled:true,dispatch:x.dispatch}}/>);await choosePrivate();
 fireEvent.click(await editor().findByRole("button",{name:"원두 정보 수정"}));
 await editor().findByDisplayValue("Koke");
 x.f.abort(true);
 fireEvent.change(editor().getByLabelText("산지"),{target:{value:"Rejected"}});
 fireEvent.click(editor().getByRole("button",{name:"원두 정보 저장"}));
 await editor().findByText("저장 상태 또는 다른 기기 변경을 확인하려면 다시 조회해 주세요.");
 expect(editor().queryByRole("button",{name:"원두 정보 저장"})).toBeNull();expect(x.f.writes()).toBe(0);
 x.f.abort(false);fireEvent.click(editor().getByRole("button",{name:"원두 다시 조회"}));
 await editor().findByDisplayValue("Koke");
 expect(Array.from((x.f.docs as Map<string,unknown>).entries()).filter(([path])=>path!==x.f.path)).toEqual(x.beforeLinks);
});

it("no normal App, disabled, non-emulator or catalog edit entry; revoked account cannot open the editor",async()=>{
 const x=setup();const view=render(<App/>);await choosePrivate();
 expect(screen.queryByRole("region",{name:"원두 정보 수정"})).toBeNull();
 view.rerender(<App isolatedBeanEdit={{enabled:false,dispatch:x.dispatch}}/>);
 expect(screen.queryByRole("region",{name:"원두 정보 수정"})).toBeNull();
 state.demo=false;view.rerender(<App isolatedBeanEdit={{enabled:true,dispatch:x.dispatch}}/>);
 expect(screen.queryByRole("region",{name:"원두 정보 수정"})).toBeNull();
 state.demo=true;view.rerender(<App isolatedBeanEdit={{enabled:true,dispatch:x.dispatch}}/>);
 await editor().findByRole("button",{name:"원두 정보 수정"});
 fireEvent.click(await screen.findByRole("button",{name:/Shared fixture/}));
 expect(screen.queryByRole("region",{name:"원두 정보 수정"})).toBeNull();
 expect(x.dispatch).not.toHaveBeenCalled();
 fireEvent.click(await screen.findByRole("button",{name:/Synthetic bean/}));
 fireEvent.click(await editor().findByRole("button",{name:"원두 정보 수정"}));
 await editor().findByDisplayValue("Koke");
 fireEvent.change(editor().getByLabelText("산지"),{target:{value:"Blocked after gate closes"}});
 view.rerender(<App isolatedBeanEdit={{enabled:false,dispatch:x.dispatch}}/>);
 expect(screen.queryByRole("button",{name:"원두 정보 저장"})).toBeNull();
 expect(x.dispatch).toHaveBeenCalledTimes(1);
 view.rerender(<App isolatedBeanEdit={{enabled:true,dispatch:x.dispatch}}/>);
 x.f.active(false);
 fireEvent.click(await editor().findByRole("button",{name:"원두 정보 수정"}));
 await editor().findByText("수정할 원두를 확인할 수 없습니다.");
 expect(editor().queryByRole("button",{name:"원두 정보 저장"})).toBeNull();expect(x.f.writes()).toBe(0);
});

it("a committed save with failed readback is not repeated and remains recoverable by a fresh read",async()=>{
 const x=setup();let reads=0;
 const dispatch=vi.fn(async(request:Request)=>request.url.endsWith("/read")&&++reads===2
  ?Response.json({error:"SYNTHETIC_READBACK_FAILURE"},{status:503}):x.dispatch(request));
 render(<App isolatedBeanEdit={{enabled:true,dispatch}}/>);await choosePrivate();
 fireEvent.click(await editor().findByRole("button",{name:"원두 정보 수정"}));
 await editor().findByDisplayValue("Koke");
 fireEvent.change(editor().getByLabelText("산지"),{target:{value:"Committed region"}});
 fireEvent.click(editor().getByRole("button",{name:"원두 정보 저장"}));
 await editor().findByText("저장 확인 · 원두 다시 조회 필요");
 expect(editor().queryByRole("button",{name:"원두 정보 저장"})).toBeNull();
 await waitFor(()=>expect(editor().getByRole("button",{name:"원두 다시 조회"})).not.toHaveProperty("disabled",true));
 fireEvent.click(editor().getByRole("button",{name:"원두 다시 조회"}));
 await editor().findByDisplayValue("Committed region");
 expect(x.f.writes()).toBe(1);expect(dispatch.mock.calls.filter(([r])=>r.url.endsWith("/write"))).toHaveLength(1);
});
