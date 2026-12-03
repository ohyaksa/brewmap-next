import {describe,it,expect} from "vitest";
import {rankSimilarRecipes,type SimilarRecipeCandidate} from "./rankSimilarRecipes";
const row=(id:string,kind:SimilarRecipeCandidate["kind"],similarity:number,overallRating:number|null):SimilarRecipeCandidate=>({id,kind,similarity,overallRating,ratingBasis:overallRating===null?"not_recorded":"personal_overall"});
describe("similar recipe ranking contract",()=>{
 it("ranks eligible personal history and saved recipes together by personal score before similarity",()=>{const input=[row("history","personal_history",85,4.2),row("saved","saved_recipe",100,4),row("tie","personal_history",90,4.2)];const result=rankSimilarRecipes(input);expect(result.scored.map(x=>x.id)).toEqual(["tie","history","saved"]);expect(input[0].id).toBe("history");});
 it("keeps missing separate from a genuine zero rating and reference recipes",()=>{const r=rankSimilarRecipes([row("missing","personal_history",99,null),row("zero","personal_history",85,0),row("source","public_reference",90,null)]);expect(r.scored.map(x=>x.id)).toEqual(["zero"]);expect(r.unscored.map(x=>x.id)).toEqual(["missing","source"]);});
 it("rejects public scores, out-of-range ratings and duplicate IDs",()=>{expect(()=>rankSimilarRecipes([row("public","public_reference",100,4.5)])).toThrow();expect(()=>rankSimilarRecipes([row("bad","personal_history",90,5.1)])).toThrow();expect(()=>rankSimilarRecipes([row("bad","personal_history",90,4.25)])).toThrow();expect(()=>rankSimilarRecipes([row("same","personal_history",90,4),row("same","saved_recipe",90,4)])).toThrow();});
});
