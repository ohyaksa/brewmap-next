import { describe, expect, it } from "vitest";
import {
  convertFeima600NToEncoreDial,
  getFeima600NEncoreReferenceRows
} from "./grinderDialReference";

describe("FEIMA 600N to Baratza Encore dial conversion", () => {
  it("uses the user's hand-drip endpoints and interpolates the midpoint", () => {
    expect(convertFeima600NToEncoreDial("hand-drip", 4)).toMatchObject({ roundedDial: 14, display: "D14" });
    expect(convertFeima600NToEncoreDial("hand-drip", 4.5)).toMatchObject({ roundedDial: 16, display: "D16" });
    expect(convertFeima600NToEncoreDial("hand-drip", 5)).toMatchObject({ roundedDial: 18, display: "D18" });
  });

  it("uses method-specific user-provided endpoints", () => {
    expect(convertFeima600NToEncoreDial("espresso", 1)).toMatchObject({ roundedDial: 6 });
    expect(convertFeima600NToEncoreDial("espresso", 1.5)).toMatchObject({ roundedDial: 10 });
    expect(convertFeima600NToEncoreDial("moka-aeropress", 2.5)).toMatchObject({ roundedDial: 12 });
    expect(convertFeima600NToEncoreDial("chemex-clever", 5.5)).toMatchObject({ roundedDial: 20 });
    expect(convertFeima600NToEncoreDial("french-press", 7)).toMatchObject({ roundedDial: 30 });
    expect(convertFeima600NToEncoreDial("cold-brew", 8)).toMatchObject({ roundedDial: 36 });
  });

  it("rounds D13.5 half upward to D14", () => {
    const result = convertFeima600NToEncoreDial("moka-aeropress", 2.875);
    expect(result?.rawDial).toBeCloseTo(13.5, 8);
    expect(result).toMatchObject({ roundedDial: 14, display: "D14" });
  });

  it("does not extrapolate outside the source range", () => {
    expect(convertFeima600NToEncoreDial("hand-drip", 3.5)).toBeNull();
    expect(convertFeima600NToEncoreDial("hand-drip", 5.5)).toBeNull();
    expect(convertFeima600NToEncoreDial("hand-drip", Number.NaN)).toBeNull();
  });

  it("builds explicit half-step reference rows", () => {
    const rows = getFeima600NEncoreReferenceRows();
    expect(rows).toContainEqual({ method: "핸드드립 (V60 / Blue Bottle 등)", feima: "4.0", encore: "D14" });
    expect(rows).toContainEqual({ method: "핸드드립 (V60 / Blue Bottle 등)", feima: "4.5", encore: "D16" });
    expect(rows).toContainEqual({ method: "핸드드립 (V60 / Blue Bottle 등)", feima: "5.0", encore: "D18" });
  });
});
