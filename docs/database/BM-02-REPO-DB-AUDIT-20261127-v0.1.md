# BM-02-REPO-DB-AUDIT-20261127-003 v0.1
## BrewMap Next GitHub DB 설계·구현 및 Firebase 연동 상태 실사

- 지시번호: `BM-00-EXEC-20261127-02-003`
- 선행 지시: `BM-00-EXEC-20261127-GITHUB-MAX`, `BM-00-EXEC-20261127-02-002`
- 담당: 02 데이터베이스 및 기능 설계
- 작성일: 2026-11-27 KST
- Repository: `ohyaksa/brewmap-next`
- 작업 브랜치: `feat/02-db-repository-audit-20261127`
- 기준 Commit: `e615868ed37f0c16eb5ba1c2daf223cfff0492aa`
- 상태: **REPOSITORY STATIC AUDIT COMPLETE / FIREBASE LIVE INSPECTION BLOCKED / DB IMPLEMENTATION NOT STARTED**
- 효력: 기존 설계·코드·설정의 정적 실사 보고서. 새로운 DB Entity/Collection/Field/Enum/API/물리 경로 또는 Firebase 도입을 승인하지 않는다.

---

## 0. 요약 판정

### 확인된 사실

1. GitHub 기본 브랜치 `main`의 저장소 트리는 7개 경로뿐이며, Firebase Hosting 초기 화면과 Hosting 설정이 존재한다.
2. `README.md`에는 Firebase 프로젝트 `brewmap-next`, Cloud Firestore `(default)`, 리전 `asia-northeast3` 및 Firebase 프로젝트/Firestore 생성 완료가 기재되어 있다. `.firebaserc`의 default project도 `brewmap-next`다.
3. 그러나 `firebase.json`은 Hosting 설정만 포함한다. Firestore Rules·Indexes·Functions 설정은 없다. GitHub에서 `firestore.rules`, `firestore.indexes.json`, Firestore 접근 계층 및 Firestore SDK 사용 코드를 확인하지 못했다.
4. 현재 기능 브랜치의 `public/app.js`는 저장 미연결 UI 셸이다. Firebase, Firestore, localStorage, IndexedDB 및 네트워크 저장 호출이 없다. Beans/Recipes/Brew/BrewLog/BrewLink/BrewVault는 저장/API 미연결 상태를 표시한다.
5. `tools/brewiq`는 별도 Node.js 계산 유틸리티이며 BrewMap 앱 또는 저장 계층에 연결되지 않는다.
6. `tools/provisioning`은 provider-independent Auth/Provisioning core와 Mock 기반 테스트 소스다. Firebase Auth/Firestore Adapter, USER_ACCOUNT Reader, IdentityCrosswalk persistence, Audit Writer는 없다.
7. 기존 BM-SDB Schema v1.1.0은 30개 collection 속성을 정의하며, 그중 25개가 root required 목록에 포함된다. DB v2.4의 9개 최상위 논리 영역과 동일한 계층이 아니다.
8. 실제 Firebase Console/Firestore 프로젝트의 존재·활성 상태·실제 컬렉션/문서/필드/Rules/Indexes는 현재 연결된 Firebase 계정으로 읽기 검증하지 못했다.

**종합 판정:** 저장소 문서에는 Firebase 프로젝트와 Firestore 생성 완료가 기록되어 있으나, 현재 GitHub 소스에는 애플리케이션의 Firestore 연동 구현이 없다. 실제 Firebase Console 데이터 구조는 미확인이다. 현 시점에서 물리 DB 코드 구현을 진행하면 Collection/Document 경로와 field mapping을 추정하게 되므로 시작하지 않는다. 이는 작업 거부가 아니라 기존 구조·데이터 보존 원칙을 지키기 위한 선행 근거 부족 판정이다.

---

## 1. 조사 대상 및 저장소 상태

### 1.1 Repository / Branch

| 항목 | 확인값 |
|---|---|
| Repository | `ohyaksa/brewmap-next` |
| Visibility | Private |
| Default branch | `main` |
| main HEAD | `2a574f1a3e224a85fd1f93999a8d7af4dd925644` |
| D-05/독립 작업 브랜치 | `feat/d05-admin-provisioning-slice1` |
| 해당 브랜치 HEAD 확인값 | `241640f4a195b912789900be872996545856eb81` |
| PR #1 | Draft / Open / Unmerged |
| PR #1 head | `feat/d05-admin-provisioning-slice1` |
| PR #1 변경 현황 조회 | 57 commits, 27 changed files (조회 시점) |

02 독립 산출물은 별도 브랜치에서 관리한다.
- `feat/02-db-contracts-slice1`: DB Slice 1 논리 계약서
- `feat/02-d05-physical-evidence-20261127`: D-05 물리 근거 확인 보고서
- `feat/02-db-repository-audit-20261127`: 본 저장소 실사 보고서

위 02 브랜치들은 조사 시점에 main 또는 PR #1에 병합되지 않았다. 기존 PR #1 상태를 변경하지 않았다.

### 1.2 main 브랜치 파일 트리

정적 Tree 조회에서 확인한 7개 경로:

- `.firebaserc`
- `.gitignore`
- `README.md`
- `firebase.json`
- `public/`
- `public/404.html`
- `public/index.html`

main에는 애플리케이션 DB 접근 계층, Firestore Rules/Indexes, 도메인 CRUD 코드가 없다.

### 1.3 기능 브랜치의 주요 파일

- `public/index.html`
- `public/app.js`
- `public/styles.css`
- `tools/brewiq/recipe-scaling.js`
- `tools/brewiq/test/recipe-scaling.test.js`
- `tools/provisioning/src/auth-service.js`
- `tools/provisioning/src/identity.js`
- `tools/provisioning/src/provisioning-service.js`
- `tools/provisioning/src/provisioning-state.js`
- `tools/provisioning/test/*`
- `docs/uiux/BM-NEXT-04-UI-UX-INDEPENDENT-DELIVERY-20261127-v0.1.md`
- `docs/development/BM-NEXT-05-INDEPENDENT-IMPLEMENTATION-20261127-v0.1.md`
- `docs/testing/BM-NEXT-06-INDEPENDENT-TEST-REPORT-20261127-v0.1.md`
- `tools/provisioning/BM-20-D05-AUTHORIZATION-BOUNDARY-20261127-001.md`
- `tools/provisioning/BM-20-D05-INDEPENDENT-REVIEW-20261127-001.md`

---

## 2. Firebase 프로젝트 및 DB 연동 확인

### 2.1 GitHub에서 확인된 선언·설정

| 파일 | 실제 내용 | 증거가 되는 범위 |
|---|---|---|
| `README.md` | Project ID `brewmap-next`; Firestore `(default)`; Region `asia-northeast3`; Firebase project 및 Cloud Firestore 생성 완료라고 기재 | 저장소 관리 문서의 선언 |
| `.firebaserc` | `projects.default = brewmap-next` | Firebase CLI 기본 project alias 설정 |
| `firebase.json` | `hosting.public=public`, ignore 목록 | Hosting 배포 설정만 확인 |
| `public/index.html` | 앱 셸 HTML, `styles.css` 및 `app.js` 로드 | Firebase SDK 초기화·Firestore 호출 없음 |
| `public/app.js` | UI 렌더, BrewIQ 비례 질량 계산, BrewMotion 경과 타이머 | 데이터 저장·조회 호출 없음 |

### 2.2 현재 확인되지 않은 Firebase 항목

| 항목 | GitHub 정적 조사 | Firebase Console 실사 |
|---|---|---|
| Firebase Project ID 선언 | `brewmap-next` 확인 | 프로젝트 접근·실재 여부 미검증 |
| Cloud Firestore (default) 생성 | README에 생성 완료 기록 | 실제 Database 상태·리전 미검증 |
| Firestore 실제 Collection/Document | 코드/설정에서 확인되지 않음 | 미확인 |
| 실제 field / index | 확인되지 않음 | 미확인 |
| Security Rules 원본 | 저장소 파일 없음 | 미확인 |
| Firestore Indexes 원본 | 저장소 파일 없음 | 미확인 |
| Firebase Auth 실제 Provider 설정 | 선언은 README에 존재 | 실제 Provider 활성화 여부 미검증 |
| Firebase Auth SDK Adapter | 현재 앱 코드에서 확인되지 않음 | 미확인 |
| Cloud Functions | 설정·소스에서 확인되지 않음 | 미확인 |
| Emulator 설정 및 실행 | `firebase.json`에 emulator 설정 없음 | 실행 미확인 |
| 운영 데이터 | 저장소에 포함되지 않음 | 조회하지 않음 |

**해석:** README와 `.firebaserc`는 프로젝트 식별 및 초기 설정의 근거지만, 실제 Console의 Database/Provider/Rules 상태나 현재 운영 Collection의 존재를 증명하지 않는다. `firebase.json`에 Firestore 설정이 없다는 사실도 외부 Console의 Firestore Database가 존재하지 않는다는 증거는 아니다.

### 2.3 직접 Console 실사가 보류된 이유

이번 작업 환경에는 현재 연결된 Firebase 프로젝트를 읽을 수 있는 Firebase 계정 도구가 연결되어 있지 않다. Firebase 통합은 연결 가능 상태로 확인되었으나 아직 사용자의 계정 연결이 완료되지 않았다.

따라서 다음 작업은 보류한다.
- Firebase 프로젝트 및 Firestore Database 목록 조회
- Database region / mode / database ID 확인
- Collection/document 구조 및 field 목록 읽기
- Rules 및 Indexes의 현재 배포본 읽기
- Firebase Auth Provider 설정 읽기

Firebase 통합 연결 후에도 우선 읽기 전용으로 조사한다. 운영 데이터 쓰기·삭제·Rules 배포는 별도 승인을 요구한다.

---

## 3. 현재 코드와 DB 업무 기능의 일치 여부

### 3.1 기능별 상태

| 도메인/기능 | 현재 GitHub 코드 | DB 저장/조회 | 02 판정 |
|---|---|---|---|
| BeanMaster | 화면 모듈·설명만 있음 | 없음 | 미구현 |
| CoffeeLot | 화면 설명에서 BeanMaster와 구매 LOT 분리 개념만 표시 | 없음 | 미구현 |
| VendorProduct | 앱 화면/CRUD 없음 | 없음 | 미구현 |
| PurchaseRecord | 앱 화면/CRUD 없음 | 없음 | 미구현 |
| RoastBatch | 앱 화면/CRUD 없음 | 없음 | 미구현 |
| Recipe | UI는 구현 대기 상태 | 없음 | 미구현 |
| RecipeVersion | UI 설명 및 03 계약 문서에만 존재 | 없음 | 미구현 |
| BrewInputSnapshot | UI/DB 저장 없음 | 없음 | 미구현 |
| BrewSession / BrewLog | UI는 구현 대기 상태 | 없음 | 미구현 |
| ActualBrewResult | UI/DB 저장 없음 | 없음 | 미구현 |
| CoffeeNote / SensoryResult | UI는 기록 연결 설명만 존재 | 없음 | 미구현 |
| BrewIQ | UI와 독립 Node 계산 유틸 존재 | 저장 없음 | 계산 Preview만 구현 |
| BrewMotion | 브라우저 메모리 기반 elapsed timer | 저장 없음 | 일시적 UI 동작 |
| BrewLink | 관계 탐색 메뉴만 있음 | 조회 없음 | 미구현 |
| BrewVault | 백업·복구 안내 화면만 있음 | 없음 | 미구현 |
| Auth / USER_ACCOUNT / Crosswalk | provider-independent core 및 Mock tests | Firebase persistence 없음 | 부분 구현 |

### 3.2 현재 public/app.js의 데이터 관련 동작

- Beans/Recipes/Brew/BrewLog/BrewLink/BrewVault: 구현 대기 화면.
- BrewIQ: 입력된 원두량·접촉수량·바이패스 수량의 비례 변환 Preview.
- BrewMotion: 시작/일시정지/초기화 가능한 경과 시간 타이머.
- 화면 상태 표기: 저장 미연결.
- 실제 DB 저장·조회·수정·삭제: 없음.
- localStorage / sessionStorage / IndexedDB: 없음.
- Firebase Auth / Firestore SDK 호출: 없음.
- 네트워크 fetch 호출: 없음.

### 3.3 현재 독립 모듈의 DB 경계

**BrewIQ**
- `tools/brewiq/recipe-scaling.js`는 순수 계산 모듈이다.
- Recipe, RecipeVersion, BrewInputSnapshot, BrewSession, PredictionSnapshot 또는 RecommendationSnapshot을 생성·저장하지 않는다.
- DB 접근 계층과 무관하다.

**Auth / Provisioning**
- `tools/provisioning/src/auth-service.js`는 주입된 Auth/AccountState/Audit adapter를 호출하는 provider-independent core다.
- 실제 Firebase Auth adapter, Firestore USER_ACCOUNT reader, Crosswalk persistence, Audit writer는 없다.
- 20_3 검토도 이 상태를 LOGICAL CONTRACT READY / PHYSICAL ADAPTERS NOT IMPLEMENTED로 판정했다.

---

## 4. BM-SDB Schema v1.1.0 및 DB v2.4 대조

### 4.1 BM-SDB v1.1.0 구조

기존 Library 원본 정적 대조 기록에 따른 값:
- Root required: 6개 key.
- `collections.properties`: 총 30개 array collection 정의.
- `collections.required`: 25개.
- 추가 5개 optional collection property: `parameter_definitions`, `extraction_measurements`, `brew_environment_snapshots`, `recipe_import_batches`, `recipe_search_snapshots`.

기존 정적 대조 자료:
- `BM-02-00-20261112-001 v1.0_R2-fullcheck.txt`
- 판정 결과 39개 항목: CONFIRMED 16, DISCREPANCY 14, NEEDS_EVIDENCE 8, NOT_APPLICABLE 1.
- 이 보고서는 기존 검토 결과를 새 승인으로 승격하지 않는다. 기존 D-ID는 OPEN 유지다.

### 4.2 DB v2.4의 9개 최상위 영역

1. Bean Master
2. Purchase Records
3. Coffee Notes
4. Recipe
5. Tasting Records
6. Reference Profiles
7. Sources
8. Blend Profiles
9. Blend Components

공통 지원 Entity인 ReferenceDictionary, LegacyIdMapping, BackupManifest는 9개 영역 수에 포함하지 않는다. BlendSnapshot 및 PredictionSnapshot은 BrewSession 내부 중첩 객체 원칙을 유지한다.

### 4.3 v2.4와 BM-SDB v1.1.0의 중요 shape 차이

| 비교 대상 | DB v2.4 | BM-SDB v1.1.0 | 구현 처리 |
|---|---|---|---|
| Session ID | `session_id` | `brew_session_id` | 자동 alias 금지 |
| Target discriminator | `brew_target_type: single_bean / vendor_blend / blend` | `brew_type: single / blend` | vendor_blend 구분 손실, 자동 enum 변환 금지 |
| Recipe reference | `recipe_id`, `recipe_version` | `recipe_version_id`, `plan_snapshot.recipe_version_ref` | 서로 다른 참조 경로; 동일성·권위 미결 |
| Plan snapshot | `brew_setup_snapshot` | `plan_snapshot` | 구조 자동 치환 금지 |
| Blend parent reference | `blend_family_id`, `blend_profile_id` | `blend_profile_version_id`, parent `blend_profile_family_id` | 의미별 mapping 필요 |
| BlendSnapshot | v2.4 상세 논리 구조 및 target 조건 | `plan_snapshot.blend_snapshot`은 optional nullable generic object; conditional rule 없음 | 별도 domain rule과 JSON Schema rule 구분 |
| BlendComponent | v2.4 독립 관계 Entity | v1.1.0 `BlendProfileVersion.components[]` 내부 배열 | 서로 다른 Entity shape, 합치지 않음 |

### 4.4 기존 정적 교차검토의 미결 사항

기존 R2 fullcheck의 DISCREPANCY/NEEDS_EVIDENCE 및 D-01~D-43 OPEN 항목을 보존한다. 특히:
- RecipeVersion의 Required/Type/Field matrix 보완.
- BrewSession plan/actual 구조와 nullable 차이.
- BlendSnapshot 3개 경로 구분.
- `brew_target_type`과 `brew_type`의 version mapping.
- RecipeVersion 참조 authority / identity consistency.
- Flow Scalar/Range/Time-series 전용 Schema path 부재.
- 예상 출력량·실측·예측·근거 metadata mapping 미결.

02는 위 항목을 새로 승인하거나 임의 매핑하지 않는다.

---

## 5. 02 데이터 계약 및 기존 구현의 정합성

### 5.1 기존 02 Slice 1 계약의 보존 경계

`BM-02-DATA-CONTRACTS-20261127-001 v0.1`은 Working Draft다.
- DB v2.4 / BM-SDB v1.1.0 / 기존 9개 영역을 변경하지 않는다.
- 논리 필드명은 실제 Firestore field name이 아니다.
- Firebase 및 IndexedDB 채택·도입 보류 상태를 명시한다.
- 신규 Firestore Collection/Document, IndexedDB Object Store를 정의하지 않는다.
- 사용자 소유권은 owner_user_id 기준으로 논리화하되 실제 물리 저장은 미정이다.
- Manual Start와 BrewInputSnapshot 저장은 별도 승인된 흐름을 전제로 한다.

### 5.2 새 02-003 지시와의 우선순위

02-003은 02의 GitHub DB 설계서 관리, Firebase 조사·설계, DB 코드 구현 참여 권한을 확대한다. 그러나 다음 기존 제한을 자동 해제하지 않는다.
- DB v2.4 / BM-SDB v1.1.0 기준선 보존.
- 물리 경로·필드·Enum 임의 생성 금지.
- 운영 DB 쓰기·마이그레이션·Rules 배포 금지.
- 다른 방 소유 파일의 무협의 수정 금지.
- 기존 02 Slice 1 계약의 Firebase 도입 보류는 실제 물리 근거 및 총괄 결정 없이 해제하지 않는다.

따라서 지금은 조사·설계 정합성 검토는 진행 가능하지만, 실제 Firestore CRUD/Adapter 코드는 물리 경로와 사용 승인 근거가 확인되기 전까지 착수하지 않는다.

---

## 6. 데이터 접근 계층 및 코드 구현 준비 판정

### 6.1 지금 바로 구현하지 않은 이유

아래 핵심 선행조건이 없다.

1. 실제 Firebase Project/Firestore DB에 대한 읽기 접근 및 현 상태 증거.
2. 승인된 실제 Collection/Document 경로와 field mapping.
3. DB v2.4와 BM-SDB v1.1.0 사이의 적용 버전/매핑 결정.
4. owner_user_id를 신뢰 경계에서 도출하는 실제 Auth/Crosswalk/Lifecycle adapter 계약.
5. Firestore Rules 및 인덱스의 현재 상태.
6. 데이터 이전 시 원본 백업과 복구 가능성 확인.

이 조건 없이 Repository, CRUD, Rules, Index를 구현하면 신규 물리 구조를 임의 생성하거나 기존 데이터와 충돌할 위험이 있다.

### 6.2 선행조건 확보 후 가능한 개발 항목

- 승인된 스키마 기반 데이터 validation module.
- BeanMaster/CoffeeLot/PurchaseRecord/Recipe/RecipeVersion/BrewSession/CoffeeNote Repository.
- owner-scoped read/write guard.
- 참조 무결성 및 parent-child owner consistency validator.
- RecipeVersion / BrewInputSnapshot / BrewSession immutable commit guard.
- Firestore emulator 기반 저장·조회·권한 테스트.
- Legacy localStorage/CSV import-export adapter와 migration dry-run.
- backup manifest / restore verification.

위 항목은 향후 작업 후보이며 현재 API, Collection, 필드 경로를 승인하는 문서가 아니다.

---

## 7. 협업 및 후속 검토 요청 (독립 실사 이후)

본 보고서는 각 방의 독립 작업 단계에서 수행한 DB 관점 조사다. 00_9의 상호 검토 개시 지시 전까지 다른 방 소유 파일을 수정하지 않는다.

| 담당 | DB 관점 협의 대상 |
|---|---|
| 03 | BrewIQ 입력/출력 Snapshot의 논리 identity, Recipe scaling 결과와 PredictionSnapshot 구분 |
| 04 | 화면 입력·표시 필드와 논리 Entity mapping; UI label과 실제 DB field name 분리 |
| 05 | DB access boundary, adapter ownership, Firebase configuration 및 공통 코드 변경 범위 |
| 06 | 저장·조회·참조 무결성·owner isolation·immutable snapshot 테스트 항목; 공식 Test ID 추가는 00 승인 필요 |
| 20_3 | Auth UID → 기존 IdentityCrosswalk → owner_user_id → USER_ACCOUNT; 실제 물리 mapping 승인 전 Adapter 구현 금지 |

---

## 8. 현재 테스트 및 실행 상태

| 항목 | 상태 | 근거 |
|---|---|---|
| GitHub tree/file static inspection | DONE | GitHub 원격 파일 및 tree read |
| BM-SDB v1.1.0 static review | DONE | Library 원본 인덱스 및 기존 R2 fullcheck 대조 |
| DB v2.4 9-area review | DONE | Library 원본 설계서 대조 |
| GitHub app DB access static scan | DONE | app.js, index.html, config, provisioning/BrewIQ files |
| Firebase Console project read | NOT RUN | Firebase account connection not established |
| Firestore collection/document read | NOT RUN | 실제 프로젝트 조회 접근 없음 |
| Firestore Rules/Indexes inspection | NOT RUN | Console 및 source files 미확보 |
| Firestore Emulator | NOT RUN | 설정/실행 없음 |
| DB CRUD tests | NOT RUN | CRUD 미구현 |
| Owner-isolation tests | NOT RUN | 실제 access layer/rules 미구현 |
| Migration/backup/restore tests | NOT RUN | 구현 및 승인 전 |
| Production data writes | NOT RUN / PROHIBITED | 금지 범위 |

06의 기존 Node unit test PASS는 별도 패키지 테스트 결과이며, Firestore/DB 통합 테스트 PASS를 뜻하지 않는다.

---

## 9. 02 자체 결정 및 요청

### 9.1 02가 완료한 것

- Repository main 및 기능 브랜치 구조 조사.
- Firebase 선언/설정 파일과 앱 코드의 실제 차이 확인.
- DB 관련 코드 존재 여부와 각 모듈의 persistence boundary 확인.
- BM-SDB v1.1.0 30 declared / 25 required collection 구조 재확인.
- DB v2.4 9개 영역과 v1.1.0 구조의 차이 정리.
- 기존 02 Slice 1 계약과 02-003 지시의 적용 범위·제한 정리.
- 안전한 후속 구현 선결조건 및 방별 협의 항목 정리.

### 9.2 추가로 필요한 것

1. Firebase 통합을 사용자 계정에 연결하여 실제 프로젝트를 읽기 전용으로 조사할 수 있어야 한다.
2. Firebase Console에서 Project `brewmap-next`의 Firestore DB 및 Rules/Indexes 현황을 확인해야 한다.
3. 기존 Collection/Document 구조가 있으면 개인정보·비밀정보를 제외한 구조 증거를 확보해야 한다.
4. 00_9는 Firebase 도입 보류 상태를 유지할지, 기존 프로젝트 조사 결과를 바탕으로 테스트 환경부터 승인할지 결정해야 한다.
5. DB v2.4와 BM-SDB v1.1.0 간 실제 적용 기준 및 version mapping의 우선순위를 결정해야 한다.

### 9.3 요청 승인 사항

- 운영 Firebase/Firestore 읽기 접근은 조사 범위로만 사용하고, 운영 쓰기·삭제·마이그레이션은 별도 승인.
- 테스트 전용 Firebase project 또는 Emulator를 사용할 수 있는지 00_9 결정.
- DB v2.4와 BM-SDB v1.1.0의 적용 관계에 대한 총괄 판단.
- 상호 검토 단계가 시작되면 03/04/05/06/20_3와 DB 관점 계약 검토 수행.

---

## 10. 변경 이력 및 보호 사항

- 본 문서는 신규 Markdown 문서다.
- 기존 소스 코드 수정 없음.
- 기존 BM-SDB Schema v1.1.0 및 DB v2.4 원본 수정 없음.
- 기존 9개 데이터 영역 변경 없음.
- Firebase 운영 DB 변경 없음.
- Security Rules / Indexes 변경 없음.
- PR #1 상태 변경·병합 없음.
- 기존 BMN-TC-001~084 및 Test Matrix 변경 없음.
- 테스트를 실행하지 않은 항목은 NOT RUN으로 유지.

문서 종료.
