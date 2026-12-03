import {describe,it,expect} from "vitest";
import {ADDITIONAL_VENDOR_BEANS} from "./additionalVendorBeans";
import {ACTIVE_BEAN_OPTIONS} from "./activeBeanOptions";
import {beanSearchKey} from "./preferredVendorBeans";
import {ADDITIONAL_DRIPPER_RECIPE_CANDIDATES,ACTIVE_DRIPPER_RECIPE_CANDIDATES} from "./beanDripperRecipeCombinations";
import {CLEVER_DERIVED_COUNT,cleverBeanProfileId,cleverDerivedById,findCleverDerived,cleverDerivedScenario,cleverDerivedAnalysis} from "./cleverDerivedCatalog";
import {buildPublicReviewCandidates} from "./recommendationCandidates";
describe("approved five separate product references",()=>{
 it("validates explicit active identity without falling back to the analog",()=>{
  expect(cleverBeanProfileId({legacy_bean_profile_id:"legacy"})).toBe("legacy");
  expect(cleverBeanProfileId({legacy_bean_profile_id:"legacy",active_bean_profile_id:"new"})).toBe("new");
  expect(()=>cleverBeanProfileId({legacy_bean_profile_id:"legacy",active_bean_profile_id:42})).toThrow("CLEVER_BEAN_PROFILE_ID_INVALID");
  for(const p of ADDITIONAL_VENDOR_BEANS){const item=findCleverDerived(p.id,"S","medium")!;expect(cleverDerivedById("clever-derived:"+item.recipe.recipe_id)?.recipe.recipe_id).toBe(item.recipe.recipe_id);}
 });
 it("preserves 24+G2 and adds 5 unique catalog keys with 15 pour-over and 50 Clever candidates",()=>{
  expect(ACTIVE_BEAN_OPTIONS).toHaveLength(30);expect(new Set(ACTIVE_BEAN_OPTIONS.map(x=>x.key)).size).toBe(30);
  expect(ADDITIONAL_VENDOR_BEANS).toHaveLength(5);expect(ADDITIONAL_DRIPPER_RECIPE_CANDIDATES).toHaveLength(15);expect(ACTIVE_DRIPPER_RECIPE_CANDIDATES).toHaveLength(90);expect(CLEVER_DERIVED_COUNT).toBe(300);
  for(const p of ADDITIONAL_VENDOR_BEANS){
   expect(beanSearchKey(p.id)).toBe("catalog:"+p.id);expect(p.sameBeanMasterConfirmed).toBe(false);expect(p.lotVerified).toBe(false);expect(p.sellerRoastLevel).toBeNull();
   const rows=ADDITIONAL_DRIPPER_RECIPE_CANDIDATES.filter(r=>r.beanProfileId===p.id);expect(rows).toHaveLength(3);
   for(const r of rows){expect(r.canonicalBeanId).toBeNull();expect(r.effectiveWaterG).toBeCloseTo(r.doseG*r.targetRatio,1);expect(r.pourSteps.at(-1)?.effectiveCumulativeWaterG).toBeCloseTo(r.effectiveWaterG,1);}
   for(const size of ["S","L"] as const)for(const roast of ["light","light_medium","medium","medium_dark","dark"] as const){
    const item=findCleverDerived(p.id,size,roast)!;expect(item.recipe.recipe_id).toContain(p.id);expect(item.version.data_provenance.legacy_tasting_notes).toEqual([]);expect(item.version.readiness_status).toBe("reference_only");expect(item.version.data_provenance.not_validated).toBe(true);
    const scenario=cleverDerivedScenario(item);expect(scenario.waterG).toBeLessThanOrEqual(size==="S"?250:375);expect(cleverDerivedAnalysis(item).brewMethod).toBe("CLEVER");
   }
  }
  expect(buildPublicReviewCandidates().filter(r=>r.id.startsWith("derived:gdero_"))).toHaveLength(15);
 });
});
