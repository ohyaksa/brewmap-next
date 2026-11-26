const tabs = [...document.querySelectorAll(".tab")];
const idInput = document.querySelector("#login-id");
const idLabel = document.querySelector("#id-label");
const notice = document.querySelector("#login-notice");
const form = document.querySelector("#login-form");

let loginMode = "user";

function setLoginMode(mode) {
  loginMode = mode;
  for (const tab of tabs) {
    const active = tab.dataset.mode === mode;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", String(active));
  }
  if (mode === "admin") {
    idLabel.textContent = "관리자 이메일";
    idInput.type = "email";
    idInput.autocomplete = "username";
    idInput.placeholder = "Master 관리자 이메일";
    notice.textContent = "Master 관리자 전용 로그인입니다. 일반 사용자 계정은 관리자 이메일을 사용하지 않습니다.";
  } else {
    idLabel.textContent = "사용자 ID";
    idInput.type = "text";
    idInput.autocomplete = "username";
    idInput.placeholder = "관리자가 발급한 사용자 ID";
    notice.textContent = "계정은 Master 관리자가 발급합니다. 일반 사용자 자율가입은 지원하지 않습니다.";
  }
  idInput.value = "";
}

tabs.forEach((tab) => {
  tab.addEventListener("click", () => setLoginMode(tab.dataset.mode));
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const identity = idInput.value.trim();
  const password = document.querySelector("#login-password").value;
  if (!identity || !password) {
    notice.textContent = "로그인 ID와 비밀번호를 모두 입력해 주세요.";
    return;
  }

  // Authentication is intentionally not simulated. Firebase Auth and the
  // trusted IdentityCrosswalk authorization boundary are integrated in a
  // later implementation step after the approved alias contract is applied.
  notice.textContent = "로그인 화면 준비가 완료되었습니다. 인증 서비스 연결은 다음 개발 단계에서 적용합니다.";
});

setLoginMode("user");
