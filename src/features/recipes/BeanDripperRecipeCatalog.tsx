import { useMemo, useState } from "react";
import {
  ACTIVE_DRIPPER_RECIPE_CANDIDATES,
  classifyRoastLevelCompatibility,
  type BeanDripperRecipeCandidate
} from "./beanDripperRecipeCombinations";

function unique(values: (string | null | undefined)[]): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b, "ko"));
}

function formatTime(value: number | null): string {
  if (value === null) return "시간 미기록";
  return Math.floor(value / 60) + ":" + String(value % 60).padStart(2, "0");
}

export default function BeanDripperRecipeCatalog() {
  const [query, setQuery] = useState("");
  const [origin, setOrigin] = useState("all");
  const [variety, setVariety] = useState("all");
  const [roast, setRoast] = useState("all");
  const [actualRoast, setActualRoast] = useState("all");
  const [dripper, setDripper] = useState("all");
  const [selectedId, setSelectedId] = useState(ACTIVE_DRIPPER_RECIPE_CANDIDATES[0]?.id ?? "");

  const origins = useMemo(() => unique(ACTIVE_DRIPPER_RECIPE_CANDIDATES.map((item) => item.originCountry)), []);
  const varieties = useMemo(() => unique(ACTIVE_DRIPPER_RECIPE_CANDIDATES.map((item) => item.variety)), []);
  const roasts = useMemo(() => unique(ACTIVE_DRIPPER_RECIPE_CANDIDATES.map((item) => item.roastLevelScope)), []);

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return ACTIVE_DRIPPER_RECIPE_CANDIDATES.filter((item) => {
      if (origin !== "all" && item.originCountry !== origin) return false;
      if (variety !== "all" && item.variety !== variety) return false;
      if (roast !== "all" && item.roastLevelScope !== roast) return false;
      if (actualRoast !== "all" && classifyRoastLevelCompatibility(item.roastLevelScope, actualRoast) !== "match") return false;
      if (dripper !== "all" && item.dripperId !== dripper) return false;
      if (!needle) return true;
      return [
        item.beanName, item.originCountry, item.originRegion ?? "",
        item.variety ?? "", item.process ?? "", item.roastLevelScope,
        item.dripperName, item.adjustmentNote
      ].some((value) => value.toLocaleLowerCase().includes(needle));
    });
  }, [query, origin, variety, roast, actualRoast, dripper]);

  const selected = filtered.find((item) => item.id === selectedId) ?? filtered[0] ?? null;

  return (
    <section className="data-panel bean-dripper-recipe-catalog">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">BEAN × DRIPPER STARTING MATRIX</p>
          <h2>원두 특성별 · 드리퍼별 조합 레시피</h2>
        </div>
        <span className="count-pill">{ACTIVE_DRIPPER_RECIPE_CANDIDATES.length}개 조합</span>
      </div>

      <p className="form-guidance">
        기존 24종과 신규 상품 참조 6종의 제조사 드리퍼 레시피 기반 시작 후보입니다.
        산지·품종·배전도·드리퍼 조건으로 찾을 수 있습니다. 실측 검증을 마친 확정 레시피와는 구분합니다.
      </p>

      <div className="bean-dripper-filters">
        <label>검색
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="원두·산지·품종·드리퍼" />
        </label>
        <label>산지
          <select value={origin} onChange={(event) => setOrigin(event.target.value)}>
            <option value="all">전체 산지</option>
            {origins.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label>품종
          <select value={variety} onChange={(event) => setVariety(event.target.value)}>
            <option value="all">전체 품종</option>
            {varieties.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label>배전도 범위
          <select value={roast} onChange={(event) => setRoast(event.target.value)}>
            <option value="all">전체 배전도</option>
            {roasts.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label>실제 배전도 (선택)
          <select value={actualRoast} onChange={(event) => setActualRoast(event.target.value)}>
            <option value="all">실제 배전도 미지정</option>
            <option value="light">약배전</option>
            <option value="light_medium">중약배전</option>
            <option value="medium">중배전</option>
            <option value="medium_dark">중강배전</option>
            <option value="dark">강배전</option>
          </select>
        </label>
        <label>드리퍼
          <select value={dripper} onChange={(event) => setDripper(event.target.value)}>
            <option value="all">전체 드리퍼</option>
            <option value="hario">HARIO V60</option>
            <option value="bluebottle">Blue Bottle</option>
            <option value="kalita">Kalita Wave</option>
          </select>
        </label>
      </div>

      <div className="bean-dripper-summary">
        <span>원두 프로필 {new Set(ACTIVE_DRIPPER_RECIPE_CANDIDATES.map(r=>r.beanProfileId)).size}종</span>
        <span>드리퍼 3종</span>
        <strong>{filtered.length}개 조합 표시</strong>
      </div>

      <div className="bean-dripper-layout">
        <div className="bean-dripper-list" aria-label="원두별 드리퍼 조합 목록">
          {filtered.length === 0
            ? <p className="empty-state">조건에 맞는 조합이 없습니다.</p>
            : filtered.map((item) => (
              <button
                type="button"
                key={item.id}
                className={"bean-dripper-row " + (selected?.id === item.id ? "selected" : "")}
                aria-pressed={selected?.id === item.id}
                onClick={() => setSelectedId(item.id)}
              >
                <span className="bean-dripper-row-main">
                  <strong>{item.beanName}</strong>
                  <small>{item.originCountry} · {item.variety ?? "품종 미기록"} · {item.roastLevelScope}</small>
                  <small>{item.dripperName}{item.isRecommendedDripper ? " · 추천 드리퍼" : " · 비교 후보"}</small>
                </span>
                <span className="source-recipe-ratio">1:{item.targetRatio}</span>
              </button>
            ))}
        </div>

        {selected && <RecipeCandidateDetail item={selected} actualRoastLevel={actualRoast === "all" ? null : actualRoast} />}
      </div>
    </section>
  );
}

function RecipeCandidateDetail({ item, actualRoastLevel }: { item: BeanDripperRecipeCandidate; actualRoastLevel: string | null }) {
  const lastStep = item.pourSteps[item.pourSteps.length - 1];
  return (
    <section className="bean-dripper-detail" aria-label="조합 레시피 상세">
      <div className="detail-heading">
        <div><p className="eyebrow">STARTING RECIPE CANDIDATE</p><h3>{item.beanName}</h3></div>
        <span className="count-pill">{item.dripperName}</span>
      </div>
      <p className="detail-note">{item.originCountry}{item.originRegion ? " · " + item.originRegion : ""} · {item.variety ?? "품종 미기록"} · {item.process ?? "가공방식 미기록"}</p>

      <div className="recipe-metrics">
        <div><small>원두량</small><strong>{item.doseG} g</strong></div>
        <div><small>조합 물량</small><strong>{item.effectiveWaterG} g</strong></div>
        <div><small>목표 비율</small><strong>1:{item.targetRatio}</strong></div>
      </div>

      <dl className="source-recipe-facts">
        <div><dt>배전도 적용 범위</dt><dd>{item.roastLevelScope}</dd></div>\n        <div><dt>선택한 실제 배전도</dt><dd>{actualRoastLevel ?? "미선택"}</dd></div>\n        <div><dt>배전도 적합성</dt><dd>{actualRoastLevel ? (classifyRoastLevelCompatibility(item.roastLevelScope, actualRoastLevel) === "match" ? "프로필 범위와 일치" : "범위 불일치") : "실제 RoastBatch 확인 필요"}</dd></div>
        <div><dt>적용 수온 시작값</dt><dd>{item.effectiveTemperatureC ?? "미기록"}°C</dd></div>
        <div><dt>기준 프리셋 수온</dt><dd>{item.sourceTemperatureC ?? "미기록"}°C</dd></div>
        <div><dt>분쇄 가이드</dt><dd>{item.grindGuidance}</dd></div>
        <div><dt>목표 추출 시간</dt><dd>{item.targetTimeRangeSec ? formatTime(item.targetTimeRangeSec[0]) + "–" + formatTime(item.targetTimeRangeSec[1]) : "미기록"}</dd></div>
        <div><dt>원두별 드리퍼 권장</dt><dd>{item.isRecommendedDripper ? "권장 목록에 포함" : "비교 후보"}</dd></div>
        <div><dt>연결 예정 Device ID</dt><dd>{item.canonicalDeviceId}</dd></div>
      </dl>

      <div className="source-recipe-steps">
        <strong>단계별 조합 물량</strong>
        {item.pourSteps.map((step) => (
          <div className="source-recipe-step" key={item.id + "-step-" + step.sequence}>
            <b>{step.sequence}. {formatTime(step.timeSec)}</b>
            <span>이번 단계 +{step.effectiveAddedWaterG ?? "미기록"} g · 누적 {step.effectiveCumulativeWaterG ?? "미기록"} g</span>
            <p>원본 누적 물량: {step.sourceCumulativeWaterG ?? "미기록"} g</p>
            <p>원본 지시: {step.sourceInstruction || "별도 설명 없음"}</p>
          </div>
        ))}
        {lastStep?.effectiveCumulativeWaterG !== null && lastStep?.effectiveCumulativeWaterG !== undefined &&
          lastStep.effectiveCumulativeWaterG !== item.effectiveWaterG &&
          <p className="source-recipe-warning">마지막 단계 누적량과 목표 물량이 일치하지 않습니다. 이 조합은 실행용으로 사용하지 않고 검토 대상으로 남깁니다.</p>}
      </div>

      <p className="source-recipe-warning">{item.adjustmentNote}</p>
      <div className="source-recipe-sources">
        <strong>기준 출처</strong>
        <p className="detail-note">{item.sourcePresetName} · {item.verificationStatus}</p>
        {item.sourceUrls.length === 0
          ? <span>원두 프로필의 직접 출처 URL 미기록</span>
          : item.sourceUrls.map((url) => <a key={url} href={url} target="_blank" rel="noreferrer">{url}</a>)}
      </div>
      <p className="form-guidance">
        주의: 배전도는 레거시 프로필의 권장 범위이며 실제 구매 RoastBatch의 배전도와 별도로 확인해야 합니다.
        이 후보는 해당 원두로 검증한 레시피가 아니며, 정식 RecipeVersion DB 등록 및 BrewIQ·BrewMotion 실행 연결 전입니다.
      </p>
    </section>
  );
}
