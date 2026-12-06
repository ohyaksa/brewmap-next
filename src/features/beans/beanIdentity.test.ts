import {describe,it,expect} from "vitest";
import {compareReportedBean,findReportedCandidates,filterRegisteredBeans,beanFieldSuggestions,hasReportedIdentityCandidate} from "./beanIdentity";
import type {BeanMasterView} from "../slice1/slice1Types";
const base:BeanMasterView={id:"b",name:"코케 허니",country:"에티오피아",region:"예가체프",farm:"코케",producer:"",varieties:"74110, 74112",process:"허니",altitude:"1800"};
describe("reported bean candidate safety",()=>{
 it("normalizes verified aliases and order without claiming Level 1",()=>{const r=compareReportedBean({...base,country:"Ethiopia",region:"Yirgacheffe",process:"Honey",varieties:"74112,74110"},base);expect(r.level).toBe(2);expect(r.matched).toContain("country");expect(r.unknown).toContain("producer");});
 it("different process remains Level 4 despite same name",()=>expect(compareReportedBean({...base,process:"워시드"},base).level).toBe(4));
 it("different varieties are not merged",()=>expect(compareReportedBean({...base,varieties:"74111"},base).level).toBe(4));
 it("unknown is not equality",()=>{const r=compareReportedBean({...base,farm:"미확인",varieties:"",process:"unknown"},base);expect(r.level).toBe(3);expect(r.unknown).toContain("process");});
 it("free text location mismatch remains unresolved",()=>expect(compareReportedBean({...base,region:"예가체프 코케"},base).unknown).toContain("region"));
 it("blank search returns no candidates and same name conflict stays visible",()=>{expect(findReportedCandidates({...base,name:"",country:""},[base])).toEqual([]);expect(findReportedCandidates({...base,process:"washed"},[base])[0].level).toBe(4);});
 it("registered search preserves full source data",()=>{expect(filterRegisteredBeans([base],"허니")).toEqual([base]);expect(filterRegisteredBeans([base],"kenya")).toEqual([]);});
});

describe("cascading local DB suggestions",()=>{
 const other={...base,id:"other",country:"Kenya",region:"Nyeri",farm:"Other farm",process:"washed"};
 const second={...base,id:"second",country:"Ethiopia",region:"Yirgacheffe",farm:"Other Koke farm",subregion:"Koke"};
 it("shows countries from existing records without assigning any field",()=>{
  const i={...base,country:"",region:""};
  expect(beanFieldSuggestions(i,[base,second,other],"country")).toEqual(expect.arrayContaining([{value:"에티오피아",count:2},{value:"Kenya",count:1}]));
  expect(beanFieldSuggestions(i,[base,other],"region")).toEqual([]);
 });
 it("filters region and farm choices by selected parents including aliases",()=>{
  const i={...base,country:"Ethiopia",region:"Yirgacheffe",farm:""};
  expect(beanFieldSuggestions(i,[base,second,other],"region")).toEqual([{value:"예가체프",count:2}]);
  expect(beanFieldSuggestions(i,[base,second,other],"farm").map(x=>x.value)).toEqual(expect.arrayContaining(["코케","Other Koke farm"]));
  expect(beanFieldSuggestions({...i,country:"Kenya"},[base,other],"farm")).toEqual([]);
 });
 it("does not treat missing values as options or missing parent facts as matching",()=>{
  expect(beanFieldSuggestions({...base,country:"Kenya",region:"Nyeri"},[{...other,farm:"미확인"},{...other,id:"unknown",region:"",farm:"Not known"}],"farm")).toEqual([]);
 });
 it("retains exact-name candidates even when many other candidates exist",()=>{
  const rows=Array.from({length:20},(_,i)=>({...base,id:"many-"+i,name:"Another bean "+i}));
  const target={...base,id:"target",name:"Exact name",country:"",process:"",varieties:""};
  const i={...base,name:"Exact name"};
  expect(findReportedCandidates(i,[...rows,target])[0].bean.id).toBe("target");
  expect(hasReportedIdentityCandidate(i,[...rows,target])).toBe(true);
 });
});
