# 03. Claude API 연동 설정·입출력 명세

> 작업: Claude API 인증·요금·응답 구조 확인 및 연동 설계 / Claude API 호출 모듈 시제품 구현
> 코드: `feedback/client/ClaudeFeedbackClient.java`, `AiProperties.java`, `feedback/AiConfig.java`, `application.properties`
> SDK: 공식 Anthropic Java SDK `com.anthropic:anthropic-java:3.3.0` (Spring Boot 4.1.2 / Java 21)

## 1. 인증

| 항목 | 내용 |
|---|---|
| 방식 | API 키 (`x-api-key` 헤더는 SDK가 처리) |
| 주입 | 환경 변수 `ANTHROPIC_API_KEY` → `scamguard.ai.api-key=${ANTHROPIC_API_KEY:}` |
| 금지 | 코드·`application.properties`·Git에 키 직접 기록 금지. 로그에 키·판단 근거 원문을 남기지 않음 |
| 키 없음 | `DisabledFeedbackModelClient`가 주입되어 **모든 피드백이 FALLBACK**(서비스는 정상 동작) |

```bash
export ANTHROPIC_API_KEY=sk-ant-...      # Windows PowerShell: $env:ANTHROPIC_API_KEY="sk-ant-..."
./mvnw spring-boot:run
```

## 2. 설정값 (`scamguard.ai.*`)

| 키 | 기본값 | 설명 |
|---|---|---|
| `enabled` | true | false면 호출하지 않고 항상 FALLBACK |
| `model` | `claude-haiku-5-5` | 기본 모델(Haiku 5.5). 응답 속도와 비용을 우선해 선정 |
| `effort` | `low` | 사고 깊이. 결과 화면 대기 시간을 고려해 low로 시작, 품질 측정 후 조정 |
| `max-tokens` | 16000 | 응답 최대 토큰. Haiku 5.5는 사고가 기본으로 켜져 있고 사고 토큰도 포함되므로 여유 있게(실제 사용분만 과금). 피드백 본문은 약 0.5~1k 토큰 |
| `timeout` | 20s | **전체 대기 상한**. 넘으면 호출 스레드를 인터럽트하고 즉시 FALLBACK 저장(`FeedbackService`) |
| `max-retries` | 0 | SDK 자동 재시도. 20초 상한 안에서 재시도는 대부분 시간 초과로 끝나고 과금만 늘어 기본 0(실패는 FALLBACK) |

## 3. 요청 구조 (Messages API `POST /v1/messages`)

```
system:
  [0] 공통 프롬프트 (역할·절대 규칙·이벤트 해석·근거 분석·출력 규칙)      ← 4개 시나리오 공통
  [1] 시나리오 교육 기준 (JOB/SIDE/INV/TRAVEL 중 1개) + cache_control     ← 캐시 중단점
messages:
  user: "<play_record>{AI 입력 JSON}</play_record>" + 데이터/지시 구분 안내
output_config:
  effort: low
  format: { type: json_schema, schema: ai-output.schema.json (길이·개수 키워드 제거본) }
thinking: (생략 = Haiku 5.5 기본 adaptive. budget_tokens는 400 오류)
```

설계 이유
- **고정 내용 → system 앞쪽, 변동 내용 → user**: 프롬프트 캐싱은 접두사 일치 방식이므로 시나리오별로 캐시 4개가 생긴다. 공통+시나리오 system은 약 1만 자(추정 7~9천 토큰)로 최소 캐시 길이를 넘는다. 실제 적중은 `usage.cache_read_input_tokens`로 확인한다(라이브 테스트가 기록).
- **구조화 출력(output_config.format)**: JSON 형식 오류를 1차로 줄인다. 길이·개수 제약(`maxLength`, `maxItems` 등)은 API 스키마가 지원하지 않으므로 전송본에서 제거하고, 2차로 `FeedbackResponseValidator`가 모든 규칙을 검사한다.
- **assistant prefill 사용 안 함**: Haiku 5.5에서 400 오류. 형식은 구조화 출력과 system 지시로 제어한다.
- **temperature 등 샘플링 값 지정 안 함**: Haiku 5.5에서 기본값 외에는 400 오류.
- **거절(refusal)**: Haiku 5.5는 서버 측 대체 모델이 없으므로 `stop_reason=refusal`이면 기본 해설로 대체한다.

## 4. 응답 구조와 처리

| 응답 필드 | 처리 |
|---|---|
| `content[]` | `text` 블록만 이어 붙여 원문으로 사용. `thinking` 블록(기본 표시 생략, 빈 문자열)은 무시 |
| `stop_reason` | `end_turn`만 정상. `refusal` → `STOP_REASON_REFUSAL`, `max_tokens` → `STOP_REASON_MAX_TOKENS`로 FALLBACK |
| `model` | 실제 응답 모델(서버 측 대체가 일어나면 달라질 수 있어 로그에 기록) |
| `usage` | `input_tokens`, `output_tokens`, `cache_read_input_tokens` 로그 기록 |

녹화된 응답 샘플: `src/test/resources/fixtures/sample-messages-response.json` (SDK 타입으로 파싱되는지 테스트로 확인).

## 5. 처리 흐름과 시간 제한

```
판단 제출 → play_decision 저장 → 규칙 기반 평가 → play_evaluation 저장 + EvaluationCompletedEvent 발행
  └(커밋 후, 가상 스레드) FeedbackService.generateFor(sessionId)
       ├ 이미 ai_feedback 있으면 재사용(중복 방지, 세션 미완료면 완료 처리)
       ├ FeedbackInputAssembler: DB → AI 입력 JSON
       ├ PromptBuilder: system 2블록 + user
       ├ Claude 호출 (CompletableFuture.get(timeout))  ── 실패/초과 → FALLBACK
       ├ stop_reason 확인                              ── end_turn 아님 → FALLBACK
       ├ FeedbackResponseValidator                     ── 위반 1개 이상 → FALLBACK
       └ [한 트랜잭션] ai_feedback 저장(feedback_source = AI | FALLBACK, evaluation_id UNIQUE) + play_session.status = COMPLETED
결과 조회 GET /api/sessions/{id}/results: 피드백 전이면 status=EVALUATING(프론트 로딩), 후면 COMPLETED
```

판단 제출 API는 Claude를 기다리지 않는다(비동기). 최악의 경우 대기 = `timeout`(20초) 후 기본 해설.

## 6. 요금 (2026-11 기준, 1M 토큰당)

| 모델 | 입력 | 출력 | 캐시 읽기 |
|---|---|---|---|
| Claude Haiku 5.5 (기본) | $0.10 | $0.50 | $0.01 |
| Claude Sonnet 5.5 | $2.00 | $10.00 | $0.10 |
| Claude Opus 5.5 | $4.00 | $20.00 | $0.20 |

**플레이 1회 추정(Haiku 5.5)**: system 약 8천 토큰(캐시 적중 시 $0.0001) + user 약 2.5천 토큰($0.0003) + 출력·사고 약 1~2천 토큰($0.001) ≈ **$0.002 내외**. **실측(2026-12-10, 16플레이)**: 플레이당 입력 약 1천 + 캐시 읽기 약 5.4천 + 출력 약 0.8천 토큰, 16회 합계 약 $0.011 → 플레이당 약 $0.0007.

## 7. 오류 처리 매핑

| 상황 | fallbackReason | 결과 |
|---|---|---|
| API 키 없음/비활성 | MODEL_ERROR | FALLBACK 저장 |
| 네트워크·5xx·429(재시도 후) | MODEL_ERROR | FALLBACK 저장 |
| 20초 초과 | TIMEOUT | 호출 스레드 인터럽트 + FALLBACK 저장 |
| 입력 구성 실패(사례 데이터 손상 등) | INPUT_ERROR | 최소 입력으로 FALLBACK 저장 |
| 프롬프트 생성 등 기타 예외 | PIPELINE_ERROR | FALLBACK 저장(알 수 없는 시나리오는 중립 해설) |
| 안전 거절 | STOP_REASON_REFUSAL | FALLBACK 저장 |
| 토큰 한도로 잘림 | STOP_REASON_MAX_TOKENS | FALLBACK 저장 |
| JSON·필드·내용 규칙 위반 | VALIDATION_FAILED (+violations) | FALLBACK 저장 |
| 동시 중복 처리 | — | UNIQUE 충돌 시 먼저 저장된 피드백 유지 |

어떤 경우에도 `play_evaluation`(정답·점수)은 수정하지 않는다(엔티티에 setter 없음).

## 8. 확인이 필요한 점

- 팀 공통 문서는 Spring Boot 버전을 명시하지 않았다. 이 모듈은 Initializr 기본값인 Boot 4.1.2(Jackson 3)로 만들었으므로, 백엔드가 Boot 3이라면 Jackson 패키지(`tools.jackson` → `com.fasterxml.jackson`)만 바꾸면 된다.
