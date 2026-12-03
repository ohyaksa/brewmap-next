export type LegacyDripperId = "bluebottle" | "hario" | "kalita";
export type CanonicalDripperDeviceId = "blue_bottle_pourover" | "hario_v60" | "kalita_wave";

type SourceEffective<T> = {
  source: {
    value: T;
    status: "source_reported" | "not_stated";
    unit: string | null;
    raw_text: string | null;
    evidence_refs: string[];
  };
  effective: {
    value: T;
    status: "source_value" | "not_yet_recorded";
    unit: string | null;
    policy_id: string | null;
    evidence_refs: string[];
    derivation: string | null;
    note: string | null;
  };
};

export type DripperDeviceSeedCandidate = {
  device_id: CanonicalDripperDeviceId;
  legacy_dripper_id: LegacyDripperId;
  device_family: "manual_pour_over_dripper";
  device_name: string;
  device_category: "dripper";
  manufacturer: string;
  model: string;
  size: SourceEffective<string[] | null>;
  material: SourceEffective<string | null>;
  filter_family: string;
  brew_method: "manual_pour_over";
  status: "pending_registration";
  source_urls: string[];
};

function knownSize(values: string[], rawText: string): SourceEffective<string[] | null> {
  return {
    source: { value: values, status: "source_reported", unit: null, raw_text: rawText, evidence_refs: [] },
    effective: { value: values, status: "source_value", unit: null, policy_id: null, evidence_refs: [], derivation: "Preserved from BrewMap v1.655 DRIPPERS model metadata", note: null }
  };
}

function unknownSize(): SourceEffective<string[] | null> {
  return {
    source: { value: null, status: "not_stated", unit: null, raw_text: null, evidence_refs: [] },
    effective: { value: null, status: "not_yet_recorded", unit: null, policy_id: null, evidence_refs: [], derivation: null, note: "Legacy source did not state a size variant" }
  };
}

function unknownMaterial(): SourceEffective<string | null> {
  return {
    source: { value: null, status: "not_stated", unit: null, raw_text: null, evidence_refs: [] },
    effective: { value: null, status: "not_yet_recorded", unit: null, policy_id: null, evidence_refs: [], derivation: null, note: "Material varies by model or is not stated in the preserved legacy record" }
  };
}

/**
 * Canonical IDs are taken from the stable dripperCode values in v1.655.
 * These are seed candidates only; no live brewing_devices write is performed.
 */
export const DRIPPER_DEVICE_SEED_CANDIDATES: readonly DripperDeviceSeedCandidate[] = [
  {
    device_id: "blue_bottle_pourover",
    legacy_dripper_id: "bluebottle",
    device_family: "manual_pour_over_dripper",
    device_name: "Blue Bottle Dripper",
    device_category: "dripper",
    manufacturer: "Blue Bottle Coffee",
    model: "Blue Bottle Dripper / Pour-OverCone",
    size: unknownSize(),
    material: unknownMaterial(),
    filter_family: "bluebottle_flatbed_40_rib_single_outlet",
    brew_method: "manual_pour_over",
    status: "pending_registration",
    source_urls: [
      "https://bluebottlecoffee.com/us/eng/brew-guides/pour-over",
      "https://kr.bluebottlecoffee.com/blogs/%EB%B8%8C%EB%A3%A8%EC%9E%89-%EA%B0%80%EC%9D%B4%EB%93%9C/%EC%99%84%EB%B2%BD%ED%95%9C-%ED%91%B8%EC%96%B4-%EC%98%A4%EB%B2%84%EB%A5%BC-%EC%9C%84%ED%95%B4"
    ]
  },
  {
    device_id: "hario_v60",
    legacy_dripper_id: "hario",
    device_family: "manual_pour_over_dripper",
    device_name: "HARIO V60",
    device_category: "dripper",
    manufacturer: "HARIO",
    model: "HARIO V60 01 / 02",
    size: knownSize(["01", "02"], "HARIO V60 01 / 02"),
    material: unknownMaterial(),
    filter_family: "hario_v60_60_degree_conical_ribbed_filter",
    brew_method: "manual_pour_over",
    status: "pending_registration",
    source_urls: [
      "https://www.hario.co.uk/pages/brew-guides-v60-basic",
      "https://www.hario.co.uk/pages/brew-guides-v60-expert",
      "https://hariokorea.com/v60/"
    ]
  },
  {
    device_id: "kalita_wave",
    legacy_dripper_id: "kalita",
    device_family: "manual_pour_over_dripper",
    device_name: "Kalita Wave",
    device_category: "dripper",
    manufacturer: "Kalita",
    model: "Kalita Wave 155 / 185",
    size: knownSize(["155", "185"], "Kalita Wave 155 / 185"),
    material: unknownMaterial(),
    filter_family: "kalita_wave_flatbed_wave_filter_three_outlet",
    brew_method: "manual_pour_over",
    status: "pending_registration",
    source_urls: [
      "https://ep-shopify.s3.amazonaws.com/related-documents/kalita/kalita-wave-brewing-instructions.pdf",
      "https://help.partnerscoffee.com/en-US/kalita-wave-4302305"
    ]
  }
];

export const LEGACY_DRIPPER_TO_CANONICAL_DEVICE_ID: Readonly<Record<LegacyDripperId, CanonicalDripperDeviceId>> =
  Object.freeze({
    bluebottle: "blue_bottle_pourover",
    hario: "hario_v60",
    kalita: "kalita_wave"
  });
