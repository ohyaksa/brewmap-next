export type GrinderBrewMethod =
  | "espresso"
  | "moka-aeropress"
  | "hand-drip"
  | "chemex-clever"
  | "french-press"
  | "cold-brew";

type ConversionAnchor = {
  method: GrinderBrewMethod;
  label: string;
  feimaMin: number;
  feimaMax: number;
  standardDMin: number;
  standardDMax: number;
};

/**
 * BrewMap D is the app's grinder-independent standard particle-size scale.
 * The D anchors happen to align numerically with Baratza Encore dial labels
 * as a convenience reference; D is not the Encore's physical dial scale.
 */
export const FEIMA_600N_TO_BREWMAP_D_ANCHORS: readonly ConversionAnchor[] = [
  { method: "espresso", label: "에스프레소", feimaMin: 1, feimaMax: 1.5, standardDMin: 6, standardDMax: 10 },
  { method: "moka-aeropress", label: "모카포트 / 에어로프레스", feimaMin: 2, feimaMax: 3, standardDMin: 10, standardDMax: 14 },
  { method: "hand-drip", label: "핸드드립 (V60 / Blue Bottle 등)", feimaMin: 4, feimaMax: 5, standardDMin: 14, standardDMax: 18 },
  { method: "chemex-clever", label: "케멕스 / 클레버", feimaMin: 5, feimaMax: 6, standardDMin: 18, standardDMax: 22 },
  { method: "french-press", label: "프렌치프레스", feimaMin: 6.5, feimaMax: 7.5, standardDMin: 28, standardDMax: 32 },
  { method: "cold-brew", label: "콜드브루", feimaMin: 7.5, feimaMax: 8, standardDMin: 32, standardDMax: 36 }
] as const;

export type GrinderDialReferenceRow = {
  method: string;
  feima: string;
  standardD: string;
  encoreReference: string;
};

export type StandardDConversion = {
  rawD: number;
  roundedD: number;
  display: string;
};

/**
 * Converts FEIMA 600N's physical setting to BrewMap's standard D scale.
 * The endpoints come from the user's FEIMA ↔ Encore convenience reference.
 * Values outside the method-specific source range are not extrapolated.
 */
export function convertFeima600NToStandardD(
  method: GrinderBrewMethod,
  feimaSetting: number
): StandardDConversion | null {
  if (!Number.isFinite(feimaSetting)) return null;
  const anchor = FEIMA_600N_TO_BREWMAP_D_ANCHORS.find((item) => item.method === method);
  if (!anchor || feimaSetting < anchor.feimaMin || feimaSetting > anchor.feimaMax) return null;

  const ratio = (feimaSetting - anchor.feimaMin) / (anchor.feimaMax - anchor.feimaMin);
  const rawD = anchor.standardDMin + ratio * (anchor.standardDMax - anchor.standardDMin);
  // BrewMap D is displayed as an integer; half values round upward.
  const roundedD = Math.floor(rawD + 0.5);

  return { rawD, roundedD, display: `D${roundedD}` };
}

/**
 * The user's convenience convention maps Baratza Encore dial numbers
 * directly to BrewMap D numbers (1→D1 ... 40→D40).
 * This is a naming/alignment convention, not a claim that both scales
 * measure physical particle diameter identically.
 */
export function convertBaratzaEncoreToStandardD(
  encoreDial: number
): StandardDConversion | null {
  if (!Number.isInteger(encoreDial) || encoreDial < 1 || encoreDial > 40) return null;
  return { rawD: encoreDial, roundedD: encoreDial, display: `D${encoreDial}` };
}

export function getFeima600NStandardDReferenceRows(): GrinderDialReferenceRow[] {
  return FEIMA_600N_TO_BREWMAP_D_ANCHORS.flatMap((anchor) => {
    const steps = Math.round((anchor.feimaMax - anchor.feimaMin) / 0.5);
    return Array.from({ length: steps + 1 }, (_, index) => {
      const feimaSetting = Math.round((anchor.feimaMin + index * 0.5) * 10) / 10;
      const converted = convertFeima600NToStandardD(anchor.method, feimaSetting);
      if (!converted) throw new Error("FEIMA_BREWMAP_D_REFERENCE_ROW_INVALID");
      return {
        method: anchor.label,
        feima: feimaSetting.toFixed(1),
        standardD: converted.display,
        encoreReference: converted.display
      };
    });
  });
}
