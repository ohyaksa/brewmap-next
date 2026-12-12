import {expect,it,vi} from "vitest";
import type {User} from "firebase/auth";
import {createProductionScreenRepository,firstLibrarySaveUiEnabled,firstLibrarySaveRepository} from "./productionScreenRepository";
const user={uid:"test",getIdToken:async()=>"synthetic"} as User;
const recipe={name:"테스트",brewMethod:"Pour-over",doseG:"20",contactWaterG:"300",bypassWaterG:"",waterTempC:"93",brewTimeSeconds:"150",grinderSetting:"14",grinderScale:"Encore",equipmentNote:""};
it("preserves authenticated request IDs and existing fields, refuses cross-account response",async()=>{
 let uid="test";const fetchImpl=vi.fn(async(_url:RequestInfo|URL,init?:RequestInit)=>{expect(init?.headers).toMatchObject({Authorization:"Bearer synthetic","Content-Type":"application/json"});expect(init?.redirect).toBe("error");expect(JSON.parse(String(init?.body))).toEqual({operationId:"r1",input:recipe,publishedAt:"2026-12-06T00:00:00Z",parentId:null});return Response.json({status:"VERIFIED",id:"parent1",form:{...recipe,id:"v1",versionNo:1,publishedAt:"2026-12-06T00:00:00Z"}});});
 const repo=createProductionScreenRepository(user,{fetchImpl,currentUid:()=>uid});
 expect((await repo.createRecipe(recipe,"r1","2026-12-06T00:00:00Z")).versions[0].doseG).toBe("20");
 uid="other";await expect(repo.listBeans()).rejects.toThrow("로그인 계정");expect(fetchImpl).toHaveBeenCalledTimes(1);
});
it("reads bounded pages and never claims partial data when a cursor repeats",async()=>{
 const fetchImpl=vi.fn(async()=>Response.json({status:"VERIFIED",records:[],nextCursor:"same"}));
 const repo=createProductionScreenRepository(user,{fetchImpl,currentUid:()=>user.uid});
 await expect(repo.listBeans()).rejects.toThrow("페이지 반복");expect(fetchImpl).toHaveBeenCalledTimes(2);
});

it("reads owner purchases once without per-bean query and preserves original purchase forms",async()=>{
 const form={id:"p1",beanId:"b1",coffeeLotId:null,date:"2026-12-06",quantity:200,unit:"g",seller:"test",product:"test",amount:"",currency:"KRW",roastDate:"",bestBefore:"",memo:""};
 const fetchImpl=vi.fn(async(url:RequestInfo|URL)=>{expect(String(url)).toContain("/v1/library?kind=purchases");return Response.json({status:"VERIFIED",records:[{id:"p1",beanId:"b1",form}],nextCursor:null});});
 const repo=createProductionScreenRepository(user,{fetchImpl,currentUid:()=>user.uid});
 expect(await repo.listAllPurchases!()).toEqual([form]);expect(fetchImpl).toHaveBeenCalledTimes(1);
});

it("first save UI requires approved origin, read flag and both full Runtime flags off",()=>{
 const flags={origin:"https://ohyaksa.github.io",emulator:false,flag:"true",readFlag:"true",runtimeFlag:"false",libraryFlag:"false"};
 expect(firstLibrarySaveUiEnabled(flags)).toBe(true);
 for(const v of [{flag:undefined},{readFlag:"false"},{runtimeFlag:"true"},{libraryFlag:"true"},{emulator:true},{origin:"https://unreviewed.example"}])expect(firstLibrarySaveUiEnabled({...flags,...v})).toBe(false);
});
it("first save adapter exposes only basic saves and existing reads, never advanced product writes",()=>{
 const fetchImpl=vi.fn<typeof fetch>();
 const repo=firstLibrarySaveRepository(createProductionScreenRepository(user,{fetchImpl,currentUid:()=>user.uid}));
 expect(Object.keys(repo).sort()).toEqual(["appendRecipeVersion","createBean","createPurchase","createRecipe","listAllPurchases","listBeans","listCatalogBeans","listInventoryInputs","listLots","listPurchases","listRecipes"].sort());
 expect(fetchImpl).not.toHaveBeenCalled();
});
