# BM-02-DATA-CONTRACTS-20261127-001 v0.1
## Slice 1 데이터 입력·출력·저장 계약 정리 (Working Draft)

- 지시번호: BM-00-EXEC-20261127-GITHUB-MAX
- 작성 담당: BrewMap 02 — DB 및 기능 설계
- 작성일: 2026-11-27 (KST)
- 저장소: `ohyaksa/brewmap-next`
- 작업 브랜치: `feat/02-db-contracts-slice1`
- 작업 시작 기준 Commit: `21c5d40ffafccf9727cb132d4a71c02562beed5a`
- 상태: **Slice 1 논리 계약을 구현 담당이 참조할 수 있도록 정리한 작업 초안**
- 효력: DB v2.4, BM-SDB Schema v1.1.0, 기존 9개 최상위 데이터 영역 또는 승인된 Entity 관계를 변경하지 않는다. 물리 Schema나 구현 승인을 발생시키지 않는다.

---

## 0. 문서 사용 방법 및 우선순위

이 문서는 데이터 입력·출력·저장 경계를 개발자가 빠르게 확인하기 위한 연결 문서다. 모든 필드와 관계를 최종 물리 Schema로 확정하는 문서가 아니다.

기준 문서의 효력은 다음과 같이 구분한다.

1. **기존 DB v2.4 / BM-SDB Schema v1.1.0**: 보존해야 하는 기존 설계 자산 및 공식 Schema 기준선이다. 단, BM Next의 현재 물리 Schema로 자동 복사하지 않는다.
2. **BM-02-SLICE1-20261125-001 v0.2**: Slice 1의 현재 사용자 흐름과 최소 논리 모델을 정리한 기준 문서다. 여기서 `필수 후보`, `제안`, `미결`로 표시된 사항은 확정 필드나 물리 제약이 아니다.
3. **BM-02-D05-LOGICAL-CONTRACT-20261126-001 v0.3 및 계정·인증 부속서 v0.1**: D-05의 논리 계정·인증 조건을 유지한다. 실제 물리 경로와 저장 구현은 미확정이다.
4. **BM-02-INT-20261123-001 v0.1**: 통합 Request-first 모델의 DRAFT다. 제안 카디널리티, 신규 논리 후보, 필드 후보를 승인된 Schema로 승격하지 않는다.
5. 최신 00 총괄 결정이 위 자료보다 우선한다. 충돌 또는 누락은 임의로 조정하지 않고 미결로 보고한다.

### 상태 표기

| 표기 | 의미 | 구현 시 처리 |
|---|---|---|
| 확정 기준 | 승인된 기존 결정 또는 Slice 1 흐름에 명시된 계약 | 해당 범위에서 준수 |
| 필수 후보 | 업무상 필요한 항목으로 제안됐으나 물리 필수성 미승인 | 구현 전 필수성 확인 |
| 선택/조건부 | 실제 값이나 연결이 확인될 때만 기록 | 임의 기본값 생성 금지 |
| 후속 범위 | Slice 1 실행 경로에서 제외 | 이번 Slice 1 필수 기능으로 간주하지 않음 |
| 미확인/보류 | 근거·물리 경로·세부 규칙이 없음 | 추정 구현 및 운영 데이터 쓰기 금지 |

---

## 1. 데이터 영역과 보존 경계

### 1.1 기존 자산 보존

- 기존 DB v2.4의 9개 최상위 데이터 영역을 그대로 유지한다. 본 문서는 영역을 추가·삭제·분할·병합하지 않는다.
- BM-SDB Schema v1.1.0은 기존 공식 Schema 기준선으로 보존한다.
- BM-SDB Candidate v1.1.3은 후보 자료이며 운영 Schema로 승격된 것으로 취급하지 않는다.
- 기존 BeanMaster/CoffeeLot, VendorProduct/PurchaseRecord, RoastBatch, BlendProfileFamily/BlendProfileVersion, BlendComponent, Recipe/BlendProfile 독립성, CoffeeNote/BrewSession 다대다 관계를 보존한다.
- DB v2.4의 BlendSnapshot 및 PredictionSnapshot 저장 원칙과 Blend Lab의 post_roast 경계는 기존 기준선으로 보존한다. BM Next Slice 1에 물리 구조를 자동 이식하지 않는다.
- Firebase 및 IndexedDB 채택·도입 보류 상태를 유지한다. 이 문서는 Firestore Collection/Document나 IndexedDB Object Store를 정의하지 않는다.
- BrewMap v1.655, Coffee Notes 1.0, 기존 원두 24종, 기존 레시피·추출 평가 기록, localStorage 및 기존 CSV 호환 기준을 변경하지 않는다.

**중요한 원본 확인 한계:** BM-SDB Schema v1.1.0 원본 전체 파일의 최신 개정본·해시·모든 필드 정의는 현재 참조 가능한 기준 페이지에서 직접 대조되지 않았다. 따라서 이 문서는 DB v2.4와 BM-SDB의 확인된 설계 요약을 보존 기준으로 사용하며, 원본 전체 Schema와 실제 코드의 필드별 일치까지 확인했다고 주장하지 않는다.

### 1.2 BM Next Slice 1의 최소 실사용 흐름

`BeanMaster 등록/선택 → 실제 LOT 확인 및 CoffeeLot 등록(해당 시) → PurchaseRecord 기록 → 저장 Recipe의 RecipeVersion 선택 또는 일회성 Manual Recipe 입력 → Manual Start 확인 → 신규 BrewSession + BrewInputSnapshot Committed → Timer Core 시작 → ActualBrewResult 기록 → CoffeeNote/SensoryResult 기록 및 조회`

- Calculation/Recommendation만으로 BrewSession을 생성하지 않는다.
- Slice 1 Manual Start는 사용자가 최종 확인한 조건을 기준으로 실행한다.
- 저장 Recipe의 Save는 즉시 불변 RecipeVersion을 발행하는 기준을 따른다. Slice 1 Draft 저장 흐름은 범위에 포함하지 않는다.
- 일회성 Manual Recipe는 RecipeVersion 없이 실행할 수 있다. 실행에 사용한 모든 최종 조건은 BrewInputSnapshot에 보존한다.
- 과거 Session 또는 Snapshot을 새 Start에 재사용하거나 덮어쓰지 않는다.

---

## 2. 공통 입력·출력·저장 규칙

### 2.1 소유권과 관계 검증

- 도메인 소유자 식별은 내부 `owner_user_id`를 사용한다. 이를 Firebase Auth UID와 동일한 값으로 간주하지 않는다.
- `owner_user_id`는 인증된 서버 측 문맥에서 결정한다. 클라이언트 요청 본문의 owner 값은 소유권 증거가 아니다.
- 부모·자식 및 서로 연결되는 사용자 소유 객체의 owner가 일치해야 한다.
- BeanMaster, CoffeeLot, PurchaseRecord, RecipeVersion, BrewSession 사이의 실제 관계를 저장 전 확인한다. 참조 대상이 없거나 서로 다른 원두를 가리키면 거부한다.
- UI 필터는 데이터 접근 보안 경계를 대신하지 않는다.

### 2.2 값의 의미와 출처

- 미상, 미측정, 미적용, 확인 실패를 0, 빈 문자열 또는 임의의 `UNKNOWN` 레코드로 바꾸지 않는다.
- 계획값, 사용자가 최종 선택한 값, 실제 관측값, 엔진 예측값을 서로 다른 의미로 보존한다.
- 질량·온도·시간·비율·금액에는 의미가 확인된 단위가 필요하다.
- 원두·구매·추출·평가 데이터는 가능한 범위에서 값의 출처와 기록 시점을 보존한다.
- 확인되지 않은 산지·농장·품종·LOT·로스팅 사실을 자동 보완하지 않는다.

### 2.3 식별자와 불변성

- Bean, LOT, Purchase, Recipe, RecipeVersion, Session, InputSnapshot, ActualResult, CoffeeNote 등 서로 다른 대상의 ID를 혼용하지 않는다.
- 발행되었거나 실제 Session에서 사용된 RecipeVersion은 불변으로 취급하고 수정은 새 버전으로 표현한다.
- Committed BrewInputSnapshot은 불변이다.
- Committed BrewSession의 핵심 실행 사실과 과거 Snapshot을 소급 수정하지 않는다.
- 실제 변경·정정·삭제 이력의 구체적인 물리 구현과 보존기간은 별도 승인 대상이다.

---

## 3. Slice 1 핵심 데이터 계약

다음의 필드명은 논리 식별자다. 실제 Firestore 필드명, 자료형, 필수 제약, Enum, 인덱스, Collection 경로를 뜻하지 않는다.

### 3.1 BeanMaster — 원두 고유 정체성

**입력**
- 필수 후보: `bean_id`, `owner_user_id`, `bean_name`
- 선택: country, region, farm, producer, varieties, altitude_min/max, process, memo 및 출처
- 화면에서 확인된 정보만 입력한다. 미확인 값을 기본 문구로 채우지 않는다.

**검증**
- 같은 owner 범위에서 중복 후보를 안내할 수 있으나 원두명만으로 자동 병합하지 않는다.
- 구매 날짜·가격·중량·개별 로스팅 회차를 BeanMaster에 포함하지 않는다.

**저장/출력**
- 원두 정체성 레코드와 논리 ID를 반환한다.
- 원산지·품종 등 확인된 마스터 사실의 정정이 과거 구매·Session의 당시 값을 소급 변경해서는 안 된다.

**상태:** Slice 1 입력 흐름에 포함. 필드별 물리 타입과 필수성은 미확정.

### 3.2 CoffeeLot — 실제 생산·수확·가공 LOT

**입력**
- 필수 후보: `coffee_lot_id`, `owner_user_id`, `bean_id`
- 선택: lot_code, harvest_year/crop_season, LOT별 variety/process, notes 및 출처

**검증**
- 하나의 CoffeeLot은 하나의 BeanMaster에 종속되고 owner가 일치해야 한다.
- 실제 LOT가 확인된 경우에만 생성한다. LOT 정보가 없다는 이유로 가상 UNKNOWN LOT를 만들지 않는다.
- LOT를 Session 또는 Purchase에 연결할 경우 BeanMaster 참조와의 일치성을 검증한다.

**저장/출력**
- 해당 BeanMaster에 종속된 실제 LOT 식별자를 반환한다.
- 미확인 LOT는 객체로 저장하지 않고 연결을 비워 둔다.

**상태:** Slice 1에서 선택적 LOT 기록·연결. 복수 LOT 배분은 별도 후보/미결.

### 3.3 PurchaseRecord — 구매 건별 이력

**입력**
- 필수 후보: `purchase_record_id`, `owner_user_id`, `bean_id`, `purchase_date`, `quantity`, `quantity_unit`
- 구매 당시 판매처명·상품명 Snapshot을 권고한다.
- 선택: amount와 currency(금액 입력 시 통화 동반), coffee_lot_id(실제 LOT 확인 시), roast_date, best_before, package_label, memo

**검증**
- 동일 원두를 재구매하면 기존 구매 건을 덮지 않고 새 PurchaseRecord를 생성한다.
- 구매 건의 BeanMaster와 연결 LOT의 BeanMaster가 일치해야 한다.
- 동일 구매 저장 요청의 중복 방지 필요성은 인정하되, Start용 Idempotency 규칙을 모든 저장에 자동 확장하지 않는다.

**저장/출력**
- 구매 1건당 독립 기록과 구매 당시 표시값을 보존한다.
- VendorProduct 정보가 나중에 바뀌어도 구매 당시 seller/product 표시값이 과거 기록에서 바뀌지 않게 한다.
- 미확인 LOT를 구매 기록에 자동 연결하지 않는다.

**상태:** Slice 1에 포함. 직접 단일 bean 연결과 선택적 0..1 LOT 연결을 최소 모델로 사용. 복수 LOT Allocation은 승인 전 도입 금지.

### 3.4 VendorProduct — 판매처 게시 상품

**입력 후보**
- vendor_product_id, vendor 식별 참조, vendor_product_name_raw, SKU, product_url, product_kind, 연결 가능한 bean_id, package_size/unit, vendor_claims

**검증 및 저장 원칙**
- 판매처가 게시한 상품 정보와 사용자가 실제로 구매한 거래(PurchaseRecord)를 분리한다.
- VendorProduct 정보는 판매자 표기·판매 상품의 사실이며, 구매했다는 사실의 증거가 아니다.
- 판매 상품 수정이 기존 PurchaseRecord의 구매 당시 표시값을 변경하지 않아야 한다.

**출력**
- 확인된 판매 상품 정보 참조. 실제 거래는 별도의 PurchaseRecord로 기록한다.

**상태:** 기존 DB v2.4 자산으로 보존. Slice 1 완전한 VendorProduct 관리 기능은 후속 범위. 이 문서에서 Vendor 또는 다른 새 Entity를 추가하지 않는다.

### 3.5 RoastBatch — 로스팅 회차

**입력 후보**
- roast_batch_id, 확인 가능한 owner 및 공급/LOT 참조, roaster_kind, roast_date, packaged_at, best_before, roast_level_raw/standard, batch_code, roast_profile, batch_status

**검증 및 저장 원칙**
- BeanMaster 고유 정체성, 구매 건, 실제 로스팅 회차를 합쳐 저장하지 않는다.
- 실제 로스팅 날짜·배전도·회차가 확인된 경우만 기록한다.
- CoffeeLot, VendorProduct, PurchaseRecord와의 연결은 실제 근거가 확인된 경우에만 선택적으로 연결한다.

**상태:** DB v2.4에서 별도 관리하는 기존 설계 자산. Slice 1 최소 실행 흐름의 필수 구현으로 간주하지 않는다. 필드·관계 세부는 후속 확인.

### 3.6 Recipe / RecipeVersion — 레시피 계열 및 불변 버전

**Recipe 입력**
- 필수 후보: recipe_id, owner_user_id, recipe_name
- 선택: description, purpose, tags, recipe_status

**RecipeVersion 입력**
- 필수 후보: recipe_version_id, recipe_id, version_no, brew_method, dose_g, contact_water_g
- 선택/조건부: bypass_water_g, water_temp_c, brew_time_s, grinder_setting 및 scale 맥락, equipment_note, pour_steps, 발행 시각

**검증**
- Recipe와 BlendProfile은 독립적으로 관리한다.
- RecipeVersion의 상위 Recipe와 Session owner가 일치해야 한다.
- 저장 Recipe의 Save는 불변 RecipeVersion을 발행한다. 발행/사용된 버전을 수정해 과거 사용 레시피를 바꾸지 않는다.
- 일회성 Manual Recipe는 저장된 RecipeVersion 없이 사용할 수 있다.

**저장/출력**
- 저장 Recipe: Recipe 계열과 새 불변 RecipeVersion ID를 반환한다.
- 일회성 Manual Recipe: 장기 RecipeVersion을 만들지 않으며 최종 실행조건을 BrewInputSnapshot에 보존한다.

**상태:** Slice 1 포함. Draft 저장·편집 흐름은 현재 Slice 1 범위에서 제외.

### 3.7 BrewSession — 실제 추출 실행

**입력**
- 필수 후보: brew_session_id, owner_user_id, session_start_request_id, session_status, start_source, bean_id
- 선택: coffee_lot_id, purchase_record_id, recipe_version_id 및 실제 Timer Core 전이 시각

**Start 전 검증**
- owner와 BeanMaster를 확인한다.
- LOT가 있으면 LOT의 bean_id가 Session의 bean_id와 같아야 한다.
- PurchaseRecord가 있으면 구매의 bean_id가 Session의 bean_id와 같아야 한다.
- PurchaseRecord와 Session 모두 LOT를 지정한 경우 두 LOT가 일치해야 한다.
- RecipeVersion이 있으면 상위 Recipe와 owner 및 사용 가능성이 일치해야 한다.
- Preflight 거부 시 BrewSession과 BrewInputSnapshot을 만들지 않는다.

**저장/출력**
- 실제 사용자가 Start를 명시하고 Start 계약이 성공한 경우에만 새 BrewSession을 생성한다.
- Committed Session은 해당 Session에 속하는 BrewInputSnapshot과 함께 완결성을 검증한다.
- Committed 확인 뒤 Timer Core 시작 전이를 별도로 확정한다. 저장 성공이 확인되기 전 Timer를 시작하지 않는다.
- Committed 이후 취소·중단은 과거 실행 이력을 삭제하지 않고 상태·이벤트로 보존하는 방향을 따른다.

**중복 방지**
- `session_start_request_id`, Idempotency Key, `brew_session_id`는 서로 다른 값과 역할이다.
- 동일 owner + 동일 Start scope + 동일 Key + 동일 canonical payload의 재전송은 기존 Operation 결과로 수렴해야 하며 새 Session을 만들지 않는다.
- 동일 Key에 다른 payload가 오면 충돌로 거부한다. 기존 Operation이나 Session을 덮어쓰지 않는다.
- Response Unknown이면 기존 Operation 조회·복구가 우선이며 확인 전에 새 Start를 수행하지 않는다.
- 정확한 payload allowlist, fingerprint, 동시성 claim, Operation 영속 경로와 수명주기는 05 기술 계약 및 00 총괄 결정 전까지 미확정이다.

**상태:** Slice 1의 핵심 실행 단위. 실제 저장 어댑터와 물리 경로는 미구현/미확인.

### 3.8 BrewInputSnapshot — Start 당시 최종 실행조건

**입력**
- 필수 후보: brew_input_snapshot_id, brew_session_id, owner_user_id, start_source/selection_mode, bean_id
- 핵심 필수 내용: selected_input_payload(실제 실행할 최종 조건 전체), 입력 단위 해석 정보, 값별 provenance, Snapshot 확정 시점 정보
- 선택: coffee_lot_id, purchase_record_id, recipe_version_id, field_change_summary, selected_input_hash

**검증**
- Session owner와 Snapshot owner가 같아야 한다.
- Committed Session이면 정확히 하나의 BrewInputSnapshot이 있어야 한다.
- 성공 Start마다 새 Snapshot을 만든다.
- RecipeVersion 원본과 실제 최종 선택 조건이 다르면 실제 적용값을 Snapshot에 저장하고 RecipeVersion을 수정하지 않는다.
- 계획값과 실제 관측값을 혼합하지 않는다.

**저장/출력**
- Start 당시 사용자가 최종 확정한 실행조건의 불변 기록을 반환한다.
- Committed 이후 수정·삭제·과거 Snapshot 재사용을 금지한다.
- Slice 1 Manual Start에서 과거 PredictionSnapshot 또는 Calculation InputSnapshot을 자동 연결하지 않는다.

**상태:** Slice 1의 핵심 불변 Snapshot. 정확한 물리 표현·hash 정규화 방식은 미확정.

### 3.9 ActualBrewResult — 실제 추출 결과

**입력**
- 필수 후보: actual_brew_result_id, brew_session_id, owner_user_id, result_status, 기록 시각 및 값 출처
- 선택: actual_dose_g, actual_contact_water_g, actual_bypass_water_g, actual_beverage_mass_g, actual_total_time_s, actual_water_temperature_c, actual_grind_setting, result_note

**검증 및 저장**
- Recipe 또는 BrewInputSnapshot의 계획값을 실제값으로 자동 복사하지 않는다.
- 사용자 보고·직접 관측·측정 장비 값의 출처를 구분한다.
- TDS/EY 측정값이 없으면 실측 레코드를 만들지 않는다. 예측값을 ActualBrewResult로 위장하지 않는다.
- Slice 1 논리 최소안은 Session당 0..1 요약 ActualBrewResult다. 복수 측정 이벤트 방식은 후속 결정이다.

**상태:** Slice 1 결과 기록. 정정·다중측정·삭제 정책은 미결.

### 3.10 CoffeeNote / CoffeeNoteSessionLink / SensoryResult

**CoffeeNote 입력**
- 필수 후보: coffee_note_id, owner_user_id, note_scope, note_date
- Bean 중심 노트이면 bean_master_id가 필요하다.
- 선택: coffee_lot_id, purchase_record_id, aroma_descriptors, flavor_descriptors, memo, personal_rating

**관계**
- CoffeeNote와 BrewSession의 다대다 관계를 유지한다. 연결은 기존 논리 구성인 CoffeeNoteSessionLink를 경유한다.
- 하나의 Note가 여러 Session과 연결될 수 있고, 한 Session에도 여러 Note가 연결될 수 있다.
- 특정 Session 평가라면 Link, CoffeeNote, BrewSession의 연결 대상이 서로 일치해야 한다.

**SensoryResult 입력**
- 필수 후보: sensory_result_id, coffee_note_id, evaluated_at
- 선택/조건부: coffee_note_session_link_id, evaluator, evaluation_context, descriptors, notes, acidity/sweetness/bitterness/body/balance/aftertaste 점수, scale_definition_version
- 점수를 입력하면 해당 점수 척도 버전을 함께 보존한다.
- 점수 미입력은 0점이 아니라 미평가다.

**저장/출력**
- CoffeeNote와 관능 평가는 서로 다른 논리 역할을 유지한다.
- 기존 Session 또는 Note의 참조를 임의로 끊거나 Note를 Session에 강제로 일대일 귀속하지 않는다.
- 사용자 노트 수정·삭제와 Session 이력 보존을 함께 만족하는 세부 정책은 별도 승인 전까지 보류한다.

**상태:** Slice 1 흐름에 포함. Sensory scale의 실제 수치 범위·버전 정의는 별도 계약 필요.

---

## 4. 기존 DB v2.4의 후속 영역 보존 계약

이 절은 기존 DB v2.4 설계의 구분 원칙을 잃지 않기 위한 보존 메모다. Slice 1 구현을 완료했다는 뜻이 아니며, 새로운 물리 Entity/Collection 생성 지시도 아니다.

| 기존 설계 영역 | 보존할 구분 원칙 | 현재 Slice 1 처리 |
|---|---|---|
| VendorProduct / PurchaseRecord | 판매 게시 상품과 실제 구매 거래를 분리 | PurchaseRecord 최소 입력은 포함, 상품 마스터 전체 관리는 후속 |
| RoastBatch | 실제 로스팅 회차를 별도 추적 | 후속 범위 |
| BlendProfileFamily / BlendProfileVersion | 사용자 Blend 계열과 버전을 분리 | 후속 범위 |
| BlendComponent | BeanMaster 구성과 ratio를 연결 | 후속 범위 |
| Recipe / BlendProfile | 서로 독립된 개념으로 관리 | 유지 |
| BlendSnapshot | 실제 Blend 실행 시점 구성 Snapshot | DB v2.4의 BrewSession 내부 저장 기준을 보존, Slice 1에서 새 물리 경로 생성 금지 |
| PredictionSnapshot | 계산 예측과 실행·실측 결과를 구분 | 기존 DB v2.4 기준은 보존. BM Next Request-first DRAFT와의 배치 관계는 00 결정 전 구현 보류 |
| CoffeeNote / BrewSession | 다대다 관계 | CoffeeNoteSessionLink 논리 연결을 유지 |
| Blend Lab | post_roast 경계 | 기존 기준 유지. pre_roast 기능으로 임의 확대하지 않음 |

---

## 5. BrewIQ와 Prediction 저장 경계 — 승인 보류

서로 다른 시점의 설계 자료가 존재하므로, 이 문서에서 한쪽을 임의로 최종 채택하지 않는다.

### 5.1 기존 DB v2.4 보존 기준

- BlendSnapshot 및 PredictionSnapshot은 BrewSession 내부에 저장하는 기존 설계 기준을 보존한다.
- 예측값은 ActualBrewResult나 SensoryResult를 대체하지 않는다.
- 엔진 버전·수식·파라미터·입력 근거를 결과와 연결해야 한다는 추적 원칙을 유지한다.

### 5.2 BM-02-INT v0.1 Request-first 제안

- BrewIQCalculationRequest → BrewIQCalculationInputSnapshot → CalculationRun → RecommendationSnapshot/PredictionSnapshot의 분리 흐름을 제안한다.
- 계산은 BrewSession 없이 존재할 수 있고, 명시적 Start에서만 새 BrewSession 및 BrewInputSnapshot이 생성되는 방향이다.
- 이 구조의 카디널리티, 새로운 논리 Entity 후보, Snapshot 참조 규칙은 DRAFT이며 G2 최종 승인본이 아니다.
- `BrewIQCalculationInputSnapshot`과 `BrewInputSnapshot`은 이름이 비슷해도 다른 시점과 책임을 가진다. 하나의 저장 필드로 합치지 않는다.

**판정:** Slice 1에서는 Calculation/Recommendation/Prediction 실행·저장 기능을 구현 범위로 간주하지 않는다. DB v2.4 보존 기준과 Request-first DRAFT 간 차이는 00 총괄의 명시적 정합 결정 전까지 미결로 유지한다. 새로운 계산 관련 Entity/Collection을 이 문서만으로 추가하지 않는다.

---

## 6. 계정·소유권·Audit 논리 계약

D-05 관련 논리 조건은 기존 승인 부속서를 승계한다.

- 내부 `owner_user_id`와 Firebase Auth UID는 별도 식별자다. IdentityCrosswalk를 통해 연결한다.
- `USER_ACCOUNT.account_lifecycle_status`가 계정 상태의 논리적 기준이다.
- 자발적 비밀번호 변경은 ACTIVE 및 PENDING_ACTIVATION에서 허용하고, ACTIVATING·비활성·UNKNOWN·누락·조회 불가 상태에서는 거부한다. 비밀번호 변경은 PENDING_ACTIVATION을 ACTIVE로 전환하지 않는다.
- Audit Event는 기존 append-only 구조를 사용하고 비밀번호·토큰·키·가상 alias 등 비밀정보를 포함하지 않는다.
- Auth 비밀번호 변경 성공 후 Audit 기록이 실패하면 인증 변경 성공을 실패로 되돌리지 않는다. 별도 결과를 식별하되 새 Queue/Outbox/Collection을 임의 추가하지 않는다.
- IdentityCrosswalk 실제 경로, 양방향 유일성 구현, USER_ACCOUNT 실제 필드 경로, 물리 inactive enum, Audit Writer와 실패 복구 방식, Security Rules의 실제 소유권 검증은 확인되지 않았다.

**상태:** 논리 규칙은 기존 부속서 기준으로 유지. 물리 DB 경로·필드·Enum·Rules·Writer는 UNKNOWN 또는 DESIGN HOLD다. 이 문서에서 이를 추정하지 않는다.

---

## 7. 무결성 점검표 — 구현 전·저장 시 확인

다음은 기존 논리 계약에서 도출한 자체 점검 항목이다. 공식 BMN Test ID나 Test Matrix 행을 새로 만든 것이 아니다.

| 점검 대상 | 저장 전/저장 후 확인할 조건 | 실패 처리 |
|---|---|---|
| Owner | 인증 문맥에서 owner 확정, 부모·자식 owner 일치 | 거부 |
| Bean/Lot | LOT의 BeanMaster가 선택 Bean과 일치 | 거부 |
| Purchase | 구매 Bean 및 연결 LOT의 관계 일치 | 거부 |
| RecipeVersion | 상위 Recipe 및 Session owner 일치 | 거부 |
| Recipe Save | Save 시 새 불변 RecipeVersion 발행 | 기존 발행 버전 덮어쓰기 금지 |
| Manual Recipe | RecipeVersion이 없더라도 최종 실행조건 전체 보존 | 필수 실행값 누락 시 Start 거부 |
| Start preflight | 필수 참조·입력 검증 완료 전 Session/Snapshot 미생성 | 거부 |
| Start idempotency | 동일 의도 재전송은 기존 Operation으로 수렴 | 중복 Session 생성 금지 |
| Committed | Session과 BrewInputSnapshot 모두 저장·관계 검증 완료 | 완료/Timer 시작 금지 |
| Timer Core | Committed 확인 이후 시작 | 조기 시작 금지 |
| Snapshot | Committed 후 과거 Snapshot 불변 | 덮어쓰기 금지 |
| Actual Result | 실제 관측값과 출처만 저장 | 예측·계획값을 실측값으로 저장 금지 |
| Sensory | 점수 척도 버전 확인, 미입력과 0점 구분 | 척도 미상 점수 확정 금지 |
| Note/Session | CoffeeNoteSessionLink의 양쪽 대상 및 owner 일치 | 거부 |

공식 테스트는 06 담당이 기존 BMN-TC-001~084 및 Test Matrix를 기준으로 관리한다. 본 문서는 공식 Test ID를 추가·수정하지 않는다.

---

## 8. 구현에 필요한 미확인 항목

| 항목 | 현재 판정 | 필요한 증거/결정 |
|---|---|---|
| BM-SDB Schema v1.1.0 원본 전체와 실제 필드별 대응 | 미확인 | 원본 파일 최신판·해시 및 전체 필드 대조 |
| 9개 최상위 영역의 물리 매핑 | 미확인 | 승인된 영역별 Collection/Document 또는 저장 매핑 |
| Entity별 물리 field name/type/required/nullable | 미확인 | 승인된 Physical Schema 및 JSON Schema |
| Enum, 수치 precision/scale, 단위 변환·반올림 | 미확인 | 03/05 및 총괄 승인 |
| ID 발급 주체·형식·충돌 방지 | 미확인 | 05 기술 계약 |
| Firestore transaction 및 Committed 원자성 | 미확인 | 05 설계·실행 근거 및 00 승인 |
| Security Rules와 owner equality 실제 강제 | 미확인 | Rules 코드 및 독립 검증 |
| USER_ACCOUNT 실제 경로/필드와 inactive enum | 미확인 | 기존 운영/개발 DB의 승인된 구조 증거 |
| PASSWORD_CHANGED Audit 실제 경로·Writer·재처리 | 미확인/보류 | 기존 저장 구조 및 멱등성 증거 |
| IdentityCrosswalk 실제 경로·양방향 유일성 | 미확인 | 실제 adapter/Rules 검증 근거 |
| Retention·삭제·정정·백업 복구 기간 | 미결 | 00/05/06 정책 및 복구 기준 |
| Request-first와 DB v2.4 PredictionSnapshot 배치 | 결정 보류 | 00 총괄의 명시적 통합 결정 |
| PurchaseLotAllocation 및 복수 LOT 구매 | 후보/미결 | 실제 구매 업무 예시와 사용자 결정 |

---

## 9. 데이터 보존 및 실행 제한

- 이 문서 반영은 기존 BrewMap v1.655 또는 Coffee Notes 1.0의 데이터 이전·변환·삭제를 의미하지 않는다.
- 기존 24종 원두, 레시피, 추출 평가, CSV 컬럼과 localStorage Key의 수정 또는 마이그레이션을 수행하지 않는다.
- Firebase 운영 데이터, 실제 사용자 계정, Firestore 운영 데이터, Security Rules 운영 배포를 변경하지 않는다.
- Firebase Emulator 테스트, Production 배포 및 PR 병합을 실행하지 않는다.
- DB v2.4 9개 최상위 영역을 변경하지 않는다.
- 신규 Entity/Collection/Queue/Outbox/공식 Test ID를 추가하지 않는다.
- 본 문서가 정의하지 않은 물리 경로·Enum·타입·인덱스·보안 규칙은 코드에서 추정하지 않는다.

---

## 10. 자체 판정 및 후속 작업

| 항목 | 판정 |
|---|---|
| 기존 DB v2.4 핵심 보존 규칙 정리 | 완료 |
| Slice 1 입력·출력·저장 흐름 정리 | 작업 초안 완료 |
| Entity 관계·무결성 체크 정리 | 논리 수준 완료 |
| 9개 최상위 영역 및 기존 데이터 보존 조건 | 보존 명시 완료 |
| 물리 Schema·Collection·필드 매핑 | 미확인 |
| Firestore 저장 어댑터·Rules 구현 | 미구현/미확인 |
| Request-first와 기존 PredictionSnapshot 구조 정합 | 결정 보류 |
| 공식 G2 통과 또는 개발 착수 승인 | 본 문서 효력에 포함되지 않음 |
| 코드 실행 및 통합 테스트 | 02 담당 범위 아님 |

**02방 결론:** Slice 1의 데이터 입력·출력·저장 경계와 DB v2.4 보존 원칙을 GitHub 작업 문서로 정리했다. 문서는 논리 계약의 개발 참고 초안이며, 물리 스키마나 승인되지 않은 DRAFT를 확정하지 않는다. 다음 단계는 00 총괄의 Request-first/기존 DB 기준 정합 결정, 05의 물리 저장 경계 확인, 03·04·06과의 상호 검토다.

---

## 11. 근거 문서

- BM-02-SLICE1-20261125-001 v0.2 — [Slice 1 최소 논리 모델](https://app.notion.com/p/423e5a4ced8981918badf9f3e8d709e8)
- BM-02-D05-LOGICAL-CONTRACT-20261126-001 v0.3 — [비밀번호 정책 및 최소 보안 통제](https://app.notion.com/p/424e5a4ced89811e9434f25be7ed5e70)
- BM-02-D05-ACCOUNT-AUTH-LOGICAL-ADDENDUM-20261127-001 v0.1 — [계정 상태 및 사용자 인증 논리 계약](https://app.notion.com/p/424e5a4ced8981b384c4ff39fce54e9d)
- BM-02-INT-20261123-001 v0.1 — [통합 Request-first 논리 모델·Entity/Field Dictionary DRAFT](https://app.notion.com/p/421e5a4ced898101b175e1163146d0df)
- [05. 기존 데이터 구조 기준선 — DB v2.4 및 BM-SDB](https://app.notion.com/p/41be5a4ced8981929eb5d55339a1c98d)
- [11. 데이터 모델·데이터 사전 통합 설계](https://app.notion.com/p/41be5a4ced89818780f3df4d7f93c3b2)
- BM-00-DEC-20261126-006 — [비밀번호 정책 변경 승인 및 Slice 1 통합 판정](https://app.notion.com/p/424e5a4ced8981358ac3d49a6d93278c)

**변경 이력**
- v0.1 / 2026-11-27: GitHub 독립 작업 지시에 따라 Slice 1 논리 입력·출력·저장 경계와 기존 DB v2.4 보존 조건을 한 문서로 정리. 물리 Schema 변경 및 새 Entity 도입 없음.
