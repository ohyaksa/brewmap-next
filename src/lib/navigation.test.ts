import { describe, expect, it } from "vitest";
import { isPageId, navigationItems } from "./navigation";
describe("navigation", () => {
  it("exposes the initial MVP destinations", () => {
    expect(navigationItems.map((item) => item.id)).toEqual(["dashboard","beans","recipes","brewlog","brewiq","vault","brewmotion"]);
  });
  it("rejects unknown destinations", () => {
    expect(isPageId("beans")).toBe(true);
    expect(isPageId("admin")).toBe(false);
  });
});