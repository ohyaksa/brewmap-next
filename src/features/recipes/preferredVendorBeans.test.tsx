// @vitest-environment jsdom
import {afterEach,describe,it,expect} from "vitest";
import {cleanup,render,screen,fireEvent,within} from "@testing-library/react";
import {PREFERRED_VENDOR_PRODUCTS,preferredVendorBean,preferredBeanLabel,preferredComponentLabel,G2_PROFILE_ID,G2_SEARCH_KEY} from "./preferredVendorBeans";
import {LEGACY_BEAN_PROFILES} from "./originalRecipeCatalog";
import {buildPublicReviewCandidates} from "./recommendationCandidates";
import {reviewRecipeCandidates} from "./recipeSimilarity";
import {BEAN_DRIPPER_RECIPE_CANDIDATES,G2_DRIPPER_RECIPE_CANDIDATES} from "./beanDripperRecipeCombinations";
import {CLEVER_BEAN_OPTIONS,CLEVER_DERIVED_COUNT,findCleverDerived} from "./cleverDerivedCatalog";
import RecipeRecommendationReview from "./RecipeRecommendationReview";
afterEach(cleanup);
describe("approved preferred Coffeegdero products",()=>{
 it("uses eight unique preferred product references and preserves all 24 original profiles",()=>{
  expect(PREFERRED_VENDOR_PRODUCTS).toHaveLength(8);expect(new Set(PREFERRED_VENDOR_PRODUCTS.map(p=>p.legacyProfileId)).size).toBe(8);
  expect(Object.keys(LEGACY_BEAN_PROFILES)).toHaveLength(24);expect(CLEVER_BEAN_OPTIONS).toHaveLength(25);
  for(const p of PREFERRED_VENDOR_PRODUCTS){expect([...Object.keys(LEGACY_BEAN_PROFILES),G2_PROFILE_ID]).toContain(p.legacyProfileId);expect(p.sameBeanMasterConfirmed).toBe(false);expect(p.lotVerified).toBe(false);expect(p.sellerRoastLevel).toBeNull();}
  expect(preferredVendorBean("costa_rica_honey")).toBeNull();expect(preferredBeanLabel("costa_rica_honey","기존 허니")).toBe("기존 허니");
  expect(preferredComponentLabel("recorded:colombia_supremo")).toBe("recorded:colombia_supremo");
  expect(preferredVendorBean("yirgacheffe")).toBeNull();expect(preferredComponentLabel(G2_SEARCH_KEY)).toContain("G2");expect(preferredComponentLabel("legacy:yirgacheffe")).not.toContain("G2");
  expect(LEGACY_BEAN_PROFILES.yirgacheffe.name).toContain("G1");
  expect(BEAN_DRIPPER_RECIPE_CANDIDATES).toHaveLength(72);expect(CLEVER_DERIVED_COUNT).toBe(250);
  expect(findCleverDerived("ethiopia_koke_honey","S","light_medium")?.version.data_provenance.legacy_bean_profile_id).toBe("ethiopia_koke_honey");
 });
 it("keeps G1 and G2 recipe identities separate and borrows starting values only",()=>{
  expect(G2_DRIPPER_RECIPE_CANDIDATES).toHaveLength(3);
  const g1=findCleverDerived("yirgacheffe","S","light")!,g2=findCleverDerived(G2_PROFILE_ID,"S","light")!;
  expect(g1.recipe.recipe_id).not.toBe(g2.recipe.recipe_id);expect(g2.version.data_provenance.legacy_tasting_notes).toEqual([]);
  const rows=buildPublicReviewCandidates(),q={components:[{beanKey:G2_SEARCH_KEY,ratioBp:10000}],deviceFamily:"hario",doseG:15,ratio:16};
  const ranked=reviewRecipeCandidates(q,rows).ranked;expect(ranked.some(x=>x.candidate.id==="derived:yirgacheffe_g2__hario")).toBe(true);expect(ranked.some(x=>x.candidate.id==="derived:yirgacheffe__hario")).toBe(false);
 });
 it("shows the approved product in selection and keeps previous recipe source identities",()=>{
  render(<RecipeRecommendationReview savedRecipes={[]} historyApi=""/>);
  const select=screen.getByLabelText("원두");
  expect(within(select).getAllByRole("option")).toHaveLength(25);
  expect(within(select).getByRole("option",{name:/케냐 AA PLUS 아이히더 프리미엄/})).toBeTruthy();
  expect(within(select).getByRole("option",{name:/예가체프 G1 \(워시드\)/})).toBeTruthy();
  expect(within(select).getByRole("option",{name:/예가체프 G2 하이커머셜/})).toBeTruthy();
  fireEvent.change(select,{target:{value:"yirgacheffe_g2"}});expect(screen.getByText(/선택 제품: 에티오피아 예가체프 G2/)).toBeTruthy();
  fireEvent.change(select,{target:{value:"kenya"}});
  expect(screen.getByText(/선택 제품: 케냐 AA PLUS 아이히더 프리미엄/)).toBeTruthy();
  expect(screen.getByText(/동일 상품·LOT 확인이 아닙니다/)).toBeTruthy();
  fireEvent.change(select,{target:{value:"costa_rica_honey"}});
  expect(screen.queryByText(/선택 제품: 케냐 AA PLUS 아이히더 프리미엄/)).toBeNull();
 });
});
