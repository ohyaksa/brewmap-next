/* BrewMap Next application shell.
 * UI-only Slice 1: no Firebase, persistence, account, or legacy-data writes.
 * BrewIQ here performs deterministic proportional mass scaling only.
 */
const modules = [
  { id: "beans", label: "Beans", title: "원두", description: "BeanMaster와 구매별 CoffeeLot을 분리해 관리합니다." },
  { id: "recipes", label: "Recipes", title: "레시피", description: "수동 레시피와 불변 RecipeVersion 이력을 관리합니다." },
  { id: "brew", label: "Brew", title: "추출 준비", description: "사용자가 확정한 추출 입력을 준비합니다." },
  { id: "brewlog", label: "BrewLog", title: "추출 기록", description: "실제 추출 세션과 커피 노트를 기록합니다." },
  { id: "brewiq", label: "BrewIQ", title: "BrewIQ 질량 변환", description: "기준 레시피의 원두량에 맞춰 명시된 물 질량만 비례 변환합니다." },
  { id: "brewlink", label: "BrewLink", title: "연결 탐색", description: "원두, 구매 로트, 레시피, 추출 기록의 관계를 탐색합니다." },
  { id: "brewvault", label: "BrewVault", title: "백업 및 복구", description: "개인 커피 데이터의 백업·복구 기능을 준비합니다." },
  { id: "brewmotion", label: "BrewMotion", title: "3D 브루잉 및 타이머", description: "기존 3D 브루잉 장면을 Next 내부 모듈로 포팅합니다. Timer Core 연결 전 타이머는 별도 데모입니다." },
  { id: "more", label: "More", title: "도구 모음", description: "BrewIQ, BrewLink, BrewVault, BrewMotion 도구로 이동합니다." }
];

const app = document.querySelector("#app");
let activeModule = "beans";
let timerInterval = null;
let elapsedSeconds = 0;
let timerRunning = false;
let rendererInstance = null;
let renderGeneration = 0;
let previewPouring = false;
let previewCutaway = false;
let previewAudioEnabled = false;
let previewThermal = false;
let manualPourMode = false;

function escapeText(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function shell() {
  const generation = ++renderGeneration;
  if (activeModule !== "brewmotion") { previewPouring = false; previewCutaway = false; previewThermal = false; manualPourMode = false; }
  if (rendererInstance) { rendererInstance.dispose(); rendererInstance = null; previewAudioEnabled = false; previewPouring = false; previewCutaway = false; previewThermal = false; }
  const current = modules.find((item) => item.id === activeModule) || modules[0];
  app.innerHTML = `
    <header class="topbar">
      <a class="brand" href="#beans" aria-label="BrewMap 홈"><span class="brand-mark">B</span><span>BrewMap <b>Next</b></span></a>
      <span class="environment-tag">UI 미리보기 · 저장 미연결</span>
    </header>
    <div class="layout">
      <aside class="sidebar" aria-label="주요 메뉴">
        <p class="nav-caption">WORKSPACE</p>
        <nav class="side-nav">
          ${modules.map((item) => `<button class="nav-item ${item.id === activeModule ? "active" : ""}" data-module="${item.id}" ${item.id === activeModule ? 'aria-current="page"' : ""}><span class="nav-dot"></span>${item.label}</button>`).join("")}
        </nav>
        <div class="sidebar-note"><strong>개인 커피 데이터</strong><span>계정 및 저장소 연결 전</span></div>
      </aside>
      <main class="main-content">
        <div class="mobile-nav" aria-label="모바일 메뉴">
          ${["beans","recipes","brew","brewlog","more"].map((id) => {
            const item = modules.find((entry) => entry.id === id);
            return `<button class="mobile-nav-item ${id === activeModule ? "active" : ""}" data-module="${id}">${item.label}</button>`;
          }).join("")}
        </div>
        <div class="page-heading"><div><p class="eyebrow">BREWMAP NEXT</p><h1>${current.title}</h1><p class="page-description">${current.description}</p></div><span class="status-pill">저장 미연결</span></div>
        <section id="module-view" class="module-view">${renderModule(activeModule)}</section>
        <footer class="page-footer">BrewMap Next · 현재 화면은 UI/계산 검토용 Slice 1이며 운영 데이터와 연결되어 있지 않습니다.<br><strong>시연 갱신 일시: __BREWMAP_DEPLOYED_AT__ (한국시간)</strong></footer>
      </main>
    </div>`;
  app.querySelectorAll("[data-module]").forEach((button) => {
    button.addEventListener("click", () => {
      activeModule = button.dataset.module;
      shell();
    });
  });
  bindModule(activeModule, generation);
}

function renderModule(id) {
  if (id === "more") return `
    <div class="panel">
      <div class="panel-heading"><div><h2>도구 및 보조 기능</h2><p>사용할 도구를 선택하세요.</p></div></div>
      <div class="tool-grid">
        ${modules.filter((item) => ["brewiq","brewlink","brewvault","brewmotion"].includes(item.id)).map((item) => `<button class="tool-card" data-module="${item.id}"><strong>${item.label}</strong><span>${item.description}</span><em>열기 →</em></button>`).join("")}
      </div>
    </div>`;
  if (id === "brewiq") return `
    <div class="panel">
      <div class="panel-heading"><div><h2>원두량 기준 질량 비례 변환</h2><p>원본 레시피를 변경하지 않는 계산 미리보기</p></div><span class="mini-tag">계산 가능</span></div>
      <form id="scale-form" class="form-grid">
        <label>추출 방식<input name="method" value="POUR_OVER" required maxlength="40"></label>
        <label>기준 원두량 (g)<input name="sourceDose" type="number" min="0.01" step="any" value="15" required></label>
        <label>목표 원두량 (g)<input name="targetDose" type="number" min="0.01" step="any" value="30" required></label>
        <label>기준 접촉수량 (g)<input name="contactWater" type="number" min="0.01" step="any" value="250" required></label>
        <label>바이패스 수량 (g)<input name="bypassWater" type="number" min="0" step="any" placeholder="미입력 시 변환하지 않음"></label>
        <div class="form-actions"><button class="primary-button" type="submit">질량 변환 계산</button><button class="secondary-button" type="reset">초기화</button></div>
      </form>
      <div id="scale-result" class="result-area" aria-live="polite"><p class="empty-hint">입력값을 확인한 뒤 계산을 실행하세요.</p></div>
    </div>
    <div class="notice"><strong>계산 범위</strong><p>원두량 비율에 따라 접촉수량과 입력된 바이패스 수량만 변환합니다. 물 온도, 추출 시간, 분쇄도, 푸어 단계는 변환하지 않습니다. TDS/EY·향미 예측이나 최적 레시피 추천이 아닙니다.</p></div>`;
  if (id === "brewmotion") return `
    <div class="panel">
      <div class="panel-heading"><div><h2>3D 브루잉 시뮬레이션</h2><p>정적 모델과 커피 베드·물줄기·추출액 시각화 미리보기</p></div><span class="mini-tag">Renderer 연결</span></div>
      <div class="brewmotion-stage"><canvas id="brewmotion-canvas" aria-label="BrewMotion 3D 브루잉 장면"></canvas></div>
      <p id="brewmotion-renderer-status" class="small-note" role="status" aria-live="polite">3D Renderer 초기화 중</p>
      <div class="brewmotion-preview-controls"><button id="preview-pour-toggle" class="secondary-button" type="button" aria-pressed="false">물줄기 미리보기</button><button id="preview-cutaway-toggle" class="secondary-button" type="button" aria-pressed="false">단면 보기</button><button id="preview-audio-toggle" class="secondary-button" type="button" aria-pressed="false">ASMR 사운드</button><button id="preview-thermal-toggle" class="secondary-button" type="button" aria-pressed="false">열화상 보기</button></div>
      <div class="brewmotion-practice-panel">
        <div class="brewmotion-practice-heading"><strong>수동 푸어 연습</strong><button id="manual-pour-toggle" class="secondary-button" type="button" aria-pressed="false">연습 모드 시작</button></div>
        <div class="brewmotion-practice-sliders">
          <label>유속 <output id="manual-flow-value">6.5 g/s</output><input id="manual-flow-rate" type="range" min="0.5" max="20" step="0.5" value="6.5"></label>
          <label>낙하 높이 <output id="manual-drop-value">4 cm</output><input id="manual-drop-height" type="range" min="0" max="12" step="0.5" value="4"></label>
        </div>
        <p id="manual-pour-status" class="small-note" aria-live="polite">연습 모드를 켜고 타이머를 시작한 뒤 드리퍼 안쪽을 누른 채 움직이세요. 점수는 연습용이며 BrewLog에 저장되지 않습니다.</p>
      </div>
      <p class="small-note">3D 물·추출액 높이는 아래 데모 타이머의 경과값을 시각화합니다. 물줄기는 별도 미리보기 조작이며 실제 푸어 기록이나 BrewSession을 생성하지 않습니다.</p>
      <div class="brewmotion-drippers" role="group" aria-label="드리퍼 선택">
        <button type="button" class="secondary-button" data-dripper="v60" aria-pressed="true">Hario V60</button>
        <button type="button" class="secondary-button" data-dripper="blueBottle" aria-pressed="false">Blue Bottle</button>
        <button type="button" class="secondary-button" data-dripper="kalita" aria-pressed="false">Kalita Wave</button>
      </div>
    </div>
    <div class="panel">
      <div class="panel-heading"><div><h2>경과 시간 타이머</h2><p>3D 장면과 독립된 기존 데모 타이머입니다.</p></div><span class="mini-tag">로컬 화면 동작</span></div>
      <div class="timer-face" id="timer-face">00:00</div>
      <div class="timer-actions"><button id="timer-toggle" class="primary-button">시작</button><button id="timer-reset" class="secondary-button">초기화</button></div>
      <p class="small-note">현재 타이머는 Timer Core 연결 전 데모입니다. 화면을 닫거나 새로고침하면 초기화되며 백그라운드 정확성을 보장하지 않습니다.</p>
    </div>`;
  const labels = {
    beans: ["원두 마스터", "구매 로트", "기존 데이터 가져오기"],
    recipes: ["수동 레시피", "RecipeVersion 이력", "새 레시피 작성"],
    brew: ["원두 선택", "레시피 또는 수동 입력", "최종 입력 확인"],
    brewlog: ["추출 세션", "실제 추출 결과", "커피 노트 연결"],
    brewlink: ["원두 ↔ 구매 로트", "레시피 ↔ 추출 세션", "커피 노트 ↔ 추출 세션"],
    brewvault: ["백업 범위 확인", "가져오기 파일 검증", "복구 영향 미리보기"]
  };
  const list = labels[id] || [];
  return `
    <div class="panel">
      <div class="panel-heading"><div><h2>${id === "beans" ? "원두 관리" : id === "recipes" ? "레시피 관리" : id === "brew" ? "추출 시작 전 확인" : id === "brewlog" ? "추출 기록 관리" : id === "brewlink" ? "관계 탐색" : "데이터 보호"}</h2><p>화면 구조만 준비된 상태이며 실제 데이터는 표시하지 않습니다.</p></div><span class="mini-tag">구현 대기</span></div>
      <div class="feature-list">${list.map((label, index) => `<div class="feature-row"><span class="feature-index">0${index + 1}</span><span>${label}</span><span class="feature-state">저장/API 미연결</span></div>`).join("")}</div>
    </div>
    <div class="notice"><strong>데이터 안전 안내</strong><p>현재 화면은 빈 상태를 표시합니다. 임의 샘플 원두나 가짜 구매·추출 기록을 생성하지 않으며, Firebase·localStorage·CSV 데이터도 읽거나 변경하지 않습니다.</p></div>`;
}

function bindModule(id, generation) {
  if (id === "brewiq") {
    const form = document.querySelector("#scale-form");
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(form);
      const sourceDose = Number(data.get("sourceDose"));
      const targetDose = Number(data.get("targetDose"));
      const contactWater = Number(data.get("contactWater"));
      const bypassRaw = String(data.get("bypassWater") || "").trim();
      const result = document.querySelector("#scale-result");
      if (!String(data.get("method") || "").trim() ||
          !Number.isFinite(sourceDose) || sourceDose <= 0 ||
          !Number.isFinite(targetDose) || targetDose <= 0 ||
          !Number.isFinite(contactWater) || contactWater <= 0 ||
          (bypassRaw !== "" && (!Number.isFinite(Number(bypassRaw)) || Number(bypassRaw) < 0))) {
        result.innerHTML = '<p class="error-text">추출 방식과 원두량·접촉수량을 확인하세요. 바이패스는 0 이상의 숫자만 입력할 수 있습니다.</p>';
        return;
      }
      const factor = targetDose / sourceDose;
      const scaledContact = contactWater * factor;
      const rows = [
        ["변환 계수", factor.toFixed(4)],
        ["목표 원두량", `${targetDose.toFixed(2)} g`],
        ["변환 접촉수량", `${scaledContact.toFixed(2)} g`]
      ];
      if (bypassRaw !== "") rows.push(["변환 바이패스 수량", `${(Number(bypassRaw) * factor).toFixed(2)} g`]);
      result.innerHTML = `<h3>계산 결과</h3><dl class="result-list">${rows.map(([key,value]) => `<div><dt>${escapeText(key)}</dt><dd>${escapeText(value)}</dd></div>`).join("")}</dl><p class="success-text">계산 완료 · 원본 입력은 변경되지 않았습니다.</p>`;
    });
    form.addEventListener("reset", () => {
      document.querySelector("#scale-result").innerHTML = '<p class="empty-hint">입력값을 확인한 뒤 계산을 실행하세요.</p>';
    });
  }
  if (id === "brewmotion") {
    const canvas = document.querySelector("#brewmotion-canvas");
    const rendererStatus = document.querySelector("#brewmotion-renderer-status");
    const paintRendererStatus = (status) => {
      if (generation !== renderGeneration || !rendererStatus) return;
      const labels = {
        ready: "3D Renderer 준비 완료",
        running: "3D 장면 렌더링 중",
        stopped: "3D Renderer 정지: " + (status.reason || "정지"),
        error: "3D Renderer 오류: " + (status.error?.message || "알 수 없는 오류")
      };
      rendererStatus.textContent = labels[status.status] || "3D Renderer 상태 확인 중";
    };
    Promise.all([
      import("./brewmotion/static-scene-renderer.mjs"),
      import("./brewmotion/manual-pour-engine.mjs")
    ])
      .then(([{ StaticSceneRenderer }, { ManualPourPracticeEngine }]) => {
        if (generation !== renderGeneration || activeModule !== "brewmotion" || !canvas) return;
        const practiceEngine = new ManualPourPracticeEngine({
          events: [
            { id: "PE-001", type: "bloom", start: 0, water: 40, flowMin: 3, flowMax: 4, dropCm: 3, agitation: 2 },
            { id: "PE-002", type: "heavy", start: 40, water: 80, flowMin: 8, flowMax: 12, dropCm: 6, agitation: 5 },
            { id: "PE-003", type: "standard", start: 75, water: 90, flowMin: 5, flowMax: 7, dropCm: 4, agitation: 4 },
            { id: "PE-004", type: "reverse", start: 110, water: 90, flowMin: 6, flowMax: 8, dropCm: 4, agitation: 4 }
          ],
          totalWaterG: 300,
          flowMode: "min"
        });
        rendererInstance = new StaticSceneRenderer({
          canvas,
          practiceEngine,
          onPracticeUpdate: (practice) => {
            if (generation !== renderGeneration) return;
            const status = document.querySelector("#manual-pour-status");
            if (status) status.textContent = "연습 물량 " + practice.manualWater.toFixed(1) + "/" + practice.totalWaterG + "g · 경로 " + practice.scores.path + "% · 유속/높이 " + practice.scores.flow + "% · 물량 " + practice.scores.water + "% · 종합 " + practice.scores.total + "점";
          },
          getFrameState: () => Object.freeze({
            enabled: true,
            isRunning: timerRunning,
            timeSec: elapsedSeconds,
            waterRatio: Math.min(1.15, elapsedSeconds / 150),
            extractedRatio: Math.min(1, Math.max(0, (elapsedSeconds - 8) / 150)),
            isPouring: previewPouring,
            impactPoint: [0.12 * Math.sin(elapsedSeconds * 0.06), 0.12 * Math.cos(elapsedSeconds * 0.06)],
            flowRate: 6.5,
            flowMin: 5,
            flowMax: 7,
            pourEvent: previewPouring ? { type: "standard", water: 90, flowMin: 5, flowMax: 7, dropCm: 4 } : null,
            pourProgress: 0.85,
            extractedVolumeMl: Math.min(240, Math.max(0, (elapsedSeconds - 8) / 150 * 240)),
            concentrationRatio: Math.min(1, elapsedSeconds / 150),
            dropHeightCm: 4,
            agitation: 4,
            cutaway: previewCutaway,
            temperatureNorm: Math.max(0.05, 1 - elapsedSeconds / 240),
            thermalMode: previewThermal,
            bedShape: {
              dome: previewPouring ? 1 : (elapsedSeconds > 0 ? 0.55 : 0),
              crater: previewPouring ? 0 : (elapsedSeconds > 0 ? 0.45 : 1),
              phase: previewPouring ? "POUR" : (elapsedSeconds > 0 ? "DRAIN" : "PRE_POUR")
            },
            slurryGrams: Math.min(90, elapsedSeconds * 0.5),
            currentWaterG: Math.min(345, elapsedSeconds / 150 * 300),
            totalWaterG: 300,
            brewTemperatureC: 94,
            grindSize: "medium",
            impactStrength: previewPouring ? 0.8 : 0.1,
            showGuides: previewCutaway,
            showSteam: true
          }),
          onStatus: paintRendererStatus
        });
        rendererInstance.mount();
        const manualToggle = document.querySelector("#manual-pour-toggle");
        const flowSlider = document.querySelector("#manual-flow-rate");
        const dropSlider = document.querySelector("#manual-drop-height");
        const flowValue = document.querySelector("#manual-flow-value");
        const dropValue = document.querySelector("#manual-drop-value");
        manualToggle?.addEventListener("click", () => {
          manualPourMode = !manualPourMode;
          try {
            if (manualPourMode) {
              previewPouring = false;
              const previewButton = document.querySelector("#preview-pour-toggle");
              if (previewButton) { previewButton.setAttribute("aria-pressed", "false"); previewButton.textContent = "물줄기 미리보기"; }
            }
            rendererInstance.setManualPourMode(manualPourMode);
            manualToggle.setAttribute("aria-pressed", manualPourMode ? "true" : "false");
            manualToggle.textContent = manualPourMode ? "연습 모드 종료" : "연습 모드 시작";
            const status = document.querySelector("#manual-pour-status");
            if (status) status.textContent = manualPourMode ? "타이머를 시작한 뒤 드리퍼 안쪽을 누른 채 드래그해 물을 부으세요. 포인터를 놓으면 푸어링이 멈춥니다." : "연습 모드를 켜고 타이머를 시작한 뒤 드리퍼 안쪽을 누른 채 움직이세요. 점수는 연습용이며 BrewLog에 저장되지 않습니다.";
          } catch (error) {
            manualPourMode = false;
            manualToggle.setAttribute("aria-pressed", "false");
            manualToggle.textContent = "연습 모드 시작";
            const status = document.querySelector("#manual-pour-status");
            if (status) status.textContent = "연습 모드를 시작할 수 없습니다: " + (error?.message || "확인되지 않은 오류");
          }
        });
        flowSlider?.addEventListener("input", () => {
          const value = Number(flowSlider.value);
          rendererInstance?.setManualFlowRate(value);
          if (flowValue) flowValue.textContent = value.toFixed(1) + " g/s";
        });
        dropSlider?.addEventListener("input", () => {
          const value = Number(dropSlider.value);
          rendererInstance?.setManualDropHeight(value);
          if (dropValue) dropValue.textContent = value.toFixed(1) + " cm";
        });
        const pourToggle = document.querySelector("#preview-pour-toggle");
        const cutawayToggle = document.querySelector("#preview-cutaway-toggle");
        pourToggle?.addEventListener("click", () => {
          previewPouring = !previewPouring;
          pourToggle.setAttribute("aria-pressed", previewPouring ? "true" : "false");
          pourToggle.textContent = previewPouring ? "물줄기 미리보기 중지" : "물줄기 미리보기";
        });
        cutawayToggle?.addEventListener("click", () => {
          previewCutaway = !previewCutaway;
          cutawayToggle.setAttribute("aria-pressed", previewCutaway ? "true" : "false");
          cutawayToggle.textContent = previewCutaway ? "단면 보기 해제" : "단면 보기";
        });
        const audioToggle = document.querySelector("#preview-audio-toggle");
        const thermalToggle = document.querySelector("#preview-thermal-toggle");
        thermalToggle?.addEventListener("click", () => {
          previewThermal = !previewThermal;
          thermalToggle.setAttribute("aria-pressed", previewThermal ? "true" : "false");
          thermalToggle.textContent = previewThermal ? "열화상 해제" : "열화상 보기";
        });
        audioToggle?.addEventListener("click", () => {
          const nextEnabled = !previewAudioEnabled;
          try {
            if (!rendererInstance) throw new Error("3D Renderer가 준비되지 않았습니다.");
            rendererInstance.setAudioEnabled(nextEnabled);
            previewAudioEnabled = nextEnabled;
            audioToggle.setAttribute("aria-pressed", previewAudioEnabled ? "true" : "false");
            audioToggle.textContent = previewAudioEnabled ? "ASMR 사운드 끄기" : "ASMR 사운드";
          } catch (error) {
            previewAudioEnabled = false;
            audioToggle.setAttribute("aria-pressed", "false");
            audioToggle.textContent = "ASMR 사운드";
            if (rendererStatus) rendererStatus.textContent = "오디오 기능을 사용할 수 없습니다: " + (error?.message || "확인되지 않은 오류");
          }
        });
        document.querySelectorAll("[data-dripper]").forEach((button) => {
          button.addEventListener("click", () => {
            const type = button.dataset.dripper;
            rendererInstance?.setDripper(type);
            document.querySelectorAll("[data-dripper]").forEach((item) => {
              item.setAttribute("aria-pressed", item === button ? "true" : "false");
            });
          });
        });
      })
      .catch((error) => {
        if (generation === renderGeneration && rendererStatus) {
          rendererStatus.textContent = "3D Renderer 초기화 실패: " + (error?.message || "확인되지 않은 오류");
        }
      });
    const face = document.querySelector("#timer-face");
    const toggle = document.querySelector("#timer-toggle");
    const reset = document.querySelector("#timer-reset");
    let lastBeepSec=-1;
    const previewEventStarts=[40,75,110];
    const playCue=(frequency,duration,gain)=>{
      if(previewAudioEnabled)rendererInstance?.playAudioCue(frequency,duration,gain);
    };
    const checkAudioCues=(previousTime,currentTime)=>{
      if(!previewAudioEnabled||!timerRunning)return;
      const sec=Math.floor(currentTime);
      if(sec===lastBeepSec)return;
      for(const eventStart of previewEventStarts){
        const diff=eventStart-sec;
        if(diff>=1&&diff<=3){
          lastBeepSec=sec;playCue(660,0.07,0.05);return;
        }
        if(sec===eventStart&&previousTime<eventStart){
          lastBeepSec=sec;playCue(1046.5,0.15,0.08);return;
        }
      }
      if(sec>=150&&previousTime<150){
        lastBeepSec=sec;playCue(1318.5,0.25,0.09);
      }
    };
    const paint = () => {
      face.textContent = `${String(Math.floor(elapsedSeconds / 60)).padStart(2,"0")}:${String(elapsedSeconds % 60).padStart(2,"0")}`;
      toggle.textContent = timerRunning ? "일시정지" : "시작";
    };
    toggle.addEventListener("click", () => {
      timerRunning = !timerRunning;
      if (timerRunning) {
        if(elapsedSeconds===0)playCue(1046.5,0.14,0.08);
        timerInterval = window.setInterval(() => {
          const previousTime=elapsedSeconds;
          elapsedSeconds += 1;
          const currentFace = document.querySelector("#timer-face");
          if (currentFace) currentFace.textContent = `${String(Math.floor(elapsedSeconds / 60)).padStart(2,"0")}:${String(elapsedSeconds % 60).padStart(2,"0")}`;
          checkAudioCues(previousTime,elapsedSeconds);
        }, 1000);
      } else window.clearInterval(timerInterval);
      paint();
    });
    reset.addEventListener("click", () => {
      timerRunning = false;
      window.clearInterval(timerInterval);
      elapsedSeconds = 0;
      lastBeepSec=-1;
      if (manualPourMode) rendererInstance?.setManualPourMode(false);
      rendererInstance?.resetPractice();
      previewPouring = false;
      previewCutaway = false;
      previewThermal = false;
      manualPourMode = false;
      const manualToggle = document.querySelector("#manual-pour-toggle");
      if (manualToggle) { manualToggle.setAttribute("aria-pressed", "false"); manualToggle.textContent = "연습 모드 시작"; }
      const thermalToggle = document.querySelector("#preview-thermal-toggle");
      if (thermalToggle) { thermalToggle.setAttribute("aria-pressed", "false"); thermalToggle.textContent = "열화상 보기"; }
      const pourToggle = document.querySelector("#preview-pour-toggle");
      const cutawayToggle = document.querySelector("#preview-cutaway-toggle");
      if (pourToggle) { pourToggle.setAttribute("aria-pressed", "false"); pourToggle.textContent = "물줄기 미리보기"; }
      if (cutawayToggle) { cutawayToggle.setAttribute("aria-pressed", "false"); cutawayToggle.textContent = "단면 보기"; }
      paint();
    });
    paint();
  }
}

shell();
