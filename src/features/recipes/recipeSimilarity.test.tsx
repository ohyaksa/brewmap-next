// @vitest-environment jsdom
import {describe,it,expect,afterEach} from "vitest";
import {render,screen,fireEvent,cleanup} from "@testing-library/react";
import {compareRecipeConditions,reviewRecipeCandidates,type SearchCandidate,type SearchConditions} from "./recipeSimilarity";
import {buildPublicReviewCandidates,historicalReviewCandidate,savedRecipeReviewCandidate} from "./recommendationCandidates";
import {bindPrivateReviewLinks,COLOMBIA_RECORDED_KEY} from "./privateRecommendationLinks";
import {BRI_REVIEW_POLICY} from "./recommendationReviewPolicy";
import RecipeRecommendationReview from "./RecipeRecommendationReview";
import type {HistoryRecord,RecordedValue} from "../brewlog/BrewLogPage";
afterEach(cleanup);
const query:SearchConditions={components:[{beanKey:"legacy:geisha",ratioBp:7500},{beanKey:"legacy:other",ratioBp:2500}],deviceFamily:"hario",doseG:20,ratio:15};
const candidate:SearchCandidate={id:"x",title:"합성",kind:"personal_history",beanScope:{kind:"exact",components:[{beanKey:"legacy:geisha",ratioBp:10000}]},deviceFamily:"hario",doseG:20,ratio:15,compatibility:"verified_compatible",legacyOverall:4.2};
const v=(value:number|null,unit:string,value_origin:string):RecordedValue=>({value,unit,value_origin});
describe("BRI similarity review",()=>{
 it("computes blend overlap with exact dose, ratio and family; keeps quality separate",()=>{const m=compareRecipeConditions(query,candidate);expect(m.similarity).toBe(90);expect(m.eligible).toBe(true);const r=reviewRecipeCandidates(query,[candidate]);expect(r.ranked[0].score.index).toBe(84);expect(r.mode).toBe("REVIEW_ONLY");expect(Object.isFrozen(BRI_REVIEW_POLICY.weights)).toBe(true);});
 it("does not reward unknown identities, incompatible equipment or missing requested ratio",()=>{for(const c of [{...candidate,beanScope:{kind:"unknown"} as const},{...candidate,compatibility:"incompatible" as const},{...candidate,ratio:null},{...candidate,deviceFamily:null}])expect(compareRecipeConditions(query,c).eligible).toBe(false);});
 it("omits only an unspecified query ratio, rejects invalid composition, supports explicitly general applicability",()=>{expect(compareRecipeConditions({...query,ratio:null},{...candidate,ratio:null}).eligible).toBe(true);expect(compareRecipeConditions(query,{...candidate,kind:"public_reference",legacyOverall:null,beanScope:{kind:"general_applicable"}}).similarity).toBe(80);expect(()=>compareRecipeConditions({...query,components:[{beanKey:"x",ratioBp:99}]},candidate)).toThrow("INVALID_COMPOSITION");});
 it("builds all 16 original, 90 derived and 5 Clever references without auto-promoting special equipment or source grade",()=>{const r=buildPublicReviewCandidates();expect(r).toHaveLength(111);expect(r.filter(c=>c.id.startsWith("original:"))).toHaveLength(16);expect(r.filter(c=>c.id.startsWith("derived:"))).toHaveLength(90);expect(r.filter(c=>c.compatibility==="incompatible")).toHaveLength(2);expect(r.filter(c=>c.sourceGradeVerified)).toHaveLength(8);expect(r.filter(c=>c.id.startsWith("derived:")).every(c=>c.sourceGrade==="S5"&&!c.sourceGradeVerified)).toBe(true);const result=reviewRecipeCandidates({...query,components:[{beanKey:"legacy:geisha",ratioBp:10000}],ratio:null},r);expect(result.ranked.length).toBeGreaterThan(0);expect(result.ranked.some(x=>x.candidate.id==="original:hario_uk_official_v60_basic"&&x.score.index===80)).toBe(true);expect(result.ranked.filter(x=>x.candidate.id.startsWith("derived:")).every(x=>x.score.index===55)).toBe(true);});
 it("preserves historical rating but refuses inferred identity or mL-to-g conversion",()=>{const r={historical_brew_id:"h1",content:{bean_label_raw:"geisha",dose:v(20,"g","recorded"),water:v(300,"mL","reported_measured"),sensory:{overall_rating:v(4.2,"score","reported_subjective")}}} as unknown as HistoryRecord;const unmapped=historicalReviewCandidate(r);expect(unmapped.legacyOverall).toBe(4.2);expect(unmapped.ratio).toBeNull();expect(unmapped.beanScope.kind).toBe("unknown");expect(compareRecipeConditions(query,unmapped).eligible).toBe(false);const mapped=historicalReviewCandidate(r,{recordId:"h1",beanScope:candidate.beanScope,deviceFamily:"hario",compatibility:"verified_compatible"});expect(compareRecipeConditions({...query,ratio:null},mapped).eligible).toBe(true);expect(()=>historicalReviewCandidate(r,{recordId:"wrong",beanScope:candidate.beanScope,deviceFamily:"hario",compatibility:"verified_compatible"})).toThrow();expect(savedRecipeReviewCandidate({id:"r",name:"empty",versions:[]})).toBeNull();});
 it("renders review-only recommendations and does not claim absent personal history is zero",()=>{render(<RecipeRecommendationReview savedRecipes={[]} historyApi=""/>);expect(screen.getByText("유사 레시피 추천 검토")).toBeTruthy();expect(screen.getByText(/공개 후보 111건/).textContent).toContain("개인 이력 연결 미확인");expect(screen.getByText(/BRI 55.0/)).toBeTruthy();fireEvent.change(screen.getByLabelText("원두량 (g)"),{target:{value:"0"}});expect(screen.getByRole("alert")).toBeTruthy();});
});

describe("private review link and source scope",()=>{
 const hash="a".repeat(64),contentHash="b".repeat(64);
 const record={historical_brew_id:"synthetic-history",source_document_sha256:hash,record_content_sha256:contentHash,content:{source_record_key:"synthetic-key",bean_label_raw:"코케 허니 + 콜롬비아 슈프리모",device_label_raw:"Blue Bottle",dose:v(20,"g","recorded"),water:v(300,"g","reported_measured"),components_recorded:{koke_g:15,colombia_g:5},sensory:{overall_rating:v(4.2,"score","reported_subjective")}}} as unknown as HistoryRecord;
 const link={source_record_key:"synthetic-key",record_content_sha256:contentHash,status:"LABEL_REFERENCE_REVIEW_READY",bean_label_raw:"코케 허니 + 콜롬비아 슈프리모",device_label_raw:"Blue Bottle",device_family:"bluebottle",components:[{beanKey:"legacy:ethiopia_koke_honey",ratioBp:7500},{beanKey:COLOMBIA_RECORDED_KEY,ratioBp:2500}]};
 const pkg={version:"BM-HISTORY-LABEL-LINK-0.1.0-review",status:"PRIVATE_REVIEW_ONLY",owner_actor_id:null,source_document_sha256:hash,links:[link]};
 it("binds only authenticated matching record fingerprints, not local ratings or owner IDs",()=>{const bound=bindPrivateReviewLinks({...pkg,links:[{...link,overall_rating:5}]},[record]);expect(bound.ready).toBe(1);const c=historicalReviewCandidate(record,bound.links.get(record.historical_brew_id));expect(c.legacyOverall).toBe(4.2);expect(c.ratio).toBe(15);expect(c.compatibility).toBe("family_reference");expect(reviewRecipeCandidates({components:link.components,deviceFamily:"bluebottle",doseG:20,ratio:15},[c]).ranked[0].score.index).toBe(84);});
 it("rejects mismatched content hash, changed composition, device or owner and absent history",()=>{for(const e of [{...link,record_content_sha256:"c".repeat(64)},{...link,device_family:"hario"},{...link,components:[{beanKey:"legacy:colombia",ratioBp:10000}]}])expect(()=>bindPrivateReviewLinks({...pkg,links:[e]},[record])).toThrow();expect(()=>bindPrivateReviewLinks({...pkg,owner_actor_id:"fake"},[record])).toThrow();expect(()=>bindPrivateReviewLinks(pkg,[])).toThrow();});
 it("does not apply single-origin guide to blends or blend guide to single-origin; leaves special equipment excluded",()=>{const r=buildPublicReviewCandidates(),single=r.find(c=>c.id==="original:bluebottle_official_single_origin")!,blend=r.find(c=>c.id==="original:bluebottle_official_blend")!;const q={components:link.components,deviceFamily:"bluebottle",doseG:30,ratio:350/30};expect(compareRecipeConditions(q,single).reasons).toContain("BEAN_SCOPE_COMPOSITION_MISMATCH");expect(compareRecipeConditions({...q,components:[{beanKey:"legacy:ethiopia_koke_honey",ratioBp:10000}]},blend).reasons).toContain("BEAN_SCOPE_COMPOSITION_MISMATCH");expect(blend.sourceGradeVerified).toBe(true);expect(blend.sourceGrade).toBe("S2");});
});

describe("user-confirmed Koke alias review v0.2",()=>{
 const hash="a".repeat(64),contentHash="b".repeat(64);
 const record={historical_brew_id:"synthetic-alias",source_document_sha256:hash,record_content_sha256:contentHash,content:{source_record_key:"synthetic-alias-key",bean_label_raw:"코케/코체레",device_label_raw:"Blue Bottle",dose:v(30,"g","recorded"),water:v(420,"g","recorded_unverified"),components_recorded:{koke_g:null,colombia_g:null},sensory:{overall_rating:v(4.5,"score","reported_subjective")}}} as unknown as HistoryRecord;
 const entry={source_record_key:"synthetic-alias-key",record_content_sha256:contentHash,status:"LABEL_REFERENCE_REVIEW_READY",bean_label_raw:"코케/코체레",device_label_raw:"Blue Bottle",device_family:"bluebottle",composition_basis:"user_confirmed_alias_single_label_total_dose",components:[{beanKey:"legacy:ethiopia_koke_honey",ratioBp:10000}]};
 const confirmation={decision_id:"BM-NEXT-ROOM200-KOKE-ALIAS-20261203",source:"user_confirmation",seller:"커피그대로",product_name:"에티오피아 코케 허니",scope:"this_private_history_only",purchase_or_lot_verified:false};
 const pkg={version:"BM-HISTORY-LABEL-LINK-0.2.0-review",status:"PRIVATE_REVIEW_ONLY",owner_actor_id:null,source_document_sha256:hash,identity_confirmation:confirmation,links:[entry]};
 it("connects the confirmed alias, preserves missing component measurements, score and unverified contact mass",()=>{
  const before=JSON.stringify(record);
  const bound=bindPrivateReviewLinks(pkg,[record]);expect(bound.ready).toBe(1);
  const c=historicalReviewCandidate(record,bound.links.get(record.historical_brew_id));
  expect(c.beanScope).toEqual({kind:"exact",components:entry.components});
  expect(c.ratio).toBeNull();expect(c.legacyOverall).toBe(4.5);
  const q={components:entry.components,deviceFamily:"bluebottle",doseG:30,ratio:null};
  expect(reviewRecipeCandidates(q,[c]).ranked[0].score.index).toBe(90);
  expect(compareRecipeConditions({...q,ratio:14},c).eligible).toBe(false);
  expect(JSON.stringify(record)).toBe(before);
 });
 it("does not infer alias without scoped confirmation or overwrite conflicting component amounts",()=>{
  expect(()=>bindPrivateReviewLinks({...pkg,version:"BM-HISTORY-LABEL-LINK-0.1.0-review"},[record])).toThrow();
  expect(()=>bindPrivateReviewLinks({...pkg,identity_confirmation:null},[record])).toThrow();
  expect(()=>bindPrivateReviewLinks({...pkg,identity_confirmation:{...confirmation,purchase_or_lot_verified:true}},[record])).toThrow();
  expect(()=>bindPrivateReviewLinks(pkg,[{...record,content:{...record.content,components_recorded:{koke_g:20,colombia_g:10}}}])).toThrow();
 });
});
