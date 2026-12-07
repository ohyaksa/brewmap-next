# BM-20-D05-AUTHORIZATION-BOUNDARY-20261127-001

- 담당 방: 20_3
- 지시번호: `BM-00-EXEC-20261127-20-002`
- 상위 실행 지시: `BM-00-EXEC-20261127-GITHUB-MAX`
- 저장소: `ohyaksa/brewmap-next`
- Branch: `feat/d05-admin-provisioning-slice1`
- 작성일: 2026-11-27 KST
- 문서 유형: D-05 인증·사용자 데이터 접근 논리 계약 / 구현 준비
- 상태: **LOGICAL CONTRACT READY / PHYSICAL ADAPTERS NOT IMPLEMENTED**
- 기준 결정: DEC-005/006 관련 총괄 결정 및 `BM-02-D05-LOGICAL-CONTRACT-20261126-001 v0.3`
- 직접 참조: `BM-02-D05-ACCOUNT-AUTH-LOGICAL-ADDENDUM-20261127-001 v0.1`, `BM-02-D05-PHYSICAL-VERIFY-20261127-ALL007 v0.1`, `BM-04-D05-AUTH-UX-RESULT-MAPPING-20261127-001 v0.3`

> 이 문서는 기존 승인 논리 계약을 개발자가 연결 구현에 활용할 수 있도록 정리한 것이다. 신규 Entity, Collection, Queue, Outbox, Enum, 물리 필드 경로, API/DTO 또는 Security Rules 경로를 승인하거나 생성하지 않는다. 물리 매핑과 운영 변경은 별도 담당·승인을 따른다.

## 1. 인증 전체 흐름

### 1.1 사용자 인증에서 보호 데이터 접근까지

다음 흐름은 필수 논리 순서다. Auth Provider가 인증을 성공시켰다는 사실만으로 애플리케이션 접근 권한을 부여하지 않는다.

1. **사용자 ID 및 비밀번호 제출** — 일반 사용자는 사용자 ID와 비밀번호만 제출한다. 클라이언트가 전달하는 `owner_user_id`는 인증 또는 소유권 증거로 사용하지 않는다.
2. **사용자 ID 정규화 및 내부 alias 처리** — 기존 `normalizeUserId()` 규칙을 적용하고 승인된 설정값으로 내부 가상 이메일 alias를 만든다. alias는 Auth Adapter 내부에서만 사용한다.
3. **Auth Provider 인증 성공** — 기존 Email/Password Provider 인증을 요청한다. 로그인 시 새 비밀번호 정책 validator를 호출하지 않는다.
4. **Auth UID 확인** — Provider가 반환한 현재 인증 사용자의 UID를 확인한다. UID는 Provider 계정 식별자이지 `owner_user_id`가 아니다.
5. **IdentityCrosswalk 확인** — 신뢰 가능한 데이터 접근 경계에서 Auth UID에 대응하는 기존 Crosswalk를 조회한다. 정확히 하나의 owner만 확인되어야 한다.
6. **USER_ACCOUNT Lifecycle 확인** — Crosswalk로 얻은 owner에 연결된 기존 `USER_ACCOUNT.account_lifecycle_status`를 권위 원천에서 조회한다.
7. **보호 데이터 접근 판정** — Auth 세션, 단일 Crosswalk, 신뢰 가능한 Lifecycle, 요청 데이터의 owner 일치가 모두 확인된 경우에만 허용한다. 하나라도 누락·중복·불일치·조회 실패이면 거부한다.
8. **세션 복원 및 로그아웃** — 앱 시작/복귀 시 Provider의 현재 사용자 및 인증 상태를 다시 확인하고 4~7단계의 접근 판정을 재수행한다. 로그아웃은 Provider 세션 종료이며 Lifecycle, Crosswalk, 사용자 데이터는 변경하지 않는다.

### 1.2 권한 판정의 개념식

`ProtectedDataAccess = ValidAuthSession AND ExactlyOneCrosswalk AND AllowedLifecycle AND OwnerMatch`

위 식은 논리 설명이며 신규 API/DTO, 필드 또는 물리 구현을 정의하지 않는다. 실제 강제는 UI 표시만으로 대체할 수 없으며 승인된 서버 측 데이터 접근 경계 및 Security Rules가 책임져야 한다. 현재 저장소에는 이 강제 구현이 확인되지 않았다.

### 1.3 인증·접근 경계의 핵심 원칙

- Auth UID와 `owner_user_id`는 서로 다른 식별자다.
- UID → 기존 IdentityCrosswalk → 단 하나의 `owner_user_id` → 기존 USER_ACCOUNT 순서로만 소유자를 해석한다.
- 클라이언트가 보낸 `owner_user_id`를 신뢰하지 않는다. 요청 본문에 값이 있더라도 권한 근거로 사용하지 않는다. 서버에서 도출한 owner와 대상 데이터의 owner가 다르면 거부한다.
- Crosswalk 누락·중복·충돌·조회 실패, Lifecycle 누락·미등록·충돌·조회 실패는 모두 fail-closed다.
- Auth 인증, Provisioning Request 완료, Crosswalk 존재 중 어느 하나만으로 계정 활성 또는 데이터 접근 권한을 추정하지 않는다.
- 클라이언트가 Account Lifecycle을 생성·수정·전이할 수 없다.

## 2. Auth 인증과 데이터 접근 허용의 차이

| 단계 | 의미 | 단독으로 보호 데이터 접근을 허용하는가 |
|---|---|---|
| Auth Provider 인증 성공 | 비밀번호 등 Provider 자격증명 확인 | 아니오 |
| Auth UID 확보 | 현재 Provider 계정 식별 | 아니오 |
| Crosswalk 단일 매핑 확인 | UID에 대응하는 owner 식별 | 아니오 |
| USER_ACCOUNT Lifecycle 확인 | 해당 계정의 접근 가능 상태 확인 | 상태가 허용된 경우에도 owner 일치 및 접근 경계 확인 필요 |
| 요청 데이터 owner 일치 확인 | 서버가 도출한 owner와 데이터 소유권 일치 | 나머지 조건이 모두 참일 때만 허용 가능 |

로그인 화면의 성공 표시와 보호 데이터 접근 허용 상태는 별도다. 접근 판정이 실패했다고 해서 새 Lifecycle 상태를 만들거나, owner를 추측하거나, 자동으로 계정을 활성화해서는 안 된다.

## 3. IdentityCrosswalk 계약

### 3.1 논리 불변조건

- 기존 IdentityCrosswalk의 권위 역할은 Auth UID ↔ `owner_user_id` 연결이다.
- 논리적으로 양방향 1:1을 유지한다.
  - 하나의 Auth UID는 최대 하나의 `owner_user_id`에만 연결된다.
  - 하나의 `owner_user_id`는 최대 하나의 Auth UID에만 연결된다.
- 읽기 시 현재 UID에 대한 매핑이 정확히 하나인지 확인한다. 역방향 유일성도 기존 계약에 따라 보장되어야 한다.
- 동일 pair만 기존 매핑으로 인정한다. 한쪽이라도 다른 pair가 이미 존재하면 충돌로 거부한다.
- Crosswalk 최초 생성·변경·삭제는 일반 사용자 클라이언트가 수행하지 않는다. 최초 생성은 기존 승인에 따라 신뢰된 관리자 Provisioning 경계에서만 수행한다.
- 단순 사전 조회는 동시성 상황에서 유일성을 보장하지 않는다. 쓰기 어댑터는 기존 물리 설계 승인 후 양방향 원자적 유일성 보장을 입증해야 한다.

### 3.2 읽기·쓰기 책임

| 작업 | 책임 경계 | 허용 조건 |
|---|---|---|
| 로그인 후 UID 매핑 조회 | 신뢰된 서버 측 접근 경계 | 현재 Provider UID로 기존 Crosswalk 조회, 정확히 하나인 경우만 owner 도출 |
| 일반 사용자 요청의 owner 처리 | 서버 측 접근 경계 | 클라이언트 owner를 무시하고 서버에서 도출한 owner 사용 |
| Crosswalk 최초 생성 | 관리자 Provisioning의 신뢰된 경계 | Master MFA 검증, 기존 Provisioning 절차 및 양방향 원자적 유일성 확인 |
| Crosswalk 수정·삭제 | 별도 승인된 신뢰 경계 | 일반 사용자 접근 금지. 현재 지시에서 변경 절차를 새로 정의하지 않음 |

### 3.3 현재 코드의 한계

- `provisioning-state.js`의 `assertCrosswalkPairIsAvailable()`는 전달받은 두 조회 결과를 검사하는 메모리 수준 사전 검사다. 영속 저장소의 유일성 제약이 아니다.
- `provisioning-service.js`는 `crosswalk.findPair()`와 `crosswalk.createImmutablePair()`를 호출한다. 후자의 양방향 원자성은 어댑터 의무이며 현재 Firebase/Firestore 어댑터가 존재한다는 증거는 없다.
- 현재 일반 로그인 경로에서 UID로 Crosswalk를 조회해 owner를 반환하는 기능은 확인되지 않았다.
- 물리 Collection/Document 경로, 필드명, 인덱스 또는 트랜잭션 구조는 이 문서에서 정하지 않는다.

## 4. Account Lifecycle 접근 표

권위 상태는 기존 `USER_ACCOUNT.account_lifecycle_status`다. `INACTIVE`는 비활성 계열을 설명하는 분류이며 새 Enum이 아니다. `UNKNOWN`은 누락·조회 실패·미등록 값·충돌을 위한 fail-closed 판정이며, 기존 물리 저장 Enum으로 간주하지 않는다.

| Lifecycle 논리 상태 | Auth 로그인 허용 | 보호 데이터 접근 | 자발적 비밀번호 변경 | 관리자 조치 |
|---|---|---|---|---|
| ACTIVE | 허용 | Crosswalk·owner 일치 등 나머지 조건 충족 시 허용 | 허용 | 통상 불필요 |
| PENDING_ACTIVATION | **임시 비밀번호 미변경을 이유로 로그인 차단하지 않음** | **기존 승인 문서에서 허용 범위가 명시적으로 확정되지 않음. 00_9 총괄 결정 필요. 승인 전 접근 허용으로 추정하지 않음** | 허용. 변경해도 PENDING_ACTIVATION 유지 | 활성화 완료는 기존 관리자/신뢰 경계의 책임. 비밀번호 변경 자체는 활성화 조치가 아님 |
| ACTIVATING | Provider 인증 자체는 성공할 수 있으나 애플리케이션의 접근 허용 상태로 취급하지 않음 | 불허 | 불허 | 활성화 작업의 결과 확정 필요 |
| 기존 INACTIVE 계열 | Provider 로그인 차단 방식은 물리 구현 미확정. Auth 성공과 무관하게 애플리케이션 접근은 거부 | 불허 | 불허 | 관리자/신뢰 경계의 계정 상태 조치 필요 |
| UNKNOWN | Provider 인증 결과만으로 앱 로그인 권한을 확정하지 않음 | 불허(fail-closed) | 불허 | 조회·데이터·매핑 충돌 원인 확인 필요 |

**중요한 구분**

- PENDING_ACTIVATION의 Auth 로그인 허용 결정은 기존 DEC-006 및 02_4 부속서에 따라 유지한다.
- PENDING_ACTIVATION의 보호 데이터 접근 허용은 별개 결정이다. 기존 승인 자료에서 범위가 명확하지 않으므로 00_9의 명시적 결정 전에는 허용으로 구현하지 않는다.
- ACTIVATING/INACTIVE/UNKNOWN은 보호 데이터 접근 불허다. Provider 수준에서 실제 로그인 호출을 사전에 차단하는 방법은 현재 Firebase 어댑터가 없으므로 확정하지 않는다.
- ACTIVE/PENDING_ACTIVATION의 자발적 비밀번호 변경 허용은 기존 계약이다. 최초 로그인 비밀번호 변경 강제는 없다.
- 비밀번호 변경은 계정 활성화, 정지 해제, Crosswalk 변경 또는 데이터 권한 부여를 발생시키지 않는다.
- 비활성 계열의 구체적인 물리 Enum과 전이 규칙은 기존 자료 확인 전 추가하지 않는다.

## 5. 기존 Auth Core 기능별 연결 상태

판정 용어:
- **구현됨**: 저장소의 provider-independent 코드에서 로직이 확인됨.
- **주입 포트만 있음**: 서비스가 호출할 인터페이스 또는 계약만 있고 실제 Firebase/영속 어댑터는 없음.
- **미구현/미확인**: 앱 연결 또는 런타임 동작이 확인되지 않음.

| 기능 | 현재 파일·함수 | 현재 상태 | 필요한 연결 책임 / 완료 조건 |
|---|---|---|---|
| signInWithPassword | `src/auth-service.js`의 `createAuthService().signInWithPassword()` | provider-independent 흐름 구현. ID 정규화 → alias 생성 → Auth port 호출 → UID 확인. 로그인 validator 미호출 | Firebase Auth Email/Password adapter가 실제 Provider 호출·오류 정규화를 제공해야 함. 성공 후 별도 접근 경계가 UID/Crosswalk/Lifecycle을 확인해야 함 |
| getCurrentProviderUser | `src/auth-service.js`의 `changeOwnPassword()`가 `auth.getCurrentProviderUser()` 주입 포트를 호출 | 비밀번호 변경용 주입 포트만 있음. 공개 앱 세션 복원 API는 아님 | Auth adapter가 현재 Provider 사용자/UID를 신뢰 가능한 방식으로 반환해야 함. 앱의 `getCurrentUser` 또는 상태 구독 구현과 동일 기능으로 간주하지 않음 |
| signOut | `src/auth-service.js`의 `signOut()` | 주입된 `auth.signOut()` 위임 구현 | Firebase Auth adapter가 현재 세션 종료를 수행하고 실패를 안전하게 반환해야 함. 도메인 데이터·Lifecycle 변경 금지 |
| reauthenticateCurrentUser | `src/auth-service.js`의 `changeOwnPassword()`가 Auth port 호출 | 주입 포트만 있음 | 현재 UID의 본인 재인증만 수행. credential은 일시 전달하며 로그·Audit·Request에 기록 금지 |
| updateCurrentUserPassword | `src/auth-service.js`의 `changeOwnPassword()`가 Auth port 호출 | 주입 포트만 있음 | 현재 Provider 사용자 비밀번호만 변경. 결과 불명 시 자동 재호출 금지 및 결과 확인 절차 필요 |
| changeOwnPassword | `src/auth-service.js`의 `changeOwnPassword()` | 오케스트레이션 구현. 현재 사용자 확인 → lifecycle 조회 → 입력·정책 검사 → 재인증 → 변경 → Audit 호출 | 실제 Auth, AccountState, Audit adapter 연결. Audit 실패는 `PASSWORD_CHANGED_AUDIT_PENDING`로 별도 처리. Crosswalk 검증을 포함한 신뢰된 상태 조회를 제공해야 함 |
| IdentityCrosswalk 조회 및 생성 | `src/provisioning-service.js`의 `crosswalk.findPair()`, `createImmutablePair()`; `src/provisioning-state.js`의 `assertCrosswalkPairIsAvailable()` | Provisioning 포트와 사전 검사 존재. 일반 로그인용 조회 및 물리 writer 미확인 | 기존 Crosswalk 물리 근거 승인 후 UID·owner 양방향 조회와 원자적 생성. 일반 사용자 쓰기 금지 |
| USER_ACCOUNT Lifecycle 조회 | `src/auth-service.js`의 `accountState.getOwnAccountLifecycleStatus({ uid })`; Provisioning은 `lifecycle.get/transition` 사용 | 주입 포트만 있음. 물리 USER_ACCOUNT reader 미확인 | UID → Crosswalk → USER_ACCOUNT 순으로 권위 상태 조회. 물리 경로·필드·기존 Enum은 02/05 승인 자료만 사용 |
| Audit Event 기록 | `src/auth-service.js`의 `audit.appendPasswordChanged({ uid })`; Provisioning은 `audit.append()` | 호출 포트만 있음. 기존 Audit 영속 Writer 미확인 | 기존 Audit 논리 필드에 매핑하고 append-only·비밀정보 allowlist를 적용. 물리 경로·필드·멱등성은 확인된 기존 구조만 사용 |
| Auth 세션 복원 | 확인된 앱 연결 파일·함수 없음. `getCurrentProviderUser()`는 비밀번호 변경 포트 | 미구현/미확인 | Provider 현재 사용자와 인증 상태 구독/복원, 앱 재진입 시 접근 판정 재수행. 보호 화면은 확인 전 열지 않음 |
| 관리자 Provisioning과 일반 사용자 로그인 경계 | `src/provisioning-service.js`, `src/auth-service.js` | 서비스 코어가 분리됨. 실 권한·실제 어댑터 미구현 | Provisioning은 Master MFA가 검증된 신뢰 경계만 실행. 일반 로그인은 계정 발급·Crosswalk 생성·Lifecycle 변경 권한을 갖지 않음 |

### 5.1 기존 함수의 정확한 반환·오류 경계

- `signInWithPassword()`는 `{ uid, userId }`를 반환한다. owner ID 또는 접근 허가 결과를 반환하지 않는다.
- 로그인 자격증명 오류는 내부 일반 오류 `INVALID_CREDENTIALS`로 정규화된다. 로그인 중 새 비밀번호 validator는 호출되지 않는다.
- `changeOwnPassword()`는 상태 조회 실패를 `ACCOUNT_STATE_UNAVAILABLE`, 허용되지 않는 상태를 `ACCOUNT_NOT_ELIGIBLE`로 처리한다.
- 현재 코드의 허용 Lifecycle은 `ACTIVE`, `PENDING_ACTIVATION` 두 값이다.
- Provider 비밀번호 변경 결과가 불명확하면 `PASSWORD_CHANGE_RESULT_UNKNOWN`이며 자동 업데이트 재호출을 하지 않는다.
- Provider 변경 성공 후 Audit 실패는 `PASSWORD_CHANGED_AUDIT_PENDING` 객체로 반환된다. 이는 자격증명 변경 성공이며 변경 실패가 아니다.
- 위 오류 코드 외 Crosswalk 전용 코드, 보호 데이터 접근용 코드 또는 세션 복원 결과 코드를 이미 구현된 것처럼 가정하지 않는다.

## 6. 필요한 Adapter 계약

아래 항목은 **기존 논리 역할을 연결하기 위한 책임 정의**다. 함수명·DTO·물리 필드·Collection을 새로 확정하는 API 명세가 아니다.

### 6.1 Auth Provider Adapter

입력 책임:
- 로그인: 내부에서 생성된 alias 및 사용자가 입력한 비밀번호.
- 현재 사용자 확인: Provider의 현재 세션.
- 재인증: 현재 사용자의 현재 비밀번호.
- 비밀번호 변경: 현재 Provider 사용자와 새 비밀번호.
- 로그아웃: 현재 Provider 세션.

출력 책임:
- 인증 성공 시 Provider UID.
- 현재 사용자 조회 시 인증된 UID 또는 미인증 상태.
- 작업별 성공 또는 정규화된 안전 오류.

오류·보안:
- alias·비밀번호·토큰·Provider credential을 로그에 남기지 않는다.
- 일반 사용자에게 Provider 원문 오류나 alias 존재 여부를 노출하지 않는다.
- 네트워크 오류와 자격증명 오류를 구분한다.
- 비밀번호 업데이트 요청 제출 후 결과 불명은 별도 미확정 상태로 취급하고 자동 재시도하지 않는다.

완료 조건:
- 승인된 alias 설정이 주입된다. 운영 도메인은 00_9가 통제 가능성을 확인해 별도 승인하기 전까지 미선택 상태다.
- Firebase Auth adapter 구현과 오류 정규화가 독립 검토된다.
- 현재 사용자 조회·로그아웃·재인증·비밀번호 변경이 동일한 Provider 세션 경계를 사용한다.

### 6.2 IdentityCrosswalk Adapter

입력 책임:
- 읽기: 신뢰된 현재 Auth UID.
- Provisioning 쓰기: 승인된 요청의 UID, owner 및 기존 요청 상관 정보.

출력 책임:
- 정확히 하나의 기존 owner 매핑 또는 명시적 미존재/충돌/조회 실패.
- Provisioning 쓰기는 동일 pair 확인 또는 원자적 생성 결과.

오류·보안:
- 클라이언트가 전달한 owner를 읽기 기준으로 사용하지 않는다.
- 중복·충돌·누락·조회 실패는 보호 접근을 차단한다.
- 일반 사용자 경로에서 Crosswalk 생성·수정·삭제를 허용하지 않는다.

완료 조건:
- 기존 물리 스키마가 확인·승인된다.
- UID→owner 및 owner→UID 양방향 유일성을 동시성 상황에서도 보장한다.
- 단순 사전 조회가 아닌 저장 경계의 원자적 제약/트랜잭션 증거를 제공한다.

### 6.3 USER_ACCOUNT Lifecycle Adapter

입력 책임:
- 신뢰된 Crosswalk 조회 결과로부터 도출된 owner 참조. 클라이언트 제출 owner를 사용하지 않는다.

출력 책임:
- 기존 `USER_ACCOUNT.account_lifecycle_status`의 신뢰 가능한 상태.
- 누락·미등록·충돌·조회 실패는 정상 상태와 구분되는 실패 결과.

오류·보안:
- Lifecycle은 서버/관리자 신뢰 경계만 변경한다.
- 클라이언트는 상태를 생성·수정·전이할 수 없다.
- Provisioning processing status를 Lifecycle 대신 사용하지 않는다.

완료 조건:
- 기존 USER_ACCOUNT 물리 경로와 필드가 권위 문서로 확인된다.
- 기존 실제 Enum 및 전이 권한이 확인된다.
- 접근 판정은 읽기 실패·미등록 값에 fail-closed한다.

### 6.4 보호 데이터 접근 판정 경계

입력 책임:
- Provider가 확인한 현재 UID.
- 신뢰된 Crosswalk에서 도출한 owner.
- USER_ACCOUNT Lifecycle.
- 요청 대상 데이터의 기존 owner 귀속 정보.

출력 책임:
- 허용 또는 거부. owner는 서버 측에서 도출하며 클라이언트가 지정할 수 없다.

오류·보안:
- 인증 세션, Crosswalk, Lifecycle, 대상 데이터 owner 중 하나라도 검증되지 않으면 거부한다.
- UI에서 메뉴를 숨기는 것으로 접근 통제를 대체하지 않는다.
- 승인된 Rules/서버 경계 이외의 새 API·Collection을 이 문서가 만들지 않는다.

완료 조건:
- 02/05가 승인한 물리 경로와 최소 Rules 참조만 사용한다.
- Crosswalk 누락·중복·불일치, Lifecycle 조회 실패, owner 불일치의 거부 동작을 독립적으로 검증한다.
- PENDING_ACTIVATION 데이터 접근 범위는 00_9의 명시적 결정에 맞춘다.

### 6.5 Audit Adapter

입력 책임:
- 기존 Audit 논리 계약에 부합하는 성공 이벤트 의도 및 기존 안전 참조.

출력 책임:
- append 성공 또는 실패. Auth 비밀번호 변경 결과와 별도 관리한다.

오류·보안:
- append-only 원칙과 기존 필드 allowlist를 적용한다.
- 비밀번호 원문/hash, credential, ID/refresh token, internal_alias를 기록하지 않는다.
- 기존 이벤트 ID/correlation/idempotency 수단이 확인된 경우에만 해당 수단으로 Audit append를 재처리한다.
- 기존 수단이 확인되지 않으면 신규 Queue/Outbox/Entity를 만들지 않고 총괄 판정을 요청한다.

완료 조건:
- 기존 Audit 저장 경로·필드·document ID·writer가 확인된다.
- Auth 성공 후 Audit 실패를 별도 운영 결과로 보존한다.
- Audit 실패 때문에 Auth 비밀번호 변경을 재호출하거나 롤백하지 않는다.

### 6.6 Auth Session Restoration Adapter

입력 책임:
- 앱 시작, 새로고침, foreground 복귀 시 Provider의 현재 인증 상태.

출력 책임:
- 현재 Auth 사용자/미인증/복원 실패에 대한 신뢰 가능한 상태.

오류·보안:
- 세션 복원 실패 또는 불명 시 보호 화면을 허용하지 않는다.
- 세션이 복원되더라도 Crosswalk·Lifecycle·owner 판정을 다시 수행한다.
- 로그아웃 후 로컬 보호 화면과 메모리 내 민감 상태를 정리한다. 저장 데이터나 계정 상태를 변경하지 않는다.

완료 조건:
- 실제 앱 진입점과 Provider 상태 구독이 연결된다.
- 앱 재시작·새로고침·세션 만료·로그아웃 후 접근 차단을 검증한다.
- 현재 코드의 `getCurrentProviderUser()`를 전체 앱 세션 복원 기능으로 오인하지 않는다.

## 7. Audit 처리 계약

### 7.1 기존 Audit 논리 필드

02_4의 ALL-007 물리 실사에서 재확인된 기존 논리 이벤트 계약은 다음과 같다.

| 논리 항목 | 값/정책 |
|---|---|
| event_type | `PASSWORD_CHANGED` |
| actor_ref | 현재 인증 사용자에 대한 기존 안전 참조 |
| target_account_ref | 기존 USER_ACCOUNT 참조 |
| occurred_at | Provider 비밀번호 변경 성공 확인 시각 |
| result | `SUCCESS` |
| reason_code | `USER_SELF_SERVICE` |
| correlation_ref | 기존 계약상 선택 항목. 기존 수단이 확인되는 경우만 사용 |

위 항목은 논리 필드다. 물리 필드명·경로·document ID 또는 writer를 의미하지 않는다.

### 7.2 Auth 변경과 Audit 성공의 분리

1. Provider가 비밀번호 변경 성공을 명확히 확인한다.
2. 기존 Audit Event에 성공 이벤트 append를 요청한다.
3. append 성공 시 기존 서비스 결과 `PASSWORD_CHANGED`를 반환한다.
4. append 실패 시 기존 서비스 결과 `PASSWORD_CHANGED_AUDIT_PENDING`을 반환한다.
5. `PASSWORD_CHANGED_AUDIT_PENDING`은 credential 변경 성공이다. 사용자에게 비밀번호 변경 실패·재시도 안내를 하지 않는다.
6. Audit만의 재처리는 기존 저장 구조에 이미 있는 안전한 멱등성/상관관계 수단이 검증된 경우에 한한다. 그 수단이 없으면 미완료로 남기고 00_9에 보고한다.

### 7.3 기록 금지 항목

비밀번호 원문, 임시 비밀번호, 새 비밀번호, 비밀번호 hash, Provider credential, ID/refresh token, internal_alias는 Audit·Request·로그·분석 이벤트·CSV·GitHub에 기록하지 않는다. Provisioning 중 Auth Adapter로 비밀번호를 일시 전달하는 것은 허용된 기능 경계이며 영속화·출력은 금지한다.

관리자 Provisioning의 `safeAuditRecord()`는 Provisioning 동작의 애플리케이션 수준 기록 DTO다. 이를 사용자 `PASSWORD_CHANGED` 이벤트의 물리 schema 또는 기존 Audit writer로 간주하지 않는다.

## 8. 오류 및 실패 처리

| 실패 조건 | 접근/인증 처리 | 기존 코드·계약과의 연결 |
|---|---|---|
| 사용자 ID 정규화 실패 또는 자격증명 오류 | 일반 로그인 실패로 처리하고 계정 존재 여부를 노출하지 않음 | `INVALID_CREDENTIALS` |
| Auth Provider 네트워크/응답 불명 | 성공/실패 단정 금지. 현재 Provider 세션을 확인하기 전 보호 접근 차단 | 실제 로그인 결과 복원 API는 미구현 |
| Auth UID 누락/확인 실패 | 보호 접근 차단 | 기존 sign-in core는 UID가 없으면 `INVALID_CREDENTIALS` |
| Crosswalk 누락 | owner 추정 금지, 보호 접근 차단 | Crosswalk 전용 로그인 오류코드는 아직 미구현 |
| Crosswalk 중복·양방향 충돌 | 보호 접근 차단, 신뢰된 관리자 확인 필요 | 기존 Provisioning pair 사전검사와 adapter 원자성은 별도 |
| Crosswalk 조회 실패 | 보호 접근 차단 | 앱 접근 게이트 미구현 |
| USER_ACCOUNT Lifecycle 누락·조회 실패 | 보호 접근 차단 | 비밀번호 변경 경로는 `ACCOUNT_STATE_UNAVAILABLE` |
| Lifecycle 미허용 상태 | 보호 접근 차단 | 비밀번호 변경 경로는 `ACCOUNT_NOT_ELIGIBLE` |
| 요청 owner와 서버 도출 owner 불일치 | 요청 거부. 클라이언트 owner를 덮어쓰기 권한으로 사용하지 않음 | 물리 Rules/서버 enforcement 미구현 |
| 비밀번호 업데이트 결과 불명 | 자동 업데이트 재호출 금지, 결과 확인 전 성공/실패 단정 금지 | `PASSWORD_CHANGE_RESULT_UNKNOWN` |
| Auth 비밀번호 변경 성공 후 Audit 실패 | Auth 성공 유지, Audit pending 분리 | `PASSWORD_CHANGED_AUDIT_PENDING` |
| 로그아웃 실패 또는 세션 종료 불명 | 보호 화면 접근 차단, Provider 세션 재확인 | 실제 세션 어댑터 미구현 |

오류 표는 기존에 확인된 코드와 미구현 논리 실패 범주를 구분한다. 새로운 Error Enum 또는 사용자 노출 코드를 추가한 것이 아니다.

## 9. 구현 완료 조건

다음 항목이 모두 확인되기 전까지 D-05 인증·보호 데이터 접근 통합을 완료 또는 Production-ready로 판정하지 않는다.

- [ ] 기존 Auth Provider adapter가 승인된 alias 설정으로 로그인·현재 사용자 확인·로그아웃·재인증·비밀번호 변경을 연결한다.
- [ ] UID → 기존 IdentityCrosswalk → USER_ACCOUNT Lifecycle 조회가 신뢰된 경계에서 연결된다.
- [ ] Crosswalk 양방향 1:1이 동시성 조건에서도 원자적으로 보장된다.
- [ ] 보호 데이터 접근 판정이 Auth·Crosswalk·Lifecycle·owner 일치를 모두 검증한다.
- [ ] 클라이언트 owner 제출값으로 데이터 접근 권한을 선택할 수 없다.
- [ ] Account Lifecycle은 클라이언트에서 변경할 수 없고 기존 관리자/서버 경계만 변경한다.
- [ ] PENDING_ACTIVATION 보호 데이터 접근에 대한 00_9 결정이 문서화되고 코드·Rules가 그 결정을 따른다.
- [ ] 기존 Audit Event writer와 비밀정보 allowlist가 확인된다.
- [ ] Audit 실패 후 Auth 변경을 재호출하지 않으며, 기존 구조로 안전한 복구가 가능한 범위가 입증된다.
- [ ] 앱의 Auth 세션 복원·로그아웃 후 보호 화면 접근 차단이 연결된다.
- [ ] Master 계정의 기존 MFA 보호가 유지된다. 일반 사용자 MFA 또는 유료 보안 서비스는 추가하지 않는다.
- [ ] 독립 테스트와 Security Rules 검증은 별도 승인된 환경에서 수행되며 공식 BMN-TC/Test Matrix를 임의 변경하지 않는다.

## 10. 미확정 사항 및 총괄 결정 요청

### 10.1 00_9 총괄 결정 요청

**DECISION REQUIRED — PENDING_ACTIVATION 보호 데이터 접근 범위**

기존 결정으로 확정된 것은 다음과 같다.
- PENDING_ACTIVATION은 임시 비밀번호 미변경을 이유로 Auth 로그인을 차단하지 않는다.
- 자발적 비밀번호 변경은 허용한다.
- 비밀번호 변경만으로 ACTIVE 전이를 발생시키지 않는다.

그러나 현재 확인한 승인 논리 부속서에는 PENDING_ACTIVATION 상태에서 BrewMap 보호 데이터 전체 또는 일부 접근을 허용하는지 명시적으로 확정한 근거가 없다. 따라서 20_3은 이를 허용으로 추정하지 않는다. 00_9가 접근 허용 범위와 조건을 명시적으로 결정해야 한다.

### 10.2 02_4 / 05_4 물리 근거 요청

1. 기존 USER_ACCOUNT 물리 경로·문서 식별자·Lifecycle 필드 키 및 실제 저장값.
2. 기존 INACTIVE 계열의 정확한 Enum 및 전이 권한. 예시 문자열을 실제 값으로 간주하지 않는다.
3. 기존 IdentityCrosswalk 물리 경로·양방향 조회 및 원자적 유일성 보장 방식.
4. 기존 Audit Event 물리 경로·document ID·필드 mapping·append-only writer·기존 idempotency/correlation 수단.
5. 승인된 alias domain 공급 경로. 현재 운영 alias domain은 미확정으로 유지한다.
6. Auth Provider 결과 불명 이후 비밀번호 변경 결과를 안전하게 확인할 수 있는 실제 절차.

### 10.3 구현 전제와 미완료 항목

- Firebase Auth SDK adapter: 미구현.
- Firestore IdentityCrosswalk reader/writer: 미구현.
- USER_ACCOUNT Lifecycle reader: 미구현.
- 기존 Audit Event writer: 미구현.
- 앱 Auth session restoration 및 보호 데이터 접근 연결: 미구현.
- Security Rules 및 owner 격리 enforcement: 현재 저장소 기준 미확인.
- 실제 Firebase 설정·운영 alias domain: 미확정.
- 실행 테스트: 본 담당은 실행하지 않음. Mock 테스트 소스가 존재한다는 사실은 실행 결과가 아니다.

## 11. 보안 제한 및 관리자 Provisioning 경계

- Master 계정의 기존 MFA 검증은 유지한다. Provisioning의 `adminAuth.assertMasterMfa()`는 신뢰된 서버 측 MFA 검증 어댑터의 의무이며 caller가 전달한 boolean만으로 통과시키지 않는다.
- 일반 사용자 MFA 및 유료 보안 서비스는 추가하지 않는다.
- 일반 사용자 로그인은 Auth 인증만 수행하며 계정 발급, owner 할당, Crosswalk 생성·수정, Lifecycle 변경 또는 Audit writer 권한을 갖지 않는다.
- 관리자 Provisioning은 기존 request Claim/Lease, Master MFA, Auth 생성 응답 reconciliation, owner 할당, Crosswalk 생성, Lifecycle 전이 및 append-only Audit 경계를 유지한다.
- Provisioning 처리 상태와 Account Lifecycle은 서로 대체하지 않는다.
- Auth 생성 응답이 불명확하면 기존 Request ID 및 Provisioning marker로 조회·조정한다. 새 Auth 사용자를 무조건 재생성하지 않는다.
- Provisioning 중 Auth/Firestore 일부 단계가 성공한 후 실패하더라도 기존 상태와 request 기준으로 조정한다. 자동 물리 삭제나 새 복구 Queue를 만들지 않는다.

## 12. 변경·검토 이력 및 범위 제한

- 본 문서는 20_3의 신규 추가 문서다.
- 기존 소스 코드, 테스트 파일, 다른 방 소유 문서, Firebase 설정, Firestore 운영 데이터, Security Rules, 사용자 계정은 변경하지 않는다.
- Firebase 실제 인증 연동, Emulator/테스트 실행, 실계정 생성·변경, Production 배포 및 PR 병합은 수행하지 않는다.
- BMN-TC-001~084 및 Test Matrix를 변경하지 않는다.
- 기존 9개 최상위 데이터 영역, Entity, 관계, DB v2.4 논리 구조를 변경하지 않는다.
- 이 문서의 어댑터 책임과 완료 조건은 구현 준비 계약이다. 물리 API·DTO·Collection·field path를 추가 승인한 것이 아니다.

**20_3 최종 판정: LOGICAL CONTRACT READY / IMPLEMENTATION PARTIAL.** 인증과 보호 데이터 접근의 경계, Lifecycle별 처리, 기존 Auth Core의 현재 범위, Adapter 책임 및 실패 처리 기준은 구현 준비 문서로 정리했다. PENDING_ACTIVATION 보호 데이터 접근 범위와 기존 물리 DB/Audit/Rules 근거는 총괄·설계 담당의 후속 결정이 필요하다.
