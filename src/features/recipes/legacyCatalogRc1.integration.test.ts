import {describe,it,expect} from "vitest";
import fixture from "../../../tools/database/fixtures/legacy-catalog-d9d6813.json";
import {LEGACY_BEAN_PROFILES, DRIPPER_ORIGINAL_PRESETS, BARISTA_PRESETS} from "./originalRecipeCatalog";
import {BEAN_DRIPPER_RECIPE_CANDIDATES} from "./beanDripperRecipeCombinations";

describe("RC1 actual legacy catalog linkage",()=>{
 it("preserves every field of 24 beans and 16 source presets",()=>{
  expect(Object.keys(LEGACY_BEAN_PROFILES)).toHaveLength(24);
  expect(LEGACY_BEAN_PROFILES).toEqual(fixture.beans);
  expect(DRIPPER_ORIGINAL_PRESETS).toEqual(fixture.dripperPresets);
  expect(BARISTA_PRESETS).toEqual(fixture.baristaPresets);
  expect(DRIPPER_ORIGINAL_PRESETS.length+BARISTA_PRESETS.length).toBe(16);
 });
 it("preserves all 72 real crosswalk IDs and source-linked quantities",()=>{
  expect(BEAN_DRIPPER_RECIPE_CANDIDATES).toHaveLength(72);
  expect(new Set(BEAN_DRIPPER_RECIPE_CANDIDATES.map(c=>c.id))).toEqual(new Set(fixture.pairs.map(c=>c.id)));
  for(const c of BEAN_DRIPPER_RECIPE_CANDIDATES){
   const p=fixture.pairs.find(x=>x.id===c.id);
   expect(p?.presetId).toBe(c.sourcePresetId);
   expect(p?.beanProfileId).toBe(c.beanProfileId);
   const b=LEGACY_BEAN_PROFILES[c.beanProfileId as keyof typeof LEGACY_BEAN_PROFILES];
   const preset=DRIPPER_ORIGINAL_PRESETS.find(x=>x.id===c.sourcePresetId);
   expect(c.doseG).toBe(preset?.coffeeDoseG);
   expect(c.sourceWaterG).toBe(preset?.waterAmountG);
   expect(c.effectiveWaterG).toBe(Math.round(c.doseG*b.defaultRatio*10)/10);
   expect(c.registrationStatus).toBe("catalog_candidate_not_official_db");
   expect(c.canonicalBeanId).toBeNull();
  }
 });
});
