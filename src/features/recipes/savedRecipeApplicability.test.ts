import {describe,it,expect} from "vitest";
import type {RecipeView} from "../slice1/slice1Types";
import {userReviewedSavedRecipeLink,savedRecipeReviewCandidate} from "./recommendationCandidates";
import {reviewRecipeCandidates,type SearchConditions} from "./recipeSimilarity";
import {resolveTransferReference} from "./recommendationAnalysis";
const recipe:RecipeView={id:"recipe1",name:"사용자 저장 레시피",versions:[{id:"v1",versionNo:1,publishedAt:"2026-12-05T00:00:00Z",name:"사용자 저장 레시피",brewMethod:"POUR_OVER",doseG:"20",contactWaterG:"300",bypassWaterG:"",waterTempC:"92",brewTimeSeconds:"150",grinderSetting:"14",grinderScale:"standard_d",equipmentNote:""}]};
const query:SearchConditions={components:[{beanKey:"a",ratioBp:7500},{beanKey:"b",ratioBp:2500}],deviceFamily:"hario",doseG:20,ratio:15};
describe("saved recipe applicability review",()=>{
 it("keeps an unlinked version unranked, and ranks only after explicit review",()=>{
  expect(reviewRecipeCandidates(query,[savedRecipeReviewCandidate(recipe)!]).ranked).toHaveLength(0);
  expect(()=>userReviewedSavedRecipeLink(recipe,query,false)).toThrow();
  const link=userReviewedSavedRecipeLink(recipe,query,true);
  const ranked=reviewRecipeCandidates(query,[savedRecipeReviewCandidate(recipe,link)!]).ranked[0];
  expect(ranked.match.similarity).toBe(100);
  expect(()=>resolveTransferReference({query,ranked,history:[],saved:[recipe]})).toThrow();
  expect(resolveTransferReference({query,ranked,history:[],saved:[recipe],savedLinks:new Map([["v1",link]])}).sourceRevision).toBe("recipe1:v1:1");
 });
 it("rejects stale versions and incompatible methods without claiming original bean identity",()=>{
  const link=userReviewedSavedRecipeLink(recipe,query,true);
  const next={...recipe,versions:[...recipe.versions,{...recipe.versions[0],id:"v2",versionNo:2}]};
  expect(()=>savedRecipeReviewCandidate(next,link)).toThrow();
  expect(()=>userReviewedSavedRecipeLink({...recipe,versions:[{...recipe.versions[0],brewMethod:"CLEVER"}]},query,true)).toThrow();
  expect(()=>userReviewedSavedRecipeLink(recipe,{...query,deviceFamily:"DEV-CLEVER-DRIPPER-S"},true)).toThrow();
 });
});
