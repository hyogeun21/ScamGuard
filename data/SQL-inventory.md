# 기존 SQL 조사 및 재사용 기록

Windows 작업 트리에서 숨김·무시 파일을 포함한 SQL 파일, Java JDBC 호출, 회귀 도구·결과 문서, 참고 ZIP의 파일 목록을 조사했다. 운영 DB의 카탈로그는 인증이 없어 확인하지 못했다. 아래 호환성은 저장소 DDL, 최신 서비스 코드, 이 DDL로 초기화한 PostgreSQL 18.7에서 검증한 범위다.

## SQL 원본

| 위치 | 역할과 호환성 | Python에서의 사용 |
|---|---|---|
| `database/schema.sql` | 9개 테이블·PK·FK와 세션별 이벤트 순번 유일 인덱스. 메모는 memo_txt. CREATE와 FK 재정의용 ALTER·DROP CONSTRAINT 포함 | sample과 pytest가 자신이 만든 임시 클러스터에서 원본 경로로 실행 |
| `database/constraints.sql` | 사례 유형·난이도, 상태, 총점, 판단, 피드백 출처, 순번·금액 등 CHECK 제약. 반복 적용하면 같은 제약 이름으로 실패할 수 있음 | 빈 임시 DB에 한 번만 적용 |
| `reference/schema.sql`, `reference/constraints.sql` | 각각 database/ 원본과 SHA-256 일치. 통계 SELECT나 View 정의 없음 | 복사·실행할 필요 없음 |
| `reference/ScamGuard-AI.zip` 안의 `ScamGuard-AI/database/schema.sql`, `constraints.sql` | 텍스트 줄 단위 비교 결과 현 DDL과 같음. 이전 개발 자료 | 실행하지 않음 |
| `reports/regression/regression-summary.md`의 SQL 블록 | JOB·SIDE별 총·활성 수와 유형·난이도·업체별 GROUPING SETS. 현재 JSON 경로 및 is_active와 일치. **실제 기존 분석 쿼리** | src/db.py가 검증한 블록을 직접 읽음. 외부 읽기 전용 트랜잭션 안에서 WITH…SELECT를 실행하고 비활성 수는 전체−활성으로 계산 |
| `reports/regression-after-fix/`와 이전 회귀 CSV | 집계 SQL은 없고 실행별 경로, 절대 기대 점수, 실제 점수, 오류 표식이 있음 | src/regression.py가 네 CSV에서 필요한 열만 읽음 |

기존 사례 집계에는 집계 수준 열이 없다. 업체명이 NULL이면 일부 소계와 전체행을 NULL 패턴만으로 구분할 수 없다. Python은 SELECT 출력에 `GROUPING(case_type,difficulty,company) AS level` 하나를 추가한다. WHERE·GROUP BY·COUNT는 원문을 유지한다. level 7은 시나리오 전체, 3은 유형, 5는 난이도, 6은 업체, 0은 상세 조합이다. 집계 수준을 섞어 합산하면 중복된다. 원문은 합계가 0인 시나리오를 행으로 만들지 않으므로 시드 비교는 전체 외부 조인을 사용한다. 실행 대상 블록의 SHA-256을 확인해 문서의 다른 SQL이 우연히 실행되는 것도 방지한다.

## Java 및 기존 테스트의 SQL

아래 운영 Java 경로는 `backend/src/main/java/com/scamguard/backend/` 기준이다. 모두 저장소의 현 테이블과 대응한다. JDBC 쿼리 다수는 단일 세션, 행 잠금, 응답 복원, 게임 진행을 위한 SQL이다.

| 파일 | 읽거나 쓰는 데이터와 구현 범위 | 분석 사용 결정 |
|---|---|---|
| scenario/ScenarioService.java | 시나리오 목록·공개 상태 | 게임 메뉴용. 사례 활성과 구분 |
| scenario/JobCaseSeedLoader.java, scenario/SideCaseSeedLoader.java | 파일명·속성으로 사례 확인 및 기존 사례 UPDATE | 카탈로그 분석에서 실행하지 않음 |
| session/SessionService.java | 활성 사례 배정, 세션·상태·정산 생성 및 정산 목록 | 생성 시각과 DB 관계 정의 참고 |
| session/InvestigationService.java | 진행 세션의 시드·상태 전체를 읽고 질문·페이지·업무 등의 공개 목록 작성 | 공개 자료 종류와 비교형 업무 타입 판별만 재사용 |
| session/SessionStateLock.java, session/SessionAbandonService.java | 상태 행 잠금, 세션 상태 조회 및 중도 종료 UPDATE | 기록상 ABANDONED 의미 확인 |
| event/EventService.java | 이벤트 재시도 조회, MAX(sequence_no)+1, 이벤트 INSERT, 상태·정산 UPDATE | 기록된 event_id와 sequence_no 사용. MAX는 통계용 집계가 아님 |
| event/scenario/SettlementEventHandler.java, event/scenario/WithdrawalEventHandler.java | 세션별 정산 상태 및 출금 가능액 계산용 조회 | 지급액 합계를 출금 결과로 재계산하지 않고 당시 이벤트의 resultStatus 사용 |
| memo/MemoService.java | 카탈로그로 memo_txt 또는 memo_text 식별, 저장·조회·NOTE_SAVED 기록 | 메모 본문 및 해시 불필요. 두 컬럼 모두 조회 대상에서 제외 |
| decision/DecisionService.java | 사례 규칙 및 수행 이벤트 조회, 판단·평가 INSERT, 상태 UPDATE | 저장 총점과 평가 당시 completed_checks/missed_checks 우선 |
| result/ResultService.java | 단일 세션 판단·평가·피드백 결과 조인, 세부점수 복원 | 동일한 세부점수 정의 사용. 원문 SQL은 판단 근거·피드백 본문을 포함해 직접 실행하지 않음 |
| feedback/FeedbackService.java | 평가별 기존 피드백 조회, 생성·저장·잠금 | evaluation_id 연결 및 feedback_source만 사용 |
| `backend/src/test/java/com/scamguard/backend/session/InvestigationServiceTests.java`, `InvestigationHttpTests.java` | 테스트 시드 준비, 상태·이벤트 수와 API 계약 검증 | 테스트 환경에만 해당 |
| `backend/src/test/regression/cases.py`, `run.py`, `isolated.py` | 이벤트 수·배정·순번·평가 행 수 등의 테스트 단언, 민감할 수 있는 상태 스냅샷, 임시 DDL·시드·HTTP 검증 | 분석 입력은 저장된 결과 CSV. 회귀 게임이나 쓰기 SQL을 재실행하지 않음 |

## 추가한 조회 4개

| 파일 | 반환 단위 및 필요한 이유 |
|---|---|
| sql/sessions.sql | 생성 코호트 내 세션당 1행. UNIQUE인 판단·평가·피드백 관계만 LEFT JOIN. 미완료도 유지하고 개인 서술 제외. 기존 결과 API SQL은 결정·평가가 없는 세션을 제외함 |
| sql/events.sql | 코호트의 event_id당 1행. 업무 선택·정오와 가상 출금 결과만 JSON에서 투영. 업무 타입은 같은 사례의 과제 정의에서 판별. 기존 단일 요청 응답에는 전체 행동 모집단이 없음 |
| sql/checks.sql | 평가 시점 완료·누락 항목당 1행. eventName·targetId·score 및 있는 경우 현재 자료의 제목만 반환. 세션×행동 조인과 다른 사례에 없는 항목을 분모에 넣는 오류 방지 |
| sql/settlements.sql | 코호트의 (session_id, settlement_id)당 1행. 여러 세션의 최종 정산 상태를 한 번에 조회. 기존 단일 세션 조회는 업무 정보와 금액도 반환 |

SQL은 모집단 선택·관계 연결·필수 JSON 속성 투영을 맡는다. pandas는 백분율의 분모, 점수 분포, 혼동행렬, 조사 기회별 누락, 행동 순서, 세션 추이 및 회귀 전후 비교를 담당한다. 분석용 테이블·View·인덱스를 생성하지 않는다.

## 실제 DDL과 분석 키

| 테이블 | 키·관계 및 사용 필드 |
|---|---|
| scenario | scenario_id varchar PK, is_active boolean. 시나리오 공개와 사례별 활성은 서로 다른 필드 |
| scenario_case | case_id uuid PK, scenario_id FK. case_type, difficulty, is_active, content/evaluation_rules jsonb |
| play_session | session_id uuid PK, case_id FK. status, started_at·completed_at timestamptz. user_id는 미수집 |
| play_session_state | session_id PK/FK. current_step_id·state_data jsonb·메모 text. 분석에서 읽지 않음 |
| action_event | event_id uuid PK, session_id FK, (session_id,sequence_no) UNIQUE. event_name, target_id, sequence_no integer, event_data jsonb 중 선택 필드만 사용 |
| session_settlement | (session_id,settlement_id) 복합 PK, session_id FK. settlement_status. 이 상태는 관찰 시점의 값 |
| play_decision | decision_id uuid PK, session_id UNIQUE FK. judgment·response_action 사용. reason 원문 제외 |
| play_evaluation | evaluation_id uuid PK, session_id UNIQUE FK. score integer, decision_correct boolean, completed_checks·missed_checks jsonb. 저장된 세부 점수 컬럼은 없음 |
| ai_feedback | feedback_id uuid PK, evaluation_id UNIQUE FK. feedback_source 사용. 생성된 본문 제외 |

기능 정의서 SYS-06의 행동 로그·순번은 이벤트 통계, SYS-08의 규칙 평가와 UI-09의 판단·놓친 단서·피드백은 점수·항목·피드백 집계, SIDE-05의 정산은 업무·가상 출금 통계에 대응한다. 흐름도, 개발 인수인계, 프론트·백엔드 및 백엔드·AI 통합계획은 세션 생성 → 조사 → 판단 → 평가·피드백 순서와 규칙 기반 채점의 경계를 확인하는 데 사용했다. 이번 모듈의 코호트·정답률·혼동행렬은 운영 분석 지표다. 기능 문서의 단일 플레이 피드백이나 개인 대시보드로 범위를 넓히지 않았다.
