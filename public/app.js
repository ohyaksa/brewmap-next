import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js";

// Firebase 초기화
const firebaseApp = initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);

// 화면 요소
const tabs = [...document.querySelectorAll(".tab")];
const idInput = document.querySelector("#login-id");
const idLabel = document.querySelector("#id-label");
const passwordInput = document.querySelector("#login-password");
const notice = document.querySelector("#login-notice");
const form = document.querySelector("#login-form");
const connectionState = document.querySelector(".connection-state");
const submitButton = form.querySelector('button[type="submit"]');

let loginMode = "user";
let isSubmitting = false;

function setLoginMode(mode) {
  loginMode = mode;

  tabs.forEach((tab) => {
    const active = tab.dataset.mode === mode;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", String(active));
  });

  if (mode === "admin") {
    idLabel.textContent = "관리자 이메일";
    idInput.type = "email";
    idInput.autocomplete = "username";
    idInput.placeholder = "Master 관리자 이메일";
    notice.textContent = "Master 관리자 전용 로그인입니다.";
  } else {
    idLabel.textContent = "사용자 ID";
    idInput.type = "text";
    idInput.autocomplete = "username";
    idInput.placeholder = "관리자가 발급한 사용자 ID";
    notice.textContent = "일반 사용자 계정은 Master 관리자가 발급합니다.";
  }

  idInput.value = "";
  passwordInput.value = "";
}

tabs.forEach((tab) => {
  tab.addEventListener("click", () => setLoginMode(tab.dataset.mode));
});

function getErrorMessage(error) {
  const messages = {
    "auth/invalid-email": "이메일 형식이 올바르지 않습니다.",
    "auth/invalid-credential": "로그인 정보가 올바르지 않습니다.",
    "auth/user-disabled": "사용이 중지된 계정입니다.",
    "auth/too-many-requests": "로그인 시도가 많습니다. 잠시 후 다시 시도해 주세요.",
    "auth/network-request-failed": "네트워크 연결을 확인해 주세요.",
    "auth/operation-not-allowed": "Firebase 이메일/비밀번호 인증이 활성화되지 않았습니다."
  };
  return messages[error.code] || "로그인 처리 중 오류가 발생했습니다.";
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (isSubmitting) return;

  const identity = idInput.value.trim();
  const password = passwordInput.value;

  if (!identity || !password) {
    notice.textContent = "로그인 ID와 비밀번호를 모두 입력해 주세요.";
    return;
  }

  // 일반 사용자 ID의 가상 이메일 별칭 규칙은 기존 승인 설계 확인 후 연결한다.
  if (loginMode === "user") {
    notice.textContent =
      "일반 사용자 인증은 승인된 가상 이메일 별칭 규칙 연결 후 사용할 수 있습니다.";
    return;
  }

  isSubmitting = true;
  submitButton.disabled = true;
  submitButton.textContent = "로그인 중...";

  try {
    await signInWithEmailAndPassword(auth, identity, password);

    // 인증 성공만으로 관리자 권한을 부여하거나 Firestore 데이터에 접근시키지 않는다.
    notice.textContent =
      "Firebase 인증 성공. 관리자 권한 검증은 아직 연결되지 않았으며 데이터 접근은 허용되지 않습니다.";
    connectionState.textContent = "Firebase 인증 성공 · 권한 검증 대기";
  } catch (error) {
    console.error("Firebase Authentication error:", error);
    notice.textContent = getErrorMessage(error);
  } finally {
    isSubmitting = false;
    submitButton.disabled = false;
    submitButton.textContent = "로그인";
  }
});

connectionState.textContent = "Firebase 인증 모듈 연결 준비 완료";
setLoginMode("user");
