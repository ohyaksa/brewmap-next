// @vitest-environment jsdom
import {afterEach,describe,it,expect} from "vitest";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import WeightedEvaluationReview,{createQualityAssessmentDraft} from "./WeightedEvaluationReview";
import {QUALITY_KEYS,type QualityKey} from "../recipes/weightedRecipeRanking";
afterEach(cleanup);
const labels=["향 만족도 (15%)","산미의 품질·조화 (10%)","단맛 만족도 (15%)","쓴맛의 품질·조화 (10%)","바디 만족도 (10%)","전체 밸런스 (25%)","후미 만족도 (15%)"];
describe("weighted evaluation review",()=>{
 it("starts missing, not zero or artificially rated; strength and direct overall stay separate",()=>{
  render(<WeightedEvaluationReview/>);expect(screen.getByText(/품질 평가 완료 0\/7/)).toBeTruthy();expect(screen.getByText(/산정 보류/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("쓴맛 강도"),{target:{value:"5.0"}});fireEvent.change(screen.getByLabelText("종합 만족도"),{target:{value:"4.5"}});
  expect(screen.getByText(/품질 평가 완료 0\/7/)).toBeTruthy();expect(screen.getByText(/직접 종합 만족도: 4.5/)).toBeTruthy();
 });
 it("computes complete score, BRI and resets missingness; zero is a valid entered value",()=>{
  render(<WeightedEvaluationReview/>);for(const label of labels)fireEvent.change(screen.getByLabelText(label),{target:{value:"4.0"}});
  fireEvent.change(screen.getByLabelText(labels[5]),{target:{value:"4.1"}});
  expect(screen.getByText("4.025 / 5")).toBeTruthy();expect(screen.getByText("80.5 / 100")).toBeTruthy();
  fireEvent.change(screen.getByLabelText(labels[0]),{target:{value:"0.0"}});expect(screen.getByText(/품질 평가 완료 7\/7/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText(labels[0]),{target:{value:""}});expect(screen.getByText(/산정 보류/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"평가 입력 초기화"}));expect(screen.getByText(/품질 평가 완료 0\/7/)).toBeTruthy();
 });
 it("preserves raw input and version in immutable draft",()=>{
  const scores=Object.fromEntries(QUALITY_KEYS.map(k=>[k,4.2])) as Record<QualityKey,number|null>;
  const a=createQualityAssessmentDraft(scores);scores.aroma_satisfaction=null;expect(a.scores.aroma_satisfaction).toBe(4.2);expect(a.weighted_quality_score).toBe(4.2);expect(a.policy_version).toBe("BRI-0.1.0-review");expect(Object.isFrozen(a.scores)).toBe(true);
 });
});
