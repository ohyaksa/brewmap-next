import {ADDITIONAL_VENDOR_BEANS} from "./additionalVendorBeans";
import {
  DRIPPER_ORIGINAL_PRESETS,
  LEGACY_BEAN_PROFILES
} from "./originalRecipeCatalog.ts";
import { LEGACY_DRIPPER_TO_CANONICAL_DEVICE_ID, type CanonicalDripperDeviceId } from "./dripperDeviceSeedCandidates";

type BeanProfile = typeof LEGACY_BEAN_PROFILES[keyof typeof LEGACY_BEAN_PROFILES];
type SourcePreset = typeof DRIPPER_ORIGINAL_PRESETS[number];
type DripperKey = "hario" | "bluebottle" | "kalita";

export type BeanDripperRecipeStep = {
  sequence: number;
  timeSec: number | null;
  sourceCumulativeWaterG: number | null;
  effectiveCumulativeWaterG: number | null;
  effectiveAddedWaterG: number | null;
  sourceInstruction: string;
};

export type BeanDripperRecipeCandidate = {
  id: string;
  title: string;
  beanProfileId: string;
  beanName: string;
  originCountry: string;
  originRegion: string | null;
  variety: string | null;
  process: string | null;
  roastLevelScope: string;
  roastLevelMeaning: "legacy_profile_recommendation_not_batch_fact";
  dripperId: DripperKey;
  dripperName: string;
  sourcePresetId: string;
  sourcePresetName: string;
  doseG: number;
  sourceWaterG: number;
  effectiveWaterG: number;
  targetRatio: number;
  sourceTemperatureC: number | null;
  effectiveTemperatureC: number | null;
  temperatureRangeC: number[] | null;
  grindGuidance: string;
  targetTimeRangeSec: number[] | null;
  adjustmentNote: string;
  isRecommendedDripper: boolean;
  verificationStatus: string;
  confidence: "starting_point_only";
  sourceUrls: string[];
  pourSteps: BeanDripperRecipeStep[];
  canonicalBeanId: null;
  canonicalDeviceId: CanonicalDripperDeviceId;
  registrationStatus: "catalog_candidate_not_official_db";
  warnings: string[];
};

const DRIPPER_LABELS: Record<DripperKey, string> = {
  hario: "HARIO V60",
  bluebottle: "Blue Bottle Dripper",
  kalita: "Kalita Wave"
};

const PRESETS_BY_ID = new Map<string, SourcePreset>(
  DRIPPER_ORIGINAL_PRESETS.map((preset) => [preset.id, preset])
);

function roundTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

function getSchedule(preset: SourcePreset, scale: number): BeanDripperRecipeStep[] {
  let previous = 0;
  return (preset.pourSchedule ?? []).map((rawStep, index) => {
    const sourceCumulative = typeof rawStep.cumulativeWaterG === "number"
      ? rawStep.cumulativeWaterG
      : null;
    const effectiveCumulative = sourceCumulative === null
      ? null
      : roundTenth(sourceCumulative * scale);
    const added = effectiveCumulative === null
      ? null
      : roundTenth(effectiveCumulative - previous);
    if (effectiveCumulative !== null) previous = effectiveCumulative;
    return {
      sequence: index + 1,
      timeSec: typeof rawStep.timeSec === "number" ? rawStep.timeSec : null,
      sourceCumulativeWaterG: sourceCumulative,
      effectiveCumulativeWaterG: effectiveCumulative,
      effectiveAddedWaterG: added,
      sourceInstruction: typeof rawStep.action === "string" ? rawStep.action : ""
    };
  });
}

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function createCandidate(beanProfileId: string, bean: BeanProfile, dripperId: DripperKey): BeanDripperRecipeCandidate | null {
  const link = bean.dripperRecipes[dripperId];
  if (!link || typeof link.presetId !== "string") return null;
  const preset = PRESETS_BY_ID.get(link.presetId);
  if (!preset) return null;

  const doseG = preset.coffeeDoseG;
  const sourceWaterG = preset.waterAmountG;
  const ratio = typeof bean.defaultRatio === "number" ? bean.defaultRatio : preset.ratio;
  const effectiveWaterG = roundTenth(doseG * ratio);
  const scale = effectiveWaterG / sourceWaterG;
  const sourceTemperatureC = preset.temperatureC;
  const recommendedTemperature = bean.recommendedTemperature;
  const effectiveTemperatureC = typeof recommendedTemperature?.startC === "number"
    ? recommendedTemperature.startC
    : sourceTemperatureC;
  const temperatureRangeC = typeof recommendedTemperature?.minC === "number" &&
    typeof recommendedTemperature?.maxC === "number"
      ? [recommendedTemperature.minC, recommendedTemperature.maxC]
      : Array.isArray(preset.temperatureRangeC)
        ? [...preset.temperatureRangeC]
        : null;
  const presetMeta = preset as SourcePreset & { secondarySourceUrl?: string };
  const sourceUrls = [...new Set([
    ...(Array.isArray(bean.sourceUrls) ? bean.sourceUrls.filter((x): x is string => typeof x === "string" && x.length > 0) : []),
    ...(typeof preset.sourceUrl === "string" ? [preset.sourceUrl] : []),
    ...(typeof presetMeta.secondarySourceUrl === "string" ? [presetMeta.secondarySourceUrl] : [])
  ])];

  const recommendedDrippers = Array.isArray(bean.dripperRecipes.recommendedDrippers)
    ? bean.dripperRecipes.recommendedDrippers as readonly string[]
    : [];
  const roastLevelScope = asText(bean.roastLevel) ?? asText(bean.roast) ?? "배전도 미기록";
  const originCountry = asText(bean.country) ?? "국가 미기록";
  const originRegion = asText(bean.region);
  const variety = asText(bean.variety);
  const process = asText(bean.process);
  const adjustmentNote = asText(link.adjustmentNote) ?? "원두별 별도 조정 안내 없음";
  const name = asText(bean.name) ?? beanProfileId;

  return {
    id: beanProfileId + "__" + dripperId,
    title: name + " × " + DRIPPER_LABELS[dripperId],
    beanProfileId,
    beanName: name,
    originCountry,
    originRegion,
    variety,
    process,
    roastLevelScope,
    roastLevelMeaning: "legacy_profile_recommendation_not_batch_fact",
    dripperId,
    dripperName: DRIPPER_LABELS[dripperId],
    sourcePresetId: preset.id,
    sourcePresetName: preset.name,
    doseG,
    sourceWaterG,
    effectiveWaterG,
    targetRatio: ratio,
    sourceTemperatureC,
    effectiveTemperatureC,
    temperatureRangeC,
    grindGuidance: preset.grindGuidance,
    targetTimeRangeSec: Array.isArray(preset.targetTimeRangeSec) ? [...preset.targetTimeRangeSec] : null,
    adjustmentNote,
    isRecommendedDripper: recommendedDrippers.includes(dripperId),
    verificationStatus: String(bean.verificationStatus ?? "unknown"),
    confidence: "starting_point_only",
    sourceUrls,
    pourSteps: getSchedule(preset, scale),
    canonicalBeanId: null,
    canonicalDeviceId: LEGACY_DRIPPER_TO_CANONICAL_DEVICE_ID[dripperId],
    registrationStatus: "catalog_candidate_not_official_db",
    warnings: [
      "이 레시피는 v1.655의 일반 시작값을 조합한 후보이며 해당 BeanMaster·LOT로 실측 검증된 레시피가 아닙니다.",
      "산지·품종·배전도는 레거시 원두 프로필의 권장 범위입니다. 실제 구매 RoastBatch의 배전도와 일치하는지 확인해야 합니다.",
      "단계별 물량은 제조사 원본 푸어 일정의 누적 비율을 보존해 목표 비율에 맞춘 계산값입니다. 원본 일정의 수치와 구분합니다.",
      "정식 DB 등록은 BeanMaster ID crosswalk, Device Master seed 등록, Source/SourceEvidence ID 및 승인된 Source Grade 사전 연결 후 진행합니다."
    ]
  };
}

export const BEAN_DRIPPER_RECIPE_CANDIDATES: readonly BeanDripperRecipeCandidate[] =
  Object.entries(LEGACY_BEAN_PROFILES).flatMap(([beanProfileId, bean]) =>
    (["hario", "bluebottle", "kalita"] as const)
      .map((dripperId) => createCandidate(beanProfileId, bean, dripperId))
      .filter((item): item is BeanDripperRecipeCandidate => item !== null)
  );

// G2 is an independent product reference; borrow only G1 starting recipe conditions.
export const G2_DRIPPER_RECIPE_CANDIDATES: readonly BeanDripperRecipeCandidate[] = BEAN_DRIPPER_RECIPE_CANDIDATES.filter(r=>r.beanProfileId==="yirgacheffe").map(r=>({...r,id:r.id.replace("yirgacheffe__","yirgacheffe_g2__"),beanProfileId:"yirgacheffe_g2",beanName:"에티오피아 예가체프 G2 하이커머셜",title:"에티오피아 예가체프 G2 하이커머셜 × "+r.dripperName,originRegion:"Ethiopia Yirgacheffe",variety:"Heirloom",roastLevelScope:"판매사 배전도 미확인",adjustmentNote:"G1 레시피의 수치 시작점만 참고; G2 실측 및 배전도 미확인",verificationStatus:"separate_catalog_reference",warnings:[...r.warnings,"G2는 별도 상품 후보이며 G1의 향미·평가·LOT는 승계하지 않습니다."]}));
export const ADDITIONAL_DRIPPER_RECIPE_CANDIDATES: readonly BeanDripperRecipeCandidate[]=ADDITIONAL_VENDOR_BEANS.flatMap(p=>BEAN_DRIPPER_RECIPE_CANDIDATES.filter(r=>r.beanProfileId===p.referenceProfileId).map(r=>{
 const preset=PRESETS_BY_ID.get(r.sourcePresetId);
 const meta=preset as (SourcePreset & {secondarySourceUrl?:string})|undefined;
 return {...r,id:p.id+"__"+r.dripperId,beanProfileId:p.id,beanName:p.productName,title:p.productName+" × "+r.dripperName,originCountry:p.country,originRegion:p.region,variety:p.variety,process:p.decaffeination?p.decaffeination+" Decaf (기초 가공 미확인)":p.process,roastLevelScope:"판매사 배전도 미확인",isRecommendedDripper:false,adjustmentNote:"유사 프로필 "+p.referenceProfileId+"의 수치 시작점만 참고; 실제 배전도 및 실측 미확인",verificationStatus:"separate_catalog_reference",sourceUrls:[...new Set([p.sourceUrl,preset?.sourceUrl,meta?.secondarySourceUrl].filter((x):x is string=>typeof x==="string"&&x.length>0))],warnings:["기존 원두와 별도 상품 참조; LOT, 관능 평가, 원두 ID를 승계하지 않습니다.","유사 프로필 수치의 실험 시작점이며 실제 배전도에 따라 조정해야 합니다.","정식 DB 등록 및 실행 전 검증 필요"]};
}));
export const ACTIVE_DRIPPER_RECIPE_CANDIDATES=[...BEAN_DRIPPER_RECIPE_CANDIDATES,...G2_DRIPPER_RECIPE_CANDIDATES,...ADDITIONAL_DRIPPER_RECIPE_CANDIDATES];

export type RoastLevelToken = "light" | "light_medium" | "medium" | "medium_dark" | "dark";
export type RoastLevelCompatibility = "match" | "mismatch" | "unknown";

function roastTokens(value: string): RoastLevelToken[] {
  const normalized = value.toLocaleLowerCase();
  const tokens: RoastLevelToken[] = [];
  const hasLightMedium = /중약배전|light[- _]medium/.test(normalized);
  const hasMediumDark = /중강배전|medium[- _]dark/.test(normalized);
  if (hasLightMedium) tokens.push("light_medium");
  if (hasMediumDark) tokens.push("medium_dark");

  const withoutCompound = normalized
    .replace(/중약배전|중강배전|light[- _]medium|medium[- _]dark/g, "");
  if (/약배전|light/.test(withoutCompound)) tokens.push("light");
  if (/중배전|medium/.test(withoutCompound)) tokens.push("medium");
  if (/강배전|dark/.test(withoutCompound)) tokens.push("dark");
  return [...new Set(tokens)];
}

export function classifyRoastLevelCompatibility(
  profileRoastScope: string,
  actualRoastLevel: string | null | undefined
): RoastLevelCompatibility {
  if (!actualRoastLevel?.trim()) return "unknown";
  const profileTokens = roastTokens(profileRoastScope);
  const actualToken = roastTokens(actualRoastLevel);
  if (profileTokens.length === 0 || actualToken.length !== 1) return "unknown";
  return profileTokens.includes(actualToken[0]) ? "match" : "mismatch";
}

export function findBeanDripperRecipeCandidates(filters: {
  originCountry?: string;
  variety?: string;
  roastLevel?: string;
  dripperId?: DripperKey;
  actualRoastLevel?: string;
} = {}): BeanDripperRecipeCandidate[] {
  const normalize = (value: string) => value.trim().toLocaleLowerCase();
  return ACTIVE_DRIPPER_RECIPE_CANDIDATES.filter((item) => {
    if (filters.originCountry && normalize(item.originCountry) !== normalize(filters.originCountry)) return false;
    if (filters.variety && !(item.variety ?? "").toLocaleLowerCase().includes(normalize(filters.variety))) return false;
    if (filters.roastLevel && !item.roastLevelScope.toLocaleLowerCase().includes(normalize(filters.roastLevel))) return false;
    if (filters.dripperId && item.dripperId !== filters.dripperId) return false;
    if (filters.actualRoastLevel && classifyRoastLevelCompatibility(item.roastLevelScope, filters.actualRoastLevel) !== "match") return false;
    return true;
  });
}
