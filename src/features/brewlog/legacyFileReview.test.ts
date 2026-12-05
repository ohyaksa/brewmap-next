import {expect,it} from "vitest";
import {LEGACY_V1655_COLUMNS,reviewLegacyFile} from "./legacyFileReview";
const csv=(rows:string[][])=>"\uFEFF"+LEGACY_V1655_COLUMNS.join(",")+"\r\n"+rows.map(r=>r.map(v=>'"'+v.replaceAll('"','""')+'"').join(",")).join("\r\n");
const row=(id:string,tds="",mass="")=>LEGACY_V1655_COLUMNS.map(k=>k==="고유ID"?id:k==="원두량(g)"?"20":k==="실측TDS(%)"?tds:k==="실측음료무게(g)"?mass:k==="개인메모"?'개인, "메모"\n다음 줄':"");
it("validates exact v1.655 headers, quoted multiline records and missing measured values without inferring ownership",()=>{
 expect(reviewLegacyFile(csv([row("1","1.4","280"),row("1"),row("")]),"csv")).toEqual({kind:"csv",total:3,duplicates:1,missingIds:1,actualPair:1,missingOrInvalidPair:2,invalidDose:0});
 expect(()=>reviewLegacyFile("name,tds\nA,1.2","csv")).toThrow("CSV_V1655_HEADER");
 expect(()=>reviewLegacyFile(csv([row("1")]).slice(0,-1),"csv")).toThrow("CSV_QUOTE");
});
it("inspects only exact legacy key families; unrelated auth data not included",()=>{
 expect(reviewLegacyFile(JSON.stringify({ohBaristaCumulativeRecipesDB_v3:"[{}]",brewmap_tasting_logs_v1652:[{},{}],firebase:"ignored"}),"json")).toEqual({kind:"json",recipes:1,tastings:2});
 expect(()=>reviewLegacyFile('{"other":[]}',"json")).toThrow("LEGACY_KEYS_MISSING");
});
