// Candidate B-policy calculator. Numeric policy is supplied explicitly;
// no approved defaults, no DB mutations, and no execution authorization.
export const QUALITY_KEYS=["aroma_satisfaction","acidity_quality","sweetness_satisfaction","bitterness_quality","body_satisfaction","balance_satisfaction","finish_satisfaction"] as const;
export type QualityKey=typeof QUALITY_KEYS[number];
export type SourceGrade="S1"|"S2"|"S3"|"S4"|"S5";
export type ScorePolicy=Readonly<{version:string;weights:Readonly<Record<QualityKey,number>>;sourcePrior:Readonly<Record<SourceGrade,number>>;unratedPrivatePrior:number;similarityMinimum:number;goodQualityThreshold:number}>;
export type QualityScores=Readonly<Partial<Record<QualityKey,number|null>>>;
export type EligibleCandidate=Readonly<{id:string;kind:"personal_history"|"saved_recipe"|"public_reference";similarity:number;qualityScores?:QualityScores;legacyOverall?:number|null;sourceGrade?:SourceGrade;sourceGradeVerified?:boolean}>;
const rating=(x:unknown):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=5&&Math.abs(x*10-Math.round(x*10))<1e-8;
const bounded=(x:unknown,max:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=max;
const grades=["S1","S2","S3","S4","S5"] as const;
function validatePolicy(p:ScorePolicy){
 if(!p.version?.trim()||QUALITY_KEYS.some(k=>!Number.isInteger(p.weights[k])||p.weights[k]<0)||QUALITY_KEYS.reduce((s,k)=>s+p.weights[k],0)!==100||grades.some(g=>!bounded(p.sourcePrior[g],100))||!bounded(p.unratedPrivatePrior,100)||!bounded(p.similarityMinimum,100)||!rating(p.goodQualityThreshold))throw Error("INVALID_SCORE_POLICY");
}
export function weightedQuality(values:QualityScores,policy:ScorePolicy):number|null{
 validatePolicy(policy);
 let total=0,complete=true;
 for(const k of QUALITY_KEYS){
  const v=values[k];
  if(v==null){complete=false;continue;}
  if(!rating(v))throw Error("INVALID_QUALITY_SCORE");
  total+=Math.round(v*10)*policy.weights[k];
 }
 // Do not renormalize incomplete scores or turn missing observations into zeros.
 return complete?total/1000:null;
}
export function rankWeightedCandidates(rows:readonly EligibleCandidate[],policy:ScorePolicy){
 validatePolicy(policy);
 const ids=new Set<string>();
 return rows.map(r=>{
  if(!r.id||ids.has(r.id)||!bounded(r.similarity,100)||!["personal_history","saved_recipe","public_reference"].includes(r.kind))throw Error("INVALID_CANDIDATE");ids.add(r.id);
  if(r.legacyOverall!=null&&!rating(r.legacyOverall))throw Error("INVALID_LEGACY_RATING");
  if(r.sourceGrade!==undefined&&!grades.includes(r.sourceGrade))throw Error("INVALID_SOURCE_GRADE");
  if(r.kind==="public_reference"&&(r.legacyOverall!=null||r.qualityScores!==undefined))throw Error("PUBLIC_PERSONAL_RATING_FORBIDDEN");
  const quality=r.qualityScores===undefined?null:weightedQuality(r.qualityScores,policy);
  const actual=quality??r.legacyOverall??null;
  const grade=r.sourceGradeVerified===true&&r.sourceGrade!==undefined?r.sourceGrade:"S5";
  const basis=quality!==null?"weighted_personal_quality":actual!==null?"legacy_personal_overall":r.kind==="public_reference"?"source_prior":"unrated_private_prior";
  const index=actual!==null?actual*20:r.kind==="public_reference"?policy.sourcePrior[grade]:policy.unratedPrivatePrior;
  return Object.freeze({id:r.id,kind:r.kind,similarity:r.similarity,qualityScore:quality,legacyOverall:r.legacyOverall??null,index:Math.round(index*10)/10,basis,appliedSourceGrade:basis==="source_prior"?grade:null,goodPersonalRating:actual!==null&&actual>=policy.goodQualityThreshold,policyVersion:policy.version});
 }).filter(r=>r.similarity>=policy.similarityMinimum).sort((a,b)=>b.index-a.index||b.similarity-a.similarity||(a.id<b.id?-1:a.id>b.id?1:0));
}
