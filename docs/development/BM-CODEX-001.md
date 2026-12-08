# BM-CODEX-001 v1.0 개발 및 검증 기록

기준 Main은 `98b7d5289436d25bd05f316fe095472ba58c2046`입니다. 검토 대상은 `codex/bm-codex-001` 브랜치의 기준 이후 커밋입니다.

## 수정 내용

- BrewIQ가 현재 계정의 Slice 1 저장소에서 구매 기록을 읽도록 연결했습니다. 에뮬레이터와 운영 화면이 같은 선택 UI를 사용하고, 계정 또는 저장소를 바꾸거나 새로고침을 요청하면 이전 조회 결과는 쓸 수 없습니다.
- 구매 기록에서 구성한 단일 원두 및 블렌드에 3D 계획 미리보기를 연결했습니다. 기존 일반 드리퍼 연구 모델을 사용하며 원두별 보정은 적용하지 않습니다. 서버 추출 시작에는 기존 운영 구매·LOT 재확인 및 HostSessionAuthority 승인이 필요합니다.
- BrewIQ에서 3D 미리보기를 열었다가 돌아올 때 입력과 계산 결과를 유지합니다. 서버 실행 화면에서 돌아올 때는 복원된 분석 조건을 전달하며 기존 이탈 확인을 적용합니다.
- 3D Renderer의 실행 표시는 Renderer가 보고한 실행 상태에서만 갱신합니다.
- 실제 결과의 서버 저장 영수증이 있고 기존 소유자 라이브러리 연결이 구성된 경우 결과 화면에서 BrewLog로 이동할 수 있습니다.
- 일회성 레시피 화면에서 BrewIQ 및 서버 확정 조건을 안내합니다. 로컬 안내와 미리보기, 임시저장, 서버 저장 확인은 각각 화면에 구분되어 있습니다.

## 사용자 흐름

| 단계 | 결과와 검증 범위 |
| --- | --- |
| 1. 원두 구매·등록 | **NOT RUN** Firestore 저장과 재조회 브라우저 시험. 기존 시나리오를 유지하고 구매 블렌딩까지 확장했습니다. |
| 2. 기존 원두·블렌딩 | **PASS** 카탈로그 원두 선택 및 구매 구성 검증 단위시험. **NOT RUN** Firestore 구매 기록을 사용한 블렌딩 브라우저 시험. |
| 3. 용량·드리퍼 | **PASS** 모바일과 PC에서 25g 및 V60 선택과 BrewIQ 전달. |
| 4. 그라인더·추천 | **PASS** 빠른 추출에서 Encore 선택과 추천 조건 전달. 추천 품질은 기존 테스트 범위입니다. |
| 5. 저장·수동 레시피 | **PASS** 수동 레시피 검증과 BrewIQ 전달. **NOT RUN** 저장 레시피의 새로고침 후 재사용. |
| 6. BrewIQ 예측 | **PASS** 기존 엔진 및 모바일·PC 예측. |
| 7. 예상 TDS·EY·추출량·Golden Cup·맛 | **PASS** TDS·EY·음료량·Golden Cup 브라우저 어설션과 기존 맛 모델 단위시험. 맛은 연구용 상대 추세를 제공합니다. |
| 8. 조건 변경·재예측 | **PASS** 접촉수 225g에서 240g으로 변경, 기존 결과 무효화, 단계 물 재배분, 재예측. |
| 9. Snapshot | **PASS** 승인 계약과 Snapshot 매핑 자동시험. **NOT RUN** 브라우저에서 서버 Snapshot 확정. 저장 및 추천 레시피의 직접 실행은 현재 수동 푸어오버 승인 계약 범위 밖입니다. |
| 10. BrewMotion·Timer | **PASS** 3D 계획 미리보기의 시작 카운트다운·재생·완료 투영과 BrewIQ 복귀, Timer Core와 확인된 서버 상태 투영 자동시험. **NOT RUN** 브라우저에서 실제 서버 Timer 시작·종료. |
| 11. 실제 단계 기록 | **PASS** 관련 어댑터 및 Writer 자동시험. **NOT RUN** 실제 추출 화면에서 단계 저장·재조회. |
| 12. 실제 TDS·Brix·추출량·EY | **PASS** 브라우저에서 실측 TDS 1.5%와 음료 180g으로 EY 18.00%, 예측 EY 유지. 실측 입력과 저장 계약은 자동시험 통과. **NOT RUN** 브라우저 실제 Brix 저장. |
| 13. 관능평가 | **PASS** 실측 결과 Writer와 점수 검증 자동시험. **NOT RUN** 브라우저 관능평가 저장. |
| 14. BrewLog | **PASS** 서버 결과의 읽기 계약과 중복 저장 방지 자동시험. **NOT RUN** 브라우저 실제 저장부터 새 기록 조회까지. |
| 15. 저장 레시피 재사용 | **NOT RUN** 실제 저장 버전 재조회와 BrewIQ 재사용. 에뮬레이터 시나리오에 v2의 원두 18g 및 접촉수 270g 전달 검사를 추가했습니다. |

## 실행 명령 및 결과

| 실행 | 결과 |
| --- | --- |
| `npm test` | **PASS** React/Vitest 67개 파일, 344개 테스트. |
| `node --test tests/brewmotion/*.test.mjs tests/host-session-client/*.test.mjs tools/host-session-authority/test/*.test.mjs tools/brewiq/test/*.test.mjs` | **PASS** 363개. Host·Snapshot·Timer·Renderer·예측과 요청 복구 포함. |
| `npm --prefix tools/database test` | **PASS** 패키지 의존성 설치 후 269개. 실측 Writer, 중복 요청, 소유자 범위, 레거시 데이터 회귀 포함. |
| `firebase emulators:exec --only auth --project demo-brewmap-next --config firebase.cloud.tmp`에서 `npx playwright test --config=playwright.cloud.tmp.ts e2e/brewiq-motion-journey.spec.ts` | **PASS** 모바일 Pixel 7 및 데스크톱 Chromium 2개. Cloud 임시 Playwright 설정은 시스템 Chromium과 포트 5174를 사용하고 비디오 캡처를 끕니다. 새로고침 및 재로그인과 계정별 기기 설정을 확인합니다. |
| `firebase emulators:exec --only auth,firestore --project demo-brewmap-next --config firebase.cloud.tmp 'node --test test/firestore-emulator.test.mjs'` | **FAIL** Firestore 시작 단계에서 공식 아티팩트 다운로드가 HTTP 403 `Domain forbidden`으로 차단됐습니다. Firestore 시험 및 이에 의존하는 Playwright 구매·레시피 E2E는 **NOT RUN**입니다. |
| `npm run build` | **PASS** TypeScript 및 Vite 프로덕션 빌드. Vite 번들 크기 경고가 발생했습니다. |

## 선행조건과 검토 항목

- Firestore 실행에는 Firebase CLI가 검증하는 공식 `storage.googleapis.com` 에뮬레이터 아티팩트 접근 또는 검증된 사전 캐시가 필요합니다. 실행 환경에서 Cloud 예약 포트와 충돌하지 않도록 Firestore 서버와 클라이언트 포트를 함께 확인해야 합니다.
- 실제 Snapshot → Timer → 단계·실측·평가 → BrewLog 브라우저 E2E에는 별도의 격리 Runtime과 결과 읽기 구성이 필요합니다. 운영 Runtime 사용, 운영 권한 변경 및 저장 계약 확장은 총괄방 검토 사항입니다.
- PR #176, 운영 배포·IAM·Security Rules·실계정·AI 원두 자동입력 업무는 제외했습니다. 기존 DB 스키마, 운영 데이터, v1.655, 24종 원두, Coffee Notes 1.0, CSV·localStorage 형식에 대한 변경은 없습니다.
