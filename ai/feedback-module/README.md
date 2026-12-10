# ScamGuard AI 피드백 모듈

ScamGuard(AI 기반 생활형 사기 예방 교육 게임)의 **AI 담당 영역** 구현체입니다.
최종 판단과 규칙 기반 평가가 확정된 뒤, 실제 조사 행동과 평가 결과를 Claude API에 전달해
맞춤형 교육 피드백(종합 평가·잘한 행동·개선할 행동·다음 대응·예방 수칙)을 만들고, 실패하면 기본 교육 해설로 대체합니다.

- Java 21 · Spring Boot 4.1.2 · Spring Data JPA · PostgreSQL(운영) / H2(테스트)
- 공식 Anthropic Java SDK 3.3.0 · 기본 모델 `claude-haiku-5-5`

## 빠른 시작

```bash
./mvnw test                                # 오프라인 테스트 199건 (API 키 불필요)
export ANTHROPIC_API_KEY=sk-ant-...        # 키가 없으면 모든 피드백이 기본 해설(FALLBACK)
./mvnw test -Plive                         # 실제 Claude 호출 16건 검증(요금 발생)
./mvnw spring-boot:run                     # DB_URL / DB_USER / DB_PASSWORD 환경 변수 필요
```

> Windows에서 `mvnw.cmd`가 `powershell`을 찾지 못하면 Git Bash에서 `./mvnw`를 사용하세요.

## 구조

```
src/main/java/com/scamguard/ai
├─ domain/                 공통 DB 8개 테이블 중 AI가 쓰는 7개 엔티티 + 저장소
├─ feedback/
│  ├─ input/               DB → AI 입력 JSON (FeedbackInputAssembler, EventDescriber, EventCodes, ReasonSanitizer)
│  ├─ prompt/              공통 + 시나리오 프롬프트 조립 (PromptBuilder, v3 고정)
│  ├─ client/              Claude 호출 (ClaudeFeedbackClient, AiProperties)
│  ├─ validation/          응답 형식·교육 정확성 검증 (FeedbackResponseValidator)
│  ├─ fallback/            기본 교육 해설 (FallbackCommentaryProvider)
│  ├─ FeedbackService      호출 → 검증 → AI/FALLBACK 저장 (타임아웃·중복 방지)
│  └─ EvaluationCompletedEvent/Listener   백엔드 평가 완료 후 비동기 시작
├─ api/FeedbackController  POST /api/sessions/{id}/feedback (API 09, 피드백 생성·재호출 시 기존 피드백 반환)
└─ api/ResultController    GET /api/sessions/{id}/results (UI-09)
src/main/resources
├─ prompts/v3/             system-common.md + scenario-{JOB,SIDE,INV,TRAVEL}.md (v1·v2는 이력 보존)
├─ schema/                 ai-input.schema.json, ai-output.schema.json
└─ fallback/               fallback-commentary.json (시나리오 × 정상/사기)
src/test/resources/fixtures/plays.json   4시나리오 × 정상·정상오판·사기·위험 행동 테스트 세트(16플레이, 모범·함정 응답 포함)
```

## 팀 API 연동

- 피드백 생성: `POST /api/sessions/{sessionId}/feedback` (본문 없음) → `sessionId, feedbackId, summary, strengths, improvements, recommendation, preventionTips, feedbackSource`
  - 세션 없음 404, 기본 평가 전 409. 같은 세션에 다시 호출하면 Claude를 다시 부르지 않고 저장된 피드백을 반환
- 행동 이벤트 이름은 `행동 이벤트 이름` 확정본 기준(`COMPUTER_PAGE_VIEWED`, `OBJECT_INTERACTED` 미기록). 이전 이름 `WEB_PAGE_VIEWED`도 읽을 수 있음
- 대응 행동 코드는 API 명세 기준(`CONTINUE_OFFICIAL`, `VERIFY_OFFICIAL`, `STOP_AND_REPORT`, `SUBMIT_UNVERIFIED`). DB 설계 문서의 이전 코드도 같은 의미로 변환

## 산출물 목록 (docs/)

| 작업 | 산출물 |
|---|---|
| 공통 사기 예방 교육 원칙과 대응 기준 정리 | [01 교육 기준 및 안전·위험 행동 일반 규칙](docs/01_교육기준_및_안전위험행동_일반규칙.md) |
| 4개 시나리오별 확인 행동·평가 기준 합의 | [02 채용·재택부업·투자 리딩방·숙소 예약 사례별 판단 기준](docs/02_시나리오별_판단기준.md) |
| Claude API 인증·요금·응답 구조 확인 및 연동 설계 | [03 Claude API 연동 설정·입출력 명세](docs/03_Claude_API_연동설정_입출력명세.md) |
| AI 입력 JSON·verifiedFacts·출력 4필드 협의 | [04 AI 입출력 스키마](docs/04_AI_입출력_스키마.md) |
| 교육 지침·이벤트 의미·출력 규칙 프롬프트 | [05 프롬프트 초안](docs/05_프롬프트_초안.md) |
| Claude API 호출 모듈 시제품 구현 | [06 Claude API 샘플 호출·JSON 응답 검증](docs/06_Claude_API_샘플호출_JSON응답검증.md) |
| 4개 시나리오별 정상·사기·위험 행동 테스트 세트 | [07 4개 유형별 정상·사기·위험 행동 교육 평가 테스트](docs/07_정상사기위험행동_교육평가테스트.md) |
| 자유 입력 근거 분석·추측 방지 지침 검증 | [08 판단 근거 분석 테스트](docs/08_판단근거_분석테스트.md) |
| 피드백 JSON 유효성·교육 정확성 점검 | [09 4필드 형식·내용 테스트](docs/09_4필드_형식내용테스트.md) |
| Spring Boot 행동 평가 결과와 Claude 프롬프트 연결 | [10 DB 행동 기반 피드백](docs/10_DB_행동기반_피드백.md) |
| AI 실패시 기본 해설·타임아웃 처리 점검 | [11 기본 해설 및 장애 테스트](docs/11_기본해설_및_장애테스트.md) |
| 4개 시나리오별 Claude 피드백 일관성 검증 | [12 채용·재택부업·투자 리딩방·숙소 예약 피드백 검증](docs/12_시나리오별_피드백검증.md) |
| 응답 품질 개선·최종 프롬프트 고정 | [13 최종 테스트 결과](docs/13_최종_테스트_결과.md) |

## 참고 자료
- Notion: ScamGuard › AI, API 정리, 행동 이벤트 이름, 프론트엔드-백엔드 공통 확인, 데이터베이스 구조-공통, 백엔드 및 데이터, 시나리오 사례, 프로젝트 계획
- 1팀_흐름도.pdf (최종 판단 및 AI 피드백 흐름도), 1팀_와이어프레임.pdf
