# Identity Provisioning 선행조건 조사 및 구현 준비 보고서

- 문서 ID: BM-05-IDENTITY-PROVISIONING-PREPARATION-20261130-001
- 발신: 05 개발 및 코드 관리
- 수신: 00_11 BrewMap 프로젝트 총괄
- 참조: 02_7 DB 설계 / 03_4 엔진 / 06_3 테스트
- 지시: [00_11] Identity Provisioning 선행조건 조사 및 구현 준비
- 조사일: 2026-11-30 (Asia/Seoul)
- 상태: **조사 및 테스트 설계 완료 / Provisioning Writer 미구현**
- 변경 범위: 문서 1개만 추가. 실행 코드·테스트 코드·Firebase 설정 변경 없음.

## 0. 조사 기준과 판정 원칙

이 보고서는 아래 GitHub 소스 스냅샷을 교차 확인했다. PR은 모두 Draft/Open 상태의 별도 작업 브랜치이므로, 각 기능이 하나의 통합·배포 코드에 이미 들어 있다고 간주하지 않는다.

| 조사 대상 | PR / 브랜치 | 조사 기준 SHA | 역할 |
|---|---|---|---|
| 기존 D-05 Provisioning | PR #1 / feat/d05-admin-provisioning-slice1 | cf2d52c6e3e7d206d6e49b4498cf5ed763475e22 | Provisioning orchestration / mock ports |
| Identity Sidecar 계약 | PR #37 / feat/02-identity-sidecar-schema-v1-20261129 | b8e016c08c45e5129e81ddc85e0f2abe18ce9fb5 (최종 재확인 HEAD) | 세 승인 경로 및 Draft field contract |
| Firestore REST / Worker 기반 | PR #18 / feat/02-timer-authority-physical-proposal-20261128 | 83f735f0a13f9bd044effc1ceed383962ec86256 | 범용 Firestore transaction client 및 Timer 전용 Cloudflare Worker |
| Account ↔ Actor Resolver | PR #31 / feat/user-account-actor-binding-a-20261129 | ec61b61c5a331c92e681902bd8fc591114095fad | injected Crosswalk reader / Actor binding·resolver |

PR #1, #18, #31, #37은 각자 Draft 상태다. 이 조사에서 “재사용 가능”은 계약·모듈·테스트 패턴을 재사용할 수 있다는 뜻이며, 실제 Provisioning 운영 연결 또는 물리 매핑이 검증됐다는 뜻이 아니다.

### 현재 총괄 선행조건

- Alias Domain: 미승인. internal_alias 생성 및 Provisioning 실행은 차단해야 한다.
- HMAC-SHA-256: 알고리즘과 출력 ID 형식만 설계 승인. Secret 발급·보관·백업·복구·교체·운영 설정은 미승인.
- Master 권한/MFA: Trusted preflight에서 검증. 재시도 가능한 Firestore transaction callback 내부에서 검증하지 않는다.
- Sidecar 저장 경로는 아래 세 개만 허용한다.
  1. user_accounts/{owner_user_id}
  2. identity_crosswalks/{auth_uid}
  3. user_accounts/{owner_user_id}/provisioning_requests/{request_id}
- Actor Writer / Actor.status 검증, BrewSession physical locator / owner_actor_id는 별도 승인 전까지 차단한다.
- BM-SDB Schema v1.1.0과 DB Design v2.4는 변경하지 않는다.

---

## 1. 기존 코드 조사

### 1.1 Firebase Authentication Adapter

| 위치 | 현재 구현 | 판정 |
|---|---|---|
| tools/database/src/firebase-auth-adapter.js (PR #18, Blob a17e4e4af4212ef110bad86866e0f17b1e19f4ce) | Firebase Modular Client SDK 기반 signInWithEmailAndPassword, signOut, getCurrentProviderUser, Auth state subscribe, 재인증, 비밀번호 변경 | Provisioning Auth Writer가 아님 |
| tools/provisioning/src/auth-service.js (PR #1, Blob 4781019d38f7bcde5b6569949bea92224a0ab19e) | Provider-independent 로그인 / 자발적 비밀번호 변경 서비스 코어. Auth 및 AccountState/Audit port 주입 | 클라이언트 Auth 서비스 코어 |
| tools/provisioning/src/provisioning-service.js (PR #1, Blob 6fc090b4b846ae24e97d298d23243fb6ed05c87f) | auth.findByEmail, auth.createUser, auth.setDisabled를 주입받아 호출 | 호출 계약만 존재. 실제 Auth Writer 없음 |
| tools/timer-authority/src/cloudflare-worker-auth.mjs (PR #18, Blob 023c81d30ec0a7367f64b66d18c6569fd6e79ef2) | Firebase ID Token RS256 검증, service-account JWT로 Firestore Datastore OAuth access token 취득 | Trusted server 인증/Firestore 권한 토대. Auth 사용자 생성 기능은 없음 |

확인 사항:

- createFirebaseAuthAdapter()에는 getUserByEmail, createUser, setDisabled, setCustomUserClaims 또는 Provisioning request marker 기록 기능이 없다.
- 기존 Client SDK Adapter는 로그인·세션·현재 사용자 비밀번호 변경용이다. Admin 권한으로 새 사용자를 생성하거나 비활성화하는 기능으로 재사용하면 안 된다.
- provisioning-service.js가 요구하는 Auth port는 findByEmail, createUser, setDisabled다. 현재 조사한 PR #1 코드에는 이 메서드의 Firebase 실제 구현이 없다.
- Auth 생성 후 응답 유실을 해결하기 위한 provisioningRequestId marker 대조 로직은 orchestration 안에 있으나, marker를 실제 Firebase Auth custom metadata에 기록하고 조회하는 운영 Adapter는 없다.

**신규 필요:** trusted server 전용 Auth Adapter. 최소 기능은 alias 조회, disabled 사용자 생성, immutable request marker 기록·조회, UID 기준 Auth 상태 재조회, 활성화/비활성화 및 결과 재확인이다. 구현 경로와 IAM/secret 권한은 별도 승인 후 정한다.

### 1.2 Trusted Server 실행 경계

| 위치 | 현재 구현 | Provisioning 재사용 판정 |
|---|---|---|
| tools/timer-authority/src/cloudflare-worker-handler.mjs (PR #18, Blob 774d3c3067ccb05da6599704abce6fb797f05e37) | Cloudflare Worker HTTP 경계, CORS/Origin 검사, Bearer Firebase ID Token 검증, Firestore REST transaction client 구성, Timer Service 연결 | 실행 환경 패턴만 후보 |
| tools/timer-authority/src/cloudflare-worker-auth.mjs | Firebase ID Token 서명/claim 검증 및 Firestore service-account OAuth 발급. 비밀키는 Worker env 주입 | Auth 사용자 관리 Writer는 아님 |
| tools/database/src/firestore-rest-transaction-client.mjs (PR #18, Blob c494072c3ee0612a913bb2b344ed2c8754fad3b2) | Firestore REST transaction 생성/읽기/query/staged write/commit/rollback, ABORTED·FAILED_PRECONDITION bounded retry | ProvisioningRepository의 트랜잭션 기반으로 재사용 가능. Sidecar Repository 자체는 없음 |

Trusted server 경계의 현재 한계:

- PR #18 Worker Handler는 Timer Authority 전용 경로다. Provisioning 요청 라우트, Master preflight, Alias Domain 차단, HMAC owner ID 할당, Auth 사용자 생성 Adapter는 확인되지 않는다.
- Worker Auth 유틸리티는 Firebase ID Token을 검증하고 Firestore datastore scope의 OAuth token을 발급한다. Auth 계정 생성 권한/Identity Toolkit 연동은 구현되어 있지 않다.
- Worker의 service account private key는 env 주입 대상이다. 이는 Firestore REST 실행을 위한 기존 경계이며, HMAC Secret의 발급·보관·복구 승인을 대체하지 않는다.
- Worker는 PR #18의 Timer 목적 코드다. Provisioning Worker로 간주하거나 경로를 무단 확장하지 않는다.

**판정:** 기존 Trusted Worker는 구현 패턴과 transaction transport 재사용 후보일 뿐이다. Provisioning route, Auth 관리 권한, Master preflight, HMAC secret readiness, 세 Sidecar path만 허용하는 경계, 운영 설정은 신규 설계·승인이 필요하다.

### 1.3 Firestore Transaction / Repository

**재사용 후보 A — Firestore REST transaction client**

tools/database/src/firestore-rest-transaction-client.mjs (PR #18, Blob c494072c3ee0612a913bb2b344ed2c8754fad3b2)

현재 제공:
- beginTransaction()
- tx.getDocument() / tx.runQuery()
- tx.stageWrite()
- commit() / rollback()
- runTransaction(work): 기본 최대 3회, 설정상 최대 5회. ABORTED / FAILED_PRECONDITION이면 새 transaction을 열어 callback을 재실행.
- Transaction 내 read-after-write를 차단.
- transaction callback 밖의 외부 side effect 분리를 강제할 수 있는 기반.

미구현:
- USER_ACCOUNT / IdentityCrosswalk / Provisioning Request의 실제 locator, mapper, schema validator
- createOrReadRequest, claim/lease, Crosswalk atomic pair, lifecycle transition, release
- commit transport timeout의 결과를 자동 판별하는 Provisioning reconciliation
- Auth 호출과 Firestore commit을 묶는 원자성. 두 시스템은 별도 단계로 조정해야 한다.

**주의:** transaction client는 범용 transport이지 repository가 아니다. 호출자가 제공한 path/write를 수행하므로, 승인된 세 path 외 경로를 거부하는 Provisioning 전용 Repository guard가 별도로 필요하다.

또한 현재 getDocument()의 경로 검사는 빈 segment, ., ..를 거부하지만 PR #37 최신 총괄 지시의 reserved ID ^__.*__$ 거부 조건까지 구현됐다고 확인되지 않았다. AuthUid JSON Schema도 현재 ^[^/]+$로, /만 제외한다. 이 부분은 PR #37 계약 보완 선행조건이다.

**재사용 후보 B — 단일 문서 idempotent create**

tools/database/src/firestore-idempotency.js (PR #18, Blob b0210595ec40887e617639457172ae92e4dba314)

- 주입된 document locator와 ID를 대상으로 트랜잭션에서 기존 문서를 읽는다.
- 동일 ID + 동일 payload는 기존 record를 반환한다.
- 동일 ID + 다른 payload는 IDEMPOTENCY_CONFLICT로 거부한다.
- 새 Collection이나 추가 operation 문서를 만들지 않는다.

한계:
- 단일 문서 create helper다.
- USER_ACCOUNT parent + nested request 생성, Crosswalk + account backpointer + request 갱신을 한 번에 처리하는 Repository가 아니다.
- Lease claim / generation fencing / release가 없다.
- 따라서 helper 자체를 ProvisioningRepository로 간주할 수 없다.

**재사용 후보 C — 기존 Reader / Owner Repository**

- tools/database/src/firestore-adapters.js (PR #18, Blob 262dedba853696ae97d2f656322f81b74504b8df): injected physical locator/mapper를 사용하는 Crosswalk·USER_ACCOUNT read-only identity reader, PasswordChanged Audit mapper, 일반 owner-scoped repository.
- tools/database/src/firestore-auth-service-adapters.js (PR #18, Blob 19f1ac05d69f4f168303c6df6fadb93656bf2557): 기존 read-only reader를 이용한 비밀번호 변경용 lifecycle status 조회.
- 위 두 코드는 읽기·비밀번호 변경·일반 도메인 repository 보조 기능이다. Sidecar provisioning create/update/lease Writer는 아니다.

### 1.4 Provisioning 기존 코드

조사 기준 PR #1 HEAD cf2d52c6e3e7d206d6e49b4498cf5ed763475e22.

| 위치 | 구현 상태 | 재사용 판정 |
|---|---|---|
| tools/provisioning/src/identity.js (Blob 2c864c366f89be9d2a8798a3fa6845748f60da3e) | 4–24 ASCII alphanumeric normalize, alias 생성, prv_<UUID> request ID 생성 | ID 정규화/생성 로직 재사용 가능. 승인된 Alias Domain gate와 UUIDv4 전체 검증은 추가 필요 |
| tools/provisioning/src/provisioning-state.js (Blob 8e84b9be7927f6656a8e2e42cc2f72383e94479b) | 7개 Provisioning 상태/전이, 양방향 Crosswalk 메모리 pre-check | 상태 명칭·전이 기준 재사용 가능. DB fencing/atomic uniqueness는 없음 |
| tools/provisioning/src/provisioning-service.js (Blob 6fc090b4b846ae24e97d298d23243fb6ed05c87f) | 여러 injected adapter를 호출하는 Provisioning orchestration | 흐름 참고 가능. Repository/API 계약 변경 후 재검토 필요 |
| tools/provisioning/src/cli.js (Blob 88e6861d2712646b244c948e698e8897ee4e5382) | Plan-only. --execute는 거부 | 운영 실행 진입점으로 사용 불가 |
| tools/provisioning/test/provisioning-service.test.js (Blob ef0575fb71996fd362c13e2aeb3751f12dfa722d) | injected Mock으로 orchestration 시나리오 7개 검증 | unit test pattern 재사용 가능. 실제 Firestore/Worker 검증은 아님 |
| tools/provisioning/test/provisioning.test.js (Blob 43bd344b61e922741d9592123585f238d4917184) | ID/alias/status/Crosswalk memory helper/password policy 테스트 | 순수 함수 테스트 재사용 가능 |

기존 orchestration이 기대하는 port는 다음과 같다.

- requests.get / claim / save / release
- auth.findByEmail / createUser / setDisabled
- ownerIds.getOrAllocateForRequest
- crosswalk.findPair / createImmutablePair
- lifecycle.get / transition
- adminAuth.assertMasterMfa
- audit.append

이는 기존 service가 정의한 injected adapter 목록이지, Firestore 구현이 존재한다는 증거가 아니다.

**중요한 선행 차단:** provisionUser()는 input.aliasDomain이 전달되면 기존 createVirtualEmailAlias()의 형식 검사를 통과할 수 있다. 코드 자체에 총괄이 승인한 Alias Domain allowlist/승인 상태 확인이 없다. 현재 실제 Firebase Writer가 없더라도, trusted adapters가 주입되면 orchestration이 호출될 수 있는 구조이므로, 구현 재개 전에 미승인 Domain이면 alias 계산/claim/Auth/Firestore 쓰기 모두 0건이 되도록 상위 실행 gate를 설계해야 한다.

### 1.5 Idempotency / Lease / Retry / PARTIAL 복구

| 항목 | 현재 근거 | 판정 |
|---|---|---|
| Request ID | identity.js:createProvisioningRequestId() | 생성은 있음. 전달받은 request_id의 UUIDv4 version/variant 재검증 및 DB immutable identity 검증은 별도 필요 |
| Auth create idempotency | provisioning-service.js: alias 재조회 + provisioningRequestId marker 일치 확인 | Orchestration 수준의 reconciliation 로직은 있음. 실제 Firebase Auth marker Adapter는 없음 |
| Crosswalk uniqueness | assertCrosswalkPairIsAvailable() | 메모리 pre-check. transaction atomicity를 보장하지 않음 |
| Firestore idempotent create | createFirestoreIdempotentDocumentWriter() | 단일 문서만 가능. Sidecar 3문서 invariant에는 불충분 |
| Lease claim/release | Service가 requests.claim/release 호출 | 실제 Firestore 구현 없음. 현재 service release 인자에 claimGeneration이 없음 |
| Transaction retry | PR #18 Firestore REST transaction client | ABORTED / FAILED_PRECONDITION bounded fresh transaction retry는 있음. Auth 외부 side effect와 commit transport unknown 조정은 별도 |
| PARTIAL | request에 UID가 있으면 실패 시 PARTIAL 저장, retry 시 UID 보유 상태부터 재진행 가능 | 기본 재진행 경로는 있으나 claim-generation fencing / atomic repository save와 결합 검증이 없음 |
| RESPONSE_UNKNOWN | Auth create 오류 시 alias + request marker 재조회, UID 미확인이면 RESPONSE_UNKNOWN | 기본 분기 있음. marker 미일치/조회 오류/지연/응답 유실 후 재시도 전체 테스트는 불충분 |
| FAILED | state machine terminal transition은 정의됨 | FAILED cleanup 및 parent active request/lease 원자 해제 Writer 없음 |
| Audit | safeAuditRecord()와 audit.append port | 물리 Audit Writer 없음. PR #37은 기존 Audit 필드의 부분 호환만 인정 |

### 1.6 PR #31 Actor Resolver와 PR #37 Sidecar path 차이

PR #31의 tools/database/src/user-account-actor-binding.mjs (Blob 97169e28115481cfa3666af2814d562501760be4)는 다음을 수행한다.

- caller-owned Firestore transaction 내부에서 Crosswalk forward / reverse query 수행
- USER_ACCOUNT lifecycle 및 Actor binding 읽기
- emulator-only 조건부 Actor Master 및 USER_ACCOUNT.actor_id binding
- HostSession 경계에서 Owner/Actor identity를 읽어 반환

그러나 PR #31의 identityCrosswalkByAuthUidQuery / identityCrosswalkByOwnerUserIdQuery는 주입형 query locator다. 해당 PR 테스트는 synthetic locator와 query를 사용하며, Crosswalk 문서 ID를 정확히 identity_crosswalks/{auth_uid}로 고정한 Provisioning Writer가 아니다.

PR #37 §7.1은 deterministic document pattern identity_crosswalks/{verifiedAuthUid}와 USER_ACCOUNT backpointer를 제안한다. 03_4도 PR #37 코멘트에서 PR #31의 query-based Crosswalk lookup을 deterministic locator + account backpointer 검사로 refactor해야 한다고 명시했다.

**최종 재확인 메모 (2026-11-30):** PR #37 HEAD는 조사 도중 `b8e016c08c45e5129e81ddc85e0f2abe18ce9fb5`로 갱신되었으나, 재확인한 Sidecar Markdown / JSON Schema / Emulator plan의 Blob SHA는 각각 `a51f9fe8d256ceb6e5dc920da330717954cf3010`, `61521d0316ada2d2ec0936f8e7433bfca6d33307`, `54fe03db25137aa361a5fd89bc4952371b5f8628`로 조사 기준과 동일했다. 최신 PR #37 코멘트에서 03_4가 PR #38 HEAD `40ccdfd92b4bbc53d0cb04f7205d71522c99bf9d`를 대조한 결과, Resolver의 `requiredDocumentId()`는 빈 값, `/`, `.`, `..`는 거부하지만 `^__.*__# Identity Provisioning 선행조건 조사 및 구현 준비 보고서

- 문서 ID: BM-05-IDENTITY-PROVISIONING-PREPARATION-20261130-001
- 발신: 05 개발 및 코드 관리
- 수신: 00_11 BrewMap 프로젝트 총괄
- 참조: 02_7 DB 설계 / 03_4 엔진 / 06_3 테스트
- 지시: [00_11] Identity Provisioning 선행조건 조사 및 구현 준비
- 조사일: 2026-11-30 (Asia/Seoul)
- 상태: **조사 및 테스트 설계 완료 / Provisioning Writer 미구현**
- 변경 범위: 문서 1개만 추가. 실행 코드·테스트 코드·Firebase 설정 변경 없음.

## 0. 조사 기준과 판정 원칙

이 보고서는 아래 GitHub 소스 스냅샷을 교차 확인했다. PR은 모두 Draft/Open 상태의 별도 작업 브랜치이므로, 각 기능이 하나의 통합·배포 코드에 이미 들어 있다고 간주하지 않는다.

| 조사 대상 | PR / 브랜치 | 조사 기준 SHA | 역할 |
|---|---|---|---|
| 기존 D-05 Provisioning | PR #1 / feat/d05-admin-provisioning-slice1 | cf2d52c6e3e7d206d6e49b4498cf5ed763475e22 | Provisioning orchestration / mock ports |
| Identity Sidecar 계약 | PR #37 / feat/02-identity-sidecar-schema-v1-20261129 | b8e016c08c45e5129e81ddc85e0f2abe18ce9fb5 (최종 재확인 HEAD) | 세 승인 경로 및 Draft field contract |
| Firestore REST / Worker 기반 | PR #18 / feat/02-timer-authority-physical-proposal-20261128 | 83f735f0a13f9bd044effc1ceed383962ec86256 | 범용 Firestore transaction client 및 Timer 전용 Cloudflare Worker |
| Account ↔ Actor Resolver | PR #31 / feat/user-account-actor-binding-a-20261129 | ec61b61c5a331c92e681902bd8fc591114095fad | injected Crosswalk reader / Actor binding·resolver |

PR #1, #18, #31, #37은 각자 Draft 상태다. 이 조사에서 “재사용 가능”은 계약·모듈·테스트 패턴을 재사용할 수 있다는 뜻이며, 실제 Provisioning 운영 연결 또는 물리 매핑이 검증됐다는 뜻이 아니다.

### 현재 총괄 선행조건

- Alias Domain: 미승인. internal_alias 생성 및 Provisioning 실행은 차단해야 한다.
- HMAC-SHA-256: 알고리즘과 출력 ID 형식만 설계 승인. Secret 발급·보관·백업·복구·교체·운영 설정은 미승인.
- Master 권한/MFA: Trusted preflight에서 검증. 재시도 가능한 Firestore transaction callback 내부에서 검증하지 않는다.
- Sidecar 저장 경로는 아래 세 개만 허용한다.
  1. user_accounts/{owner_user_id}
  2. identity_crosswalks/{auth_uid}
  3. user_accounts/{owner_user_id}/provisioning_requests/{request_id}
- Actor Writer / Actor.status 검증, BrewSession physical locator / owner_actor_id는 별도 승인 전까지 차단한다.
- BM-SDB Schema v1.1.0과 DB Design v2.4는 변경하지 않는다.

---

## 1. 기존 코드 조사

### 1.1 Firebase Authentication Adapter

| 위치 | 현재 구현 | 판정 |
|---|---|---|
| tools/database/src/firebase-auth-adapter.js (PR #18, Blob a17e4e4af4212ef110bad86866e0f17b1e19f4ce) | Firebase Modular Client SDK 기반 signInWithEmailAndPassword, signOut, getCurrentProviderUser, Auth state subscribe, 재인증, 비밀번호 변경 | Provisioning Auth Writer가 아님 |
| tools/provisioning/src/auth-service.js (PR #1, Blob 4781019d38f7bcde5b6569949bea92224a0ab19e) | Provider-independent 로그인 / 자발적 비밀번호 변경 서비스 코어. Auth 및 AccountState/Audit port 주입 | 클라이언트 Auth 서비스 코어 |
| tools/provisioning/src/provisioning-service.js (PR #1, Blob 6fc090b4b846ae24e97d298d23243fb6ed05c87f) | auth.findByEmail, auth.createUser, auth.setDisabled를 주입받아 호출 | 호출 계약만 존재. 실제 Auth Writer 없음 |
| tools/timer-authority/src/cloudflare-worker-auth.mjs (PR #18, Blob 023c81d30ec0a7367f64b66d18c6569fd6e79ef2) | Firebase ID Token RS256 검증, service-account JWT로 Firestore Datastore OAuth access token 취득 | Trusted server 인증/Firestore 권한 토대. Auth 사용자 생성 기능은 없음 |

확인 사항:

- createFirebaseAuthAdapter()에는 getUserByEmail, createUser, setDisabled, setCustomUserClaims 또는 Provisioning request marker 기록 기능이 없다.
- 기존 Client SDK Adapter는 로그인·세션·현재 사용자 비밀번호 변경용이다. Admin 권한으로 새 사용자를 생성하거나 비활성화하는 기능으로 재사용하면 안 된다.
- provisioning-service.js가 요구하는 Auth port는 findByEmail, createUser, setDisabled다. 현재 조사한 PR #1 코드에는 이 메서드의 Firebase 실제 구현이 없다.
- Auth 생성 후 응답 유실을 해결하기 위한 provisioningRequestId marker 대조 로직은 orchestration 안에 있으나, marker를 실제 Firebase Auth custom metadata에 기록하고 조회하는 운영 Adapter는 없다.

**신규 필요:** trusted server 전용 Auth Adapter. 최소 기능은 alias 조회, disabled 사용자 생성, immutable request marker 기록·조회, UID 기준 Auth 상태 재조회, 활성화/비활성화 및 결과 재확인이다. 구현 경로와 IAM/secret 권한은 별도 승인 후 정한다.

### 1.2 Trusted Server 실행 경계

| 위치 | 현재 구현 | Provisioning 재사용 판정 |
|---|---|---|
| tools/timer-authority/src/cloudflare-worker-handler.mjs (PR #18, Blob 774d3c3067ccb05da6599704abce6fb797f05e37) | Cloudflare Worker HTTP 경계, CORS/Origin 검사, Bearer Firebase ID Token 검증, Firestore REST transaction client 구성, Timer Service 연결 | 실행 환경 패턴만 후보 |
| tools/timer-authority/src/cloudflare-worker-auth.mjs | Firebase ID Token 서명/claim 검증 및 Firestore service-account OAuth 발급. 비밀키는 Worker env 주입 | Auth 사용자 관리 Writer는 아님 |
| tools/database/src/firestore-rest-transaction-client.mjs (PR #18, Blob c494072c3ee0612a913bb2b344ed2c8754fad3b2) | Firestore REST transaction 생성/읽기/query/staged write/commit/rollback, ABORTED·FAILED_PRECONDITION bounded retry | ProvisioningRepository의 트랜잭션 기반으로 재사용 가능. Sidecar Repository 자체는 없음 |

Trusted server 경계의 현재 한계:

- PR #18 Worker Handler는 Timer Authority 전용 경로다. Provisioning 요청 라우트, Master preflight, Alias Domain 차단, HMAC owner ID 할당, Auth 사용자 생성 Adapter는 확인되지 않는다.
- Worker Auth 유틸리티는 Firebase ID Token을 검증하고 Firestore datastore scope의 OAuth token을 발급한다. Auth 계정 생성 권한/Identity Toolkit 연동은 구현되어 있지 않다.
- Worker의 service account private key는 env 주입 대상이다. 이는 Firestore REST 실행을 위한 기존 경계이며, HMAC Secret의 발급·보관·복구 승인을 대체하지 않는다.
- Worker는 PR #18의 Timer 목적 코드다. Provisioning Worker로 간주하거나 경로를 무단 확장하지 않는다.

**판정:** 기존 Trusted Worker는 구현 패턴과 transaction transport 재사용 후보일 뿐이다. Provisioning route, Auth 관리 권한, Master preflight, HMAC secret readiness, 세 Sidecar path만 허용하는 경계, 운영 설정은 신규 설계·승인이 필요하다.

### 1.3 Firestore Transaction / Repository

**재사용 후보 A — Firestore REST transaction client**

tools/database/src/firestore-rest-transaction-client.mjs (PR #18, Blob c494072c3ee0612a913bb2b344ed2c8754fad3b2)

현재 제공:
- beginTransaction()
- tx.getDocument() / tx.runQuery()
- tx.stageWrite()
- commit() / rollback()
- runTransaction(work): 기본 최대 3회, 설정상 최대 5회. ABORTED / FAILED_PRECONDITION이면 새 transaction을 열어 callback을 재실행.
- Transaction 내 read-after-write를 차단.
- transaction callback 밖의 외부 side effect 분리를 강제할 수 있는 기반.

미구현:
- USER_ACCOUNT / IdentityCrosswalk / Provisioning Request의 실제 locator, mapper, schema validator
- createOrReadRequest, claim/lease, Crosswalk atomic pair, lifecycle transition, release
- commit transport timeout의 결과를 자동 판별하는 Provisioning reconciliation
- Auth 호출과 Firestore commit을 묶는 원자성. 두 시스템은 별도 단계로 조정해야 한다.

**주의:** transaction client는 범용 transport이지 repository가 아니다. 호출자가 제공한 path/write를 수행하므로, 승인된 세 path 외 경로를 거부하는 Provisioning 전용 Repository guard가 별도로 필요하다.

또한 현재 getDocument()의 경로 검사는 빈 segment, ., ..를 거부하지만 PR #37 최신 총괄 지시의 reserved ID ^__.*__$ 거부 조건까지 구현됐다고 확인되지 않았다. AuthUid JSON Schema도 현재 ^[^/]+$로, /만 제외한다. 이 부분은 PR #37 계약 보완 선행조건이다.

**재사용 후보 B — 단일 문서 idempotent create**

tools/database/src/firestore-idempotency.js (PR #18, Blob b0210595ec40887e617639457172ae92e4dba314)

- 주입된 document locator와 ID를 대상으로 트랜잭션에서 기존 문서를 읽는다.
- 동일 ID + 동일 payload는 기존 record를 반환한다.
- 동일 ID + 다른 payload는 IDEMPOTENCY_CONFLICT로 거부한다.
- 새 Collection이나 추가 operation 문서를 만들지 않는다.

한계:
- 단일 문서 create helper다.
- USER_ACCOUNT parent + nested request 생성, Crosswalk + account backpointer + request 갱신을 한 번에 처리하는 Repository가 아니다.
- Lease claim / generation fencing / release가 없다.
- 따라서 helper 자체를 ProvisioningRepository로 간주할 수 없다.

**재사용 후보 C — 기존 Reader / Owner Repository**

- tools/database/src/firestore-adapters.js (PR #18, Blob 262dedba853696ae97d2f656322f81b74504b8df): injected physical locator/mapper를 사용하는 Crosswalk·USER_ACCOUNT read-only identity reader, PasswordChanged Audit mapper, 일반 owner-scoped repository.
- tools/database/src/firestore-auth-service-adapters.js (PR #18, Blob 19f1ac05d69f4f168303c6df6fadb93656bf2557): 기존 read-only reader를 이용한 비밀번호 변경용 lifecycle status 조회.
- 위 두 코드는 읽기·비밀번호 변경·일반 도메인 repository 보조 기능이다. Sidecar provisioning create/update/lease Writer는 아니다.

### 1.4 Provisioning 기존 코드

조사 기준 PR #1 HEAD cf2d52c6e3e7d206d6e49b4498cf5ed763475e22.

| 위치 | 구현 상태 | 재사용 판정 |
|---|---|---|
| tools/provisioning/src/identity.js (Blob 2c864c366f89be9d2a8798a3fa6845748f60da3e) | 4–24 ASCII alphanumeric normalize, alias 생성, prv_<UUID> request ID 생성 | ID 정규화/생성 로직 재사용 가능. 승인된 Alias Domain gate와 UUIDv4 전체 검증은 추가 필요 |
| tools/provisioning/src/provisioning-state.js (Blob 8e84b9be7927f6656a8e2e42cc2f72383e94479b) | 7개 Provisioning 상태/전이, 양방향 Crosswalk 메모리 pre-check | 상태 명칭·전이 기준 재사용 가능. DB fencing/atomic uniqueness는 없음 |
| tools/provisioning/src/provisioning-service.js (Blob 6fc090b4b846ae24e97d298d23243fb6ed05c87f) | 여러 injected adapter를 호출하는 Provisioning orchestration | 흐름 참고 가능. Repository/API 계약 변경 후 재검토 필요 |
| tools/provisioning/src/cli.js (Blob 88e6861d2712646b244c948e698e8897ee4e5382) | Plan-only. --execute는 거부 | 운영 실행 진입점으로 사용 불가 |
| tools/provisioning/test/provisioning-service.test.js (Blob ef0575fb71996fd362c13e2aeb3751f12dfa722d) | injected Mock으로 orchestration 시나리오 7개 검증 | unit test pattern 재사용 가능. 실제 Firestore/Worker 검증은 아님 |
| tools/provisioning/test/provisioning.test.js (Blob 43bd344b61e922741d9592123585f238d4917184) | ID/alias/status/Crosswalk memory helper/password policy 테스트 | 순수 함수 테스트 재사용 가능 |

기존 orchestration이 기대하는 port는 다음과 같다.

- requests.get / claim / save / release
- auth.findByEmail / createUser / setDisabled
- ownerIds.getOrAllocateForRequest
- crosswalk.findPair / createImmutablePair
- lifecycle.get / transition
- adminAuth.assertMasterMfa
- audit.append

이는 기존 service가 정의한 injected adapter 목록이지, Firestore 구현이 존재한다는 증거가 아니다.

**중요한 선행 차단:** provisionUser()는 input.aliasDomain이 전달되면 기존 createVirtualEmailAlias()의 형식 검사를 통과할 수 있다. 코드 자체에 총괄이 승인한 Alias Domain allowlist/승인 상태 확인이 없다. 현재 실제 Firebase Writer가 없더라도, trusted adapters가 주입되면 orchestration이 호출될 수 있는 구조이므로, 구현 재개 전에 미승인 Domain이면 alias 계산/claim/Auth/Firestore 쓰기 모두 0건이 되도록 상위 실행 gate를 설계해야 한다.

### 1.5 Idempotency / Lease / Retry / PARTIAL 복구

| 항목 | 현재 근거 | 판정 |
|---|---|---|
| Request ID | identity.js:createProvisioningRequestId() | 생성은 있음. 전달받은 request_id의 UUIDv4 version/variant 재검증 및 DB immutable identity 검증은 별도 필요 |
| Auth create idempotency | provisioning-service.js: alias 재조회 + provisioningRequestId marker 일치 확인 | Orchestration 수준의 reconciliation 로직은 있음. 실제 Firebase Auth marker Adapter는 없음 |
| Crosswalk uniqueness | assertCrosswalkPairIsAvailable() | 메모리 pre-check. transaction atomicity를 보장하지 않음 |
| Firestore idempotent create | createFirestoreIdempotentDocumentWriter() | 단일 문서만 가능. Sidecar 3문서 invariant에는 불충분 |
| Lease claim/release | Service가 requests.claim/release 호출 | 실제 Firestore 구현 없음. 현재 service release 인자에 claimGeneration이 없음 |
| Transaction retry | PR #18 Firestore REST transaction client | ABORTED / FAILED_PRECONDITION bounded fresh transaction retry는 있음. Auth 외부 side effect와 commit transport unknown 조정은 별도 |
| PARTIAL | request에 UID가 있으면 실패 시 PARTIAL 저장, retry 시 UID 보유 상태부터 재진행 가능 | 기본 재진행 경로는 있으나 claim-generation fencing / atomic repository save와 결합 검증이 없음 |
| RESPONSE_UNKNOWN | Auth create 오류 시 alias + request marker 재조회, UID 미확인이면 RESPONSE_UNKNOWN | 기본 분기 있음. marker 미일치/조회 오류/지연/응답 유실 후 재시도 전체 테스트는 불충분 |
| FAILED | state machine terminal transition은 정의됨 | FAILED cleanup 및 parent active request/lease 원자 해제 Writer 없음 |
| Audit | safeAuditRecord()와 audit.append port | 물리 Audit Writer 없음. PR #37은 기존 Audit 필드의 부분 호환만 인정 |

### 1.6 PR #31 Actor Resolver와 PR #37 Sidecar path 차이

PR #31의 tools/database/src/user-account-actor-binding.mjs (Blob 97169e28115481cfa3666af2814d562501760be4)는 다음을 수행한다.

- caller-owned Firestore transaction 내부에서 Crosswalk forward / reverse query 수행
- USER_ACCOUNT lifecycle 및 Actor binding 읽기
- emulator-only 조건부 Actor Master 및 USER_ACCOUNT.actor_id binding
- HostSession 경계에서 Owner/Actor identity를 읽어 반환

그러나 PR #31의 identityCrosswalkByAuthUidQuery / identityCrosswalkByOwnerUserIdQuery는 주입형 query locator다. 해당 PR 테스트는 synthetic locator와 query를 사용하며, Crosswalk 문서 ID를 정확히 identity_crosswalks/{auth_uid}로 고정한 Provisioning Writer가 아니다.

 reserved ID는 거부하지 않으며, 이 검증이 Firestore transaction이 열린 뒤 수행되어 transaction begin=0 / writeCount=0을 보장하지 못한다고 확인했다. 따라서 PR #37 AuthUid schema와 PR #38 runtime validation의 동일 규칙 적용 및 transaction 시작 전 차단은 여전히 미완료다.

**판정:** PR #31 Resolver를 ProvisioningRepository의 Crosswalk persistence로 직접 재사용하면 안 된다. Resolver read-only 부분의 검증 로직은 참고 가능하지만, PR #37 최종 계약 및 path 규칙 확정 후 별도 locator/mapper와 통합 테스트가 필요하다.

---

## 2. ProvisioningRepository 인터페이스 비교

기준 인터페이스는 PR #37 §7.2 Draft다.

| PR #37 메서드 | 기존 구현 여부 | 관련 파일 / 함수 | 재사용 가능 부분 | 수정·신규 필요 / 공백 |
|---|---|---|---|---|
| createOrReadRequest({canonicalUserId, internalAlias, requestId}) | 부분 유사 로직만 있음 | provisioning-service.js: requests.get 후 없으면 requests.save; firestore-idempotency.js: createOnce | immutable request ID 및 exact payload replay 아이디어, 단일 doc idempotent-create 패턴 | parent USER_ACCOUNT + nested Request를 한 transaction에서 create/read하는 Repository 없음. Alias Domain 미승인으로 실제 internal_alias를 인자로 받는 실행 자체 차단. 같은 request_id 다른 identity / 부모만 존재 / 자식만 존재 conflict를 transaction에서 판정해야 함 |
| claim({ownerUserId, requestId, leaseOwnerId, leaseMs}) | 호출 port만 있음 | provisioning-service.js: requests.claim({requestId, normalizedUserId, leaseOwner, leaseMs}); Mock test의 claimed boolean | lease 개념, 60초 후보, claim 후 처리 흐름 | Firestore account-level active request lock, owner/request identity 확인, server UTC expiry, generation 증가, attempt_count 증가, stale worker fencing 모두 미구현. 기존 인자에 ownerUserId/claimGeneration 차이 존재 |
| persistAuthUidAndCrosswalk({ownerUserId, requestId, leaseOwnerId, claimGeneration, authUid}) | 분리된 orchestration만 있음 | provisioning-service.js: request UID save → owner ID save → crosswalk.findPair → createImmutablePair → request status save; PR #31 Resolver는 Crosswalk read | Auth marker reconcile 및 PR #18 transaction staging/read primitives | Crosswalk + USER_ACCOUNT.auth_uid backpointer + request.auth_uid/status를 같은 transaction에서 atomic 처리하는 Writer 없음. Auth UID path validation도 계약 보완 필요 |
| transitionLifecycle({ownerUserId, requestId, leaseOwnerId, claimGeneration, expectedStatus, nextStatus}) | 호출 port만 있음 / read adapter 존재 | provisioning-service.js: lifecycle.get/transition; firestore-auth-service-adapters.js: read-only status | PENDING_ACTIVATION → ACTIVATING → ACTIVE 논리 흐름 | Sidecar account lifecycle transaction Writer 없음. Auth enable은 Firestore transaction 밖에서 수행하고, enable ambiguous 시 Auth readback 이후에만 ACTIVE 전환해야 함 |
| release({ownerUserId, requestId, leaseOwnerId, claimGeneration}) | 호출 port만 있음 | provisioning-service.js: finally의 requests.release({requestId, leaseOwner}) | release finally 처리 개념 | 기존 인자에 ownerUserId/claimGeneration이 없음. parent active request/lease owner/expiry/generation이 모두 일치할 때만 clear하는 transaction Writer 없음. stale release zero-write 보증 없음 |

### Repository 구현 착수 시 공통 필수조건

1. 모든 Sidecar mutation은 기존 Firestore DB 내 동일 transaction에서 실행한다.
2. transaction callback 내부에는 Firebase Auth, Master MFA, HMAC secret 조회/외부 네트워크, 이메일 등 외부 side effect를 넣지 않는다.
3. request/lease owner/generation을 모든 후속 mutation에 전달하고 재검증한다.
4. reads-before-writes 규칙 및 bounded retry를 적용하며 retry마다 모든 데이터를 새 transaction에서 다시 읽는다.
5. New account / Crosswalk는 create-only precondition을 사용한다. Existing immutable ID의 다른 payload는 conflict다.
6. 허용 path 외의 collection/database를 동적으로 조합하거나 새로 만들지 않는다.
7. Alias Domain 또는 HMAC key가 미승인/없음/검증 실패면 transaction을 시작하기 전에 중단하고 zero writes를 증명한다.

---

## 3. 단계별 구현 가능 / 불가능 항목

| 단계 | 가능한 재사용·준비 | 현재 구현/실행 차단 |
|---|---|---|
| Pure identity validation | normalizeUserId(), request ID 생성기, Provisioning status transition, SAFE_REASON 규칙 | request_id 입력 UUIDv4 version/variant 검증, AuthUid path-segment validator 보완 필요 |
| Trusted preflight | PR #18 Worker의 JWT verify/OAuth pattern, service의 Master MFA port | 승인된 Alias Domain 없음, HMAC Secret operational approval 없음, 실제 Master MFA verifier 없음 |
| owner_user_id 산출 | PR #37 HMAC-SHA-256 알고리즘/출력 형식 설계 | key bytes/secret config/운영 custody 미승인. allocator source 없음. key 없으면 fail closed; random fallback 금지 |
| Request create/read | Firestore REST transaction primitives, idempotent single-doc helper | Sidecar createOrReadRequest 및 parent+child atomic create 미구현 |
| Claim / lease | REST transaction client + PR #37 T1 contract | Sidecar parent lock, generation, server UTC, takeover/fencing Writer 미구현 |
| Firebase Auth disabled create | orchestration의 createUser port 및 marker reconciliation 로직 참고 | 실제 trusted Auth Admin/Identity Toolkit adapter, marker persistence/readback, disable/enable readback 미구현 |
| Crosswalk bind | PR #18 transaction client, PR #31 Crosswalk Resolver read logic 참고 | 승인된 deterministic path 기반 Crosswalk Writer + account backpointer + request update atomic commit 미구현 |
| Lifecycle | 기존 상태 이름 및 orchestration sequence 재사용 | lifecycle physical Reader/Writer, Auth enable outcome reconciliation, lease fencing 미구현 |
| PARTIAL / RESPONSE_UNKNOWN recovery | service-level resume/reconcile 흐름 참고 | new repository state/lease fencing과 통합되지 않음. process restart, stale worker, commit unknown 테스트 미흡 |
| Actor / BrewSession | 현재 범위 외 | Actor Writer/status와 BrewSession locator/owner_actor_id는 계속 차단 |
| Audit | SAFE_REASON / secret exclusion policy 참고 | Provisioning Audit Writer 미구현. PR #37의 부분 호환 상태를 넘어서 임의 필드/Outbox 추가 금지 |

### 실행 차단 원칙

- 현재 createVirtualEmailAlias()는 문법상 유효한 임의 domain 문자열을 받아 alias를 만들 수 있다. 코드 자체에 승인된 domain 목록/승인 상태 확인이 없다. 따라서 alias domain 승인 전 provisionUser() 실행은 차단되어야 한다.
- HMAC owner ID 생성 코드는 없고, ownerIds.getOrAllocateForRequest는 injected port다. HMAC key가 없거나 검증되지 않을 때 fail-closed 하는 실체가 없다.
- 실제 Firebase Auth 사용자 생성/비활성화 Adapter도 없다.
- 위 3개 조건 중 하나라도 미충족이면 request claim/Auth/Firestore write는 0건이어야 한다.

---

## 4. 실패 및 복구 시나리오

아래 표는 PR #37 §8 및 기존 PR #1 orchestration을 비교한 결과다.

| 시나리오 | 요구 처리 | 현재 코드 근거 / 테스트 공백 |
|---|---|---|
| 최초 요청 | Trusted preflight 후 USER_ACCOUNT + nested REQUESTED를 한 transaction에 원자 생성. Alias/HMAC 미승인이면 zero-write | 현재 service는 claim → get → request save 순서. Parent + child atomic create 없음. 신규 성공/원자성 Emulator 테스트 필요 |
| 중복 요청 | 같은 request_id + 같은 identity는 기존 ID·상태 반환, no-op. 다른 identity는 conflict | REQUEST_ID_REUSED_FOR_DIFFERENT_USER 검사가 있음. exact replay no-op / parent-child orphan conflict 테스트 부족 |
| 동일 request_id 재시도 | 항상 같은 request_id·owner ID 사용. 마지막 확정 상태부터 reconcile/resume | Auth marker 및 request UID 기반 resume 코드 일부 있음. completed replay·동일 요청 반복·stale lease 포함 full retry 테스트 부족 |
| 서로 다른 request_id 충돌 | 같은 owner의 미해결 request가 있으면 두 번째 claim 거부 | PR #37은 USER_ACCOUNT.active_provisioning_request_id 단일 lock을 요구. 기존 service는 request 단위 claim만 요구하고 parent lock 없음. Emulator race 테스트 필요 |
| Auth 생성 성공 후 응답 유실 | alias를 다시 조회하고 immutable provisioningRequestId marker와 UID가 정확히 일치할 때만 성공 인정. 불명확하면 RESPONSE_UNKNOWN, duplicate create 금지 | orchestration이 한 차례 marker reconcile. Mock test는 marker 일치로 성공하는 timeout 한 사례만 검증. marker 불일치/없음/조회 실패/지연 테스트 필요 |
| Crosswalk 생성 중 실패 | Crosswalk + USER_ACCOUNT.auth_uid + request.auth_uid/status는 같은 transaction. commit 전 실패는 전부 rollback. commit 결과 unknown이면 reread 후 exact replay | 기존 service는 find/create/save가 별도 port 호출. 테스트는 단순 create throw만 포함. commit ambiguity·2방향 atomicity·rollback 테스트 필요 |
| PARTIAL 복구 | 같은 request_id·UID·owner ID를 이어 사용. exact Crosswalk replay 후 다음 단계 진행. 다른 ID로 재생성 금지 | UID 있으면 PARTIAL 저장 후 재실행 시 기존 UID 경로를 탈 수 있음. 실제 저장소 재시작/동일 Crosswalk no-op 복구 테스트는 없음 |
| RESPONSE_UNKNOWN 복구 | Auth alias + marker, Crosswalk, account backpointer를 읽어 사실관계를 확정한 후 상태 승격. 불명확하면 유지/수동 확인 | Auth create response unknown 분기 존재. response unknown 재실행 및 Auth/Firestore mismatch 통합 테스트 부족 |
| Lease 만료 및 worker takeover | server UTC로 만료 확인, 새 generation 발급, attempt 증가. 동일 request만 takeover | 기존 requests.claim은 port. mock은 boolean lock. 만료/서버 시각/generation 구현 및 Emulator concurrency 테스트 없음 |
| Stale worker의 잘못된 lock release | request_id + leaseOwner + claimGeneration 모두 일치할 때만 release. Stale worker는 zero writes | 기존 finally release는 requestId + leaseOwner만 전달, generation 없음. stale release 검증 테스트 없음 |
| Auth와 Firestore 불일치 | Auth UID·Crosswalk doc ID·Crosswalk.owner_user_id·USER_ACCOUNT.owner_user_id/doc ID·USER_ACCOUNT.auth_uid를 transaction 내 대조. mismatch는 fail closed / manual reconcile | PR #31 Resolver는 query-based Crosswalk forward/reverse read 및 Actor chain을 검사하지만 PR #37 deterministic document locator와 다름. provisioning atomic pair writer 및 complete mismatch test 없음 |

### 추가 복구 위험

- 기존 service는 finally에서 generation 없는 release를 호출한다. Repository 구현 전에는 stale worker가 새 lease를 해제하지 않는다는 증거가 없다.
- setDisabled(false) 응답이 불명확한 경우 기존 orchestration은 Auth 상태를 재조회하는 명시적 분기를 갖지 않는다. PR #37 계약대로 Auth readback으로 확정 전까지 account lifecycle은 ACTIVATING에 남아야 한다.
- Provisioning 완료 상태 저장 후 마지막 audit.append가 실패하면 service 호출은 error로 끝날 수 있지만 request는 이미 COMPLETED일 수 있다. 기존 Audit mapping이 부분 호환이므로 이 결과를 임의로 실패/rollback 처리하지 말고 별도 Audit 복구 정책을 확정해야 한다.
- Firestore transaction commit 응답 유실은 Auth create timeout과 별개의 unknown outcome이다. 재시도 전에 동일 request/account/Crosswalk 상태를 새 transaction으로 reread해야 한다.

---

## 5. 필요한 Unit / Emulator 테스트 목록

아래 ID는 작업 설계용 local label이며 BMN-TC-001~084의 공식 ID가 아니다. 06_3 검토와 00_11 승인을 거치기 전 공식 Test Matrix에 추가하지 않는다.

### 5.1 Unit / pure / Mock tests

| Local label | 검증 항목 | 합격 조건 |
|---|---|---|
| UP-U01 | Alias Domain unset / unapproved / placeholder | alias 미생성, claim/Auth/Firestore call 0회 |
| UP-U02 | HMAC key missing / invalid / unverified | fail-closed, random fallback 없음, writes 0 |
| UP-U03 | HMAC v1 test vector / stable mapping | 같은 canonical ID는 같은 48-char owner ID; 다른 ID collision 없는 test vector |
| UP-U04 | Request ID format | prv_ + lowercase UUIDv4 version/variant 정합성 |
| UP-U05 | Auth UID path segment | empty, /, ., .., __reserved__ 거부; 정상 UID 허용 |
| UP-U06 | createOrReadRequest exact replay | 동일 identity replay는 같은 ID/no-op |
| UP-U07 | createOrReadRequest identity conflict | 같은 request_id 다른 canonical/owner identity는 conflict |
| UP-U08 | Claim / lease generation | generation과 attempt_count 증가, current claim 반환 |
| UP-U09 | Lease takeover | 만료 후 generation N+1, N worker 차단 |
| UP-U10 | Stale release | request/owner/generation 불일치 시 zero write |
| UP-U11 | Auth create marker | marker+UID 일치만 수락, mismatch/absent면 RESPONSE_UNKNOWN |
| UP-U12 | Auth unknown response retry | 동일 request marker 재조회, duplicate Auth create 0 |
| UP-U13 | Crosswalk mapping | UID→owner 및 owner→UID conflict, exact replay no-op |
| UP-U14 | Lifecycle | expected-state mismatch 거부, PENDING→ACTIVATING→ACTIVE 순서 |
| UP-U15 | Auth enable ambiguous | readback 전 ACTIVE 전환 금지, ACTIVATING 유지 |
| UP-U16 | PARTIAL / RESPONSE_UNKNOWN resume | same request/UID/owner 유지, 새 ID 발급 없음 |
| UP-U17 | Secret redaction | password/token/HMAC secret/private key/raw provider exception이 Request/Audit/log에 없음 |
| UP-U18 | Master MFA preflight placement | verifier 1회 실행, transaction retry callback 재실행 시 MFA 재호출 0 |
| UP-U19 | FAILED cleanup | side effect 미확정이면 FAILED 거부; matching generation에서만 lock atomically clear |
| UP-U20 | Crosswalk/Auth/Account mismatch | 모든 방향 불일치 fail-closed, writes 0 |
| UP-U21 | Safe reason / audit contract | allowlist 이외 raw error 거부; 승인되지 않은 Audit 필드·Collection 생성 없음 |

### 5.2 Demo Firestore / Auth Emulator tests

모든 Emulator 테스트는 별도 승인된 실행 지시 및 06_3 검토 이후 demo-brewmap-next만 사용한다. 본 보고서에서는 실행하지 않는다.

| Local label | 검증 항목 | 합격 조건 |
|---|---|---|
| UP-E01 | 최초 USER_ACCOUNT + Request 생성 | 두 문서 원자 commit, 승인된 세 path 중 지정 path만 사용 |
| UP-E02 | 동일 request replay / orphan | same payload no-op, parent/child 한쪽 누락은 fail closed |
| UP-E03 | 서로 다른 request_id 동시 claim | 한 worker만 current lease 취득 |
| UP-E04 | Lease expiry takeover | server UTC 기준 generation N+1, old worker zero write |
| UP-E05 | Stale release / stale FAILED cleanup | 현재 active request/lease 불변, writes 0 |
| UP-E06 | Auth disabled user create + metadata marker | synthetic Auth user만, request marker exact match |
| UP-E07 | Auth create 응답 유실 / marker reconcile | duplicate user 없음; unknown은 RESPONSE_UNKNOWN 유지 |
| UP-E08 | Auth UID / Crosswalk / Account backpointer atomicity | 세 값이 한 transaction에서 일치하거나 전부 rollback |
| UP-E09 | UID 한 개 ↔ owner 두 개 동시 경쟁 | 정확히 1개 winner, loser UID_ALREADY_MAPPED |
| UP-E10 | owner 한 개 ↔ UID 두 개 동시 경쟁 | 정확히 1개 winner, loser OWNER_ALREADY_MAPPED |
| UP-E11 | Invalid Auth UID path segment | transaction 시작/쓰기 전 거부, writeCount=0 |
| UP-E12 | ABORTED transaction retry | 새 transaction에서 모든 read 재수행, bounded retry |
| UP-E13 | Auth + Firestore cross-system mismatch | Resolver fail-closed, 자동 Crosswalk reassign/delete 금지 |
| UP-E14 | PARTIAL / RESPONSE_UNKNOWN process restart | same request 상태를 reread/reconcile하고 동일 UID/owner 유지 |
| UP-E15 | Lifecycle/Auth activation | ACTIVATING commit → Auth enable → Auth readback → ACTIVE/COMPLETED |
| UP-E16 | Auth enable response unknown | Auth readback 전 ACTIVE 금지 |
| UP-E17 | Client Rules access | 세 승인 경로의 직접 client read/write 거부 |
| UP-E18 | Trusted Worker privilege boundary | Demo service identity 및 path allowlist 검증. Rules 테스트와 분리 |
| UP-E19 | Secret / credential leakage | emulator records/log/test artifacts에 secret/password/token 없음 |
| UP-E20 | Rollback / partial failure | Crosswalk transaction failure 시 account backpointer/request update도 함께 rollback |
| UP-E21 | Full retry / idempotency | Auth marker, Crosswalk exact replay, Request status, lifecycle 결과가 동일 request에서 no-op/reconcile |
| UP-E22 | No unapproved path | 세 승인 경로 이외 path/collection/database를 쓰면 test failure |

### 5.3 기존 테스트와 중복 여부

- PR #1 Mock tests는 Auth timeout 1건, Crosswalk 실패 1건, request ID 다른 사용자 충돌 1건, MFA mock, password policy, secret field 부재 등을 다룬다. 본 목록의 lease concurrency / repository atomicity / Firestore Emulator case는 검증하지 않는다.
- PR #18은 Firestore REST transaction retry와 Timer Worker/Auth token verification을 검증한다. Sidecar ProvisioningRepository 테스트는 아니다.
- PR #31은 Actor binding/Host resolver 경로 테스트다. PR #37의 deterministic Crosswalk document locator와 Provisioning Writer를 검증한 것으로 간주하지 않는다.
- PR #37 Demo Emulator plan은 Draft specification이며 실행 결과가 아니다.
- 공식 Test ID 발급 및 Test Matrix 변경은 00_11/06_3 승인 전 하지 않는다.

---

## 6. 실제 구현 착수 전 필요한 승인 목록

| 순서 | 승인 / 확정 사항 | 현재 상태 | 승인 전 차단 |
|---:|---|---|---|
| 1 | PR #37 Sidecar 계약 최종 closure: JSON Schema, AuthUid path validator, 필드/경로, Request ID, FAILED cleanup | Draft. 00_11은 조건부 승인/수정 요청, 02_7 최종 자체 판정은 보고 근거상 미확인 | Repository physical mapper/Writer 구현 |
| 2 | Alias Domain 정확한 값 및 승인된 runtime config 위치/운영 주체 | 미승인 | internal_alias 생성 및 Provisioning 실행 전체 |
| 3 | HMAC Secret 발급/보관/backup/recovery/rotation/versioning/운영 설정 | 알고리즘·ID 포맷만 승인, secret operation 미승인 | owner_user_id allocator 운영 및 Provisioning |
| 4 | Trusted Master principal/role, fresh MFA proof 검증 방식 및 recovery | port/mock만 존재 | request create/claim 전 preflight |
| 5 | Trusted server runtime 및 least-privilege service identity / Auth 관리 권한 | Timer Worker의 Firestore 전용 기반만 확인. Provisioning Auth admin scope 없음 | Auth user create/enable 및 sidecar Writer |
| 6 | ProvisioningRepository 메서드의 exact input/output/error/transaction ownership/claim-generation contract | PR #37 Draft method names 존재 | Repository implementation |
| 7 | Auth marker, UID readback, disabled/create/enable result unknown reconciliation contract | orchestration requirement만 존재 | real Auth Adapter |
| 8 | Audit physical mapping / allowed fields / recovery rule | 기존 audit_events 부분 호환만 인정 | Provisioning Audit Writer |
| 9 | PR #31 Crosswalk Reader의 deterministic identity_crosswalks/{auth_uid} refactor 및 zero-write path validation | query-based reader와 PR #37 deterministic path 사이 차이 확인 | Resolver/Repository 연결 |
| 10 | Demo Emulator test plan 및 exact-SHA test execution approval from 06_3 | PR #37 plan Draft, 실행 결과 없음 | Emulator validation |
| 11 | Actor Writer / Actor.status / BrewSession locator / owner_actor_id | 별도 승인·물리 증거 전 차단 | Actor/BrewSession 작업. Provisioning에서 actor_id는 null 유지 |
| 12 | Rules/Indexes/IAM/Production/merge/deploy | 이번 지시에서 금지 | 변경 및 운영 검증 금지 |

---

## 7. 조사 결론 및 05 권고

### 결론

1. **Firebase Auth Provisioning Writer는 현재 없음.** 기존 Firebase Auth adapter는 Client SDK login/password 기능이고, PR #1은 injected Auth port만 호출한다.
2. **ProvisioningRepository는 현재 없음.** 다섯 제안 메서드는 PR #37 Draft contract에 정의되어 있다. provisionUser()가 다른 메서드 조합을 호출하지만 Firestore 구현이나 transaction invariant를 제공하지 않는다.
3. **재사용 가능한 기반은 있음.** PR #18의 Firestore REST transaction transport, bounded transaction retry, single-document idempotent create, PR #18 Worker 인증/Firestore OAuth 패턴, PR #31 read-only Crosswalk/Actor resolver 로직은 향후 adapter 설계의 일부 재사용 후보다.
4. **기존 코드만으로 atomic provisioning은 보장되지 않는다.** Request create/claim, Auth UID + Crosswalk pair persist, lifecycle transition, release는 PR #37 transaction invariant와 일치하도록 새 Repository 구현이 필요하다.
5. **현재 실행은 선행조건 미충족으로 차단해야 한다.** Alias Domain 미승인, HMAC secret operation 미승인, 실제 Master MFA verifier 부재, Firebase Auth admin adapter 부재, PR #37 contract closure 미완료가 blocker다.
6. PR #37의 AuthUid JSON Schema ^[^/]+$는 최신 총괄 요구(빈 문자열, /, ., .., ^__.*__$ 거부)보다 느슨하다. Resolver runtime 및 zero-write tests와 함께 보완이 필요하다.

### 권고 개발 순서 (아직 실행 승인 아님)

A. 02_7 / 00_11이 Sidecar contract와 AuthUid path rule, exact transaction method semantics를 확정한다.  
B. 05는 승인된 세 경로 전용 pure mapper/validator 및 Mock 기반 Repository contract tests를 준비한다. Alias/HMAC runtime secret을 요구하는 실제 Provisioning 실행은 추가 승인 전 만들지 않는다.  
C. Trusted server Auth Adapter, Sidecar transaction repository를 별도 모듈로 구현하고, Master preflight를 transaction 밖에 둔다.  
D. 06_3의 Demo Emulator 승인 후 concurrent claim/Crosswalk atomicity/partial recovery/unknown outcome/stale worker test를 exact SHA로 검증한다.  
E. Audit mapping, Rules/IAM, Actor/BrewSession 등의 별도 승인 전에는 해당 기능을 완료 또는 Production-ready로 판정하지 않는다.

## 8. 이번 작업의 변경·실행 기록

- 변경한 파일: 이 보고서 1개
- Provisioning Writer: 미구현
- Firebase Auth 사용자 생성: 미실행
- HMAC Secret 발급/등록: 미실행
- Firebase / Firestore data write: 미실행
- Rules / Indexes / IAM 변경: 없음
- Migration / Merge / Deploy: 없음
- BM-SDB Schema v1.1.0 / DB Design v2.4 변경: 없음
- 테스트 실행: 없음. 이번 과제는 기존 코드 조사와 테스트 설계 제출 단계다.
- 공식 Test Matrix / BMN-TC-001~084 변경: 없음

**05_4 자체 판정: 조사·준비 산출물 완료. 실제 Provisioning Writer 착수는 선행 승인 및 PR #37 계약 보완 후 가능.**
