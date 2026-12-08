// Existing Appendix B conversion profile. Shared by browser and server.
// This is a naming/reference mapping, not physical PSD calibration.
import publicIds from "../../../src/features/recipes/verifiedPublicRecipeIds.json" with {type:"json"};
import spec from "../../../src/features/recipes/grinderConversionSpec.json" with {type:"json"};
export function verifiedGrinderConversion(choice,setting,method="POUR_OVER"){
 if(typeof setting!=="string"||setting.length>40||!/^\d+(?:\.\d+)?$/.test(setting.trim()))throw Error("GRINDER_SOURCE_INVALID");
 const n=Number(setting),p=spec.profiles.find(x=>x.id===choice);
 if(!p||!Number.isFinite(n))throw Error("GRINDER_SOURCE_INVALID");
 let d=null,anchorMethod=null;
 if(choice==="encore_original"){if(Number.isInteger(n)&&n>=p.min&&n<=p.max)d=n;}
 else if(choice==="feima_600n"){
  anchorMethod=method==="CLEVER"?"chemex-clever":method==="POUR_OVER"?"hand-drip":"moka-aeropress";
  const a=p.anchors.find(x=>x[0]===anchorMethod);
  if(a&&n>=a[1]&&n<=a[2])d=a[3]+(n-a[1])/(a[2]-a[1])*(a[4]-a[3]);
 }else if(Number.isInteger(n)&&n>=p.min&&n<=p.max){
  for(let i=1;i<p.anchors.length;i++){const [a,da]=p.anchors[i-1],[b,db]=p.anchors[i];if(n>=a&&n<=b){d=da+(n-a)/(b-a)*(db-da);break;}}
 }
 if(d===null||d<1||d>40)throw Error("GRINDER_SOURCE_OUT_OF_RANGE");
 return Object.freeze({choice,nativeSetting:setting.trim(),nativeScale:choice,rawD:d,standardD:Math.floor(d+0.5),profileVersion:spec.policy,basis:p.basis});
}
// Source eligibility is not ownership proof; the server lineage resolver verifies
// the saved version independently before using the numeric plan mapper.
export function supportsConfirmedGrinderSource(s){return s?.kind==="manual"||s?.kind==="saved_recipe"||s?.kind==="recommendation_reference"&&(s.reference?.candidateKind==="saved_recipe"||s.reference?.candidateKind==="personal_history"&&/^history:hbr1_[a-f0-9]{64}$/.test(s.reference.candidateId)||s.reference?.candidateKind==="public_reference"&&publicIds.includes(s.reference.candidateId));}
export function assertConfirmedGrinder(plan){
 const g=plan?.grind;
 if(g?.choice==="standard_d"&&plan.standardDConfirmed===undefined&&Number.isInteger(g.standardD)&&g.standardD>=1&&g.standardD<=40)return null;
 if(plan?.standardDConfirmed!==true||plan.analysis?.brewMethod!=="POUR_OVER"||!supportsConfirmedGrinderSource(plan.analysis?.source)||typeof plan.rawInput?.grinderSetting!=="string")throw Error("MAPPING_DIRECT_D_ONLY");
 const expected=verifiedGrinderConversion(g?.choice,plan.rawInput.grinderSetting,plan.analysis.brewMethod);
 if(Object.keys(g).length!==Object.keys(expected).length||Object.entries(expected).some(([k,v])=>g[k]!==v)||plan.analysis.grinderSetting!==plan.rawInput.grinderSetting)throw Error("GRINDER_CONVERSION_MISMATCH");
 return expected;
}
