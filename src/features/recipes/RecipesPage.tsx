import { useMemo, useState, type FormEvent } from "react";
import { validateManualRecipeInput, validateRecipeInput, type RecipeInput } from "./recipeValidation";
import { appendRecipeVersion, createRecipe, type Recipe } from "./recipeLifecycle";
type ManualRecipeInput = Omit<RecipeInput, "name">;
const emptyInput: RecipeInput = { name: "", brewMethod: "", doseG: "15", contactWaterG: "225", bypassWaterG: "", waterTempC: "", brewTimeSeconds: "", grinderSetting: "", grinderScale: "", equipmentNote: "" };
const emptyManualInput: ManualRecipeInput = { brewMethod: "", doseG: "15", contactWaterG: "225", bypassWaterG: "", waterTempC: "", brewTimeSeconds: "", grinderSetting: "", grinderScale: "", equipmentNote: "" };
const numberLabel = (value: string, unit: string) => value ? `${value} ${unit}` : "—";

export default function RecipesPage() {
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [mode, setMode] = useState<"saved" | "manual">("saved");
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<RecipeInput>(emptyInput);
  const [error, setError] = useState("");
  const [manual, setManual] = useState<ManualRecipeInput>(emptyManualInput);
  const [manualError, setManualError] = useState("");
  const [manualValidated, setManualValidated] = useState(false);
  const selected = recipes.find((recipe) => recipe.id === selectedId);
  const latest = selected?.versions[selected.versions.length - 1];
  const totalVersions = useMemo(() => recipes.reduce((sum, recipe) => sum + recipe.versions.length, 0), [recipes]);

  function beginNew() { setEditing(true); setSelectedId(""); setForm(emptyInput); setError(""); }
  function beginVersion(recipe: Recipe) {
    const current = recipe.versions[recipe.versions.length - 1];
    setSelectedId(recipe.id);
    setForm({ ...current, name: recipe.name });
    setEditing(true);
    setError("");
  }
  function saveVersion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validation = validateRecipeInput(form);
    if (validation) { setError(validation); return; }
    const now = new Date().toISOString();
    if (selectedId) {
      setRecipes((current) => current.map((recipe) => recipe.id === selectedId
        ? appendRecipeVersion(recipe, form, crypto.randomUUID(), now)
        : recipe));
    } else {
      const recipe = createRecipe(form, crypto.randomUUID(), crypto.randomUUID(), now);
      setRecipes((current) => [...current, recipe]);
      setSelectedId(recipe.id);
    }
    setEditing(false); setError("");
  }
  function update<K extends keyof RecipeInput>(key: K, value: RecipeInput[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }
  function updateManual<K extends keyof ManualRecipeInput>(key: K, value: ManualRecipeInput[K]) {
    setManual((current) => ({ ...current, [key]: value }));
    setManualError("");
    setManualValidated(false);
  }
  function validateManual(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validation = validateManualRecipeInput(manual);
    setManualError(validation ?? "입력값이 유효합니다. 이 결과는 미리보기이며 저장되지는 않습니다.");
    setManualValidated(validation === null);
  }
  const recipeFields = (values: RecipeInput, change: <K extends keyof RecipeInput>(key: K, value: RecipeInput[K]) => void, includeName: boolean) => (
    <>
      {includeName && <label>레시피 이름 · 필수<input value={values.name} onChange={(e) => change("name", e.target.value)} placeholder="예: 매일 마시는 V60" disabled={Boolean(selectedId)} /></label>}
      <div className="form-grid two">
        <label>추출 방식 · 직접 입력<input value={values.brewMethod} onChange={(e) => change("brewMethod", e.target.value)} placeholder="예: Pour-over / V60" /></label>
        <label>원두량 (g) · 필수<input inputMode="decimal" value={values.doseG} onChange={(e) => change("doseG", e.target.value)} /></label>
      </div>
      <div className="form-grid three">
        <label>접촉수량 (g) · 필수<input inputMode="decimal" value={values.contactWaterG} onChange={(e) => change("contactWaterG", e.target.value)} /></label>
        <label>바이패스 물 (g)<input inputMode="decimal" value={values.bypassWaterG} onChange={(e) => change("bypassWaterG", e.target.value)} placeholder="선택" /></label>
        <label>물 온도 (°C)<input inputMode="decimal" value={values.waterTempC} onChange={(e) => change("waterTempC", e.target.value)} placeholder="선택" /></label>
      </div>
      <div className="form-grid three">
        <label>추출 시간 (초)<input inputMode="numeric" value={values.brewTimeSeconds} onChange={(e) => change("brewTimeSeconds", e.target.value)} placeholder="선택" /></label>
        <label>그라인더 설정<input value={values.grinderSetting} onChange={(e) => change("grinderSetting", e.target.value)} placeholder="예: 18" /></label>
        <label>그라인더 눈금 체계<input value={values.grinderScale} onChange={(e) => change("grinderScale", e.target.value)} placeholder="모델/눈금 기준" /></label>
      </div>
      <label>장비 및 기타 메모<textarea rows={2} value={values.equipmentNote} onChange={(e) => change("equipmentNote", e.target.value)} placeholder="드리퍼, 필터, 주전자 등" /></label>
    </>
  );

  return <div className="recipes-workspace">
    <div className="preview-notice"><strong>개발 미리보기 · 임시 데이터</strong><span>레시피와 버전은 현재 화면의 메모리에만 유지됩니다. 새로고침하면 사라지며 Firebase에는 저장되지 않습니다. 발행된 버전은 이 화면에서 덮어쓰지 않습니다.</span></div>
    <div className="recipe-tabs" aria-label="레시피 유형 선택">
      <button type="button" className={mode === "saved" ? "active" : ""} aria-pressed={mode === "saved"} onClick={() => { setMode("saved"); setEditing(false); }}>저장 레시피</button>
      <button type="button" className={mode === "manual" ? "active" : ""} aria-pressed={mode === "manual"} onClick={() => { setMode("manual"); setEditing(false); }}>일회성 Manual Recipe</button>
    </div>
    {mode === "saved" ? <div className="recipe-layout">
      <section className="data-panel">
        <div className="panel-heading"><div><p className="eyebrow">SAVED RECIPES</p><h2>나의 레시피</h2></div><span className="count-pill">{recipes.length}개 · {totalVersions} 버전</span></div>
        <button type="button" className="primary-action full-action" onClick={beginNew}>＋ 새 레시피 등록</button>
        {recipes.length === 0 ? <p className="empty-state large">아직 저장된 레시피가 없습니다. 새 레시피를 등록하면 첫 번째 RecipeVersion이 발행됩니다.</p> : <div className="record-list">{recipes.map((recipe) => {
          const current = recipe.versions[recipe.versions.length - 1];
          return <button type="button" key={recipe.id} className={"recipe-row " + (selectedId === recipe.id ? "selected" : "")} aria-pressed={selectedId === recipe.id} onClick={() => { setSelectedId(recipe.id); setEditing(false); }}>
            <span><strong>{recipe.name}</strong><small>{current.brewMethod} · {current.doseG}g / {current.contactWaterG}g</small></span><span className="recipe-version">v{current.versionNo}</span>
          </button>;
        })}</div>}
        {selected && latest && <div className="recipe-detail">
          <div className="detail-heading"><div><p className="eyebrow">CURRENT PUBLISHED VERSION</p><h3>{selected.name}</h3></div><span className="count-pill">v{latest.versionNo}</span></div>
          <div className="recipe-metrics"><div><small>원두량</small><strong>{numberLabel(latest.doseG, "g")}</strong></div><div><small>접촉수량</small><strong>{numberLabel(latest.contactWaterG, "g")}</strong></div><div><small>추출 시간</small><strong>{numberLabel(latest.brewTimeSeconds, "초")}</strong></div></div>
          <p className="detail-note">{latest.brewMethod} · 물 {numberLabel(latest.waterTempC, "°C")} · 그라인더 {latest.grinderSetting || "—"} {latest.grinderScale}</p>
          <button type="button" className="secondary-action" onClick={() => beginVersion(selected)}>새 버전 만들기</button>
          <div className="version-history" aria-label="RecipeVersion 발행 이력"><strong>버전 이력 <span className="history-count">{selected.versions.length}개</span></strong>{[...selected.versions].reverse().map((version, index) => <div className="version-history-row" key={version.id}><span>v{version.versionNo}</span><small><time dateTime={version.publishedAt}>{new Date(version.publishedAt).toLocaleString("ko-KR")}</time><span className="version-spec">{version.doseG}g 원두 · 물 {version.contactWaterG}g · {version.brewMethod}</span></small><em>{index === 0 ? "현재 버전" : "이전 버전 · 수정 불가"}</em></div>)}</div>
        </div>}
      </section>
      {editing && <section className="data-panel">
        <div className="panel-heading"><div><p className="eyebrow">{selectedId ? "PUBLISH NEW VERSION" : "CREATE RECIPE"}</p><h2>{selectedId ? "새 버전 발행" : "새 레시피 등록"}</h2></div></div>
        <p className="form-guidance">{selectedId ? "현재 버전은 보존됩니다. 아래 조건으로 새 불변 버전을 추가합니다." : "저장하면 Recipe와 첫 번째 RecipeVersion이 함께 생성되는 화면 미리보기입니다."}</p>
        <form className="entry-form" onSubmit={saveVersion}>
          {recipeFields(form, update, true)}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="form-actions"><button type="button" className="secondary-action" onClick={() => setEditing(false)}>취소</button><button className="primary-action">{selectedId ? "새 RecipeVersion 발행" : "레시피 저장 및 v1 발행"}</button></div>
        </form>
      </section>}
    </div> : <section className="data-panel manual-panel">
      <div className="panel-heading"><div><p className="eyebrow">ONE-OFF BREW</p><h2>일회성 Manual Recipe</h2></div><span className="count-pill">저장 레시피와 독립</span></div>
      <p className="form-guidance">저장된 Recipe를 만들지 않고 이번 추출에 사용할 조건만 입력합니다. 이 화면은 입력 미리보기이며 BrewSession 시작 및 BrewInputSnapshot 저장은 아직 연결하지 않았습니다.</p>
      <form className="entry-form" onSubmit={validateManual}>
        {recipeFields({ ...manual, name: "" }, (key, value) => {
          if (key !== "name") updateManual(key as keyof ManualRecipeInput, value);
        }, false)}
        {manualError && <p className={manualValidated ? "action-notice" : "form-error"} role="status">{manualError}</p>}
        <div className="manual-summary"><strong>이번 추출 입력 요약</strong><span>{manual.brewMethod || "추출 방식 미입력"} · 원두 {manual.doseG || "—"}g · 접촉수량 {manual.contactWaterG || "—"}g</span><small>Recipe / RecipeVersion은 생성되지 않습니다.</small></div>
        <div className="form-actions"><button type="submit" className="primary-action">입력값 검증</button></div>
      </form>
    </section>}
  </div>;
}
