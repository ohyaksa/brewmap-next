export function getAuthErrorMessage(error: unknown): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code)
      : "";

  const messages: Record<string, string> = {
    "auth/invalid-email": "이메일 주소 형식을 확인해 주세요.",
    "auth/user-disabled": "사용이 중지된 계정입니다. 관리자에게 문의해 주세요.",
    "auth/user-not-found": "등록되지 않은 이메일입니다.",
    "auth/wrong-password": "이메일 또는 비밀번호를 확인해 주세요.",
    "auth/invalid-credential": "이메일 또는 비밀번호를 확인해 주세요.",
    "auth/email-already-in-use": "이미 가입된 이메일입니다. 로그인해 주세요.",
    "auth/weak-password": "비밀번호는 6자 이상으로 설정해 주세요.",
    "auth/popup-blocked": "Google 로그인 팝업이 차단되었습니다. 이 사이트의 팝업을 허용한 뒤 다시 시도해 주세요.",
    "auth/cancelled-popup-request": "이전 Google 로그인 창이 취소되었습니다. 다시 시도해 주세요.",
    "auth/popup-closed-by-user": "Google 로그인 창이 닫혔습니다. 다시 시도해 주세요.",
    "auth/network-request-failed": "네트워크 연결을 확인한 뒤 다시 시도해 주세요.",
    "auth/too-many-requests": "로그인 시도가 많습니다. 잠시 후 다시 시도해 주세요.",
    "auth/unauthorized-domain": "Firebase Authentication에서 현재 접속 도메인의 승인이 필요합니다.",
    "auth/web-storage-unsupported": "브라우저의 사이트 데이터 저장이 차단되어 있습니다. 브라우저 설정을 확인해 주세요.",
    "auth/redirect-no-result": "Google 계정 인증 후 BrewMap의 로그인 상태를 확인하지 못했습니다. 다시 로그인해 주세요."
  };

  return messages[code] ?? "인증 처리 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.";
}
