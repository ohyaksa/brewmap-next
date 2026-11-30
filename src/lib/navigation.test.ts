import { describe, expect, it } from "vitest";
import { isPageId, navigationItems } from "./navigation";
describe("navigation", () => {
  it("exposes the application destinations including BrewMotion", () => {
    expect(navigationItems.map((item) => item.id)).toEqual(["dashboard","beans","recipes","brewlog","brewiq","vault","brewmotion"]);
    expect(isPageId("brewmotion")).toBe(true);
  });
  it("rejects unknown destinations", () => {
    expect(isPageId("beans")).toBe(true);
    expect(isPageId("admin")).toBe(false);
  });
});