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
  encoreMin: number;
  encoreMax: number;
};

export const FEIMA_600N_ENCORE_ANCHORS: readonly ConversionAnchor[] = [
  { method: "espresso", label: "에스프레소", feimaMin: 1, feimaMax: 1.5, encoreMin: 6, encoreMax: 10 },
  { method: "moka-aeropress", label: "모카포트 / 에어로프레스", feimaMin: 2, feimaMax: 3, encoreMin: 10, encoreMax: 14 },
  { method: "hand-drip", label: "핸드드립 (V60 / Blue Bottle 등)", feimaMin: 4, feimaMax: 5, encoreMin: 14, encoreMax: 18 },
  { method: "chemex-clever", label: "케멕스 / 클레버", feimaMin: 5, feimaMax: 6, encoreMin: 18, encoreMax: 22 },
  { method: "french-press", label: "프렌치프레스", feimaMin: 6.5, feimaMax: 7.5, encoreMin: 28, encoreMax: 32 },
  { method: "cold-brew", label: "콜드브루", feimaMin: 7.5, feimaMax: 8, encoreMin: 32, encoreMax: 36 }
] as const;

export type GrinderDialReferenceRow = {
  method: string;
  feima: string;
  encore: string;
};

/**
 * Interpolates between the user-provided FEIMA 600N ↔ Baratza Encore
 * endpoint pairs for the selected brew method. Values outside that
 * method's supplied range are deliberately not extrapolated.
 */
export function convertFeima600NToEncoreDial(
  method: GrinderBrewMethod,
  feimaSetting: number
): { rawDial: number; roundedDial: number; display: string } | null {
  if (!Number.isFinite(feimaSetting)) return null;
  const anchor = FEIMA_600N_ENCORE_ANCHORS.find((item) => item.method === method);
  if (!anchor || feimaSetting < anchor.feimaMin || feimaSetting > anchor.feimaMax) return null;

  const ratio = (feimaSetting - anchor.feimaMin) / (anchor.feimaMax - anchor.feimaMin);
  const rawDial = anchor.encoreMin + ratio * (anchor.encoreMax - anchor.encoreMin);
  // Encore dial labels are integers. Round halves upward: D13.5 becomes D14.
  const roundedDial = Math.floor(rawDial + 0.5);

  return { rawDial, roundedDial, display: `D${roundedDial}` };
}

export function getFeima600NEncoreReferenceRows(): GrinderDialReferenceRow[] {
  return FEIMA_600N_ENCORE_ANCHORS.flatMap((anchor) => {
    const steps = Math.round((anchor.feimaMax - anchor.feimaMin) / 0.5);
    return Array.from({ length: steps + 1 }, (_, index) => {
      const feimaSetting = Math.round((anchor.feimaMin + index * 0.5) * 10) / 10;
      const converted = convertFeima600NToEncoreDial(anchor.method, feimaSetting);
      if (!converted) throw new Error("FEIMA_ENCORE_REFERENCE_ROW_INVALID");
      return {
        method: anchor.label,
        feima: feimaSetting.toFixed(1),
        encore: converted.display
      };
    });
  });
}
