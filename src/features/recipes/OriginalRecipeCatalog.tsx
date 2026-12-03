import { useMemo, useState } from "react";
import {
  BARISTA_PRESETS,
  DRIPPER_ORIGINAL_PRESETS
} from "./originalRecipeCatalog";

type RawRecord = Record<string, unknown>;
type RecipeSourceGroup = "manufacturer" | "roaster" | "barista";

type PourStep = {
  label: string;
  amount: string;
  cumulative: string;
  instruction: string;
};

type CatalogRecipe = {
  id: string;
  title: string;
  sourceName: string;
  group: RecipeSourceGroup;
  groupLabel: string;
  dripper: string;
  dripperModel: string;
  doseG: number;
  waterG: number;
  ratio: number;
  temperature: string;
  timeRange: string;
  grind: string;
  doseRange: string;
  special: boolean;
  specialNotice: string;
  verification: string;
  pourSteps: PourStep[];
  sourceUrls: string[];
};

function record(value: unknown): RawRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as RawRecord
    : {};
}

function stringValue(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function numberValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  return Math.floor(safe / 60) + ":" + String(safe % 60).padStart(2, "0");
}

function rangeLabel(value: unknown): string {
  if (!Array.isArray(value) || value.length < 2) return "미기록";
  const minimum = numberValue(value[0]);
  const maximum = numberValue(value[1]);
  if (minimum === null || maximum === null) return "미기록";
  return formatClock(minimum) + "–" + formatClock(maximum);
}

function normalizeSchedule(value: unknown): PourStep[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry, index) => {
    const step = record(entry);
    const exactTime = numberValue(step.timeSec);
    const start = numberValue(step.startTimeSec);
    const end = numberValue(step.endTimeSec);
    const amount = numberValue(step.pourAmountG);
    const cumulative = numberValue(step.cumulativeWaterG);
    const label = exactTime !== null
      ? formatClock(exactTime)
      : start !== null && end !== null
        ? formatClock(start) + "–" + formatClock(end)
        : "단계 " + (index + 1);
    return {
      label,
      amount: amount === null ? "원본 설명 참조" : amount + " g",
      cumulative: cumulative === null ? "—" : cumulative + " g",
      instruction: stringValue(step.action, stringValue(step.instruction, "원본 단계 설명 없음"))
    };
  });
}

function normalizeRecipe(value: unknown, group: RecipeSourceGroup): CatalogRecipe {
  const item = record(value);
  const temperature = record(item.temperature);
  const time = record(item.targetTime);
  const doseG = numberValue(item.coffeeDoseG) ?? numberValue(item.coffeeDose) ?? 0;
  const waterG = numberValue(item.waterAmountG) ?? numberValue(item.waterAmount) ?? 0;
  const temperatureC = numberValue(item.temperatureC) ?? numberValue(temperature.recommendedC);
  const timeRange = Array.isArray(item.targetTimeRangeSec)
    ? item.targetTimeRangeSec
    : time.rangeSec;
  const primaryUrl = stringValue(item.sourceUrl);
  const secondaryUrls = Array.isArray(item.sourceUrls)
    ? item.sourceUrls.filter((url): url is string => typeof url === "string" && url.length > 0)
    : [];
  const sourceUrls = [...new Set([primaryUrl, ...secondaryUrls].filter(Boolean))];
  const sourceName = stringValue(item.sourceName, stringValue(item.baristaName, group === "barista" ? "바리스타 원본" : "제조사·로스터 공개 자료"));
  const title = stringValue(item.name, stringValue(item.recipeName, sourceName));
  const groupLabel = group === "manufacturer" ? "제조사 공식" : group === "roaster" ? "로스터 공개" : "바리스타 원본";
  const doseRange = Array.isArray(item.recommendedDoseRangeG)
    ? item.recommendedDoseRangeG.map(String).join("–") + " g 권장"
    : "별도 권장 범위 없음";
  const special = item.requiresSpecialEquipment === true;
  const dripperId = stringValue(item.dripper);
  const dripper = dripperId === "bluebottle" ? "Blue Bottle"
    : dripperId === "hario" ? "HARIO V60"
      : dripperId === "kalita" ? "Kalita Wave"
        : dripperId === "hario_switch" ? "HARIO Switch"
          : dripperId === "special_solo_dripper_melodrip" ? "Solo Dripper + Melodrip"
            : dripperId || "드리퍼 미상";
  const temperatureNote = stringValue(temperature.note);
  const stageTemps = Array.isArray(temperature.stageTemperaturesC)
    ? " · 단계별 " + temperature.stageTemperaturesC.map(String).join(" / ") + "°C"
    : "";
  const specialNotice = special
    ? stringValue(item.dripperModel, "전용 장비 조건이 있는 레시피입니다. 일반 V60으로 자동 대체하지 않습니다.")
    : "";
  return {
    id: stringValue(item.id),
    title,
    sourceName,
    group,
    groupLabel,
    dripper,
    dripperModel: stringValue(item.dripperModel, dripper),
    doseG,
    waterG,
    ratio: numberValue(item.ratio) ?? 0,
    temperature: temperatureC === null ? (temperatureNote || "미기록") : temperatureC + "°C" + (temperatureNote ? " · " + temperatureNote : "") + stageTemps,
    timeRange: Array.isArray(item.targetTimeRangeSec)
      ? rangeLabel(item.targetTimeRangeSec)
      : time.targetSec !== undefined
        ? formatClock(Number(time.targetSec)) + (Array.isArray(timeRange) ? " (" + rangeLabel(timeRange) + ")" : "")
        : rangeLabel(timeRange),
    grind: stringValue(item.grindGuidance, "미기록"),
    doseRange,
    special,
    specialNotice,
    verification: stringValue(item.verificationStatus, "미확인"),
    pourSteps: normalizeSchedule(item.pourSchedule),
    sourceUrls
  };
}

const CATALOG: CatalogRecipe[] = [
  ...DRIPPER_ORIGINAL_PRESETS.map((item) => {
    const group = item.recipeType === "manufacturer" ? "manufacturer" : "roaster";
    return normalizeRecipe(item, group);
  }),
  ...BARISTA_PRESETS.map((item) => normalizeRecipe(item, "barista"))
];

const DRIPPER_OPTIONS = [
  { value: "all", label: "모든 드리퍼" },
  { value: "Blue Bottle", label: "Blue Bottle" },
  { value: "HARIO V60", label: "HARIO V60" },
  { value: "Kalita Wave", label: "Kalita Wave" },
  { value: "HARIO Switch", label: "HARIO Switch" },
  { value: "Solo Dripper + Melodrip", label: "Solo Dripper + Melodrip" }
];

function groupMatches(recipe: CatalogRecipe, group: string): boolean {
  return group === "all" || recipe.group === group;
}

export default function OriginalRecipeCatalog() {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("all");
  const [dripper, setDripper] = useState("all");
  const [dose, setDose] = useState("");
  const [selectedId, setSelectedId] = useState(CATALOG[0]?.id ?? "");

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    const targetDose = dose.trim() ? Number(dose) : null;
    return CATALOG
      .filter((recipe) => groupMatches(recipe, group))
      .filter((recipe) => dripper === "all" || recipe.dripper === dripper)
      .filter((recipe) => !needle || [
        recipe.title, recipe.sourceName, recipe.dripper, recipe.dripperModel, recipe.grind
      ].some((value) => value.toLocaleLowerCase().includes(needle)))
      .slice()
      .sort((left, right) => {
        if (targetDose === null || !Number.isFinite(targetDose) || targetDose <= 0) {
          return left.title.localeCompare(right.title, "ko");
        }
        return Math.abs(left.doseG - targetDose) - Math.abs(right.doseG - targetDose)
          || left.title.localeCompare(right.title, "ko");
      });
  }, [query, group, dripper, dose]);

  const selected = filtered.find((recipe) => recipe.id === selectedId) ?? filtered[0] ?? null;

  return (
    <section className="data-panel source-recipe-catalog">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">LEGACY SOURCE RECIPE LIBRARY</p>
          <h2>제조사·로스터·바리스타 원본 레시피</h2>
        </div>
        <span className="count-pill">{CATALOG.length}종 보존</span>
      </div>

      <p className="form-guidance">
        BrewMap v1.655의 원본 수치와 푸어 일정을 그대로 보존한 읽기 전용 카탈로그입니다.
        원두량을 입력하면 가까운 투입량의 레시피부터 표시합니다. 이 정렬은 유사도 점수나 맛의 우수성을 뜻하지 않습니다.
      </p>

      <div className="source-recipe-filters">
        <label>
          레시피 검색
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="레시피·출처·드리퍼 검색" />
        </label>
        <label>
          출처 구분
          <select value={group} onChange={(event) => setGroup(event.target.value)}>
            <option value="all">전체 출처</option>
            <option value="manufacturer">제조사 공식</option>
            <option value="roaster">로스터 공개</option>
            <option value="barista">바리스타 원본</option>
          </select>
        </label>
        <label>
          드리퍼
          <select value={dripper} onChange={(event) => setDripper(event.target.value)}>
            {DRIPPER_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <label>
          원두량 기준 (g)
          <input inputMode="decimal" value={dose} onChange={(event) => setDose(event.target.value)} placeholder="예: 20" />
        </label>
      </div>

      <div className="source-recipe-counts">
        <span>제조사 5종</span><span>로스터 5종</span><span>바리스타 6종</span>
        <strong>{filtered.length}종 검색됨</strong>
      </div>

      <div className="source-recipe-layout">
        <div className="source-recipe-list" aria-label="원본 레시피 목록">
          {filtered.length === 0
            ? <p className="empty-state">조건에 맞는 원본 레시피가 없습니다.</p>
            : filtered.map((recipe) => (
              <button
                type="button"
                key={recipe.id}
                className={"source-recipe-row " + (selected?.id === recipe.id ? "selected" : "")}
                aria-pressed={selected?.id === recipe.id}
                onClick={() => setSelectedId(recipe.id)}
              >
                <span className="source-recipe-row-main">
                  <strong>{recipe.title}</strong>
                  <small>{recipe.groupLabel} · {recipe.dripper} · {recipe.doseG}g / {recipe.waterG}g</small>
                </span>
                <span className="source-recipe-ratio">1:{recipe.ratio}</span>
              </button>
            ))}
        </div>

        {selected && (
          <section className="source-recipe-detail" aria-label="원본 레시피 상세">
            <div className="detail-heading">
              <div><p className="eyebrow">{selected.groupLabel}</p><h3>{selected.title}</h3></div>
              {selected.special && <span className="count-pill">특수 장비</span>}
            </div>
            <p className="detail-note">{selected.sourceName} · {selected.dripperModel}</p>
            <div className="recipe-metrics">
              <div><small>원본 원두량</small><strong>{selected.doseG} g</strong></div>
              <div><small>원본 물 투입량</small><strong>{selected.waterG} g</strong></div>
              <div><small>원본 비율</small><strong>1:{selected.ratio}</strong></div>
            </div>
            <dl className="source-recipe-facts">
              <div><dt>권장 수온</dt><dd>{selected.temperature}</dd></div>
              <div><dt>목표 추출 시간</dt><dd>{selected.timeRange}</dd></div>
              <div><dt>분쇄 가이드</dt><dd>{selected.grind}</dd></div>
              <div><dt>원두량 범위</dt><dd>{selected.doseRange}</dd></div>
              <div><dt>출처 확인 상태</dt><dd>{selected.verification}</dd></div>
            </dl>
            {selected.special && <p className="source-recipe-warning">{selected.specialNotice} 이 레시피는 일반 V60 후보로 자동 추천하지 않습니다.</p>}
            {selected.pourSteps.length > 0 && (
              <div className="source-recipe-steps">
                <strong>원본 푸어 일정 ({selected.pourSteps.length}단계)</strong>
                {selected.pourSteps.map((step, index) => (
                  <div className="source-recipe-step" key={selected.id + "-step-" + index}>
                    <b>{index + 1}. {step.label}</b>
                    <span>추가 {step.amount} · 누적 {step.cumulative}</span>
                    <p>{step.instruction}</p>
                  </div>
                ))}
              </div>
            )}
            <div className="source-recipe-sources">
              <strong>원본 출처</strong>
              {selected.sourceUrls.map((url) => (
                <a key={url} href={url} target="_blank" rel="noreferrer">{url}</a>
              ))}
            </div>
            <p className="form-guidance">
              현재는 원본 확인·비교 기능입니다. RecipeVersion 공식 DB 저장 및 BrewMotion 실행 연결은 원본 출처·적용 범위·푸어 이벤트의 Schema 매핑을 마친 뒤 활성화합니다.
            </p>
          </section>
        )}
      </div>
    </section>
  );
}
