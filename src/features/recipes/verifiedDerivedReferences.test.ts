import {describe,it,expect} from "vitest";
import {ACTIVE_DRIPPER_RECIPE_CANDIDATES} from "./beanDripperRecipeCombinations";
import publicIds from "./verifiedPublicRecipeIds.json";
import {LEGACY_RECIPE_CATALOG_SOURCE} from "./originalRecipeCatalog";
import {resolveRecipeSource,reverifyRecipeSource} from "../../../tools/database/src/verified-recipe-source.mjs";
const devices={bluebottle:"DEV-BLUE-BOTTLE-DRIPPER",hario:"DEV-HARIO-V60-CLASSIC",kalita:"DEV-KALITA-WAVE-185"};
describe("pinned server derived references agree with the existing UI catalog",()=>{
 it("checks all 90 existing derived rows, preserving distinct product identities and exact original quantities",async()=>{
  expect(publicIds.filter(x=>x.startsWith("derived:")).sort()).toEqual(ACTIVE_DRIPPER_RECIPE_CANDIDATES.map(r=>"derived:"+r.id).sort());
  for(const r of ACTIVE_DRIPPER_RECIPE_CANDIDATES){
   const deviceId=devices[r.dripperId],source={kind:"recommendation_reference",reference:{candidateKind:"public_reference",candidateId:"derived:"+r.id,sourceRevision:LEGACY_RECIPE_CATALOG_SOURCE.sourceBlobSha+":"+r.sourcePresetId,deviceFamily:r.dripperId,name:r.title,originalDoseG:r.doseG,originalWater:{value:r.effectiveWaterG,unit:"g",basis:"derived_reference_calculated"}}};
   const p=await resolveRecipeSource({tx:{},owner:"test-owner",source,deviceId});
   expect(p.original_reference_water_g).toBe(r.effectiveWaterG);expect(p.reference_scope).toBe("calculated_starting_point_only");
   expect(await reverifyRecipeSource({tx:{},owner:"test-owner",stored:p,deviceId})).toEqual(p);
  }
 });
});
