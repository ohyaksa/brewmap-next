// Ranking only: input candidates MUST already have passed an approved similarity
// filter, owner check and usability review. This does not calculate similarity,
// grant execution readiness, create a RecommendationSnapshot or mutate records.
export type SimilarRecipeCandidate = Readonly<{
 id:string;
 kind:"personal_history"|"saved_recipe"|"public_reference";
 similarity:number;
 overallRating:number|null;
 ratingBasis:"personal_overall"|"not_recorded";
}>;
function validRating(value:number|null):value is number {
 return typeof value==="number"&&Number.isFinite(value)&&value>=0&&value<=5&&Math.abs(value*10-Math.round(value*10))<1e-8;
}
export function rankSimilarRecipes(candidates:readonly SimilarRecipeCandidate[]){
 const seen=new Set<string>();
 const scored:SimilarRecipeCandidate[]=[],unscored:SimilarRecipeCandidate[]=[];
 for(const c of candidates){
  if(!c.id||seen.has(c.id)||!Number.isFinite(c.similarity)||c.similarity<0||c.similarity>100)throw Error("INVALID_SIMILAR_CANDIDATE");
  seen.add(c.id);
  if(c.ratingBasis==="personal_overall"){
   if(c.kind==="public_reference"||!validRating(c.overallRating))throw Error("INVALID_PERSONAL_RATING");
   scored.push(Object.freeze({...c}));
  }else if(c.ratingBasis==="not_recorded"&&c.overallRating===null){
   unscored.push(Object.freeze({...c}));
  }else throw Error("INVALID_RATING_BASIS");
 }
 const bySimilarity=(a:SimilarRecipeCandidate,b:SimilarRecipeCandidate)=>b.similarity-a.similarity||(a.id<b.id?-1:a.id>b.id?1:0);
 // No arbitrary numeric substitution for unrated records. Public cup scores
 // and predicted sensory metrics are not personal overall satisfaction.
 scored.sort((a,b)=>b.overallRating!-a.overallRating!||bySimilarity(a,b));
 unscored.sort(bySimilarity);
 return Object.freeze({scored:Object.freeze(scored),unscored:Object.freeze(unscored)});
}
