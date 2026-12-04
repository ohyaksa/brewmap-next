import {describe,it,expect} from "vitest";
import {ACTIVE_BEAN_OPTIONS} from "./activeBeanOptions";
import {ACTIVE_DRIPPER_RECIPE_CANDIDATES,classifyRoastLevelCompatibility} from "./beanDripperRecipeCombinations";
import {CLEVER_DERIVED_COUNT,findCleverDerived,cleverDerivedScenario,cleverDerivedAnalysis} from "./cleverDerivedCatalog";
import {ROAST_OPTIONS,predictCleverScenario} from "../brewiq/cleverScenarioModel";
import {cleverTemporalReview} from "../brewiq/temporalResearchReview";
import {buildReviewComposition,reviewDoseAllocation} from "./reviewComposition";
import {buildPublicReviewCandidates} from "./recommendationCandidates";
import {reviewRecipeCandidates} from "./recipeSimilarity";
import {beanSearchKey} from "./preferredVendorBeans";
describe("full active reference coverage",()=>{
 it("preserves all 30 profiles and 90 unique bean/dripper references",()=>{
  expect(ACTIVE_BEAN_OPTIONS).toHaveLength(30);
  expect(new Set(ACTIVE_BEAN_OPTIONS.map(x=>x.key)).size).toBe(30);
  expect(ACTIVE_DRIPPER_RECIPE_CANDIDATES).toHaveLength(90);
  expect(new Set(ACTIVE_DRIPPER_RECIPE_CANDIDATES.map(x=>x.id)).size).toBe(90);
  for(const bean of ACTIVE_BEAN_OPTIONS)for(const device of ["hario","bluebottle","kalita"]){
   const rows=ACTIVE_DRIPPER_RECIPE_CANDIDATES.filter(r=>r.beanProfileId===bean.key&&r.dripperId===device);
   expect(rows).toHaveLength(1);const r=rows[0];expect(r.doseG).toBeGreaterThan(0);expect(r.effectiveWaterG).toBeGreaterThan(0);expect(r.canonicalBeanId).toBeNull();
   expect(r.effectiveWaterG/r.doseG).toBeCloseTo(r.targetRatio,2);
   const ranked=reviewRecipeCandidates({components:[{beanKey:beanSearchKey(bean.key),ratioBp:10000}],deviceFamily:device,doseG:r.doseG,ratio:r.effectiveWaterG/r.doseG},buildPublicReviewCandidates());
   expect(ranked.ranked.find(x=>x.candidate.id==="derived:"+r.id)?.match.similarity).toBe(100);
  }
 });
 it("keeps unknown seller roast unknown instead of treating it as a measured batch",()=>{
  expect(classifyRoastLevelCompatibility("판매사 배전도 미확인","중배전")).toBe("unknown");
  expect(classifyRoastLevelCompatibility("중약배전","중약배전")).toBe("match");
  expect(classifyRoastLevelCompatibility("중약배전","강배전")).toBe("mismatch");
 });
 it("runs all 300 Clever bean-size-roast scenarios and preserves mass balance and research-only status",()=>{
  expect(CLEVER_DERIVED_COUNT).toBe(300);
  const ids=new Set<string>();
  for(const bean of ACTIVE_BEAN_OPTIONS)for(const size of ["S","L"] as const)for(const roast of ROAST_OPTIONS){
   const item=findCleverDerived(bean.key,size,roast.id);expect(item,bean.key+"/"+size+"/"+roast.id).not.toBeNull();if(!item)throw Error("missing scenario");
   ids.add(item.recipe.recipe_id);
   const x=cleverDerivedScenario(item),p=predictCleverScenario(x),c=p.central;
   expect(x.size).toBe(size);expect(x.roast).toBe(roast.id);
   expect(p.executionEligible).toBe(false);
   expect(c.cupEyPercent).toBeCloseTo(c.tdsPercent*c.beverageMassG/x.doseG,9);
   expect(c.totalDissolvedEyPercent).toBeGreaterThanOrEqual(c.cupEyPercent);
   expect(c.beverageMassG).toBeGreaterThan(0);
   expect(p.range.tdsPercent[0]).toBeLessThanOrEqual(c.tdsPercent);expect(p.range.tdsPercent[1]).toBeGreaterThanOrEqual(c.tdsPercent);
   expect(cleverDerivedAnalysis(item).source.kind).toBe("catalog_reference");
   expect(cleverTemporalReview(p).executionEligible).toBe(false);
  }
  expect(ids.size).toBe(300);
 });
});
describe("three bean review composition",()=>{
 it("supports one, two and three components, exact basis points and target mass conservation",()=>{
  const keys=["a","b","c"];
  expect(buildReviewComposition("a",[],keys)).toEqual([{beanKey:"a",ratioBp:10000}]);
  expect(buildReviewComposition("a",[{key:"b",percent:"25"}],keys).map(x=>x.ratioBp)).toEqual([7500,2500]);
  const parts=buildReviewComposition("a",[{key:"b",percent:"25.25"},{key:"c",percent:"14.75"}],keys);
  expect(parts.map(x=>x.ratioBp)).toEqual([6000,2525,1475]);
  expect(reviewDoseAllocation(25,parts).reduce((s,x)=>s+x.plannedDoseG,0)).toBeCloseTo(25,10);
 });
 it("rejects duplicates, unknown keys, total >=100%, precision beyond basis points and invalid mass",()=>{
  for(const a of [[{key:"a",percent:"20"}],[{key:"z",percent:"20"}],[{key:"b",percent:"25.001"}],[{key:"b",percent:"0"}],[{key:"b",percent:"60"},{key:"c",percent:"40"}]])expect(()=>buildReviewComposition("a",a,["a","b","c"])).toThrow();
  expect(()=>reviewDoseAllocation(0,[{beanKey:"a",ratioBp:10000}])).toThrow();
 });
});
