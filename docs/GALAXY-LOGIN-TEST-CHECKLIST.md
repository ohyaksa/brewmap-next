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
6. Preview URL의 hostname을 Firebase Console > Authentication > Settings > Authorized domains에 추가한다. Google Redirect 로그인은 접속 도메인이 허용 목록에 있어야 한다.
7. Preview URL은 공개 가능한 주소이므로 테스트 기간에만 공유하고, 채널 만료 후 접근이 차단되는지 확인한다.

라벨을 붙이기 전에는 Preview 배포가 실행되지 않는다. 현재는 배포를 실행하지 않은 상태다.

## Galaxy 실기기 테스트 순서

| 순서 | 테스트 | 통과 기준 |
|---|---|---|
| 1 | Chrome에서 Preview URL 접속 | 로그인 화면 표시 |
| 2 | 비로그인 상태에서 앱 URL 직접 접근 | 로그인 화면으로 제한 |
| 3 | 이메일 신규 회원가입 | 오류 없이 계정 생성 |
| 4 | 이메일·비밀번호 로그인 | BrewMap 워크스페이스 진입 |
| 5 | 잘못된 비밀번호 입력 | 개인정보를 노출하지 않는 오류 메시지 |
| 6 | 새로고침 및 브라우저 재접속 | 로그인 세션 유지 |
| 7 | 로그아웃 | 로그인 화면으로 복귀 |
| 8 | Google 계정 로그인 | Google 선택 후 Preview URL로 정상 복귀 |
| 9 | 화면 회전 및 모바일 크기 | 입력창·버튼·오류 메시지 표시 정상 |
| 10 | 삼성 인터넷에서도 반복 | Chrome과 동일한 핵심 흐름 |

## 테스트 기록

- 기기: Galaxy
- 브라우저/버전:
- 테스트 일시:
- 이메일 로그인:
- 회원가입:
- 새로고침 후 세션 유지:
- Google Redirect:
- 로그아웃:
- 화면 회전/레이아웃:
- 오류 및 스크린샷:

## Actor / BrewSession / Timer 통합 테스트의 선행 조건

PR #81과 PR #82의 Actor Master / BrewSession / Timer Authority 변경은 PR #83과 별도 Draft PR로 남아 있다. 따라서 PR #83 Preview에서 로그인 테스트를 먼저 수행하고, Actor/BrewSession 계열 변경이 통합된 테스트 후보 브랜치가 준비된 다음에야 동일 실기기에서 Actor 연결 및 Timer 전체 흐름을 검증한다. 이 단계는 현재 완료로 표시하지 않는다.
