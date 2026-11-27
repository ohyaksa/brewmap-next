# BM-02-REPO-DB-AUDIT-ADDENDUM-20261127-004 v0.1
## Firebase Authentication 초기 연결 코드 추가 확인 및 Firestore 상태 구분

- 지시번호: `BM-00-EXEC-20261127-02-003`
- 선행 실사 문서: [BM-02-REPO-DB-AUDIT-20261127-v0.1.md](./BM-02-REPO-DB-AUDIT-20261127-v0.1.md)
- Repository: `ohyaksa/brewmap-next`
- 작업 브랜치: `feat/02-db-repository-audit-20261127`
- 기준 Commit: `e0ff138136ecdc654e2b3022128792911cf4cc25`
- 작성일: 2026-11-27 KST
- 상태: **AUTH SDK INITIALIZATION FOUND / FIRESTORE DATA ACCESS NOT FOUND / LIVE FIREBASE INSPECTION NOT RUN**
- 문서 효력: 기존 v0.1 정적 실사에 대한 보완 증거. 기존 문서·설계·코드·설정을 변경하거나 새로운 물리 DB 구조를 승인하지 않는다.

---

## 1. 보완 사유와 기존 문서의 보존

기존 v0.1 실사 후 저장소의 별도 기초 브랜치 `dev/slice1-foundation-20261126`를 다시 확인했다. 이 브랜치에는 Firebase Web SDK 초기화와 Firebase Authentication 로그인 코드가 존재한다.

따라서 현재 저장소 상태를 “Firebase SDK 코드가 전혀 없음”으로 표현해서는 안 된다. 확인된 상태를 다음과 같이 분리한다.

1. Firebase Hosting 초기 설정: `main`에서 확인.
2. Firebase Authentication 초기 연결: `dev/slice1-foundation-20261126`에서 확인.
3. Firestore 앱 데이터 접근 계층(CRUD/Repository): 조사한 브랜치에서 확인되지 않음.
4. Firebase Console의 실제 Database 및 Rules/Indexes: 이 세션에서 직접 조회하지 못해 미확인.

기존 v0.1 파일은 수정하지 않고 본 보완 문서를 별도 파일로 추가한다.

## 2. 조사 대상 및 확인 증거

| 브랜치 | 파일 | 확인한 내용 | 판정 범위 |
|---|---|---|---|
| `main` | `README.md` | Firebase Auth, Cloud Firestore, Project ID `brewmap-next`, Firestore `(default)`, 리전 `asia-northeast3` 선언 | 저장소 문서의 설정 기록 |
| `main` | `.firebaserc` | default project가 `brewmap-next` | Firebase CLI 프로젝트 별칭 |
| `main` | `firebase.json` | Hosting 설정만 정의 | GitHub 배포 설정 |
| `main` | `public/index.html` | Firebase Hosting 기본 템플릿; Auth/Firestore 호환 SDK 스크립트와 일반 안내 예제 포함 | SDK 로더 템플릿이며 실제 CRUD 구현은 아님 |
| `dev/slice1-foundation-20261126` | `public/firebase-config.js` | Firebase Web App 설정 객체와 projectId가 포함됨 | 웹 앱 설정 파일 존재 |
| `dev/slice1-foundation-20261126` | `public/app.js` | Firebase App 초기화, `getAuth`, `signInWithEmailAndPassword` 호출 | Firebase Authentication 초기 연결 코드 |
| `dev/slice1-foundation-20261126` | `tools/auth-provisioning/package.json` | `firebase-admin` 의존성 | Admin SDK 패키지 선언 |
| `dev/slice1-foundation-20261126` | `tools/auth-provisioning/README.md` | 1회성 Master Auth 계정 생성 절차와 제한 | Firebase Authentication 계정 생성 도구 문서 |
| `feat/d05-admin-provisioning-slice1` | `public/app.js` | Firebase/Auth/DB 저장을 연결하지 않은 UI 전용 셸 | 해당 브랜치의 UI 구현 상태 |
| `feat/d05-admin-provisioning-slice1` | `tools/provisioning/src/auth-service.js`, `provisioning-service.js` 등 | 주입형(provider-independent) 인증·프로비저닝 코어 | 구체 Firebase 영속 어댑터가 아님 |

## 3. Firebase Authentication 코드의 실제 범위

### 3.1 Web SDK 로그인

`dev/slice1-foundation-20261126/public/app.js`에서 확인한 동작:

- Firebase App을 초기화한다.
- Firebase Authentication 인스턴스를 생성한다.
- 관리자 모드에서 이메일/비밀번호 로그인 함수를 호출한다.
- 일반 사용자 ID 로그인은 승인된 가상 이메일 별칭 규칙 연결 전까지 사용할 수 없도록 차단한다.
- 관리자 로그인 성공 후에도 관리자 권한 검증은 연결되지 않았고 Firestore 데이터 접근은 허용되지 않는다고 화면에 명시한다.

따라서 이는 **Firebase Authentication 초기 연결 코드**의 근거다. Master 권한 부여, USER_ACCOUNT/IdentityCrosswalk 조회, 사용자별 보호 데이터 접근이 완성되었다는 증거는 아니다.

### 3.2 Admin SDK 프로비저닝 도구

`tools/auth-provisioning`은 `firebase-admin`을 사용하는 별도 로컬 운영자 도구다. README상 작업 범위는 Firebase Authentication 사용자 1명 생성이며, 다음 작업은 하지 않는다고 명시되어 있다.

- 앱 수준 Master 권한 부여
- Custom Claims 설정
- Firestore 문서 생성
- IdentityCrosswalk 생성

서비스 계정 키는 저장소 외부에 보관하도록 문서화되어 있다. 이번 실사에서는 해당 스크립트를 실행하거나 Firebase 계정 데이터를 조회하지 않았다.

### 3.3 D-05 프로비저닝 코어와의 구분

`feat/d05-admin-provisioning-slice1`의 `tools/provisioning/src`는 Auth, account state, audit, Crosswalk 등의 어댑터를 주입받는 provider-independent core다.

확인한 소스 주석과 계약은 Firebase SDK, 실제 account-state reader, IdentityCrosswalk persistence, Audit writer가 구체 구현으로 포함되지 않았음을 밝힌다. 따라서 이 코드는 실제 Firestore 영속 계층을 구현한 것으로 볼 수 없다.

## 4. Firestore 데이터 접근 구현 상태

조사한 저장소 트리와 관련 소스에서 다음 구현을 확인하지 못했다.

- Firestore 컬렉션/문서를 대상으로 하는 앱 CRUD
- BeanMaster, CoffeeLot, VendorProduct, PurchaseRecord, RoastBatch Repository
- Recipe/RecipeVersion 저장·조회
- BrewSession 및 중첩 Snapshot 저장·조회
- CoffeeNote 및 BrewSession 연결 저장·조회
- USER_ACCOUNT 및 IdentityCrosswalk Firestore Reader/Writer
- D-05 Audit 영속 Writer
- 사용자별 소유권 확인을 수행하는 Firestore access guard
- Firestore Security Rules 파일
- Firestore composite indexes 파일

주의: `main/public/index.html`이 Firebase Firestore SDK 스크립트를 불러오고 주석 예제를 포함하는 것은 실제 컬렉션 접근 또는 데이터 저장 구현을 의미하지 않는다. `firebase.json`도 Hosting 설정만 정의한다.

## 5. 논리 설계와 물리 구조 정합성

이번 보완으로 물리 구조가 새로 확인된 것은 없다.

- BM-SDB Schema v1.1.0은 표준 JSON Schema 문서이며 그 collection property 명칭을 Firestore 경로로 간주할 근거는 없다.
- DB v2.4는 9개 논리 영역 및 Entity 관계를 상세화한 설계 제안서이며 원문 상태는 00 총괄 최종 승인 대기다.
- v2.4의 필드명·관계·records 키를 현재 Firestore 컬렉션/문서 경로로 단정하지 않는다.
- D-05의 UID → IdentityCrosswalk → owner_user_id → USER_ACCOUNT도 현재 확인된 물리 경로가 아니라 논리 계약이다.
- v2.4와 BM-SDB v1.1.0 간 Session ID, target discriminator, Recipe reference, Plan Snapshot 및 Blend 구조 차이는 자동 alias·변환하지 않는다.

실제 Firestore 컬렉션·문서·필드·인덱스·Rules의 존재 여부는 Firebase Console 읽기 증거를 확보하기 전까지 **UNKNOWN / NOT VERIFIED**다.

## 6. 테스트 및 실행 상태

| 항목 | 상태 |
|---|---|
| GitHub branch/tree 및 파일 정적 조사 | DONE |
| Firebase Web SDK 초기화 및 Auth 호출 소스 확인 | DONE |
| Admin SDK Auth provisioning 문서 확인 | DONE |
| Firestore CRUD / Repository 실행 | NOT RUN |
| Firebase Authentication 실제 로그인 | NOT RUN |
| Master 권한 검증 | NOT RUN |
| Firebase Console Project/Firestore 읽기 | NOT RUN |
| 실제 Collection/Document/Field 조사 | NOT RUN |
| Security Rules / Indexes 현재 배포본 조사 | NOT RUN |
| Firestore Emulator | NOT RUN |
| USER_ACCOUNT / IdentityCrosswalk/Audit 영속성 | NOT RUN |
| Owner isolation / 참조 무결성 테스트 | NOT RUN |
| Migration / Backup / Restore | NOT RUN |
| 운영 DB write / migration / Rules 배포 | NOT RUN — 본 지시의 금지 범위 |

## 7. 보완 결론 및 다음 선행조건

**현재 판정:**
- Firebase Authentication 초기 연결 코드: **FOUND**
- Firebase Authentication 실제 런타임 동작: **NOT RUN**
- 관리자/사용자 권한 및 소유권 검증: **구현 완료 증거 없음**
- Firestore 애플리케이션 데이터 접근 계층: **NOT FOUND**
- 실제 Firestore 물리 구조: **UNKNOWN / NOT VERIFIED**

다음 단계는 실제 Firebase 프로젝트에 대한 읽기 전용 접근을 확보한 뒤 Project ID, Database ID/region, 실제 컬렉션·문서 구조, Rules 및 Indexes를 증거로 확인하는 것이다. 이때 운영 데이터는 읽기 전용으로 다루고, 개인정보·비밀정보는 산출물에 복제하지 않는다.

읽기 증거를 확보하기 전에는 Firestore 경로를 임의로 만들거나 CRUD/Rules 코드를 작성하지 않는다. 물리 구조 조사 후 BM-SDB v1.1.0 및 DB v2.4와의 매핑 차이를 다시 표로 작성하고, 구현 가능한 독립 단위 테스트 및 validator부터 제안한다.

## 8. 변경 범위

- 기존 v0.1 실사 문서 수정 없음.
- 기존 BM-SDB Schema v1.1.0 및 DB v2.4 수정 없음.
- 기존 9개 논리 영역 및 Entity 의미 변경 없음.
- 기존 애플리케이션 코드·Firebase 설정·운영 DB 변경 없음.
- Security Rules / Indexes 변경 및 배포 없음.
- 다른 방 소유 파일 변경 없음.
- PR 병합 및 운영 배포 없음.

문서 종료.
