# BM-20-BREWMOTION-INTEGRATION-REVIEW-20261127-001

- 담당 방: 20_3
- 실행 결정: 사용자 A안 승인 (2026-11-27)
- 상위 지시: BM-00-EXEC-20261127-GITHUB-MAX
- 저장소: ohyaksa/brewmap-next
- Branch: feat/d05-admin-provisioning-slice1
- 검토 기준: 현재 Branch의 public/app.js, public/index.html, public/styles.css 및 03/05/06 산출물
- 상태: STATIC INTEGRATION REVIEW COMPLETE / CODE INTEGRATION BLOCKED BY CONTRACT AND SOURCE GAPS
- 범위: BrewMotion은 BrewMap Next 내부 모듈이다. 별도 앱으로 분리하지 않는다.

## 1. 사용자 결정과 해석

사용자는 BrewMotion 통합 방식 A안(통합 상태 점검 → 미완성 연결부 보완 → 통합 테스트)을 승인했다.

본 결정은 기존 설계와 보호 범위를 지키면서 필요한 통합 작업을 진행할 권한이다. 미확정 데이터·Lifecycle·API/DTO·물리 저장 계약을 임의로 만들어도 된다는 의미는 아니다. 따라서 명확한 승인 계약이 있는 연결만 구현하고, 계약 미결 또는 선행 소스 부재 영역은 구체적인 차단 사유와 담당 후속 작업을 제시한다.

## 2. 현재 GitHub 코드 실사

검토 파일:
- public/index.html
- public/app.js
- public/styles.css
- docs/development/BM-NEXT-05-INDEPENDENT-IMPLEMENTATION-20261127-v0.1.md
- docs/testing/BM-NEXT-06-INDEPENDENT-TEST-REPORT-20261127-v0.1.md
- docs/uiux/BM-NEXT-04-UI-UX-INDEPENDENT-DELIVERY-20261127-v0.1.md
- tools/brewiq/README.md
- tools/brewiq/IMPLEMENTATION_REPORT_20261127.md

현재 public/app.js의 BrewMotion은 단일 JavaScript 파일 안의 단순 elapsed-time timer다.
- 상태: timerRunning, elapsedSeconds, timerInterval을 모듈 전역 변수로 보유
- 동작: setInterval 1초 증가, 시작/일시정지/초기화
- 라우팅: 모듈 버튼으로 화면을 다시 렌더링
- 화면 설명: 새로고침/화면 종료 시 상태 유지 안 됨, Background 정확성 미보장
- BrewSession 연결: 없음
- BrewInputSnapshot 연결: 없음
- Manual Start / Admission Commit: 없음
- TimerCoreStarted 서버 확정·UTC 확인: 없음
- Pause/Resume/Stop lifecycle event 영속화: 없음
- 기존 Session 재진입 복구: 없음
- BrewMotion 3D Renderer / WebGL / WebAudio: 현재 public 앱 코드에 없음

추가 정적 관찰:
- setInterval tick 수를 누적하므로 Background 탭 정지·기기 Sleep·브라우저 타이머 제한 상황에서 실제 경과시간과 표시값이 달라질 수 있다.
- 화면을 다른 모듈로 이동해도 timerInterval은 계속 실행된다. 이는 명시된 Timer Core의 권위 시간 모델이 아니다.
- 앱 새로고침 시 타이머 상태는 초기화된다.
- 따라서 현재 구현은 데모용 로컬 타이머이며 BrewMap Next Timer Core 또는 BrewMotion Renderer로 취급할 수 없다.

## 3. 승인 계약과 구현 차단 조건

### 3.1 확정 정책 기준

DEC-10-03에서 확정된 시간 정책:
1. Timer Core가 Timer 시간 및 lifecycle의 권위자다.
2. Renderer는 표시만 담당한다.
3. Timer lifecycle의 시작/Pause/Resume/Stop은 권위 있는 시각과 함께 기록한다.
4. 서버가 확인한 UTC 기준시각으로 elapsed time을 재구성한다.
5. foreground의 monotonic clock은 부드러운 표시 보정에만 사용할 수 있다.
6. Background, 탭 suspend, 화면 꺼짐, Sleep은 명시 Pause가 확정되지 않는 한 elapsed time에 포함한다.
7. 재진입은 기존 BrewSession과 마지막 확정 lifecycle event로 복구한다. 새 Session/Timer를 만들지 않는다.
8. 서버 상태/기준시각 확인 불가 시 Unknown/Unverified로 표시하고 새 Start를 만들지 않는다.
9. Renderer 오류·Safe-Stop·Context Loss는 Timer Core를 자동 중단하지 않는다.

REQ-TIMER-CORE-01은 Timer Core의 Renderer 독립성과 복구 요건을 정의한다.

### 3.2 남아 있는 계약 미결

02의 최신 Slice 1 계약 정렬 자료에서 D-06 Timer Lifecycle 세부는 미결로 남아 있다. 특히 다음은 구현에 필요한 구체 논리·기술 계약으로 아직 닫히지 않았다.
- lifecycle event ordering / sequence 부여
- 중복 전이 및 retry의 멱등성
- TimerCoreStarted와 Cancel 경합의 실제 구현 경계
- Pause/Resume/Stop/Interrupt 전이와 recovery 확인
- Event History와 current-state projection 관계
- 서버 UTC 확정 및 재조회 adapter의 실제 기술 연결

DEC-10-03은 사용자 관점의 시간 정책을 승인했지만, 위 세부의 물리 저장/API/동기화 구현까지 승인한 것은 아니다. 기존 02 문서도 해당 상세를 별도 기술 정렬·승인 대상으로 구분한다.

### 3.3 Renderer 설계와 현재 앱의 분리

기존 BrewMotion Renderer Resource/Safe-Stop 설계 v0.2는 legacy 3D Renderer에 대한 설계 기준이다. 이 설계 자체가 현재 public/app.js에 구현되었다는 증거는 아니다.

현재 Next 앱 코드에는 3D Renderer가 없으므로 F-01~F-09를 Next 구현 PASS로 옮길 수 없다. 이전 독립 정적 리뷰 결과(PARTIAL 7 / OPEN 2 / STATIC CONFORMANT 0)는 별도 역사적 검토 결과로 보존한다.

## 4. 통합 구조 기준

목표 구조는 하나의 BrewMap Next 애플리케이션 내부의 모듈 분리다.

User / Brew UI
→ Manual Start Preflight
→ Start Operation Claim
→ Session Admission Commit (BrewSession + BrewInputSnapshot)
→ 별도 TimerCoreStarted 확정 및 서버 확인 UTC
→ BrewSession에 종속된 Timer Core
→ BrewMotion 3D Renderer (시각화 전용)

핵심 불변조건:
- BrewSession당 Timer Core lifecycle 최대 하나
- Admission Commit만으로 Timer가 시작된 것으로 취급하지 않음
- TimerCoreStarted 서버 확정 및 확인 전 Renderer/Timer를 실행 상태로 표시하지 않음
- Timer Core가 시간/lifecycle 권위자, Renderer는 시각화 전용
- Renderer Safe-Stop/Context Loss/Audio 오류가 BrewSession Pause/Stop을 발생시키지 않음
- Renderer가 Timer elapsed time을 계산하거나 lifecycle을 변경하지 않음
- 화면 이동/백그라운드/재진입은 기존 BrewSession을 유지·복원
- BrewInputSnapshot 및 확정된 lifecycle history는 불변·append-only 규칙 준수

## 5. 현재 연결 판정

| 연결 항목 | 판정 | 근거 |
|---|---|---|
| BrewMap Next 메뉴에서 BrewMotion 진입 | PARTIAL | 모듈 메뉴만 구현 |
| BrewMotion 화면의 기본 타이머 | PARTIAL | 로컬 setInterval 데모 |
| BrewSession 생성/선택 | NOT IMPLEMENTED | 앱 코드 없음 |
| BrewInputSnapshot 확정 | NOT IMPLEMENTED | 앱 코드 없음 |
| Admission Commit | NOT IMPLEMENTED | 앱 코드 없음 |
| TimerCoreStarted 서버 UTC 확인 | NOT IMPLEMENTED | 서버/저장 adapter 없음 |
| Timer Core 독립 구현 | NOT IMPLEMENTED | 별도 Core 없음 |
| Renderer 3D 통합 | NOT IMPLEMENTED | Next public 앱 코드에 Renderer 없음 |
| Renderer 오류와 Timer lifecycle 격리 | NOT VERIFIED | 연결할 Core/Renderer 경계가 없음 |
| Background/Sleep/재진입 복구 | NOT IMPLEMENTED | 영속 lifecycle 및 복구 경로 없음 |
| 통합 런타임 테스트 | NOT RUN | 06 보고서상 Browser/Device 테스트 미실행 |

## 6. 즉시 가능한 후속 작업과 담당

### 02 데이터 설계
- D-06 Timer Lifecycle 세부 논리 계약 확정/상위 결정 요청.
- event ordering, retry/idempotency, recovery 및 projection 원칙 정리.
- 기존 Entity/관계·DB v2.4 범위 내에서 계약 확정. 신규 top-level area/Entity를 임의 추가하지 않음.

### 03 엔진 설계
- Timer Core의 책임, API 경계, 시간 재구성 알고리즘, Unknown 상태 및 recovery 동작을 02 계약에 맞춰 확정.
- Renderer와 독립된 Timer Core reference implementation 또는 명확한 interface contract 제시.
- 서버 확인 UTC 없이는 Timer 활성화하지 않는 조건을 구현 계약에 반영.

### 05 개발
- 현재 app.js의 데모 타이머를 Timer Core로 간주하지 않음.
- 02/03 승인 계약을 받은 뒤 BrewSession/Admission/Timer Core 연결.
- BrewMotion Renderer를 현재 Next 앱에 모듈로 통합할 소스·패키지·진입점을 확인한 뒤 연결.
- UI navigation과 renderer mount/unmount lifecycle, resource ownership을 연결.
- 기존 화면/모듈을 보존하고 수정 파일·회귀 영향 범위를 별도 보고.

### 06 테스트
- 기존 BMN-TC-001~084 및 Test Matrix를 수정하지 않음.
- 신규 Test ID 발급 없이 기존 테스트와 중복 검토 및 추가 검증 요구사항을 별도 제안.
- Browser/Android physical device, background/sleep, route change, re-entry, Renderer context loss/audio failure, Timer Core isolation을 실제 실행 환경에서 검증.
- 정적 검사, unit test, browser test, device test, Firebase/Rules integration test를 서로 다른 증거로 기록.

### 20_3 Renderer 독립 검토
- 기존 F-01~F-09 결과 보존.
- Next에 Renderer가 들어온 뒤 해당 소스에 F-01~F-09 설계 적용 여부를 새 기준으로 재검토.
- legacy HTML의 과거 PARTIAL/OPEN 결과를 새 Next 소스에 자동 승계하거나 PASS로 변경하지 않음.

## 7. 금지 및 보호 범위

- Firebase 운영 Auth/Firestore 데이터 변경 금지.
- Security Rules 배포 금지.
- 실제 계정 발급/변경 금지.
- PR merge 및 Production deploy 금지.
- BMN-TC-001~084 및 기존 Test Matrix 변경 금지.
- 기존 BrewMap v1.655, 24종 원두, 레시피/추출 기록, Coffee Notes 1.0 데이터 비변경.
- DB v2.4, 9개 top-level area, 기존 Entity/관계 임의 변경 금지.
- 승인되지 않은 Timer API/DTO/physical path/enum/새 Entity 생성 금지.
- 실제 실행하지 않은 Browser/Device/Runtime test를 PASS로 보고하지 않음.

## 8. 결론

**A안 작업 착수 및 정적 통합 실사 완료. 실제 BrewMotion 3D + Timer Core 통합 구현은 현재 상태에서 아직 완료할 수 없다.**

주요 원인은 다음 두 가지다.
1. 현재 Next public 앱에는 BrewMotion 3D Renderer와 BrewSession/Timer Core 연결 코드가 없다. 단순 setInterval 타이머만 존재한다.
2. DEC-10-03의 시간 정책은 승인되었지만 D-06 lifecycle event ordering/idempotency/recovery 및 구체 adapter 구현 계약이 미결이다.

따라서 지금 임의로 타이머를 고치거나 legacy Renderer를 이식하면 승인되지 않은 lifecycle/API 경계를 만들어 기존 설계와 충돌할 수 있다. 02/03 계약을 닫는 즉시 05가 코드 통합을 진행하고, 20_3과 06이 독립 검토·실행 검증하는 순서가 안전하다.

**20_3 판정: STATIC INTEGRATION REVIEW COMPLETE / INTEGRATION IMPLEMENTATION BLOCKED / NO RUNTIME PASS CLAIM.**
