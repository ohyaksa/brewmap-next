# BM-02-D05-PHYSICAL-EVIDENCE-20261127-002 v0.1
## D-05 물리 데이터 구조 근거 확인 보고서

- 지시번호: `BM-00-EXEC-20261127-02-002`
- 상위 실행 지시: `BM-00-EXEC-20261127-GITHUB-MAX`
- 담당: 02 데이터베이스 및 기능 설계
- 작성일: 2026-11-27 KST
- 저장소: `ohyaksa/brewmap-next`
- 작업 브랜치: `feat/02-d05-physical-evidence-20261127`
- 기준 Commit: `48ad927cc97d3e6d8e1d560b628447e202176eb0`
- 문서 상태: **EVIDENCE REVIEW COMPLETE / PHYSICAL MAPPING NOT CONFIRMED**
- 문서 효력: 기존 승인 문서와 확보된 저장소·Library 원본의 근거 대조 기록. 신규 DB 구조·Enum·필드·경로를 승인하지 않는다.

---

## 0. 핵심 결론

이번 실사에서 다음 사실을 확인했다.

1. **BM-SDB Schema v1.1.0 원본 파일을 Library에서 직접 확인했다.** 파일명은 `BrewMap_Standard_DB_Schema_v1.1.0.json`, 크기 529,903 bytes, JSON Schema Draft 2020-12, SHA-256은 `80a6633aa2886372625d1554cdead3e1c08a18df0b1bf12905c7d99cb0a306db`다. 기존 2026-11-08 전달 패키지 manifest와 일치한다고 기록된 기존 정적 감사 자료도 확인했다. 이번에는 원본 JSON 전체를 Files 인덱스에서 읽고 D-05 관련 속성·컬렉션을 직접 대조했다. 원본 파일 바이트를 다시 내려받아 해시를 재산출한 것은 아니다.
2. BM-SDB v1.1.0의 최상위 필수 구조는 `meta`, `system_definitions`, `collections`, `evaluation_template`, `recipe_disposition_register`, `research_archive`다. `collections` 아래에는 총 30개의 배열형 collection 정의가 있고, 이 중 root `required`에 포함된 항목은 25개다. 이는 DB Design v2.4의 9개 논리 데이터 영역과 동일한 구분 체계가 아니다.
3. BM-SDB v1.1.0 원본에서 `USER_ACCOUNT`, `IdentityCrosswalk`, `account_lifecycle_status`, `INACTIVE` 문자열은 확인되지 않았다. `actors`는 존재하지만 USER_ACCOUNT와 동일하다는 근거는 없다.
4. BM-SDB v1.1.0에는 `audit_events`가 있다. 그러나 정의된 필드와 D-05 PASSWORD_CHANGED 논리 이벤트 필드는 부분적으로만 대응 가능하다. 동일한 필드 의미·물리 경로·append-only writer·재시도 멱등성까지 확정할 근거는 없다.
5. 현재 GitHub의 D-05 개발 브랜치에서도 Firebase Auth/Firestore 계정 상태·Crosswalk·Audit 영속 어댑터와 Security Rules 구현은 확인되지 않았다. 기존 20_3 보고서 역시 같은 구현 공백을 기록한다.

**최종 판정:** USER_ACCOUNT, IdentityCrosswalk, 실제 Lifecycle 저장 Enum 및 Audit 물리 writer는 미확인이다. `audit_events`는 기존 BM-SDB Schema에 정의된 일반 Audit 컬렉션으로 확인되지만, 이를 Firebase/Firestore의 실제 경로로 해석해서는 안 된다. 신규 경로나 Enum을 만들지 않고 기존 근거 제출 또는 총괄 판정을 기다린다.

---

## 1. 확인 범위 및 근거

### 1.1 승인·기준 문서

| 자료 | 확인 목적 | 확인한 사실 및 한계 |
|---|---|---|
| BM-SDB Schema v1.1.0 원본 JSON | 원본 식별, 최상위 구조, 전체 collection 목록, D-05 관련 필드 | Library 원본 파일을 직접 열람. 크기·SHA는 기존 manifest 감사 기록과 대조. 이번 실사에서 raw byte 재해시 미실시 |
| BrewMap 통합 DB 설계 v2.4 수정 2차 | 9개 데이터 영역, 주요 엔터티, 지원 엔터티, 승인 효력 | Library 원본 Markdown 확인. 문서 자체가 상세 설계 제안이며 00번 최종 승인 전 구현 확정값이 아님을 명시 |
| BM-02-D05-ACCOUNT-AUTH-LOGICAL-ADDENDUM-20261127-001 v0.1 | USER_ACCOUNT 논리 필드·Lifecycle 의미·PASSWORD_CHANGED 논리 계약 | Notion 원문 확인. 물리 경로·저장 Enum은 미확정으로 기재 |
| BM-02-D05-LOGICAL-CONTRACT-20261126-001 v0.3 | 기존 비밀번호 변경 및 보안 계약 | Notion 원문 확인. 논리 규칙의 기준으로 사용 |
| BM-02-D05-PHYSICAL-VERIFY-20261127-ALL007 v0.1 | 기존 5개 D-05 물리 미확정 항목 | 기존 실사 보고서 확인. 본 보고서는 기존 결론을 복사하지 않고 Schema 원본과 현재 GitHub 브랜치를 다시 대조 |
| BM-20-D05-AUTHORIZATION-BOUNDARY-20261127-001 | 20_3 인증→사용자 접근 논리 연결 계약 | GitHub 브랜치의 신규 문서 확인. 상태: LOGICAL CONTRACT READY / PHYSICAL ADAPTERS NOT IMPLEMENTED |
| BM-20-D05-INDEPENDENT-REVIEW-20261127-001 | 20_3 독립 코드 검토 | GitHub 문서 확인. Mock 기반 코어와 물리 어댑터 부재를 구분하고 테스트 미실행을 명시 |

### 1.2 실제 열람한 원본 파일 및 저장소 경로

**Library 원본**
- `BrewMap_Standard_DB_Schema_v1.1.0.json`
  - 529,903 bytes
  - 16,163 indexed lines
  - SHA-256: `80a6633aa2886372625d1554cdead3e1c08a18df0b1bf12905c7d99cb0a306db`
  - `$id`: `https://brewmap.local/schema/BrewMap_Standard_DB_Schema_v1.1.0.json`
- `BrewMap_통합_DB_설계_v2.4_수정2_20261031.md`
  - 81,670 bytes
  - 1,130 lines
  - 상태: 상세 설계 제안 완성 / 00번 최종 승인 대기

**GitHub D-05 브랜치**
- Branch: `feat/d05-admin-provisioning-slice1`
- 현재 확인한 Branch HEAD: `241640f4a195b912789900be872996545856eb81`
- 주요 코드 경로:
  - `tools/provisioning/src/auth-service.js`
  - `tools/provisioning/src/identity.js`
  - `tools/provisioning/src/provisioning-service.js`
  - `tools/provisioning/src/provisioning-state.js`
  - `tools/provisioning/test/auth-service.test.js`
  - `tools/provisioning/test/provisioning-service.test.js`
  - `tools/provisioning/test/provisioning.test.js`
- Firebase 설정 파일:
  - `firebase.json`: Hosting 설정만 확인
  - `.firebaserc`: default project 식별값 존재. 운영 데이터나 실제 Firestore 구조의 증거가 아님

현재 GitHub 브랜치에서 Firestore Rules 파일, Firestore 계정 상태 Reader, Crosswalk 영속 Reader/Writer, Audit 영속 Writer, Firebase Auth SDK Adapter는 확인되지 않았다. 이는 해당 저장소와 조사한 브랜치에 대한 판정이며, 외부 Firebase Console이나 별도 저장소의 자료가 존재하지 않는다는 뜻은 아니다.

---

## 2. BM-SDB Schema v1.1.0 원본 및 구조

### 2.1 원본 무결성·버전

| 항목 | 확인값 |
|---|---|
| 파일 | `BrewMap_Standard_DB_Schema_v1.1.0.json` |
| Schema Draft | JSON Schema Draft 2020-12 |
| Schema version | `1.1.0` |
| 파일 크기 | 529,903 bytes |
| 기존 manifest 대조 SHA-256 | `80a6633aa2886372625d1554cdead3e1c08a18df0b1bf12905c7d99cb0a306db` |
| 원본 보관 위치 | 사용자 Library |
| GitHub 저장소 내 원본 파일 | 이번 확인 브랜치에서 확인되지 않음 |
| Candidate v1.1.3 | 공식 v1.1.0 근거로 사용하지 않음 |

기존 2026-11-12 정적 감사 자료는 위 파일 크기·SHA-256이 2026-11-08 전달 패키지의 `SHA256_MANIFEST_PACKAGE.txt`와 일치했다고 기록한다. 이번 작업은 그 기존 기록과 Library 원본의 파일명·크기·Schema 내용을 대조한 것이다. 원본 바이트를 materialize할 수 없어 SHA-256을 다시 계산하지 못했으므로, 본 보고서에서 “이번에 재해시 완료”라고 표현하지 않는다.

### 2.2 최상위 필수 구조

| 경로 | 선언 |
|---|---|
| `/meta` | object |
| `/system_definitions` | object |
| `/collections` | object |
| `/evaluation_template` | 기존 Schema 정의 |
| `/recipe_disposition_register` | 기존 Schema 정의 |
| `/research_archive` | 기존 Schema 정의 |

원본의 root `required`에는 위 6개 key가 선언되어 있다. 각 key의 세부 하위 구조·속성은 원본 JSON의 전체 정의를 기준으로 하며, 본 보고서는 전체 16,163줄을 중복 복사하지 않는다.

### 2.3 `/collections`에 정의된 기존 30개 배열 (25개 Required + 5개 Optional)

1. `actors`
2. `bean_masters`
3. `coffee_lots`
4. `vendors`
5. `vendor_products`
6. `purchase_records`
7. `roast_batches`
8. `brewing_devices`
9. `grinders`
10. `sources`
11. `source_evidence`
12. `brew_guides`
13. `recipes`
14. `recipe_versions`
15. `blend_profile_families`
16. `blend_profile_versions`
17. `brew_sessions`
18. `coffee_notes`
19. `coffee_note_session_links`
20. `tasting_evaluations`
21. `default_value_policies`
22. `recommendation_snapshots`
23. `prediction_snapshots`
24. `audit_events`
25. `backup_manifests`

다음 5개도 `/collections/properties`에 배열로 정의되어 있지만, root `collections.required` 목록에는 포함되지 않는다.

26. `parameter_definitions`
27. `extraction_measurements`
28. `brew_environment_snapshots`
29. `recipe_import_batches`
30. `recipe_search_snapshots`

**중요한 구분:** 이 목록은 BM-SDB JSON Schema의 `collections` 배열 정의다. 실제 Firestore Collection 경로·문서 경로·운영 데이터가 존재한다는 증거가 아니다. DB Design v2.4의 9개 상위 논리 영역과도 직접 일대일 대응하지 않는다.

### 2.4 D-05와 혼동하면 안 되는 `actors`

원본 `/collections/actors/items`는 다음 필드를 정의한다.

| 필드 | 타입 | Required | 원본에서 확인된 의미 범위 |
|---|---|---:|---|
| `actor_id` | string | 예 | Actor 식별자 |
| `actor_type` | string enum: `person`, `organization`, `system` | 예 | Actor 유형 |
| `display_name` | string | 예 | 표시명 |
| `status` | string | 예 | 상태 문자열. 이 위치에서 Lifecycle Enum 목록은 선언되지 않음 |
| `created_at` | date-time string | 예 | 생성 시각 |
| `privacy_settings` | object | 아니오 | 개인정보 설정 |
| `external_identity_ref` | string 또는 null | 아니오 | 외부 식별 참조 |
| `updated_at` | date-time string | 아니오 | 수정 시각 |

`actors`의 `actor_id` 또는 `external_identity_ref`를 USER_ACCOUNT, Auth UID, IdentityCrosswalk 또는 owner_user_id와 동치로 볼 수 있는 승인 근거는 없다. 특히 `status`가 string이라는 사실은 ACTIVE/INACTIVE 등 Lifecycle Enum 값이 정의되었다는 뜻이 아니다.

---

## 3. USER_ACCOUNT 및 account_lifecycle_status

### 3.1 논리 계약으로 확인된 사실

BM-02-D05 계정 인증 부속서에서 다음은 논리 계약으로 확인된다.

- 권위 Entity: 기존 `USER_ACCOUNT`
- 논리 필드명: `account_lifecycle_status`
- 필드 귀속: `USER_ACCOUNT` 내부
- 상태 변경: 관리자 또는 신뢰된 서버 경계
- 클라이언트: 상태 조회 결과 사용은 가능하지만 직접 생성·수정·전이 불가
- 물리 경로·문서 ID·저장 필드명·Rules 참조 경로: 미확정

### 3.2 물리 근거 확인 결과

| 확인 대상 | 결과 |
|---|---|
| BM-SDB v1.1.0의 `USER_ACCOUNT` 정의 | 원본에서 확인되지 않음 |
| BM-SDB v1.1.0의 `account_lifecycle_status` property | 확인되지 않음 |
| DB Design v2.4의 `USER_ACCOUNT` Entity | 확인되지 않음 |
| 현재 GitHub 브랜치의 Firestore USER_ACCOUNT Reader/Writer | 확인되지 않음 |
| 실제 Collection/Document 경로 | 미확인 |
| 실제 문서 식별자 규칙 | 미확인 |
| 실제 저장 필드명 및 자료형 | 미확인 |
| Security Rules의 Lifecycle 참조 경로 | 미확인 |

따라서 논리 필드명 `account_lifecycle_status`를 Firestore 필드로 이미 저장하고 있다고 주장할 수 없다. 기존 `actors.status`에 Lifecycle을 넣는 것도 승인된 매핑 근거가 없으므로 금지한다.

---

## 4. IdentityCrosswalk 물리 구조 및 UID-owner 관계

### 4.1 논리 계약으로 확인된 사실

- Auth Provider UID와 `owner_user_id`는 서로 다른 식별자다.
- 기존 IdentityCrosswalk가 두 식별자를 연결하는 논리적 권위 매핑이다.
- 논리적으로 양방향 1:1 관계를 유지한다.
- 한 UID에 둘 이상의 owner, 한 owner에 둘 이상의 UID가 연결되면 충돌이다.
- Crosswalk 최초 생성·수정·삭제는 일반 사용자 클라이언트가 수행하지 않는다.
- UID → Crosswalk → owner_user_id → USER_ACCOUNT 순으로 소유자를 해석한다.
- 누락·중복·충돌·조회 실패는 fail-closed다.

### 4.2 물리 근거 확인 결과

| 확인 대상 | 결과 |
|---|---|
| BM-SDB v1.1.0의 `IdentityCrosswalk` 정의 | 원본에서 확인되지 않음 |
| DB Design v2.4의 `IdentityCrosswalk` 정의 | 확인되지 않음 |
| GitHub의 Crosswalk service port | `crosswalk.findPair()`, `crosswalk.createImmutablePair()` 호출 계약 확인 |
| GitHub의 Crosswalk Firebase/Firestore Adapter | 확인되지 않음 |
| 실제 Collection/Document 경로 | 미확인 |
| UID 물리 필드명 | 미확인 |
| owner_user_id 물리 필드명 | 미확인 |
| UID→owner 및 owner→UID 원자적 유일성 | 실제 영속 저장 경계 증거 미확인 |
| 실제 Security Rules의 owner 도출·검증 경로 | 미확인 |

`assertCrosswalkPairIsAvailable()`는 조회 결과를 검사하는 애플리케이션 수준 사전 검사다. 이를 Firestore의 원자적 유일성 제약 또는 동시성 안전성 증거로 간주하지 않는다.

---

## 5. 기존 INACTIVE 계열 Enum의 실제 값과 의미

### 5.1 논리 상태와 물리 Enum 구분

D-05 논리 계약에서 확인되는 상태 의미는 다음과 같다.

| 논리 분류/상태 | 논리 의미 | 물리 Enum 확인 |
|---|---|---|
| `ACTIVE` | 정상 활성화 완료 | 미확인 |
| `PENDING_ACTIVATION` | 발급은 진행됐으나 활성화 절차 미완료 | 미확인 |
| `ACTIVATING` | 신뢰된 경계에서 활성화 작업 진행 중 | 미확인 |
| `INACTIVE` | 비활성 계열을 설명하는 분류명 | 실제 저장 Enum이 아님 |
| `UNKNOWN` | 누락·미등록·조회 실패·충돌을 위한 fail-closed 판정 | 저장 Enum으로 확인되지 않음 |

기존 문서의 `SUSPENDED`, `DISABLED`, `DELETION_PENDING`, `DELETED`는 비활성 계열을 설명하는 예시로 기재되어 있다. 기존 저장소에 실제로 존재하는 Enum 값이라고 확인된 것은 아니다.

### 5.2 원본 및 코드 대조 결과

- BM-SDB v1.1.0에서 `INACTIVE`, `SUSPENDED`, `DISABLED`, `DELETION_PENDING`, `DELETED`의 D-05 Lifecycle Enum 정의를 확인하지 못했다.
- `actors.status`는 string이며 허용값 Enum이 선언되지 않았다.
- DB Design v2.4 원본에서 USER_ACCOUNT 및 D-05 Lifecycle Enum 정의를 확인하지 못했다.
- GitHub의 현재 코드에는 실제 Firestore Lifecycle Reader나 저장 Enum 사전이 확인되지 않았다.

**판정:** 기존 INACTIVE 계열의 실제 저장값, 의미, 전이 가능 상태, 전이 권한은 전부 미확인이다. 새 Enum을 만들거나 위 예시를 기존 Enum으로 확정하지 않는다.

---

## 6. Audit Event 구조와 PASSWORD_CHANGED 논리 계약

### 6.1 BM-SDB v1.1.0의 기존 Audit 정의

원본 경로: `/collections/audit_events/items`

| 필드 | 타입 | Required | 비고 |
|---|---|---:|---|
| `audit_event_id` | string | 예 | 이벤트 ID |
| `entity_type` | string | 예 | 대상 Entity 유형 |
| `entity_id` | string | 예 | 대상 Entity 식별자 |
| `action` | string | 예 | 수행 행위 |
| `actor_id` | string 또는 null | 아니오 | 행위 주체 Actor ID |
| `occurred_at` | date-time string | 예 | 발생 시각 |
| `before_snapshot` | object 또는 null | 아니오 | 변경 전 Snapshot |
| `after_snapshot` | object 또는 null | 아니오 | 변경 후 Snapshot |
| `change_reason` | string 또는 null | 아니오 | 변경 사유 |

이 Schema는 JSON 번들의 배열형 collection 정의다. 실제 Firestore 경로, document ID 생성 규칙, append-only 권한 규칙, writer 구현을 선언하지 않는다.

### 6.2 PASSWORD_CHANGED 논리 계약과 비교

D-05 논리 계약에서 요구하는 성공 이벤트는 다음과 같다.

- `event_type=PASSWORD_CHANGED`
- `actor_ref`
- `target_account_ref`
- `occurred_at`
- `result=SUCCESS`
- `reason_code=USER_SELF_SERVICE`
- 선택적 `correlation_ref`
- 비밀번호 원문·hash·credential·token·internal_alias 기록 금지

| 논리 이벤트 항목 | BM-SDB 기존 Audit 필드 | 대응 판정 |
|---|---|---|
| event_type | action | 값으로 PASSWORD_CHANGED를 넣을 수 있는 구조적 여지는 있으나 의미 매핑 승인 근거 없음 |
| actor_ref | actor_id | 참조 체계와 ID namespace가 같다는 증거 없음 |
| target_account_ref | entity_type + entity_id | USER_ACCOUNT가 기존 Schema에 정의되지 않아 직접 매핑 근거 없음 |
| occurred_at | occurred_at | 의미가 직접 대응 가능한 기존 필드 |
| result | 명시 필드 없음 | 미확인 |
| reason_code | change_reason | 자유 문자열 필드 존재만 확인. reason_code와의 동치·코드 사전 미확인 |
| correlation_ref | 명시 필드 없음 | 미확인 |
| append-only | Schema의 필드 선언만으로 강제되지 않음 | Writer/Rules/저장소 enforcement 미확인 |

### 6.3 연결 가능성 판정

기존 `audit_events`는 일반 Audit 기록의 기존 Schema 정의로 존재하므로, D-05 성공 이벤트를 담을 수 있는지 검토할 **후보 저장 개념**은 존재한다. 그러나 다음이 확인되지 않아 PASSWORD_CHANGED의 실제 물리 매핑이 완료됐다고 볼 수 없다.

1. `action`과 `event_type`의 의미 동치 및 허용값.
2. `actor_id`와 `actor_ref`의 실제 ID namespace.
3. `entity_type/entity_id`가 USER_ACCOUNT를 가리키는 기존 규칙.
4. `result`, `reason_code`, `correlation_ref`의 기존 필드 또는 승인된 대체 표현.
5. append-only를 강제하는 실제 저장 Writer/Rules.
6. Audit append 실패 시 기존 이벤트 식별자·멱등성·재처리 절차.

따라서 지금 단계에서 `action=PASSWORD_CHANGED`, `entity_type=USER_ACCOUNT` 등의 값을 실제 운영 매핑으로 확정하지 않는다. 이는 검토 가능한 후보일 뿐 승인된 물리 매핑이 아니다.

---

## 7. DB Design v2.4의 9개 상위 데이터 영역과 D-05 항목 관계

### 7.1 기존 9개 영역 — 변경 없음

| 번호 | 기존 상위 영역 | 주요 기존 Entity |
|---:|---|---|
| 1 | Bean Master | BeanMaster, CoffeeLot, Producer, WashingStation, BeanProducerLink |
| 2 | Purchase Records | Vendor, VendorProduct, RoastBatch, PurchaseRecord |
| 3 | Coffee Notes | CoffeeNote, CoffeeNoteTastingLink |
| 4 | Recipe | DripperMaster, GrinderMaster, BrewGuide, Recipe, Recommendation |
| 5 | Tasting Records | BrewSession |
| 6 | Reference Profiles | ReferenceProfile, SensoryAssessment |
| 7 | Sources | SourceEvidence |
| 8 | Blend Profiles | BlendProfileFamily, BlendProfileVersion |
| 9 | Blend Components | BlendComponent |

기존 공통 지원 Entity인 `ReferenceDictionary`, `LegacyIdMapping`, `BackupManifest`는 9개 영역 수에 포함되지 않는다. Snapshot은 독립 컬렉션이 아니라는 DB v2.4 원칙을 유지한다.

### 7.2 D-05 항목과의 관계 판정

| D-05 대상 | v2.4의 9개 영역 내 위치 | 근거 판정 |
|---|---|---|
| USER_ACCOUNT | 9개 영역 중 해당 Entity를 지정한 원문 근거 없음 | 영역 귀속 미확인 |
| IdentityCrosswalk | 9개 영역 중 해당 Entity를 지정한 원문 근거 없음 | 영역 귀속 미확인 |
| Account Lifecycle | USER_ACCOUNT의 논리 필드로만 정의 | 물리 영역·경로 미확인 |
| Audit Event | v2.4 9개 영역 Entity 목록에는 없음. BM-SDB v1.1.0에는 `audit_events`가 있음 | v2.4 영역에 임의 편입 금지 |
| BM-SDB `actors` | v2.4 9개 영역 Entity 목록과 직접 동치 관계 미확인 | 사용자 계정으로 간주 금지 |

**중요:** 9개 영역 보존은 USER_ACCOUNT/IdentityCrosswalk/Audit의 물리 경로를 이미 확정했다는 뜻이 아니다. 이 세 항목을 특정 영역에 배치하거나 별도 영역으로 만들려면 기존 승인 근거 또는 00 총괄 결정이 필요하다.

---

## 8. 20_3에 전달 가능한 확정 근거

20_3이 현재 계약 문서에서 사용할 수 있는 확정 근거는 다음 범위다.

1. Auth UID와 `owner_user_id`는 서로 다른 식별자다.
2. 논리 소유자 해석 순서는 UID → 기존 IdentityCrosswalk → 단일 owner_user_id → 기존 USER_ACCOUNT다.
3. USER_ACCOUNT의 논리 Lifecycle 필드명은 `account_lifecycle_status`이며 USER_ACCOUNT 내부에 귀속된다.
4. ACTIVE/PENDING_ACTIVATION/ACTIVATING/INACTIVE/UNKNOWN의 논리적 의미 및 fail-closed 원칙은 승인된 D-05 논리 계약을 따른다. 다만 PENDING_ACTIVATION의 보호 데이터 접근 허용은 별도 총괄 결정 전까지 허용으로 추정하지 않는다.
5. INACTIVE는 분류명이며 실제 Enum 값이 아니다. UNKNOWN도 물리 저장값으로 간주하지 않는다.
6. 기존 BM-SDB v1.1.0에는 `actors`와 `audit_events`가 정의되어 있지만 USER_ACCOUNT/IdentityCrosswalk의 실제 저장 경로는 정의되어 있지 않다.
7. 기존 Audit Schema에는 `audit_event_id`, `entity_type`, `entity_id`, `action`, `actor_id`, `occurred_at`, `before_snapshot`, `after_snapshot`, `change_reason`가 정의되어 있다. PASSWORD_CHANGED 필드 매핑은 별도 승인이 필요하다.
8. 실제 Firebase Auth/Firestore/Security Rules 연결은 현재 GitHub 확인 브랜치에서 구현 근거가 없다.

20_3은 위 근거를 논리 계약·구현 선결조건으로 사용할 수 있다. 확인되지 않은 경로·필드·Enum·인덱스·트랜잭션·Rules를 구현 완료 또는 기존 운영 구조로 취급해서는 안 된다.

---

## 9. 총괄 승인 또는 추가 실사가 필요한 사항

| 번호 | 미결 사항 | 필요한 근거/결정 |
|---:|---|---|
| 1 | USER_ACCOUNT 실제 물리 경로·문서 키·Lifecycle 필드 | 기존 Firebase/Firestore 설계 원본 또는 승인된 물리 Schema·실제 비민감 구조 증거 |
| 2 | IdentityCrosswalk 실제 경로·UID/owner 필드 | 기존 Schema/Adapter와 양방향 유일성 제약 증거 |
| 3 | 실제 INACTIVE 계열 Enum과 상태 전이 | 기존 코드·데이터 사전·운영 스키마 원본 및 상태 전이 권한표 |
| 4 | PASSWORD_CHANGED Audit 매핑 | 기존 Audit writer/Schema, actor/target 참조 namespace, 기존 필드 매핑 |
| 5 | Audit 실패 복구·중복 방지 | 기존 이벤트 ID·idempotency 지원·재처리 절차 |
| 6 | 9개 영역과 계정/접근관리 영역 관계 | 기존 승인 자료의 정확한 귀속 규칙 또는 00 총괄 판정 |
| 7 | 실제 Firebase Rules와 owner enforcement | Rules 원본·현재 배포 상태의 읽기 전용 증거 및 05 구현 자료 |

외부 Firebase 프로젝트의 실제 데이터는 이번 작업에서 조회하지 않았다. 운영 데이터 접근 권한이나 승인 없이 콘솔·운영 DB를 변경하거나 조회 범위를 확장하지 않는다. 필요하다면 05_4가 비밀정보·개인정보를 제외한 기존 스키마/Rules/Adapter 구조 증거를 제출하고 00_9가 추가 실사 범위를 지정해야 한다.

---

## 10. 제한·검증 및 자체 검토

### 10.1 수행한 작업

- Library에서 BM-SDB Schema v1.1.0 원본 파일 검색 및 전체 인덱스 열람.
- 원본 root 구조, 30개 collections 정의(25개 Required / 5개 Optional), actors 및 audit_events 필드 정적 대조.
- DB Design v2.4 수정 2차 원본과 9개 영역·지원 Entity·승인 효력 확인.
- D-05 논리 계약 부속서와 기존 ALL-007 물리 실사 기록 대조.
- GitHub D-05 브랜치의 파일 트리·인증 코드·20_3 독립 검토 문서 확인.
- `firebase.json` 및 `.firebaserc` 읽기 확인.

### 10.2 미수행 작업

- GitHub 기존 소스 코드 수정 없음.
- Firebase Auth/Firestore 운영 데이터 접근·변경 없음.
- Security Rules 작성·수정·배포 없음.
- Firestore Emulator 및 Production 접근 없음.
- JSON Schema validator 실행 없음.
- 단위·통합·공식 BMN 테스트 실행 없음.
- PR 변경·병합 없음.
- 원본 JSON 파일의 raw byte 재해시 없음.

### 10.3 자체 검토 체크

- [x] BM-SDB Schema v1.1.0과 Candidate v1.1.3을 구분했다.
- [x] DB v2.4 9개 논리 영역과 BM-SDB 30개 JSON collection 정의(25 Required / 5 Optional)을 구분했다.
- [x] USER_ACCOUNT 논리 필드와 실제 물리 필드를 구분했다.
- [x] actors를 USER_ACCOUNT 또는 IdentityCrosswalk로 추정하지 않았다.
- [x] INACTIVE 예시와 실제 저장 Enum을 구분했다.
- [x] Audit 기존 필드와 PASSWORD_CHANGED 논리 필드의 부분 대응만 표시했다.
- [x] Firebase/Firestore 실제 경로·Writer·Rules를 확인한 것처럼 쓰지 않았다.
- [x] 실행하지 않은 테스트를 PASS 또는 완료로 보고하지 않았다.
- [x] 기존 DB v2.4, 9개 영역, BM-SDB Schema v1.1.0 기준선을 변경하지 않았다.
- [x] 신규 Entity/Collection/Enum/필드/경로를 생성하지 않았다.

**자체 판정:** 문서 근거 대조는 완료. D-05 물리 경로 및 물리 필드 매핑은 미확인 상태 유지. 총괄 승인 또는 기존 물리 증거 추가 제출 전까지 물리 설계 확정·구현 진행 불가.

---

## 11. 근거 링크

- BM-SDB 원본 JSON: Library 파일 `BrewMap_Standard_DB_Schema_v1.1.0.json`
- DB v2.4 원본: Library 파일 `BrewMap_통합_DB_설계_v2.4_수정2_20261031.md`
- [BM-02-D05-ACCOUNT-AUTH-LOGICAL-ADDENDUM-20261127-001 v0.1](https://app.notion.com/p/424e5a4ced8981b384c4ff39fce54e9d)
- [BM-02-D05-LOGICAL-CONTRACT-20261126-001 v0.3](https://app.notion.com/p/424e5a4ced89811e9434f25be7ed5e70)
- [BM-02-D05-PHYSICAL-VERIFY-20261127-ALL007 v0.1](https://app.notion.com/p/424e5a4ced8981ffb64dce651b5d91dd)
- [BM-20-D05-AUTHORIZATION-BOUNDARY-20261127-001](https://github.com/ohyaksa/brewmap-next/blob/feat/d05-admin-provisioning-slice1/tools/provisioning/BM-20-D05-AUTHORIZATION-BOUNDARY-20261127-001.md)
- [BM-20-D05-INDEPENDENT-REVIEW-20261127-001](https://github.com/ohyaksa/brewmap-next/blob/feat/d05-admin-provisioning-slice1/tools/provisioning/BM-20-D05-INDEPENDENT-REVIEW-20261127-001.md)

문서 종료.
