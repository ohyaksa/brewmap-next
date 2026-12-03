// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import BeanDripperRecipeCatalog from "./BeanDripperRecipeCatalog";
import { BEAN_DRIPPER_RECIPE_CANDIDATES, classifyRoastLevelCompatibility } from "./beanDripperRecipeCombinations";
import { DRIPPER_DEVICE_SEED_CANDIDATES } from "./dripperDeviceSeedCandidates";

afterEach(cleanup);

describe("bean and dripper recipe combinations", () => {
  it("creates one candidate for each of 24 legacy bean profiles and 3 drippers", () => {
    expect(BEAN_DRIPPER_RECIPE_CANDIDATES).toHaveLength(72);
    expect(new Set(BEAN_DRIPPER_RECIPE_CANDIDATES.map((item) => item.beanProfileId)).size).toBe(24);
    expect(new Set(BEAN_DRIPPER_RECIPE_CANDIDATES.map((item) => item.dripperId))).toEqual(
      new Set(["hario", "bluebottle", "kalita"])
    );
  });

  it("keeps roast-level scope distinct from actual RoastBatch facts and marks candidates unverified", () => {
    for (const item of BEAN_DRIPPER_RECIPE_CANDIDATES) {
      expect(item.roastLevelMeaning).toBe("legacy_profile_recommendation_not_batch_fact");
      expect(item.confidence).toBe("starting_point_only");
      expect(item.registrationStatus).toBe("catalog_candidate_not_official_db");
      expect(item.canonicalBeanId).toBeNull();
      expect(item.canonicalDeviceId).not.toBeNull();
    }
  });

  it("preserves source pour values while calculating ratio-preserving effective water steps", () => {
    for (const item of BEAN_DRIPPER_RECIPE_CANDIDATES) {
      expect(item.effectiveWaterG).toBeCloseTo(item.doseG * item.targetRatio, 1);
      const last = item.pourSteps[item.pourSteps.length - 1];
      expect(last.effectiveCumulativeWaterG).toBeCloseTo(item.effectiveWaterG, 1);
      expect(last.sourceCumulativeWaterG).toBe(item.sourceWaterG);
    }
  });

  it("links each recipe candidate to one of the three canonical dripper seed IDs", () => {
    expect(DRIPPER_DEVICE_SEED_CANDIDATES).toHaveLength(3);
    const ids = new Set(DRIPPER_DEVICE_SEED_CANDIDATES.map((item) => item.device_id));
    for (const item of BEAN_DRIPPER_RECIPE_CANDIDATES) expect(ids.has(item.canonicalDeviceId)).toBe(true);
  });

  it("matches actual roast levels only when they fall inside the legacy profile range", () => {
    expect(classifyRoastLevelCompatibility("약배전~중약배전 (Light to Light-Medium)", "light")).toBe("match");
    expect(classifyRoastLevelCompatibility("약배전~중약배전 (Light to Light-Medium)", "light_medium")).toBe("match");
    expect(classifyRoastLevelCompatibility("약배전~중약배전 (Light to Light-Medium)", "dark")).toBe("mismatch");
    expect(classifyRoastLevelCompatibility("로스터 배전도 우선 (통상 중배전~중강배전)", "medium_dark")).toBe("match");
    expect(classifyRoastLevelCompatibility("배전도 미기록", "medium")).toBe("unknown");
  });

  it("filters by origin and dripper without altering the source catalog", () => {
    render(<BeanDripperRecipeCatalog />);
    expect(screen.getByText("72개 조합 표시")).not.toBeNull();
    fireEvent.change(screen.getByLabelText("드리퍼"), { target: { value: "hario" } });
    expect(screen.getByText("24개 조합 표시")).not.toBeNull();
    fireEvent.change(screen.getByLabelText("산지"), { target: { value: "에티오피아" } });
    expect(screen.getByText("5개 조합 표시")).not.toBeNull();
  });
});
