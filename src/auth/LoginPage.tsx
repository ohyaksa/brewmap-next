import { useState, type FormEvent } from "react";
import { getAuthErrorMessage } from "./authErrors";
import { useAuth } from "./AuthProvider";

export default function LoginPage() {
  const {
    configured,
    authError,
    clearAuthError,
    login,
    signup,
    loginWithGoogle
  } = useAuth();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setLocalError("");
    clearAuthError();
    try {
      if (mode === "login") {
        await login(email, password);
      } else {
        await signup(email, password);
      }
    } catch (error) {
      setLocalError(getAuthErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function googleLogin() {
    setBusy(true);
    setLocalError("");
    clearAuthError();
    try {
      await loginWithGoogle();
    } catch (error) {
      setLocalError(getAuthErrorMessage(error));
      setBusy(false);
    }
  }

  if (!configured) {
    return (
      <main className="auth-page">
        <section className="auth-card">
          <div className="auth-brand"><span className="auth-brand-mark">B</span><span>BrewMap</span></div>
          <h1>Firebase 연결이 필요합니다</h1>
          <p className="auth-description">로그인을 사용하려면 배포 환경에 Firebase 환경 변수를 설정해야 합니다.</p>
          <p className="auth-error" role="alert">인증 서비스가 아직 설정되지 않았습니다.</p>
        </section>
      </main>
    );
  }

  const errorMessage = localError || (authError ? getAuthErrorMessage(authError) : "");

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-brand"><span className="auth-brand-mark">B</span><span>BrewMap</span></div>
        <p className="auth-eyebrow">PERSONAL COFFEE OS</p>
        <h1>{mode === "login" ? "다시 만나서 반갑습니다." : "BrewMap 시작하기"}</h1>
        <p className="auth-description">
          {mode === "login"
            ? "로그인하여 나의 커피 기록을 이어가세요."
            : "계정을 만들고 나만의 커피 워크스페이스를 시작하세요."}
        </p>

        <form className="auth-form" onSubmit={submit}>
          <label>
            이메일
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@example.com"
              required
            />
          </label>
          <label>
            비밀번호
            <input
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="6자 이상 입력"
              minLength={6}
              required
            />
          </label>
          {errorMessage && <p className="auth-error" role="alert">{errorMessage}</p>}
          <button className="auth-primary" type="submit" disabled={busy}>
            {busy ? "처리 중..." : mode === "login" ? "이메일로 로그인" : "이메일로 회원가입"}
          </button>
        </form>

        <div className="auth-divider"><span>또는</span></div>
        <button className="auth-google" type="button" onClick={googleLogin} disabled={busy}>
          <span className="google-g" aria-hidden="true">G</span>
          Google 계정으로 계속하기
        </button>

        <p className="auth-switch">
          {mode === "login" ? "아직 계정이 없으신가요?" : "이미 계정이 있으신가요?"}
          <button
            type="button"
            onClick={() => {
              setMode(mode === "login" ? "signup" : "login");
              setLocalError("");
              clearAuthError();
            }}
          >
            {mode === "login" ? "회원가입" : "로그인"}
          </button>
        </p>
        <p className="auth-footnote">계정 인증은 Firebase Authentication을 통해 처리됩니다.</p>
      </section>
    </main>
  );
}
