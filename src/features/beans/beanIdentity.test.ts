import {describe,it,expect} from "vitest";
import {compareReportedBean,findReportedCandidates,filterRegisteredBeans} from "./beanIdentity";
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
