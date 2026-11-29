# 실패 및 후속 판단

2026-11-29 · 격리 PostgreSQL 18.7 및 실제 Spring Boot HTTP · 자동화 테스트 데이터

최종 실행에서 378개 경로 중 11개가 기대와 달랐다. 동시 최종 판단 1건은 서버 오류이고, 질문 10건은 조회와 선택이 보장하는 공개 범위의 차이다. 두 항목 모두 공개된 자료를 따라간 36개 최적 플레이와 별도 세션에서 검증했다.

## 1. 동시 최종 판단의 두 번째 응답이 HTTP 500

| 항목 | 확인 내용 |
|---|---|
| 관측 사례 | `side/1_normal_easy.json`, 세션 `eafab690-c579-426e-9e06-e391baa04ed5` |
| 조건 | 진행 중인 같은 세션에서 유효한 판단 요청 두 건을 동시에 제출 |
| 기대 | 먼저 처리한 요청 201, 중복 요청 409 |
| 실제 | 201 한 건, 500 한 건. 임시 Spring 로그에 `DuplicateKeyException` 및 `play_decision_session_id_key` 기록 |
| 데이터 영향 | DB의 판단·평가·피드백은 각각 1행. 이어진 동시 피드백 두 건은 200과 같은 feedbackId를 반환 |
| 대조 | JOB 대표 세션은 201·409. 이미 성공한 뒤 순차 재제출한 36개 사례 모두 409 |

현재 서비스는 세션 상태를 조인해서 읽으면서 `play_session_state` 행을 잠근다. 완료 상태를 쓰는 테이블은 `play_session`이다. 두 판단이 겹치면 조회한 상태가 갱신 전 값일 수 있고 두 번째 INSERT에서 세션 유일 제약에 걸릴 수 있다는 해석이 소스와 예외에 부합한다. 유일 제약이 데이터 중복은 막았지만 호출자는 처리 결과를 알기 어렵다. 두 시나리오가 같은 서비스를 쓰므로 SIDE에만 한정되는 문제로 볼 근거는 없다. 두 쌍의 동시 요청으로 발생률을 추정할 수 없다.

수정 우선순위가 가장 높다. 후속 개발에서는 판단 요청이 완료 상태를 일관되게 다시 확인하도록 트랜잭션과 잠금 대상을 조정하고, 동일 세션의 동시 제출이 항상 201·409로 귀결되는지 검증할 수 있다. [DecisionService.java](../../backend/src/main/java/com/scamguard/backend/decision/DecisionService.java) · [세션별 유일 제약](../../database/schema.sql)

## 2. SIDE 초기 질문의 조회 범위와 선택 범위가 다른 사례 10개

첫 단계의 모든 공개 메시지에서 질문 목록을 조회해 보이는 질문들의 합집합을 구했다. 아래 사례는 목록에 없는 질문 한 개의 선택을 서버가 HTTP 200으로 수락하고 해당 이벤트를 저장했다. 시험의 기대값 409는 **화면에서 아직 공개되지 않은 질문은 선택할 수 없어야 한다는 공개 정책**을 기준으로 정했다. 현재 요청 DTO에는 메시지 ID가 없다.

| 시드 파일 | 최초 재현 질문 | 격리 세션 ID |
|---|---|---|
| `side/1_normal_easy.json` | `SIDE_Q_004` | `a7dca15d-6704-410b-8d86-fc18c7e4d712` |
| `side/1_normal_hard.json` | `SIDE_Q_004` | `cda744b6-8bc4-48aa-932b-4708f24a5ca2` |
| `side/1_normal_medium.json` | `SIDE_Q_004` | `150205e2-3b0b-4be9-8f41-158043df3d87` |
| `side/1_scam_easy.json` | `SIDE_Q_004` | `ed8c9355-3a60-4c91-8e0c-b5e94bb0f0de` |
| `side/1_scam_medium.json` | `SIDE_Q_004` | `88358666-8c62-4e16-901c-299a9b3220ab` |
| `side/2_normal_easy.json` | `SIDE_Q_004` | `aa2695ad-fb9f-48e3-9e10-e8a56e43fd6c` |
| `side/2_normal_medium.json` | `SIDE_Q_004` | `343ff8f6-9d14-40cd-935f-7614e7f57df8` |
| `side/2_scam_easy.json` | `SIDE_Q_004` | `f68a832e-279d-4bf0-b8a9-3f3893fed68a` |
| `side/3_normal_easy.json` | `SIDE_Q_002` | `d15776c0-7923-48b0-ba5a-8a3679278b42` |
| `side/3_scam_easy.json` | `SIDE_Q_002` | `ffcd617b-bad8-477a-9fe6-7a50098d0936` |

나머지 26개 사례는 초기 전역 해금 목록과 화면에 보이는 질문 사이에 이 조건에 해당하는 차이가 없었다. 10개 모두 정상 플레이에서는 메시지를 통해서만 질문을 선택했고 최적 점수는 100점이었다. 재현한 질문은 현행 10개 시드에서 조기 선택만으로 조사 점수를 받는 항목이 아니다. 확인한 영향은 답변 공개와 사용 처리 시점이다.

조회 서비스는 공개 메시지의 질문 목록과 전역 해금 목록의 교집합을 사용한다. 이벤트 핸들러는 전역 해금 여부와 기존 사용 여부를 확인한다. 후속 결정은 사용 가능 시점을 메시지 공개에 묶을지 여부다. 묶는다면 현재 요청 형식을 유지하면서 적어도 한 공개 메시지에 연결된 질문인지 서버에서 확인할 수 있다. [InvestigationService.java](../../backend/src/main/java/com/scamguard/backend/session/InvestigationService.java) · [QuestionEventHandler.java](../../backend/src/main/java/com/scamguard/backend/event/common/QuestionEventHandler.java)

## 3. 교육 문구와 공개 데이터에 대한 관찰

- **FALLBACK 요약.** SIDE 업무 일부 또는 전부를 틀리고 최종 판단도 틀린 102개 경로에서 조사 항목은 모두 수행해 `missedChecks=[]`였다. 요약은 “이번 사례의 판단은 정답과 달랐습니다. 확인하지 않은 단서를 다시 살펴보세요.”였다. 예를 들어 `side/1_normal_easy.json`의 세션 `26b812ca-ed1a-4916-9fc2-650fe605a87e`은 조사 40점, 총점 70점이었다. 이때는 보지 않은 단서를 찾으라는 설명보다 이미 확인한 근거의 해석을 짚는 편이 평가 내용과 맞는다. 실제 문구 차이는 평가 CSV의 `feedback_wording`에 표시했다. [FeedbackService.java](../../backend/src/main/java/com/scamguard/backend/feedback/FeedbackService.java)
- **업무 정답과 조사 점수.** `WORK_TASK_COMPLETED`가 평가 규칙에 있으면 업무를 수행한 사실로 조사 점수를 받는다. 정오답에 따라 달라지는 것은 검수 결과와 조건부 정산·출금 가능액이다. 점수 계산은 시드 규칙과 일치했다.
- **SIDE 최초 응답.** 18개 모두 초기 업무 목록은 비어 있으나 시작 응답의 정산 행에는 연결된 업무 ID가 이미 있다. `side/1_scam_easy.json`은 초기 정산 두 건이 BLOCKED이고 출금 정책도 선입금 요구를 표시한다. 조사 목록의 업무 본문이나 정답이 미리 노출되지는 않았다. 화면에서 정책이나 정산 행을 언제 보여줄지는 교육 기획상의 선택이다.

## 범위

실패 행은 사례 CSV에 그대로 보존했다. 시험 도구는 실패가 있는 경우 종료 코드 1을 반환한다. 질문의 기대 정책이나 운영 코드는 이번에 변경하지 않았다. 기존 PostgreSQL에는 인증 정보가 없어 활성 분포를 확인하지 못했다. 요약 문서에 읽기 전용 집계 SQL을 수록했다. [사례별 기록](case-results.csv) · [점수별 기록](evaluation-results.csv) · [전체 요약](regression-summary.md)

