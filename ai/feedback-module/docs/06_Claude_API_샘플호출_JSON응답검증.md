# 06. Claude API 샘플 호출·JSON 응답 검증

> 작업: Claude API 호출 모듈 시제품 구현 / 피드백 JSON 유효성·교육 정확성 점검
> 테스트: `ClaudeRequestSpecTest`(오프라인, 3건) · `ClaudeLiveIT`(실호출, 16건, 별도 실행)

## 1. 오프라인 검증 (기본 빌드에 포함) — 3/3 통과

| 테스트 | 확인 내용 |
|---|---|
| 요청에_모델_토큰_캐시_구조화출력_effort가_설정된다 | model=`claude-haiku-5-5`, max_tokens=4000, system 2블록 중 두 번째에만 `cache_control`, `output_config.effort=low`, `output_config.format.schema`에 5개 필드·`additionalProperties` 포함 / `maxLength`·`maxItems`·`minItems` 제거, 베타 헤더·`fallbacks`·`thinking` 미전송 |
| 녹화된_응답을_SDK로_파싱하고_텍스트를_검증한다 | `fixtures/sample-messages-response.json`(thinking 블록 + text 블록, `stop_reason=end_turn`, `cache_read_input_tokens=3190`)을 SDK `Message` 타입으로 파싱 → text 블록만 추출 → `FeedbackResponseValidator` 통과 |

## 2. 실제 API 샘플 호출 (요금 발생, 수동 실행)

```bash
export ANTHROPIC_API_KEY=sk-ant-...
./mvnw test -Plive
# 선택: 모델/effort 비교
SCAMGUARD_AI_MODEL=claude-haiku-5-5 SCAMGUARD_AI_EFFORT=medium ./mvnw test -Plive
```

- 입력: 테스트 세트 16플레이(4시나리오 × 정상·정상오판·사기·위험 행동)
- 검증: `stop_reason == end_turn` 이고 응답 원문이 형식·내용 검증을 모두 통과해야 성공
- 기록: `target/live-results/<플레이ID>.json` — model, stopReason, latencyMs, input/output/cacheRead 토큰, valid, violations, raw
- 예상 비용: 16회 실측 약 **$0.011** (Haiku 5.5, [03](03_Claude_API_연동설정_입출력명세.md) 6장)

**실행 결과(2026-12-10): 16 / 16 통과** — 모델 `claude-haiku-5-5`, 모두 `end_turn`, 검증 위반 0건. 입력 15,668 / 출력 12,227 / 캐시 읽기 64,959 토큰, 지연 3.6~9.8초(평균 4.7초), 비용 약 $0.011(플레이당 약 $0.0007). 플레이별 결과는 [13](13_최종_테스트_결과.md) 4장.

## 3. curl로 직접 확인 (백엔드 없이 프롬프트만 시험)

```bash
curl https://api.anthropic.com/v1/messages \
  -H "x-api-key: $ANTHROPIC_API_KEY" -H "anthropic-version: 2023-06-01" -H "content-type: application/json" \
  -d @request.json
```
`request.json`은 `ClaudeFeedbackClient.buildParams(...)`가 만드는 요청과 같은 구조(system 2블록, user `<play_record>`, `output_config`)로 작성한다. 응답의 `content[].text`를 [04](04_AI_입출력_스키마.md)의 출력 스키마와 검증 규칙으로 확인한다.

## 4. 응답 JSON 검증 순서 (`FeedbackService`)

1. `stop_reason`이 `end_turn`인가 (refusal·max_tokens → FALLBACK)
2. 원문이 `{`로 시작해 `}`로 끝나는 순수 JSON인가 (코드 블록·설명 문장 → `NOT_PURE_JSON`)
3. 파싱 가능한가, 객체인가
4. 5개 필드 존재·자료형·길이·개수, 알 수 없는 필드·Markdown 없음
5. 내용 규칙 8종(점수·정답·caseType·미수행 행동·가상 피해·투자 권유·주입 노출·검수 혼동) — [09](09_4필드_형식내용테스트.md)
