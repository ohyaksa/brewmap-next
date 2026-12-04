import { describe, expect, it } from "vitest";
import { getAuthErrorMessage } from "./authErrors";

describe("Firebase authentication error messages", () => {
  it("maps invalid credentials to a safe Korean message", () => {
    expect(getAuthErrorMessage({ code: "auth/invalid-credential" })).toContain("이메일 또는 비밀번호");
  });

  it("maps duplicate email registration", () => {
    expect(getAuthErrorMessage({ code: "auth/email-already-in-use" })).toContain("이미 가입된 이메일");
  });

  it("explains when Google redirect completes without a restored app session", () => {
    expect(getAuthErrorMessage({ code: "auth/redirect-no-result" })).toContain("Google 계정 인증 후");
  });

  it("explains popup blocking without telling the user to disable browser privacy", () => {
    expect(getAuthErrorMessage({ code: "auth/popup-blocked" })).toContain("이 사이트의 팝업을 허용");
    expect(getAuthErrorMessage({ code: "auth/popup-closed-by-user" })).toContain("닫혔습니다");
  });

  it("does not expose unknown provider error details", () => {
    expect(getAuthErrorMessage({ code: "auth/internal-error", message: "private detail" })).toBe(
      "인증 처리 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요."
    );
  });
});
