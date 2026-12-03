// Review-only policy: the B direction is approved, numeric settings are proposed.
// Explicit version; no production activation or persisted score mutation.
import type {ScorePolicy} from "./weightedRecipeRanking";
export const BRI_REVIEW_POLICY:ScorePolicy=Object.freeze({
 version:"BRI-0.1.0-review",
 weights:Object.freeze({aroma_satisfaction:15,acidity_quality:10,sweetness_satisfaction:15,bitterness_quality:10,body_satisfaction:10,balance_satisfaction:25,finish_satisfaction:15}),
 sourcePrior:Object.freeze({S1:80,S2:78,S3:76,S4:65,S5:55}),
 unratedPrivatePrior:60,similarityMinimum:70,goodQualityThreshold:4
});
export const SIMILARITY_REVIEW_POLICY=Object.freeze({
 version:"SIM-0.1.0-review",
 weights:Object.freeze({bean:40,device:30,dose:20,ratio:10}),
 generalBeanApplicability:0.5
});
