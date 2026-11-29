# ScamGuard 백엔드·AI 통합 계획

**2026-11-29 · 최종 검토안 · 통합 전**

**권장안은 최신 백엔드 ZIP의 작업 파일을 기준으로 삼고, AI ZIP에서는 피드백 생성에 필요한 파일만 가져오는 것이다.** 사례 배정·이벤트 처리·정산·출금·채점은 최신본이 계속 담당한다. 규칙 평가가 끝난 뒤 기존 피드백 API 안에서 별도 Java 라이브러리를 호출한다. 이번 단계에서는 소스코드, DB, 시드 JSON을 수정하지 않았고 통합 빌드나 실제 Claude 호출도 실행하지 않았다.

## 1. 현재 코드 차이점

아래에서 ‘최신본’은 `ScamGuard-backend.zip/backend/`, ‘AI본’은 `ScamGuard-AI.zip` 내부 `ScamGuard-AI/backend/`를 뜻한다. 비교 시 CRLF/LF 차이는 제외했다.

| 비교 범위 | 직접 확인한 결과 |
|---|---|
| 운영 Java | 공통 파일 31개 중 29개 동일. 공통 파일에서 내용이 다른 것은 `EventService.java`와 `FeedbackService.java` 두 개다. |
| 한쪽에만 있는 운영 Java | 최신본에는 `WithdrawalEventHandler.java`, AI본에는 `ClaudeFeedback.java`와 `FeedbackEvidence.java`가 있다. |
| 데이터·설정 | JOB 18개·SIDE 18개 시드와 `database/`의 스키마·제약·ERD 3개가 양쪽에서 동일하다. 운영 리소스 중 차이는 `application.properties`다. |
| 빌드·테스트 | AI본은 `settings.gradle`에서 형제 디렉터리 `../ai`를 포함하고 `build.gradle`에서 해당 라이브러리에 의존한다. 기존 백엔드 테스트 파일은 동일하며, AI본에는 피드백 통합 테스트와 전용 테스트 데이터가 더 있다. |
| 기준 버전 | 최신 ZIP 안에 포함된 Git HEAD는 `e0d0d00`이다. 이 커밋에는 출금 핸들러가 없고 `EventService`도 ZIP의 작업 파일과 다르다. 병합 기준은 HEAD만으로 복원할 수 없다. AI본의 정확한 분기 커밋은 미확인이다. |

### EventService.java — 최신본의 변경을 보존해야 하는 이유

| 처리 지점 | AI본 | 최신본과 실제 영향 |
|---|---|---|
| `applySettlementUpdates()`의 업무 식별 | `requiredCorrectResult`가 있으면 이벤트가 `WORK_TASK_COMPLETED`여야 한다. 현재 이벤트의 `targetId`로 검수 결과를 찾고 정산 UPDATE의 업무 ID에도 그 값을 쓴다. | `session_id + settlement_id`로 정산 행의 `task_id` 한 건을 먼저 찾는다. `completedTaskResults[taskId].correct`를 검사하고 실제 업무 ID로 UPDATE한다. 다른 종류의 이벤트가 과거 업무 정답에 따라 정산을 갱신하는 경우에도 올바른 업무를 참조한다. |
| 이미 지급한 정산 | UPDATE에 기존 지급 상태 보호 조건이 없다. | SQL에서 `PAID → BLOCKED`를 막는다. 갱신 건수가 1이 아니면 예외를 던지므로 해당 이벤트 트랜잭션이 롤백될 수 있다. 모든 상태 역행을 막는 일반 규칙으로 확대 해석하지 않는다. |
| `processEvent()`의 트리거 | 이벤트명·대상·단계가 맞으면 효과를 적용한다. 실행한 트리거 ID를 따로 기록하지 않는다. | 세션 상태의 `triggeredTriggerIds`를 읽고, 필드가 없으면 빈 배열을 만든다. 이미 실행된 ID를 건너뛰고 효과 적용 후 ID를 추가한다. 기존 세션에 필드가 없어도 처리할 수 있지만 과거 실행 이력을 소급 복원하지는 않는다. |
| 요청 재전송 | 두 버전 모두 같은 `eventId`와 같은 요청 데이터면 저장한 응답을 복원하는 경로가 있다. | 동일 요청 재전송 방지와 다른 이벤트에서 같은 트리거 효과를 반복 적용하지 않는 보호는 별도다. 각각 회귀 시험이 필요하다. |

보존할 결과의 예는 SIDE의 가상 출금이다. 최신 `WithdrawalEventHandler`는 `VIRTUAL_WITHDRAWAL_REQUESTED / SIDE_WITHDRAWAL`을 받는다. `AVAILABLE` 정산에 연결된 정답 업무 보수만 합산하고 선입금 요구, 최소액 미달, 출금 가능을 판정한다. `BLOCKED`는 **정산 상태**이며 출금 응답의 상태값은 `DEPOSIT_REQUIRED`, `MINIMUM_NOT_MET`, `AVAILABLE` 세 가지다. 출금 조회로 지급액이나 정산 상태를 바꾸지 않는다.

### FeedbackService.java — 바뀌는 부분과 양쪽의 공통 계약

| 처리 지점 | 최신본 | AI본 |
|---|---|---|
| 공급자 호출 | 서비스가 `RestClient`를 보유한다. `createAiFeedback()`에서 헤더·본문을 직접 만들어 Anthropic `/v1/messages`로 전송한다. | 서비스를 `ClaudeFeedback`에 연결하고, 별도 모듈의 `FeedbackClient`가 SDK로 요청한다. 어댑터가 키·활성화·타임아웃·SDK 자원 해제를 관리한다. |
| 입력 생성 | 판정·점수·대응·이유·완료/미완료 조사·위험 행동·행동 순서를 `analysisData`로 만든다. 프롬프트와 데이터를 한 사용자 메시지로 보낸다. | 조회 SQL과 `FeedbackData`에 `scenarioId`를 추가한다. 행동을 `Action(eventName,targetId,sequenceNo)`로 읽고, `createInput()`에서 `verifiedFacts`를 추가한다. 자유서술의 이메일·일부 숫자열을 가린 뒤 전송한다. 시스템 프롬프트와 입력 JSON을 구분한다. |
| 검증 | 정상 종료를 확인하고 텍스트 블록을 합쳐 네 해설 필드를 직접 검사한다. | 호출 전 입력 스키마·판정 일관성·근거에 대응하는 행동을 검증한다. 응답은 정상 종료, 텍스트 블록 1개, JSON 스키마 검증을 거친다. 중복 키·뒤따르는 JSON·추가 필드도 거부한다. 형식 검증만으로 문장의 교육 품질까지 보장되지는 않는다. |
| FALLBACK | 정오·조사 수행 여부에 따른 기본 해설을 만든다. 활성·키 조건을 만족하면 AI 생성을 시도한다. | 기본 해설을 먼저 만들고 유효한 AI 결과가 있을 때 교체한다. 미확인 경로 제출·송금 선택 또는 위험 기록을 개선점에 반영하고, 유형별 권고를 제공한다. 비활성·키 누락은 빈 결과, 호출·검증 오류는 FALLBACK 경로다. |
| 저장·응답 | 두 버전 모두 완료 세션을 확인하고 세션 행을 잠근다. 기존 피드백이 있으면 재사용하고 새 피드백은 `ai_feedback`에 저장한다. | AI본의 현행 잠금 범위도 최신본과 같다. 최종안에서는 완료 조건·기존 행 재사용·응답을 보존하고 잠금 범위는 아래 2절대로 변경한다. 모델 출력은 `summary, strengths, improvements, recommendation`이다. `preventionTips`는 사례 데이터, `feedbackSource`는 서버가 제공한다. 모델에 점수나 정답을 쓰게 하지 않는다. |

## 2. 통합이 필요한 기능

**권장 구조는 기존 피드백 서비스가 게임 데이터 조회·저장 책임을 유지하고, Claude 요청 및 검증을 `ai/` 라이브러리에 맡기는 방식이다.** 직접 HTTP 방식은 의존성과 파일 수가 적고 이미 FALLBACK 사용 기록이 있어 기준선 확보에 유리하다. 반면 조사하지 않은 내용을 칭찬하지 않도록 하려면 입력 구성과 검증이 필요하다. AI본에 이미 그 코드와 장애 시험이 있어, 최신 서비스 안에서 별도로 다시 작성하는 비용을 줄일 수 있다. 대가는 Gradle 복합 빌드, SDK 의존성, 더 엄격한 스키마의 검증 부담이다.

- **`ClaudeFeedback.java` 도입을 권장한다.** 선택한 모듈을 Spring 설정과 연결하는 어댑터다. 비활성 또는 키가 비면 SDK 클라이언트를 생성하지 않는다. 기본 제한시간 20초, SDK 자동 재시도 0회이며 앱 종료 시 클라이언트를 닫는다. SDK 도입 전까지는 기존 REST 경로만으로도 피드백 API와 FALLBACK을 사용할 수 있다.
- **`FeedbackEvidence.java`도 함께 도입한다.** 사례의 `content.evidence`와 실제 `(eventName,targetId)` 쌍이 일치한 사실만 넘긴다. 예를 들어 공식 페이지의 증거는 그 페이지 ID에 `OFFICIAL_INFO_VIEWED` 기록이 있을 때만 포함한다. 현재 JOB·SIDE 시드 36개에서 증거 162건의 참조 대상·본문을 정적으로 대조했고, 해당 sourceType과 페이지 유형은 코드가 지원한다. 정산 조회 매핑도 있으나 현 시드의 증거 162건에는 정산 유형이 없다. 출금·업무 기록 자체를 새로운 사실로 지어내지 않는다.
- **모델 입력만 확장한다.** `scenarioId`는 기존 조회 JOIN에서, `verifiedFacts`는 기존 JSON과 행동 기록에서 얻는다. 이를 그대로 SDK 입력에 제공해야 모듈의 필수 스키마를 충족한다. `POST /api/sessions/{sessionId}/feedback`과 `GET /api/sessions/{sessionId}/result`의 공개 응답 구조, 세션 완료 조건, 서버 채점은 유지한다.

### 프로젝트 규모에 맞는 배포 단위

**권장 구성은 Spring Boot 애플리케이션 1개와 같은 JVM에서 호출되는 Java 라이브러리 1개다.** `includeBuild('../ai')`는 빌드 시 로컬 라이브러리를 연결한다. 운영 진입점은 백엔드의 bootJar 하나이고 별도 포트나 내부 HTTP API는 필요하지 않다. `FeedbackSample`은 개발용 CLI다. Gradle 모듈의 개수와 운영 서버의 개수를 구분한다.

| 선택지 | 이 프로젝트에 미치는 영향 | 판정 |
|---|---|---|
| 기존 `ai/` Gradle 빌드를 형제 모듈로 연결 | 이미 프롬프트·스키마·SDK·테스트가 모듈 안에 모여 있다. 팀이 독립 시험을 유지하면서 백엔드 한 개를 배포할 수 있다. CI와 패키징에서는 `backend/`와 `ai/`를 함께 체크아웃해야 한다. | **채택 권장.** 기존 구조를 재사용하는 변경량이 가장 작다. |
| AI 파일을 백엔드 소스 트리에 편입 | 빌드 루트는 하나가 되지만 의존성·리소스·테스트를 다시 배치해야 한다. | CI가 형제 디렉터리를 포함할 수 없는 등 실제 제약이 확인될 때의 대안이다. |
| 별도 AI 서버 | 독립 배포나 확장에 유리하지만 내부 호출 인증·타임아웃·장애 처리와 추가 운영 단위가 생긴다. | 현재 확인된 호출자는 게임 백엔드 하나다. 이번 범위에서는 도입 근거가 부족하다. |

### 트랜잭션과 동시 요청 처리

최신본 `FeedbackService.java`의 57행은 메서드 전체에 `@Transactional`, 65행은 `play_session ... FOR UPDATE`, 213행은 Claude 호출, 226행은 피드백 INSERT다. 따라서 느린 모델 응답 동안 DB 연결과 행 잠금을 점유한다. AI본의 SDK만 이식해도 이 문제는 남는다.

| 순서 | 트랜잭션과 책임 |
|---|---|
| ① 짧은 읽기 | 완료된 세션인지 확인하고 평가 ID 및 저장된 피드백을 조회한다. 세션 없음·미완료의 기존 404·409를 유지한다. 기존 결과가 있으면 즉시 반환한다. 이 조회에서 세션 행을 잠글 필요는 없다. |
| ② 같은 평가의 요청 합치기 | 트랜잭션이 끝난 후 서비스 인스턴스의 `ConcurrentHashMap<evaluationId, CompletableFuture<결과>>`에 `putIfAbsent`로 대표 요청 하나를 정한다. 나머지는 DB 연결 없이 같은 결과를 기다린다. 다른 평가 ID는 독립적으로 처리한다. 네트워크 호출을 map의 계산 함수 안에서 수행하지 않는다. |
| ③ 입력 확보와 생성 | 대표 요청이 짧은 읽기 트랜잭션에서 기존 행을 **다시** 확인한다. ① 이후 다른 요청이 저장했으면 이를 반환한다. 없으면 확정 점수·판단·행동·증거·예방 수칙을 메모리에 복사해 읽기를 끝낸다. 여러 조회가 같은 시점을 봐야 하면 읽기 전용 REPEATABLE READ 스냅샷을 사용한다. 이후 **애플리케이션 트랜잭션과 DB 연결을 보유하지 않은 상태에서** 모델을 호출한다. 비활성·키 누락·공급자 오류·잘못된 모델 응답은 이 입력을 이용해 FALLBACK으로 처리한다. |
| ④ 짧은 저장 | READ COMMITTED 쓰기 트랜잭션에서 기존 `ai_feedback.evaluation_id UNIQUE`를 사용해 `INSERT ... ON CONFLICT (evaluation_id) DO NOTHING RETURNING feedback_id`를 실행한다. 충돌이면 **다음 SQL 문**에서 같은 evaluationId로 기저장 행 전체를 읽는다. 자신이 만든 후보 대신 실제 저장된 ID·내용·출처를 반환한다. 먼저 저장된 FALLBACK을 뒤늦은 AI 응답으로 덮어쓰지 않는다. |
| ⑤ 응답과 정리 | 저장 **커밋 후** 대표 요청이 future를 완료해 대기 요청들에 동일한 결과를 전달한다. 저장 실패 시 예외로 완료하고 성공 응답을 내지 않는다. 성공·실패 모두 `finally`에서 `remove(key, 해당 future)`로 정리한다. 한 대기자의 타임아웃·취소로 대표 작업을 취소하거나 map 항목을 조기에 제거하지 않는다. |

서비스가 소유하는 짧은 읽기·쓰기 경계는 Spring `TransactionTemplate`로 표현할 수 있다. 공개 진입점은 트랜잭션 밖에서 호출되도록 하고, 상위 트랜잭션이 실수로 감싸지 않게 경계를 검사한다(예: 프록시를 거치는 공개 메서드에 `Propagation.NEVER`). 전체 메서드에 트랜잭션을 둔 채 저장만 `REQUIRES_NEW`로 바꾸면 대기 중 원래 트랜잭션이 남는다. DB 오류·커밋 실패는 AI 실패와 구별한다. 커밋 결과가 불명확하면 다음 요청이 기존 행부터 확인한다. [Spring 트랜잭션 경계](https://docs.spring.io/spring-framework/reference/data-access/transaction/programmatic.html) · [PostgreSQL READ COMMITTED와 충돌 처리](https://www.postgresql.org/docs/current/transaction-iso.html)

**보장 범위.** 서버 인스턴스 수는 첨부에서 확인되지 않았다. 단일 JVM이 정상 동작하는 동안 같은 평가의 동시 요청은 대표 호출 한 번을 공유한다. 여러 JVM·롤링 배포에서는 같은 평가에 대해 프로세스별 호출이 겹칠 수 있어도 DB에 확정되는 결과는 최대 한 행이다. 모델이 응답한 직후 커밋 전에 프로세스가 종료되면 다음 요청이 다시 호출할 수 있다. 현 스키마의 UNIQUE만으로 외부 호출의 정확히 한 번 실행을 보장할 수는 없다. 배포 전 인스턴스 수를 확인하고, 다중 JVM에서 정상 운영 중 중복 호출 비용까지 반드시 막아야 한다면 평가별 단일 작업 소유권을 프로세스 간에 조정하는 방식이 별도 결정 사항이다. 이번 기본안에 외부 대기 내내 연결을 점유하는 DB advisory lock이나 진행 중임을 뜻하는 가짜 FALLBACK 행은 도입하지 않는다.

## 3. 통합하지 않아도 되는 기능

AI본의 이벤트·세션·판단·결과 컨트롤러와 서비스, 시드 로더, DB 파일을 가져올 이유가 없다. AI ZIP 전체를 덮어쓰면 최신 출금 처리와 트리거 보호가 누락될 수 있다. INV·TRAVEL 피드백 시험 예시는 피드백 모듈의 검증 용도로만 둔다. 해당 테스트 데이터를 운영 시드로 옮기지 않는다. SDK로 전환한 뒤 기존 직접 HTTP 호출을 2차 호출 경로로 남길 필요도 없다. 생성 실패 시 기존 FALLBACK을 제공한다.

## 4. 파일별 수정 계획

경로는 최신 ZIP 루트 기준이다. 표의 `java/…/`는 각 소스 루트 아래 기존 Java 패키지를 뜻한다.

| 분류 | 대상 파일 | 계획 |
|---|---|---|
| 수정 | `backend/src/main/java/com/scamguard/backend/feedback/FeedbackService.java` | 최신본에서 시작해 `RestClient/createAiFeedback()`를 어댑터 호출로 교체한다. 조회·레코드의 scenarioId, 정렬한 Action 목록, 근거 추출·마스킹, 오류 처리와 유형별 FALLBACK을 선별 반영한다. 기존 행 우선 반환과 응답 필드를 보존한다. 메서드 전체 트랜잭션을 제거하고 아래의 읽기·생성·저장 경계와 동일 평가 요청 공유를 적용한다. |
| 수정 | `backend/build.gradle`, `backend/settings.gradle` | 각각 `implementation 'com.scamguard:scamguard-feedback'`, `includeBuild('../ai')`를 반영한다. 모듈의 group/name과 상대경로가 일치해야 한다. |
| 수정 | `backend/src/main/resources/application.properties` | AI 활성 플래그·모델·타임아웃을 환경에서 지정하도록 하고 기본은 비활성으로 둔다. 기존 API 키 환경 참조와 게임·시드 설정은 유지한다. |
| 추가 | `backend/src/main/java/com/scamguard/backend/feedback/{ClaudeFeedback,FeedbackEvidence}.java` | 각각 SDK 연결과 근거 추출을 담당한다. 같은 패키지의 `FeedbackEvidence.Action` 참조까지 함께 이식한다. |
| 추가 | 형제 모듈 `ai/build.gradle`, `ai/settings.gradle`, `ai/src/main/java/com/scamguard/ai/FeedbackClient.java`, `ai/src/main/resources/{input.schema.json,feedback.schema.json,feedback-prompt.txt}` | JSON 두 개는 AI 검증 규격이다. 운영 사례 JSON과 별개다. 원본 모듈 구성으로 옮길 때 Gradle wrapper와 application 플러그인이 참조하는 `FeedbackSample.java`도 일치시킨다. 샘플 실행은 검증 필수가 아니다. |
| 추가 · 시험 전용 | `ai/src/test/java/com/scamguard/ai/FeedbackClientTest.java`, `backend/src/test/java/com/scamguard/backend/feedback/FeedbackIntegrationTests.java`, `backend/src/test/resources/feedback/cases.json` | 입력 검증·공급자 오류·저장·재조회 시험을 이식한다. 새 경계의 시험에서는 클래스 수준 트랜잭션을 제거하고 전용 DB에 커밋된 준비 데이터와 명시적 정리를 사용한다. 독립 모듈 단위 시험과 실제 이벤트 API를 통한 회귀를 별도로 실행한다. |
| 유지 | 최신 `event/EventService.java`, `event/scenario/WithdrawalEventHandler.java`, 공통·SIDE·정산 핸들러, `session/`, `memo/`, `decision/`, `result/`, `feedback/FeedbackController.java` | AI본 내용으로 교체하지 않는다. 피드백 호출 전후의 게임 동작을 기준선과 비교한다. |
| 유지 | `backend/src/main/resources/seed/{job,side}/`, `database/{schema.sql,constraints.sql,scamguard-common.erd.json}` | 운영 파일 변경 없음. 통합 브랜치의 diff에서 변경 건수 0을 검사한다. |

## 5. 예상되는 문제점

| 조건 | 예상 영향과 대응 |
|---|---|
| 패키징에서 형제 `ai/`나 리소스 누락 | 복합 빌드 해석 실패 또는 런타임 스키마·프롬프트 로드 실패. Java 21에서 저장소 전체 체크아웃으로 빌드하고 실제 bootJar의 기동까지 확인한다. |
| 두 JSON 라이브러리 혼용 | 백엔드는 `tools.jackson`, AI 모듈은 `com.fasterxml.jackson`을 쓴다. 두 모듈 사이에는 기존 어댑터처럼 JSON 문자열을 전달한다. SDK·스키마 검증기의 런타임 의존성도 확인한다. |
| 마스킹·증거 매칭의 경계 | 자유 서술 가림은 정규식 기반이라 과잉 가림과 누락 가능성이 있다. 저장된 판단 이유와 외부 전송용 문자열을 구분한다. `NOTE_SAVED`처럼 targetId가 없는 로그, 근거가 없는 사례, 같은 대상에 다른 이벤트가 있는 경우를 시험한다. |
| 외부 응답 지연과 재요청 | 두 서비스 모두 세션 행 잠금을 보유한 트랜잭션 안에서 외부 요청을 수행한다. 최종안의 분리된 트랜잭션 및 평가별 요청 공유가 이 점유를 해소하는지 지연된 모의 응답으로 확인한다. 기존 FALLBACK도 재사용되므로 실제 호출 시험은 피드백이 없는 새 완료 세션으로 한다. |
| 테스트 통과 범위 오해 | AI본 통합 시험은 시험 행을 SQL로 구성하고 모의 제공자를 호출한다. 실제 이벤트 경로·출금이나 실모델 품질을 검증하지 않는다. 환경 플래그가 없으면 이 시험이 건너뛰어질 수 있다. |
| 전환 후 장애 | 새 생성만 멈추려면 AI를 비활성화하고 새 평가에서 FALLBACK을 확인한다. 시작·클래스 로딩·빌드 문제라면 의존성과 피드백 변경을 포함한 통합 커밋 단위로 이전 검증 버전에 복귀한다. 기존 피드백 행은 재생성하지 않는다. |

## 6. 권장 통합 순서

1. **기준선 고정.** 최신 ZIP의 작업 파일과 Git HEAD 차이를 기록하고 출금 핸들러를 포함한 기준 커밋을 확보한다. 격리된 시험 환경에서 JOB·SIDE 대표 세션의 상태·점수·FALLBACK 응답을 기록한다. UUID·시각 등 매번 달라지는 값은 비교에서 분리한다.
2. **모듈 단독 검증.** `ai/`와 그 시험을 추가하고 스키마·SDK의 모의 성공·거부 동작을 확인한다. 이 단계에서 게임 서비스 호출 경로는 기존 상태다.
3. **피드백 경계 연결.** 먼저 지연을 제어하는 모의 생성기로 2절의 짧은 트랜잭션·평가별 요청 공유·충돌 저장을 검증한다. 이후 Gradle과 어댑터·증거 추출을 추가하고 `FeedbackService`를 연결한다. 먼저 AI 비활성 상태에서 기동·저장·재조회와 유형별 FALLBACK을 확인한다.
4. **모의 성공·실패와 게임 회귀.** 테스트 제공자 활성 상태에서 성공·오류·동시성을 검증한 뒤 JOB·SIDE 실제 API 경로를 기준선과 비교한다. 게임 로직·시드·DDL에 diff가 있으면 변경 이유를 해소하기 전까지 병합을 보류한다.
5. **실제 Claude 검증을 별도 기록.** 권한 있는 시험 환경에서 모의 제공자를 제외하고 실제 사용 가능한 모델·키로 새 완료 세션을 검증한다. 성공 로그의 비민감 식별 정보, 저장한 출처, 내용 품질을 확인한다. 이 단계의 성공을 확인하기 전까지 실모델 연동 상태는 ‘테스트 필요’다.

## 7. 검증 방법과 완료 기준

**아래 명령과 판정은 향후 구현 후 실행할 계획이다.** JDK 21 및 기존 스키마가 준비된 전용 PostgreSQL 시험 DB를 사용한다. DB 통합 시험에는 전용 `SPRING_DATASOURCE_URL`, 접속 자격, `SCAMGUARD_FEEDBACK_DB_TEST=true`를 설정한다. 운영 시드 로더는 비활성으로 둔다. Windows에서는 각 디렉터리에서 `gradlew.bat`를 사용한다.

| 시험 | 실행 및 합격 기준 |
|---|---|
| 빌드·단위 시험 | `ai/`에서 `./gradlew clean test`, `backend/`에서 `./gradlew clean build`. 두 빌드의 실제 실행·실패·건너뜀 개수를 확인한다. 생성된 bootJar로 AI 비활성 상태에서 기동하고 `GET /api/health` 응답을 확인한다. |
| 입력·출력 검증 | 스키마 필드 누락, 판정 모순, 행동 없는 근거는 호출 전에 거부. 정상 응답은 해설 4개 필드만 수락. 잘린 생성·빈 배열·잘못된 자료형·점수 추가·중복 키는 거부하고 서비스가 FALLBACK을 저장해야 한다. |
| 장애·저장 계약 | 비활성·빈 키면 외부 호출 0회. 모의 401·429·503·시간 초과·불량 JSON이면 `FALLBACK`. 모의 성공이면 `AI`. 두 경우 모두 점수와 `preventionTips` 유지, 재조회 시 같은 feedbackId. 동시 요청 검증은 아래 추가 합격 기준에 따른다. |
| JOB 회귀 | 활성 사례로 실제 세션 시작 → 메시지·질문·공식 페이지·전화 → 판단 → 피드백 → 결과 조회. 동일 행동·선택의 판단/조사/대응 점수와 해금 상태가 통합 전과 일치해야 한다. 완료 전 피드백은 거절돼야 한다. |
| SIDE 정산·출금 | 실제 이벤트로 검수 정답/오답, `PENDING/PAID/AVAILABLE/BLOCKED`, 출금 가능액 최소액 미만·경계값·이상, 선입금 요구를 확인한다. 출금 후 단계·정산 상태·지급액 보존, 로그 기록, 기존 1,200원 지급 사례를 확인한다. SIDE 정상 HARD의 동일 기록·선택으로 30+40+30도 재확인한다. |
| 멱등성·격리 | 같은 eventId·본문은 저장 응답을 복원하고 다른 본문은 충돌. 새 eventId로 같은 조건을 만나도 동일 트리거의 정산 효과를 중복 적용하지 않는지 검증한다. `PAID → BLOCKED` 거부 시 전체 트랜잭션 결과와 다른 세션 무영향을 확인한다. |
| 실모델 해설 | JOB·SIDE 새 완료 세션에서 실제 모델 호출과 `feedbackSource=AI` 저장을 함께 확인한다. 플레이어가 열지 않은 증거를 보았다고 쓰지 않는지, 점수·정답·금액이 원기록과 일치하는지 읽어 본다. 화면의 ‘AI’ 제목만으로 판정하지 않는다. |

**트랜잭션·동시성 추가 합격 기준** — 격리된 PostgreSQL 시험 DB와 지연을 제어하는 모의 제공자를 사용한다. AI ZIP의 `FeedbackIntegrationTests`는 클래스 수준 `@Transactional`이다. 그 상태에서 같은 스레드로 서비스를 호출하면 실제 경계와 달라지며 별도 스레드는 미커밋 준비 데이터를 볼 수 없다. 데이터 준비를 먼저 커밋하고 각 요청을 별도 스레드·연결로 실행하며 시험 후 해당 시험 행을 정리한다.

1. 같은 완료 평가에 동시 요청 10건을 보내고 첫 공급자 응답을 일시 정지한다. 단일 JVM 기준 제공자 호출 1회, 성공 응답 10건의 feedbackId·출처·내용 일치, DB 1행이 합격 기준이다. 실패 응답을 주입해 FALLBACK에서도 반복한다. 서로 다른 두 평가의 대표 작업은 동시에 진행할 수 있어야 한다.
2. 모델 대기 중 대표 호출 스레드에서 활성 Spring 트랜잭션이 없음을 확인하고, 별도의 DB 연결로 동일 세션 행에 `SELECT ... FOR UPDATE NOWAIT`가 즉시 성공하는지 확인한 뒤 해제한다. 연결 풀 지표도 확인해 모델 대기 시간만큼 연결을 점유하지 않는지 본다.
3. 독립된 두 인스턴스가 동일 평가를 동시에 저장하도록 해 한 행만 커밋되고 두 응답 모두 그 행을 반환하는지 검증한다. 선행 후보가 FALLBACK이고 후행 후보가 AI인 경우도 포함한다. 이 시험은 공급자 호출 수와 DB 저장 행 수를 따로 기록한다.
4. 대표 요청의 저장 실패·대기자 취소·커밋 후 응답 유실을 주입한다. 공유 항목이 남거나 대기자가 무기한 정지하지 않아야 한다. 커밋 후 재요청은 모델 호출 없이 같은 결과를 반환하고, 커밋 전 중단은 다음 요청으로 복구할 수 있어야 한다.

**현재 증거의 한계.** AI본 README에는 모의 제공자로 Spring 테스트 19건·모듈 테스트 13건이 통과했다는 팀 기록이 있다. 최신본에는 SIDE 일부 수동 성공 기록이 있다. 이는 통합 전 각 자료의 증거이며, 이번 검토에서 통합 빌드·게임 회귀·실제 Claude 성공을 재현한 것은 아니다.
