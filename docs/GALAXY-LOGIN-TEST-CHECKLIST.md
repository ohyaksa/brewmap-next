# Galaxy 실기기 로그인 테스트 준비 체크리스트

## 목적과 현재 범위

- 대상: BM Next 로그인 UI 및 Firebase Authentication 연동
- PR: [#83 - Firebase 로그인 구현](https://github.com/ohyaksa/brewmap-next/pull/83)
- 테스트 채널: Firebase Hosting Preview `galaxy-login-test` (3일 만료)
- 운영 Hosting Live 채널에는 배포하지 않는다.
- 운영 Firestore 데이터, Rules, IAM, DB Schema는 변경하지 않는다.

중요: Firebase Hosting Preview URL은 임시 주소일 뿐, 연결된 Firebase 프로젝트의 실제 백엔드 리소스를 사용한다. Preview URL은 비밀번호 보호 사이트가 아니며 주소를 아는 사람은 접근할 수 있다. 따라서 실기기에서는 전용 테스트 계정만 사용하고 실제 개인정보나 실제 커피 기록을 입력하지 않는다.

## Preview 배포 전 준비

GitHub 저장소 `ohyaksa/brewmap-next`에 아래 값을 등록한다.

### Repository Variables

| 변수명 | 값 |
|---|---|
| `BM_NEXT_FIREBASE_API_KEY` | Firebase Web App API Key |
| `BM_NEXT_FIREBASE_AUTH_DOMAIN` | Firebase Authentication 도메인 |
| `BM_NEXT_FIREBASE_STORAGE_BUCKET` | Firebase Storage Bucket |
| `BM_NEXT_FIREBASE_MESSAGING_SENDER_ID` | Firebase Messaging Sender ID |
| `BM_NEXT_FIREBASE_APP_ID` | Firebase Web App App ID |

프로젝트 ID는 workflow에서 `brewmap-next`로 고정한다. Vite의 `VITE_*` 값은 브라우저 번들에 포함되므로 비밀 키로 취급하지 않는다.

### Repository Secret

- `FIREBASE_SERVICE_ACCOUNT_BREWMAP_NEXT`: `brewmap-next` Hosting Preview 배포 권한이 있는 서비스 계정 JSON 전체

서비스 계정 JSON은 Repository Variable 또는 코드 파일에 넣지 말고 Repository Secret으로만 등록한다.

## Preview 배포 절차

1. PR #83의 CI가 모두 성공했는지 확인한다.
2. 위 Variables와 Secret이 등록되었는지 확인한다.
3. PR #83에 `firebase-preview-approved` 라벨을 추가한다.
4. GitHub Actions의 Preview workflow가 테스트·빌드 후 `galaxy-login-test` Preview 채널에만 배포한다.
5. Actions 실행 결과와 PR 댓글에 표시된 Preview URL을 확인한다.
6. Preview URL의 hostname을 Firebase Console > Authentication > Settings > Authorized domains에 추가한다.
7. Preview 빌드의 `authDomain`을 앱과 동일한 Preview hostname으로 설정한다. Firebase 공식 가이드는 `.web.app` 호스트에서 Redirect 로그인을 사용할 때 앱 호스트와 Auth helper 호스트를 일치시키도록 안내한다.
8. [Google Cloud Console > APIs & Services > Credentials](https://console.cloud.google.com/apis/credentials?project=brewmap-next)에서 Firebase Authentication에 연결된 Web OAuth 2.0 Client ID를 열고, Authorized redirect URIs에 다음 주소를 추가한다.
   - `https://brewmap-next--galaxy-login-test-ida92brt.web.app/__/auth/handler`
   - 기존 `https://brewmap-next.firebaseapp.com/__/auth/handler` 항목은 삭제하지 않는다.
9. Preview URL은 공개 가능한 주소이므로 테스트 기간에만 공유하고, 채널 만료 후 접근이 차단되는지 확인한다.
   
중요: Firebase Authentication의 Authorized domains 등록과 Google OAuth Client의 Authorized redirect URI 등록은 서로 다른 설정이다. 둘 다 필요할 수 있다. 운영용 도메인·기존 redirect URI를 삭제하거나 교체하지 않는다.

현재 `firebase-preview-approved` 라벨이 부여되어 임시 Preview 배포가 실행된 상태다. 최신 실행 결과는 PR #83의 GitHub Actions에서 확인한다. Preview 채널은 동일한 이름으로 재배포될 수 있으며, 매 배포 후 만료 시각과 버전을 다시 확인한다.

## Galaxy 실기기 테스트 순서

| 순서 | 테스트 | 통과 기준 |
|---|---|---|
| 1 | Chrome에서 Preview URL 접속 | 로그인 화면 표시 |
| 2 | 비로그인 상태에서 앱 URL 직접 접근 | 로그인 화면으로 제한 |
| 3 | 회원가입 UI/처리 경로 확인 | 회원가입 링크 및 이메일 계정 생성 경로가 없음 |
| 4 | 사전 준비된 이메일 계정 로그인 | BrewMap 워크스페이스 진입 및 계정 이메일 표시 |
| 5 | 잘못된 비밀번호 입력 | 개인정보를 노출하지 않는 오류 메시지 |
| 6 | Google Redirect 로그인 | Google 동의 후 Preview로 복귀하고 BrewMap 워크스페이스 진입 |
| 7 | 로그인 직후 새로고침 | 인증 세션 유지 및 워크스페이스 유지 |
| 8 | 로그아웃 | 로그인 화면으로 복귀하고 계정 정보가 사라짐 |
| 9 | 로그아웃 후 새로고침·직접 URL 접근 | 로그인 화면 유지, 보호된 워크스페이스 접근 차단 |
| 10 | 화면 회전 및 모바일 크기 | 입력창·버튼·오류 메시지 표시 정상 |
| 11 | 삼성 인터넷에서도 반복 | Chrome과 동일한 핵심 흐름 |

## 테스트 기록

- 기기: Galaxy
- 브라우저/버전:
- 테스트 일시:
- 이메일 로그인:
- 회원가입 UI/계정 생성 경로 미노출:
- Google Redirect 후 Firebase 사용자 상태:
- 로그인 후 워크스페이스 표시:
- 새로고침 후 세션 유지:
- 로그아웃:
- 로그아웃 후 새로고침 및 보호 화면 차단:
- 화면 회전/레이아웃:
- 오류 및 스크린샷:

## Actor / BrewSession / Timer 통합 테스트의 선행 조건

PR #81과 PR #82의 Actor Master / BrewSession / Timer Authority 변경은 PR #83과 별도 Draft PR로 남아 있다. 따라서 PR #83 Preview에서 로그인 테스트를 먼저 수행하고, Actor/BrewSession 계열 변경이 통합된 테스트 후보 브랜치가 준비된 다음에야 동일 실기기에서 Actor 연결 및 Timer 전체 흐름을 검증한다. 이 단계는 현재 완료로 표시하지 않는다.

\n## 2026-12-01 — PR #83 최신 개발 검증 기록\n\n- 사용자 승인에 따라 이메일 회원가입 UI 및 `createUserWithEmailAndPassword` 계정 생성 경로를 제거했다. 로그인은 사전 준비된 계정을 대상으로 한다.\n- Google OAuth 동의 화면까지의 이동은 실기기 영상에서 확인됐다. 다만 동의 후 BrewMap이 워크스페이스로 진입하지 않고 인증 확인 화면을 거쳐 로그인 화면으로 돌아가는 문제는 미해결이다. Google 제공자 인증 화면의 성공과 Firebase 사용자 세션의 실제 복원 성공을 구분한다.\n- 브라우저 자동화는 모의 Firebase 계정으로 로그인, 사용자 이메일 표시, 새로고침 후 세션 유지, 로그아웃, 로그아웃 후 재접속 및 보호 화면 차단을 검증한다. 이는 실제 Google OAuth의 실기기 통과 증거가 아니다.\n- Redirect 처리 보완: `browserLocalPersistence` 명시, Auth Observer와 Redirect Result 양쪽 초기 확인 완료 후 앱 로딩 종료, redirect 결과가 없을 때 사용자에게 오류 표시.\n- Google 계정이 최초로 사용되는 경우 Firebase Authentication이 새 사용자 계정을 자동 생성할 수 있다. 회원가입 UI 제거와 Google 신규 계정 생성 차단은 서로 다른 정책이다. 기존 승인 계정만 허용해야 한다면 서버 측 계정 허용목록 또는 신규 사용자 차단 정책을 별도 확정해야 한다. 현재 이 정책은 미확정이며 운영 Firebase 설정을 변경하지 않는다.\n- Firebase CLI는 Preview 도메인을 Auth에 자동 동기화하지 못했다는 경고를 반복 기록했다. 사용자가 Firebase Console Authorized domains에 Preview hostname을 수동 등록한 사실은 화면으로 확인했다. 경고 자체를 도메인 미등록의 증거로 해석하지 않는다.\n- 최종 수용은 최신 Preview에서 Galaxy 실기기로 Google 로그인 → 워크스페이스 → 새로고침 → 로그아웃 → 로그아웃 후 직접 접근 차단까지 확인한 뒤 판정한다.\n