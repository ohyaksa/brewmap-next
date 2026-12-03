import { describe, expect, it } from "vitest";
import {
  convertBaratzaEncoreToStandardD,
  convertFeima600NToStandardD,
  getFeima600NStandardDReferenceRows
} from "./grinderDialReference";

describe("BrewMap standard D particle-size scale conversion", () => {
  it("converts FEIMA hand-drip settings to BrewMap D using the user's endpoints", () => {
    expect(convertFeima600NToStandardD("hand-drip", 4)).toMatchObject({ roundedD: 14, display: "D14" });
    expect(convertFeima600NToStandardD("hand-drip", 4.5)).toMatchObject({ roundedD: 16, display: "D16" });
    expect(convertFeima600NToStandardD("hand-drip", 5)).toMatchObject({ roundedD: 18, display: "D18" });
  });

  it("uses method-specific FEIMA-to-standard-D endpoints", () => {
    expect(convertFeima600NToStandardD("espresso", 1)).toMatchObject({ roundedD: 6 });
    expect(convertFeima600NToStandardD("espresso", 1.5)).toMatchObject({ roundedD: 10 });
    expect(convertFeima600NToStandardD("moka-aeropress", 2.5)).toMatchObject({ roundedD: 12 });
    expect(convertFeima600NToStandardD("chemex-clever", 5.5)).toMatchObject({ roundedD: 20 });
    expect(convertFeima600NToStandardD("french-press", 7)).toMatchObject({ roundedD: 30 });
    expect(convertFeima600NToStandardD("cold-brew", 8)).toMatchObject({ roundedD: 36 });
  });

  it("rounds BrewMap D13.5 half upward to D14", () => {
    const result = convertFeima600NToStandardD("moka-aeropress", 2.875);
    expect(result?.rawD).toBeCloseTo(13.5, 8);
    expect(result).toMatchObject({ roundedD: 14, display: "D14" });
  });

  it("maps Baratza Encore's physical dial to BrewMap D by the agreed convenience convention", () => {
    expect(convertBaratzaEncoreToStandardD(1)).toMatchObject({ roundedD: 1, display: "D1" });
    expect(convertBaratzaEncoreToStandardD(14)).toMatchObject({ roundedD: 14, display: "D14" });
    expect(convertBaratzaEncoreToStandardD(40)).toMatchObject({ roundedD: 40, display: "D40" });
    expect(convertBaratzaEncoreToStandardD(0)).toBeNull();
    expect(convertBaratzaEncoreToStandardD(41)).toBeNull();
    expect(convertBaratzaEncoreToStandardD(14.5)).toBeNull();
  });

  it("does not extrapolate FEIMA outside the supplied method range", () => {
    expect(convertFeima600NToStandardD("hand-drip", 3.5)).toBeNull();
    expect(convertFeima600NToStandardD("hand-drip", 5.5)).toBeNull();
    expect(convertFeima600NToStandardD("hand-drip", Number.NaN)).toBeNull();
  });

  it("builds half-step FEIMA to BrewMap D reference rows", () => {
    const rows = getFeima600NStandardDReferenceRows();
    expect(rows).toContainEqual({
      method: "핸드드립 (V60 / Blue Bottle 등)",
      feima: "4.0",
      standardD: "D14",
      encoreReference: "D14"
    });
    expect(rows).toContainEqual({
      method: "핸드드립 (V60 / Blue Bottle 등)",
      feima: "4.5",
      standardD: "D16",
      encoreReference: "D16"
    });
    expect(rows).toContainEqual({
      method: "핸드드립 (V60 / Blue Bottle 등)",
      feima: "5.0",
      standardD: "D18",
      encoreReference: "D18"
    });
  });
});
