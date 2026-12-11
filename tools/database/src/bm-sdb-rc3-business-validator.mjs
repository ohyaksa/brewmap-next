// RC3 review-only weighted quality business validator, after Schema validation.
// No persistence or authenticated writer is provided by this function.
import {validateNewRecord as validateRc1} from "./bm-sdb-rc1-business-validator.mjs";
export const QUALITY_POLICY_VERSION="BRI-0.1.0-review";
export const QUALITY_WEIGHTS=Object.freeze({aroma_satisfaction:15,acidity_quality:10,sweetness_satisfaction:15,bitterness_quality:10,body_satisfaction:10,balance_satisfaction:25,finish_satisfaction:15});
const KEYS=Object.keys(QUALITY_WEIGHTS);
const score=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=5&&Math.abs(x*10-Math.round(x*10))<1e-8;
const object=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const exact=(x,keys)=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
export function validateWeightedQualityAssessment(a){
 const errors=[],fail=(code,path)=>errors.push({code,path:"quality_assessment"+(path?"."+path:"")});
 if(!exact(a,["policy_version","policy_status","score_basis","scores","weights","assessment_status","weighted_quality_score"])){fail("QUALITY_SHAPE_INVALID","");return errors;}
 if(a.policy_version!==QUALITY_POLICY_VERSION||a.policy_status!=="review_only"||a.score_basis!=="weighted_personal_quality")fail("QUALITY_POLICY_INVALID","policy_version");
 if(!exact(a.weights,KEYS)||KEYS.some(k=>a.weights[k]!==QUALITY_WEIGHTS[k]))fail("QUALITY_WEIGHTS_MISMATCH","weights");
 if(!exact(a.scores,KEYS)){fail("QUALITY_SCORES_INVALID","scores");return errors;}
 let total=0,complete=true;
 for(const k of KEYS){const v=a.scores[k];if(v===null){complete=false;continue;}if(!score(v)){fail("QUALITY_PRECISION_INVALID","scores."+k);complete=false;continue;}total+=Math.round(v*10)*QUALITY_WEIGHTS[k];}
 if(a.assessment_status!==(complete?"complete":"incomplete"))fail("QUALITY_STATUS_MISMATCH","assessment_status");
 const expected=complete?total/1000:null;
 if(a.weighted_quality_score!==expected)fail("QUALITY_SCORE_MISMATCH","weighted_quality_score");
 return errors;
}
export function validateNewRecordRc3(collection,record,context={}){
 let errors=validateRc1(collection,record,context);
 if(collection!=="tasting_evaluations"||!object(record)||!Object.hasOwn(record,"quality_assessment"))return errors;
 const a=record.quality_assessment;
 const qualityErrors=validateWeightedQualityAssessment(a);
 errors=[...errors,...qualityErrors];
 // A nonempty quality-only assessment is a valid review draft. Null fields alone are not.
 if(!qualityErrors.length&&KEYS.some(k=>score(a.scores[k])))errors=errors.filter(e=>e.code!=="EMPTY_EVALUATION");
 // Even an incomplete assessment is reviewable. Identity and lifecycle are
 // mandatory for a future trusted writer; no operation here creates records.
 if(Object.hasOwn(context,"ownerUserId")){if(!/^usr[12]_[A-Za-z0-9_-]{43}$/.test(context.ownerUserId??"")||record.owner_user_id!==context.ownerUserId||Object.hasOwn(record,"evaluator_id"))errors.push({code:"QUALITY_EVALUATOR_OWNER_MISMATCH",path:"owner_user_id"});}else if(typeof context.ownerActorId!=="string"||!context.ownerActorId.trim()||record.evaluator_id!==context.ownerActorId)errors.push({code:"QUALITY_EVALUATOR_OWNER_MISMATCH",path:"evaluator_id"});
 return errors;
}
