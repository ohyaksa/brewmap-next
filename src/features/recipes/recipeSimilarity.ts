// Read-only retrieval similarity; no RecipeVersion promotion or session authority.
import {BRI_REVIEW_POLICY,SIMILARITY_REVIEW_POLICY as policy} from "./recommendationReviewPolicy";
import {rankWeightedCandidates,type EligibleCandidate} from "./weightedRecipeRanking";
export type Component=Readonly<{beanKey:string;ratioBp:number}>;
export type BeanScope=Readonly<{kind:"exact";components:readonly Component[]}|{kind:"general_applicable";compositionType?:"single"|"blend"}|{kind:"unknown"}>;
export type SearchConditions=Readonly<{components:readonly Component[];deviceFamily:string;doseG:number;ratio:number|null}>;
export type SearchCandidate=Omit<EligibleCandidate,"similarity">&Readonly<{
 title:string;beanScope:BeanScope;deviceFamily:string|null;doseG:number|null;ratio:number|null;
 // Explicit status supplied by validated registry/adapter. Family equality is
 // not device-model equivalence. Unknown is never accepted as compatible.
 compatibility:"family_reference"|"verified_compatible"|"unknown"|"incompatible";
}>;
const positive=(x:unknown):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>0;
function composition(items:readonly Component[]){
 const m=new Map<string,number>();let total=0;
 if(!Array.isArray(items)||items.length<1||items.length>3)throw Error("INVALID_COMPOSITION");
 for(const c of items){if(typeof c.beanKey!=="string"||!c.beanKey.trim()||m.has(c.beanKey)||!Number.isInteger(c.ratioBp)||c.ratioBp<=0)throw Error("INVALID_COMPOSITION");m.set(c.beanKey,c.ratioBp);total+=c.ratioBp;}
 if(total!==10000)throw Error("INVALID_COMPOSITION");return m;
}
const proximity=(a:number,b:number)=>Math.min(a,b)/Math.max(a,b);
export function compareRecipeConditions(query:SearchConditions,candidate:SearchCandidate){
 const q=composition(query.components);
 if(!query.deviceFamily.trim()||!positive(query.doseG)||(query.ratio!==null&&!positive(query.ratio)))throw Error("INVALID_QUERY");
 const c=candidate.beanScope;
 if(!["exact","general_applicable","unknown"].includes(c.kind))throw Error("INVALID_BEAN_SCOPE");
 if(candidate.doseG!==null&&!positive(candidate.doseG)||candidate.ratio!==null&&!positive(candidate.ratio))throw Error("INVALID_CANDIDATE_CONDITION");
 const known=c.kind==="exact"?composition(c.components):null;
 const overlap=known?[...q].reduce((s,[k,bp])=>s+Math.min(bp,known.get(k)??0),0)/10000:null;
 const scopeMismatch=c.kind==="general_applicable"&&((c.compositionType==="single"&&q.size!==1)||(c.compositionType==="blend"&&q.size<2));
 const bean=overlap??(c.kind==="general_applicable"&&!scopeMismatch?policy.generalBeanApplicability:0);
 const device=candidate.deviceFamily===query.deviceFamily&&["family_reference","verified_compatible"].includes(candidate.compatibility)?1:0;
 const dose=candidate.doseG===null?0:proximity(query.doseG,candidate.doseG);
 const ratio=query.ratio===null?null:candidate.ratio===null?0:proximity(query.ratio,candidate.ratio);
 const w=policy.weights;
 // If the USER did not specify ratio, omit that dimension for every candidate.
 // If a candidate lacks a requested value, that dimension earns no points.
 const max=ratio===null?90:100;
 const raw=(bean*w.bean+device*w.device+dose*w.dose+(ratio??0)*w.ratio)*100/max;
 const similarity=Math.floor(raw*10+1e-9)/10;
 const reasons:string[]=[];
 if(c.kind==="unknown")reasons.push("BEAN_SCOPE_UNCONFIRMED");
 if(scopeMismatch)reasons.push("BEAN_SCOPE_COMPOSITION_MISMATCH");
 if(overlap===0)reasons.push("BEAN_COMPOSITION_NO_OVERLAP");
 if(!device)reasons.push("DEVICE_COMPATIBILITY_UNCONFIRMED_OR_MISMATCH");
 if(candidate.doseG===null)reasons.push("DOSE_UNCONFIRMED");
 if(query.ratio!==null&&candidate.ratio===null)reasons.push("RATIO_UNCONFIRMED");
 if(similarity<BRI_REVIEW_POLICY.similarityMinimum)reasons.push("BELOW_SIMILARITY_THRESHOLD");
 return Object.freeze({similarity,eligible:reasons.length===0,reasons:Object.freeze(reasons),components:Object.freeze({bean,device,dose,ratio}),policyVersion:policy.version});
}
export function reviewRecipeCandidates(query:SearchConditions,candidates:readonly SearchCandidate[]){
 const ids=new Set<string>();
 const compared=candidates.map(candidate=>{if(!candidate.id||ids.has(candidate.id))throw Error("DUPLICATE_CANDIDATE");ids.add(candidate.id);return {candidate,match:compareRecipeConditions(query,candidate)};});
 const eligible=compared.filter(r=>r.match.eligible);
 const ranked=rankWeightedCandidates(eligible.map(r=>({...r.candidate,similarity:r.match.similarity})),BRI_REVIEW_POLICY);
 const byId=new Map(eligible.map(r=>[r.candidate.id,r]));
 return {mode:"REVIEW_ONLY" as const,rankingPolicy:BRI_REVIEW_POLICY.version,similarityPolicy:policy.version,
 ranked:ranked.map(score=>({...byId.get(score.id)!,score})),review:compared.filter(r=>!r.match.eligible)};
}
