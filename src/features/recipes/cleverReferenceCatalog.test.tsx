// @vitest-environment jsdom
import {afterEach,describe,it,expect,vi} from "vitest";
import {cleanup,fireEvent,render,screen,within} from "@testing-library/react";
import {buildCleverReviewCandidates,cleverReference,CLEVER_DEVICE_OPTIONS} from "./cleverReferenceCatalog";
import {reviewRecipeCandidates} from "./recipeSimilarity";
import RecipeRecommendationReview from "./RecipeRecommendationReview";
import type {User} from "firebase/auth";
afterEach(cleanup);
describe("Clever S/L catalog selection",()=>{
 it("has independent size keys, all five source refs and no cross-size ranking",()=>{
  const rows=buildCleverReviewCandidates();expect(rows).toHaveLength(5);
  expect(CLEVER_DEVICE_OPTIONS.map(d=>d.id)).toEqual(["DEV-CLEVER-DRIPPER-S","DEV-CLEVER-DRIPPER-L"]);
  const q={components:[{beanKey:"legacy:ethiopia_koke_honey",ratioBp:10000}],deviceFamily:"DEV-CLEVER-DRIPPER-S",doseG:15,ratio:250/15};
  const ranked=reviewRecipeCandidates(q,rows).ranked;expect(ranked).toHaveLength(1);expect(ranked[0].candidate.title).toBe("Ozone 기본 클레버");
  const other=reviewRecipeCandidates({...q,deviceFamily:"DEV-CLEVER-DRIPPER-L",doseG:20,ratio:15},rows).ranked;
  expect(other.length).toBeGreaterThan(0);expect(other.every(r=>r.candidate.deviceFamily==="DEV-CLEVER-DRIPPER-L")).toBe(true);
  expect(cleverReference("clever:BM-REC-CLEVER-SUBTEXT-TWO-L")?.version.data_provenance.release_at_s).toBeNull();
  expect(cleverReference("clever:BM-REC-CLEVER-CLEVER-L")?.version.data_provenance.release_at_s).toBeNull();
 });
 it("selects both devices in the UI and prevents use of unsupported Clever-to-pour-over transfer",()=>{
  const onAnalyze=vi.fn();render(<RecipeRecommendationReview user={{uid:"synthetic"} as User} savedRecipes={[]} historyApi="" onAnalyze={onAnalyze}/>);
  const select=screen.getByLabelText("드리퍼 계열");
  expect(within(select).getByRole("option",{name:/Clever S/})).toBeTruthy();expect(within(select).getByRole("option",{name:/Clever L/})).toBeTruthy();
  fireEvent.change(select,{target:{value:"DEV-CLEVER-DRIPPER-S"}});
  fireEvent.change(screen.getByLabelText("원두량 (g)"),{target:{value:"15"}});
  expect(screen.getByText("Ozone 기본 클레버")).toBeTruthy();expect(screen.getByText("클레버 원본 레시피 보기")).toBeTruthy();expect(screen.queryByRole("button",{name:"이 후보로 조건 선택"})).toBeNull();
  fireEvent.change(select,{target:{value:"DEV-CLEVER-DRIPPER-L"}});
  expect(screen.queryByText("Ozone 기본 클레버")).toBeNull();expect(screen.getByText("Subtext 기본 클레버")).toBeTruthy();expect(onAnalyze).not.toHaveBeenCalled();
 });
});
