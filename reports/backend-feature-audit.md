# 기능정의서 기준 백엔드 전수 점검

2026-11-29 KST 기준 Windows 작업 트리의 Java·시드·DDL, Excel 시트1, 참고 문서와 저장된 회귀 결과를 대조했다. JOB·SIDE의 조사 → 판단 → 평가 → FALLBACK 경로는 기존 격리 HTTP 회귀로 뒷받침된다. 새로고침 후 세션 복원, 위험 행동의 독립 기록, 외부 AI 입력 검증에는 각각 다른 개발 결정이 남아 있다.

## 점검 기준과 증거의 범위

- Excel 시트1의 10–59행에서 실제 ID **50개**, 중복 0개를 확인했다. SYS 11, UI 9, CTRL 3, JOB 5, SIDE 6, INV 6, TRAVEL 6, AI 4개다. 지침의 ‘47개’와 3개 차이이며 CTRL을 제외한 합계가 47이다. 작성자가 어느 항목을 제외하려 했는지는 확인할 수 없다. 아래 표는 원본 ID·행 번호·기능명을 모두 보존한다. [Excel 원본](<../reference/1팀_기능 정의서.xlsx>) · [수정 지침](../reference/기능정의서.md)
- **교체 지침 5건**은 UI-02의 네 대분류·소분류 생략, SYS-01의 활성 사례 배정·문구 고정, SYS-04의 행동 조건, SYS-06의 재시도·순번, UI-09의 규칙 점수·FALLBACK을 기준으로 해석했다. **재확인 지침 3건** 중 SYS-03은 명시 중단이 구현됐고 일시정지·복원 정책은 미정이다. SIDE-05는 가상 출금까지 검증됐고 INV-03은 향후 범위다.
- 흐름도 4쪽과 와이어프레임 13쪽을 열람했다. 메뉴 → 시나리오 → 방과 조사 오브젝트 → 최종 판단 → 결과·재도전이라는 화면 흐름과 팝업 경계를 확인했다. 화면상의 뒤로가기·종료·재시작 버튼만으로 서버 상태 전이를 추론하지 않았다. 인수인계·통합계획은 목표 및 당시 진행 상태, Java와 DDL은 현재 계약, 실행 CSV는 해당 캠페인 검증 근거로 사용했다. [흐름도](../reference/1팀_흐름도.pdf) · [와이어프레임](../reference/1팀_와이어프레임.pdf) · [인수인계](../reference/ScamGuard_개발_인수인계.md) · [프론트엔드 통합계획](../reference/ScamGuard_프론트엔드_백엔드_통합계획.md) · [AI 통합계획](../reference/ScamGuard_백엔드_AI_통합계획.md) · [중간 결과](../reference/codex_중간결과.md)
- 최신 회귀 CSV에 **392개 경로 392개 통과**가 기록되어 있다. 기존 378개와 추가 14개이며 JOB·SIDE 최적 경로 각 18개, 독립 평가 검산 302건을 포함한다. 15,804회 HTTP 호출 중 500은 0건이다. 당시 Java·HTTP 테스트는 메모 두 컬럼 구조에서 각각 13/13이었다. 이 수치는 임시 PostgreSQL·서버에서 얻었으며, 이번 점검은 보관 결과를 재확인했다. 현 8080 바이너리의 동일성·전체 브라우저 화면·외부 AI·운영 부하까지 증명하는 수치로 사용하지 않았다. 실제 기존 DB에서 생성한 분석 결과는 별도로 검증했다. [회귀 요약](regression-after-fix/regression-summary.md) · [경로별 CSV](regression-after-fix/case-results.csv) · [평가 CSV](regression-after-fix/evaluation-results.csv) · [기존 DB 산출물 검증](../data/output/reports/db/verification.md)

## 근거표

아래 문자 표기는 ID별 행에 연결되는 실제 구현·저장 위치·검증 자료다. /api/sessions/{sessionId} 아래의 경로는 접미사로도 표기한다.

| 근거 | 구현·API | 영속 데이터 및 검증 |
|---|---|---|
| S | GET /api/scenarios, POST /api/sessions/start. [ScenarioService.java](../backend/src/main/java/com/scamguard/backend/scenario/ScenarioService.java) · [SessionService.java](../backend/src/main/java/com/scamguard/backend/session/SessionService.java) · [현재 시드](../backend/src/main/resources/seed) | scenario, scenario_case, play_session, play_session_state, SIDE 시작 시 session_settlement. R의 36개 최적 플레이와 초기 공개 검사. |
| X | POST /abandon. [SessionAbandonController.java](../backend/src/main/java/com/scamguard/backend/session/SessionAbandonController.java) · [SessionAbandonService.java](../backend/src/main/java/com/scamguard/backend/session/SessionAbandonService.java) · [SessionStateLock.java](../backend/src/main/java/com/scamguard/backend/session/SessionStateLock.java) | 상태 행 잠금 후 play_session 갱신. R의 판단·중단 경합 4경로. |
| E | POST /api/events. [EventService.java](../backend/src/main/java/com/scamguard/backend/event/EventService.java) · [MessageEventHandler.java](../backend/src/main/java/com/scamguard/backend/event/common/MessageEventHandler.java) · [QuestionEventHandler.java](../backend/src/main/java/com/scamguard/backend/event/common/QuestionEventHandler.java) · [ComputerPageEventHandler.java](../backend/src/main/java/com/scamguard/backend/event/common/ComputerPageEventHandler.java) · [PhoneEventHandler.java](../backend/src/main/java/com/scamguard/backend/event/common/PhoneEventHandler.java) | action_event·play_session_state. 순번, 세션별 중복 실행 방지, 응답 복원, 콘텐츠 해금. R의 이벤트 충돌·질문 공개·재시도. |
| I | GET /questions?messageId=…, /computer-pages, /phone-inquiries, /work-tasks. [InvestigationController.java](../backend/src/main/java/com/scamguard/backend/session/InvestigationController.java) · [InvestigationService.java](../backend/src/main/java/com/scamguard/backend/session/InvestigationService.java) | scenario_case·play_session_state의 공개 가능한 필드로 DTO 구성. [조사 서비스 테스트](../backend/src/test/java/com/scamguard/backend/session/InvestigationServiceTests.java) · [격리 HTTP 테스트](../backend/src/test/java/com/scamguard/backend/session/InvestigationHttpTests.java). |
| M | GET·PUT /memo. [MemoService.java](../backend/src/main/java/com/scamguard/backend/memo/MemoService.java) · [MemoController.java](../backend/src/main/java/com/scamguard/backend/memo/MemoController.java) | play_session_state의 memo_txt 또는 memo_text와 action_event의 NOTE_SAVED. R 및 조사 HTTP 테스트에서 경계값·재전송 확인. |
| D | POST /decision, GET /result. [DecisionService.java](../backend/src/main/java/com/scamguard/backend/decision/DecisionService.java) · [ResultService.java](../backend/src/main/java/com/scamguard/backend/result/ResultService.java) | play_decision, play_evaluation, play_session, action_event, scenario_case, ai_feedback. 결과·배점 302건 및 경합은 R. |
| W | POST /api/events의 SIDE 검수·정산·가상 출금 처리. [SideEventHandler.java](../backend/src/main/java/com/scamguard/backend/event/scenario/SideEventHandler.java) · [SettlementEventHandler.java](../backend/src/main/java/com/scamguard/backend/event/scenario/SettlementEventHandler.java) · [WithdrawalEventHandler.java](../backend/src/main/java/com/scamguard/backend/event/scenario/WithdrawalEventHandler.java) | session_settlement·play_session_state·action_event. R의 기존 검수 120개 조합에서 제출 336회·출금 784회. |
| F | POST /feedback, GET /result. [FeedbackService.java](../backend/src/main/java/com/scamguard/backend/feedback/FeedbackService.java) · [ResultService.java](../backend/src/main/java/com/scamguard/backend/result/ResultService.java) | play_evaluation·play_decision·action_event·scenario_case에서 구성, ai_feedback에 저장. R의 생성 전후 평가 동일성, 동일 피드백 재조회, 예방 수칙. |
| A | [기존 AI 개발본](../reference/ScamGuard-AI.zip) · [백엔드·AI 통합계획](../reference/ScamGuard_백엔드_AI_통합계획.md) · [FeedbackService.java](../backend/src/main/java/com/scamguard/backend/feedback/FeedbackService.java) | ZIP 안의 클라이언트·입력 모델·테스트와 현 서비스의 직접 호출 분기를 구분했다. R은 외부 호출 비활성 조건. |
| N | [InvestmentEventHandler.java](../backend/src/main/java/com/scamguard/backend/event/scenario/InvestmentEventHandler.java) · [TravelEventHandler.java](../backend/src/main/java/com/scamguard/backend/event/scenario/TravelEventHandler.java) · [시드 디렉터리](../backend/src/main/resources/seed) | 전용 핸들러 자리와 공통 모형만으로 플레이 완료를 입증할 수 없다. 36개 회귀·기존 DB 사례 분포 범위는 JOB·SIDE. |
| R | [회귀 실행 코드](../backend/src/test/regression/run.py) · [경로 정의](../backend/src/test/regression/cases.py) · [격리 결과](regression-after-fix/regression-summary.md) | [실제 저장소 DDL](../database/schema.sql) · [제약](../database/constraints.sql). reference의 동명 두 SQL은 각각 database 원본과 바이트 단위로 일치했다. 설치된 운영 제약은 재조회하지 못했다. |
| FE | [FE·BE 통합계획](../reference/ScamGuard_프론트엔드_백엔드_통합계획.md) · [화면 설계](../reference/1팀_와이어프레임.pdf) | 프론트엔드가 별도 폴더에서 담당하는 화면 조작. 이번 점검에서 브라우저 동작의 통과 여부를 판정하지 않았다. |

## 원본 기능 ID별 판정

‘구현 및 검증 완료’는 해당 행에 명시한 백엔드 동작에 소스와 실행 근거가 모두 있는 경우다. ‘부분 구현’은 한 ID 안에 충족한 요구와 남은 요구가 함께 있는 경우다. ‘프론트엔드 연동 필요’는 FE 확인 또는 협의가 필요한 경계이며 프론트엔드의 결함 판정이 아니다. ‘의도적인 설계 변경’은 지침에서 동작 자체를 교체한 경우로 표시했다. 각 ID에는 대표 상태 하나를 두고 미검증·미구현·추가 설계가 필요한 세부 사항은 같은 행에 적었다.

| 실제 ID | Excel 행 · 기능명 | 대표 상태 | 확인한 동작과 남은 범위 | 근거 |
|---|---|---|---|---|
| SYS-01 | 10 · 시나리오 시작 및 사례 선정 | 구현 및 검증 완료 | 선택한 활성 시나리오에서 활성 사례 1개 무작위 배정. case_id와 selectedVariants를 유지한다. 36개 배정·초기 응답을 검증했지만 회귀는 단일 활성 사례로 고정하므로 확률분포 시험은 아니다. | S·R |
| SYS-02 | 11 · 시나리오 데이터 구성 및 일관성 유지 | 부분 구현 | 하나의 case_id로 공고·배우·문답·자료·규칙을 연결하고 세션 문구를 선택한다. 36개 참조·공개 경로는 검사했다. 모든 자연어 변형이 동일한 사실을 말하는지, 운영 중 시드 수정에도 사실이 고정되는지는 별도 검수 대상이다. | S·I·R |
| SYS-03 | 12 · 게임 세션 및 상태 관리 | 부분 구현 | 고유 세션과 진행·완료·중단, 동시 종료 처리까지 있다. PAUSED 상태, 재개 명령, 새로고침 복원용 공개 스냅샷은 없다. 메뉴 복귀 시 명시적 abandon 연동이 필요하다. | S·X·D·R |
| SYS-04 | 13 · 사건 및 메시지 진행 제어 | 의도적인 설계 변경 | 교체 지침을 적용한 행동 기반 진행은 구현·검증됐다. 이벤트·대상·현재 단계로 조건을 확인하고 해금 및 실행한 트리거 ID를 저장한다. 시간 경과 스케줄러, 서버 일시정지 타이머는 현 설계 범위 밖이다. 알림 표시는 FE 책임이다. | E·R |
| SYS-05 | 14 · 조사 및 상호작용 상태 관리 | 구현 및 검증 완료 | 메시지·자료 열람은 이벤트, 질문·문의 사용과 업무 완료는 세션 상태, 메모는 상태 테이블에 보존한다. 진행 중 조회·중복·격리 검증. 저장되는 사실과 모든 이력을 클라이언트가 복원할 수 있는지는 별개다. | E·I·M·R |
| SYS-06 | 15 · 사용자 행동 로그 기록 | 구현 및 검증 완료 | 의미 있는 행동을 UUID·대상·시각·세션 순번으로 기록한다. 원 요청(eventId·elapsedMs·선택 포함) 재시도는 원 응답, 본문 변경은 409. 이동을 로그로 요구하지 않는다. 최종 판단은 전용 테이블에 저장한다. | E·D·R |
| SYS-07 | 16 · 최종 판단 접수 및 검증 | 구현 및 검증 완료 | 정상/사기·해당 시나리오의 대응 코드·비어 있지 않은 판단 근거(최대 2,000자)를 검증한다. 동일 세션은 한 번만 확정. 동시 제출 201·409와 DB 단건을 확인했다. | D·R |
| SYS-08 | 17 · 정답 판정 및 기본 평가 | 부분 구현 | 판단 30·조사 40·대응 30과 정답은 서버가 확정한다. 302건 검산. 현재 risk_actions는 빈 배열로 저장한다. 낮은 대응 점수나 가상 출금 요청을 독립적인 위험 행동 탐지·감점으로 설명할 수 없다. | D·F·R |
| SYS-09 | 18 · 재도전 및 사례 초기화 | 프론트엔드 연동 필요 | 완료 후 같은 scenarioId로 start를 호출하면 새 UUID·배정을 받는다. 이전 진행 세션을 start가 암묵적으로 끝내지 않는다. 진행 중 재시작은 명시 중단 후 시작, 완료 후 재도전은 바로 새 시작. 버튼 경로의 실제 브라우저 실행은 이번 범위 밖이다. | S·X·R |
| SYS-10 | 19 · 가상 거래 및 개인정보 보호 | 부분 구현 | SIDE 지급·출금은 가상 상태 계산이며 요청으로 실제 지급을 수행하지 않는다. 결제·계좌정보 전용 입력 계약은 없다. 자유서술 reason·memoText는 저장되므로 개인정보 미입력을 보장하지 않으며 외부 AI 활성 전 선별 검증이 남는다. INV/TRAVEL은 향후 범위다. | W·M·D·F·R |
| SYS-11 | 20 · AI 응답 실패 대응 | 부분 구현 | AI 비활성 시 FALLBACK·재사용·사례 예방 수칙과 피드백 전 결과 조회는 검증됐다. 외부 예외 처리 및 연결/읽기 제한시간 코드는 있으나 실제 장애·지연 시험은 이번 회귀 근거에 없다. | F·R |
| UI-01 | 21 · 메인 메뉴 화면 | 프론트엔드 연동 필요 | 메뉴 버튼·화면 배치는 FE 전담이다. 메뉴 표시만으로 세션을 만들 필요가 없다. 서버 대응 기능은 시작·시나리오 목록이다. | S·FE |
| UI-02 | 22 · 게임 시작 | 프론트엔드 연동 필요 | 교체안의 네 대분류와 뒤로가기는 FE, GET scenarios는 저장된 시나리오·활성 상태를 제공한다. 현재 플레이 검증은 JOB/SIDE만이다. 비활성 항목을 실행 가능으로 보이지 않도록 합의한다. | S·R·FE |
| UI-03 | 23 · 게임 방법 | 프론트엔드 연동 필요 | 조작 안내·X·ESC는 FE 로컬 팝업이다. 게임 방법 열람용 API 요구는 없다. | FE |
| UI-04 | 24 · 게임 종료 | 프론트엔드 연동 필요 | 종료 확인·취소는 FE. 메인 메뉴 자체의 종료와 활성 세션 중단을 구분한다. 진행 세션을 끝낼 때만 abandon이 필요하다. | X·FE |
| UI-05 | 25 · 시나리오 시작 | 부분 구현 | start 응답과 중단 API는 제공한다. 방·오브젝트·일시정지 화면은 FE, 영속 일시정지와 복원 계약은 미정이다. | S·X·FE |
| UI-06 | 26 · 팝업 및 화면 닫기 | 프론트엔드 연동 필요 | 상세 → 목록 → 방의 뒤로가기·ESC 우선순위는 FE. 팝업 닫기만으로 abandon이나 새 게임 이벤트가 필요하지 않다. | I·X·FE |
| UI-07 | 27 · 메모장 기능 | 구현 및 검증 완료 | 서버 지원 범위인 메모 조회·저장·재조회, 빈 값·5,000자·재시도·격리 및 두 DB 컬럼 호환을 검증했다. 복사·붙여넣기 및 편집 UX는 FE. | M·R·FE |
| UI-08 | 28 · 최종 판단 | 구현 및 검증 완료 | 서버 지원 범위인 필수 입력·최종 확정·중복 차단·결과 조회를 검증했다. 제출 확인/취소와 실패 후 화면 유지 여부는 FE. | D·R·FE |
| UI-09 | 29 · 게임 결과 및 AI 피드백 | 부분 구현 | 교체 지침의 점수·정오·완료 및 누락 조사·FALLBACK·예방 수칙 제공은 검증됐다. 실제 Claude 해설 및 FE 결과 표시·재도전 버튼은 별도 검증이다. | D·F·S·R·FE |
| CTRL-01 | 30 · 캐릭터 이동 및 조작 | 프론트엔드 연동 필요 | 이동·충돌·상호작용 중 이동 정지는 FE 전담. 서버는 캐릭터 좌표나 이동 궤적을 저장하지 않는다. | FE·E |
| CTRL-02 | 31 · 오브젝트 상호작용 | 프론트엔드 연동 필요 | 거리 감지와 E 키는 FE. 오브젝트를 열고 조회하는 것과 의미 있는 이벤트 제출을 구분한다. | FE·I·E |
| CTRL-03 | 32 · 오브젝트 화면 조작 | 프론트엔드 연동 필요 | 클릭·스크롤은 FE. 목록 GET이 게임을 진행시키지 않는 점은 별도 서버 회귀로 검증됐다. | FE·I·R |
| JOB-01 | 33 · 채용 메시지 확인 | 부분 구현 | 메시지 해금·열람·시간·텍스트는 검증됐다. 메시지 DTO에는 senderId만 있고 Excel의 발신자 표시명·연락처를 항상 제공하는 계약은 없다. 회사 공식 문의처를 개인 발신자의 연락처로 대체하면 안 된다. | S·E·R |
| JOB-02 | 34 · 채용담당자 추가 질문 | 구현 및 검증 완료 | 공개 메시지 질문 목록과 미사용 질문 선택, 실제 고정 답변, used 및 재시도·중복 처리 지원. | I·E·R |
| JOB-03 | 35 · 기업 및 채용 정보 조회 | 구현 및 검증 완료 | jobPosting과 해금된 컴퓨터 페이지의 목록 및 본문 조회 이벤트로 공고와 공식 안내를 대조한다. 메뉴 배치는 FE. | S·I·E·R |
| JOB-04 | 36 · 채용 정보 상세 확인 | 구현 및 검증 완료 | 자료 종류에 맞는 DETAIL_VIEWED 등으로 선택한 자료 본문을 제공한다. 목록에 본문을 선공개하지 않는다. | I·E·R |
| JOB-05 | 37 · 공식 채용 정보 문의 | 구현 및 검증 완료 | 공식 대상·실제 공개 가능한 연락 정보·해금 문의 목록, 통화 시작·문의 선택 답변을 제공한다. 통화 종료 화면은 FE이며 서버 연결을 끊는 별도 명령은 없다. | I·E·R |
| SIDE-01 | 38 · 부업 메시지 확인 | 부분 구현 | 부업 메시지·후속 업무·정산 안내를 세션에서 제공한다. JOB과 같은 메시지 DTO여서 발신자 이름·연락처의 일괄 표시에는 같은 한계가 있다. | S·E·W·R |
| SIDE-02 | 39 · 부업 담당자 추가 질문 | 구현 및 검증 완료 | 초기 화면의 메시지 연결과 해금을 함께 검사. 이전 불일치 10개 사례·22개 질문에서 공개 전 409, 공개 후 답변·사용 표시·재시도 확인. | I·E·R |
| SIDE-03 | 40 · 부업 및 업체 정보 조회 | 구현 및 검증 완료 | sideJobPosting·자료·해금된 업무·정산 행·출금 조건을 제공한다. 누적액을 표시할 때 지급액과 출금 가능액의 의미를 구분해야 한다. | S·I·W·R |
| SIDE-04 | 41 · 상품 및 주문 데이터 검수 | 구현 및 검증 완료 | PRODUCT의 가격·수량, DOCUMENT의 원문·제출본을 공개한다. NORMAL/ERROR 검수, 중복 제한, 완료·정오 및 후속 해금을 120개 조합에서 검증했다. | I·W·R |
| SIDE-05 | 42 · 보수 및 정산 내역 확인 | 구현 및 검증 완료 | 상세 정산과 가상 출금이 모두 구현됐다. 최소액·선입금·이미 지급된 건 제외·정답 업무의 보수를 구분하고 결과 세 종류를 회귀로 확인했다. 이전 문서의 미확인 상태를 갱신한다. | W·R |
| SIDE-06 | 43 · 공식 업체 정보 문의 | 구현 및 검증 완료 | 공식 업체 문의처·질문·실제 답변을 제공한다. 미선택 답변은 목록에 없고 통화 화면 종료는 FE 로컬 동작이다. | I·E·R |
| INV-01 | 44 · 투자 정보방 메시지 확인 | 향후 개발 예정 | 정보방 초대·참여·첨부 메시지 모델 필요. 공통 메시지·단계 해금 재사용 후보. 전용 시드 및 전체 플레이 검증 없음. | N·S·E·I |
| INV-02 | 45 · 투자 정보방 운영자 추가 질문 | 향후 개발 예정 | 운영자 역할·질문 시드 필요. 공개 메시지 질문·사용 상태 재사용 후보. 전용 시드 및 전체 플레이 검증 없음. | N·S·E·I |
| INV-03 | 46 · 투자 앱 및 거래 정보 확인 | 향후 개발 예정 | 투자 앱·가상 잔고·입출금 전용 규칙 필요. 세션·이벤트·트리거 재사용 후보. 전용 시드 및 전체 플레이 검증 없음. | N·S·E·I |
| INV-04 | 47 · 금융회사 및 투자 서비스 조회 | 향후 개발 예정 | 등록 조회·공시·공식 앱 자료 필요. 컴퓨터 자료 공개/열람 재사용 후보. 전용 시드 및 전체 플레이 검증 없음. | N·S·E·I |
| INV-05 | 48 · 투자 앱 및 결제 경로 검증 | 향후 개발 예정 | 공식 앱·결제 경로 비교 자료 필요. 자료 비교·이벤트 순서 재사용 후보. 전용 시드 및 전체 플레이 검증 없음. | N·S·E·I |
| INV-06 | 49 · 공식 금융회사 문의 | 향후 개발 예정 | 금융회사 역할·공식 문의 필요. 공식 전화 문의 재사용 후보. 전용 시드 및 전체 플레이 검증 없음. | N·S·E·I |
| TRAVEL-01 | 50 · 숙소 예약 메시지 확인 | 향후 개발 예정 | 예약 조건·요금 메시지 필요. 공통 메시지·단계 해금 재사용 후보. 전용 시드 및 전체 플레이 검증 없음. | N·S·E·I |
| TRAVEL-02 | 51 · 숙소 운영자 추가 질문 | 향후 개발 예정 | 숙소 운영자 문답 필요. 공개 메시지 질문·사용 상태 재사용 후보. 전용 시드 및 전체 플레이 검증 없음. | N·S·E·I |
| TRAVEL-03 | 52 · 숙소 검색 및 상세 정보 확인 | 향후 개발 예정 | 검색·예약 문의에서 신규 메시지 생성 필요. 세션·이벤트·트리거 재사용 후보. 전용 시드 및 전체 플레이 검증 없음. | N·S·E·I |
| TRAVEL-04 | 53 · 숙소 및 예약 사이트 정보 검증 | 향후 개발 예정 | 주소·사진·플랫폼 대조 자료 필요. 컴퓨터 자료 공개/열람 재사용 후보. 전용 시드 및 전체 플레이 검증 없음. | N·S·E·I |
| TRAVEL-05 | 54 · 예약 및 결제 정보 확인 | 향후 개발 예정 | 예약 상태 및 모의 결제 안내 필요. 자료 비교·이벤트 순서 재사용 후보. 전용 시드 및 전체 플레이 검증 없음. | N·S·E·I |
| TRAVEL-06 | 55 · 공식 숙소 및 예약 정보 문의 | 향후 개발 예정 | 숙소·플랫폼 공식 문의 필요. 공식 전화 문의 재사용 후보. 전용 시드 및 전체 플레이 검증 없음. | N·S·E·I |
| AI-01 | 56 · 피드백 입력 데이터 구성 | 부분 구현 | 최종 판단·이유·점수·완료/누락·이벤트 순번을 조립한다. 현 외부 요청 분기의 reason은 자유서술 원문이며 시드의 검증된 사실 추출·개인정보 마스킹 단계는 현 모듈에서 확인되지 않는다. | F·A |
| AI-02 | 57 · 조사 행동 및 판단 근거 분석 | 부분 구현 | 규칙 기반 피드백이 실제 조사·누락과 대응 배점을 반영한다. 자유서술 근거와 사례 사실의 의미 비교 및 위험 행동 근거 도출은 실증되지 않았다. | D·F·A·R |
| AI-03 | 58 · 맞춤형 피드백 생성 | 부분 구현 | FALLBACK은 강점·개선점·추천을 평가와 연결하고 점수를 변경하지 않는다. 전체 조사 후 오답 102건의 문구 개선을 확인했다. 외부 생성 문구의 사실성·품질 보장은 미검증이다. | D·F·A·R |
| AI-04 | 59 · 사기 예방 안내 생성·표시 | 부분 구현 | 사례의 preventionTips를 사용하고 DB 및 결과 응답에 보존한다. 외부 생성 문구 전체의 투자 추천·수익 보장 표현 제한과 화면 표시는 별도 검증이 필요하다. | F·A·R·FE |

위 대표 상태의 합계는 구현 및 검증 완료 15, 부분 구현 13, 의도적인 설계 변경 1, 프론트엔드 연동 필요 9, 향후 개발 예정 12로 총 50개다. 검증 단위가 다른 회귀 경로 수와 ID 수 사이에는 일대일 대응이 없다.

## 세션 수명·중도 종료·복원 계약

| 사용자 동작 | 현재 서버 계약 | 프론트엔드와 맞출 사항 |
|---|---|---|
| 새 플레이·재도전 | start 호출마다 새 UUID, 활성 사례 중 무작위 1개, 초기 단계와 문구 선택. 같은 사례가 다시 배정될 수 있다. | 시작 버튼 중복 전송을 막는다. 시작 POST에는 이벤트 재전송 계약이 없다. 이전 게임이 종료됐는지와 새 세션 획득을 따로 관리한다. |
| 팝업 닫기·ESC·일시정지 후 계속 | DB의 플레이 상태는 IN_PROGRESS·COMPLETED·ABANDONED다. 일시정지·재개 명령 및 시간 기반 사건 스케줄러는 없다. | 같은 탭에서 입력과 게임 화면만 멈춘다면 로컬 일시정지로 충분하다. ESC 첫 동작이 어떤 창을 닫는지, 일시정지 시간을 플레이 시간에서 뺄지 결정한다. 서버의 완료 경과시간에는 중간 대기가 포함된다. |
| 진행 중 명시적 종료 | **POST /api/sessions/{sessionId}/abandon**. 경로는 UUID, 본문 없음. eventId·elapsedMs·순번 없음. 상태 행 잠금 → 상태 확인 → ABANDONED 및 completed_at 설정. 전용 종료 이벤트 추가나 과거 데이터 삭제 없이 커밋한다. | 종료 확인을 눌렀을 때 한 번 호출하고 200 확인 후 메뉴로 이동한다. 브라우저 닫힘이나 팝업 취소를 명시 중단으로 치환하면 이탈 통계가 달라진다. 미저장 메모 처리도 합의한다. |
| 최종 판단 | POST /decision 성공 201. 한 트랜잭션으로 판단·평가를 확정하고 COMPLETED로 전환한다. GET /result는 완료 후 200, 피드백 생성 전에는 feedback이 null일 수 있다. | 결과를 먼저 보여주고 피드백은 별도 요청할 수 있다. 완료된 세션에서 메뉴로 돌아갈 때 abandon을 보낼 필요가 없다. |
| 새로고침·복귀 | 기존 조회로 질문·문의 사용 여부, 업무 수행 여부, 저장한 메모 일부는 재구성할 수 있다. 질문 목록에는 공개 messageId가 필요하고 컴퓨터 페이지 목록에는 열람 이력이 없다. | 탭 안에서 창을 닫았다 여는 경우와 브라우저 상태가 소실된 경우를 분리한다. 후자까지 지원할지 먼저 결정한다. |

중단 성공 본문 예시는 다음과 같다.

```json
{"sessionId":"c61a9a42-7f4d-43c6-9967-dbbf205539a8","status":"ABANDONED","message":"게임이 중도 종료되었습니다."}
```

UUID 형식 오류는 Spring 경로 바인딩에서 400, 세션 또는 연결된 상태 행을 찾을 수 없으면 404, 이미 중단·완료됐으면 409다. 성공 응답 유실 후 동일 중단을 재전송하면 409가 될 수 있고, 판단과 경합해 먼저 완료된 경우에도 409다. FE가 모든 409를 중단 성공으로 표시하면 실제 완료 결과를 가릴 수 있다. 회귀에서 판단이 먼저면 201·409와 COMPLETED, 중단이 먼저면 200·409와 ABANDONED였다. 기존에 저장된 메모·조사 이벤트의 정확한 재전송은 원 응답 복원 대상이다.

현재 시작 응답은 초기 메시지·공고·시작 상태를 주고 이벤트 응답은 그 행동의 상호작용·새 공개 정보를 준다. 현재 상태·공고·모든 해금 메시지·이미 받은 답변·확인한 자료·선택한 근거를 한꺼번에 복원하는 읽기 API는 없다. 구조화 메모에 넣은 근거는 저장 시점까지 복원할 수 있고 다른 조사 이력까지 포괄하지 않는다. 이전 이벤트의 요청 본문을 모두 알고 있어야 하는 재전송은 일반적인 복원 수단으로 쓰기 어렵다.

**복원이 제품 요구로 확정될 경우** 진행 상태·공개 메시지·읽음·사용 여부·이미 공개된 답변을 반환하는 읽기 계약과 세션 ID 보관·접근 범위부터 합의한다. 원본 state_data·selectedVariants·전체 사례 JSON·정답·미공개 답변 및 업무 정답은 반환 대상에서 제외한다. 캐릭터 좌표·열려 있던 팝업·미저장 문구는 별도 UI 정책이다. 서버에서 일시정지 중 행동까지 차단하거나 기기 간 재개 및 순수 활동 시간을 측정해야 한다면 그때 상태 전이·경합·시간 집계 설계가 필요하다.

## 조사·메모·평가의 실제 경계

- **해금과 기록.** 선택된 사례 ID와 선택 문구는 세션에 저장한다. 이벤트는 세션 상태 행을 잠근 뒤 세션·대상·선택 가능 여부를 확인하고 순번, 응답, 상태 변화를 일관되게 기록한다. 성공한 이벤트를 재시도할 때 최초 eventId와 elapsedMs를 포함한 본문 전체를 재사용한다. 단순 목록 조회는 게임 진행을 일으키지 않는다. 현재 36개 시드의 트리거 정의 132개 중 MESSAGE_VIEWED가 84개, WORK_TASK_COMPLETED가 48개다. 핸들러가 수용하는 이벤트 종류와 시드에 실제 후속 트리거가 설정된 행동은 구별해야 한다.
- **자료의 공개 범위.** 최초·후속 메시지의 발신자 식별자와 문구, 공개 자료 목록, 공식 연락 대상, 선택된 답변은 단계별로 제공한다. 추가 질문은 현재 공개된 메시지와 연결되어야 하고 공식 문의 선택 시 해금·사용 여부를 확인한다. 전화 화면 표시와 실제 통신은 별개다. 문의 선택이 반드시 통화 시작을 선행 조건으로 요구하지는 않는다. 시작/문의 이벤트의 고유 세션 수를 동일해야 하는 지표로 관리하면 안 된다. JOB에서 work-tasks는 빈 목록이다.
- **메모.** 진행 중 세션의 GET /memo는 sessionId·memoText, PUT은 eventId·memoText를 받고 sessionId·memoText·eventId·sequenceNo·saved를 반환한다. 빈 문자열과 최대 5,000자, 일반 메모 및 줄바꿈 뒤 JSON이 붙은 ScamGuard.memo/1 문자열을 지원한다. 서버는 문자열을 저장하고 구조의 의미는 FE가 해석한다. 동일 저장과 이전 저장 요청의 재전송이 최신 메모를 되돌리지 않는다. 저장소 DDL의 memo_txt와 기존 로컬 설치에서 보고된 memo_text 양쪽을 처리한다. 이번에는 설치된 컬럼을 직접 재조회하지 못했다.
- **평가와 위험 행동.** 사례 정답과 사용자 판단, 시드 정의의 조사 목표와 행동 로그, 선택 대응을 기준으로 판단 30·조사 40·대응 30점을 서버에서 확정한다. play_evaluation에 저장된 총점·완료/누락 항목은 활용 가능하다. risk_actions는 현재 빈 배열로 저장한다. 가상 출금 요청과 사용자가 선택한 대응은 남지만, 이를 어떤 조건에서 교육상 위험으로 간주할지, 실제 경고 신호를 어디에 저장할지는 합의가 필요하다. 같은 가상 출금 행동도 사례와 맥락에 따라 다르므로 일괄 감점을 제안할 근거가 없다.
- **사례 이력.** 세션이 특정 case_id를 참조해도 사례 유형·난이도·평가 규칙 전체가 매 세션에 버전 고정되는 구조는 아니다. 같은 사례 행을 나중에 교체하면 과거 상세 배점 해석에 영향을 줄 수 있다. 기존 DB의 과거 SIDE 검사명 두 개가 현행 시드와 다른 점도 확인했다. 버전별 정의와 출처를 확인하기 전 과거 정오나 점수를 다시 쓰지 않는다. [점수·이력 검증](../data/output/reports/db/verification.md)

## SIDE 가상 거래와 AI 통합

WORK_TASK_COMPLETED는 해금된 업무에서 NORMAL/ERROR를 접수하고 업무 정오·보수·후속 해금을 처리한다. SETTLEMENT_VIEWED는 정산 내역을, VIRTUAL_WITHDRAWAL_REQUESTED는 지급 가능·최소액 미달·선입금 요구 분기를 제공한다. 지급 가능 계산에는 이미 지급된 금액을 다시 넣지 않는다. DEPOSIT_REQUIRED는 사례에서 보여 줄 가상 조건이다. 계좌·카드·비밀번호 수집이나 실송금 처리 경로는 해당 핸들러에 없다. 현재 자료에서 INV·TRAVEL의 입금·결제 기능까지 검증된 것으로 확대할 수 없다.

외부 AI 비활성 시에도 평가를 확정하며, 요청하면 FALLBACK을 저장한다. 피드백을 요청하지 않은 완료 세션은 결과만 존재할 수 있다. 기존 DB의 21개 평가 중 FALLBACK 14개, 피드백 미생성 7개, 외부 AI 피드백 0개다. 한번 생성된 피드백은 재요청 시 같은 행을 돌려주므로 나중에 AI를 켜더라도 이전 FALLBACK이 자동으로 재생성되지는 않는다.

AI 개발 ZIP의 FeedbackClient·ClaudeFeedback·FeedbackEvidence 및 통합 테스트는 참고 구현이다. 최신 서비스에는 직접 RestClient 호출, 연결 5초·읽기 20초 제한과 예외 시 FALLBACK 분기가 있다. 실제 전송 입력에는 판단 이유 원문과 행동·조사 근거가 포함된다. 입력 선별·자유서술 개인정보 처리·검증된 사례 사실의 허용 목록, 생성 결과와 사실 일치 검사가 통합계획 수준으로 보장되는지는 별도 검증이 필요하다. 메모 문자열 전체를 향후 AI 입력에 자동 포함할 근거도 없다. 외부 요청이 트랜잭션 내부에서 플레이 세션 행 잠금을 보유하는 경로여서 실제 지연 시 동시 피드백 요청 대기시간도 측정해야 한다. 평가 권한, 기존 점수, FALLBACK 재사용과 예방 수칙은 보존할 계약이다.

## 협의와 남은 백엔드 작업 순서

| 순서 | 대상 | 다음 결정 또는 검증 | 완료 판단 기준 |
|---|---|---|---|
| 1 | FE와 세션 종료·재시도 | ESC·팝업 닫기·방 복귀·일시정지·메뉴 종료·재도전의 호출표와 중단 응답 유실 시 안내를 합의한다. JOB·SIDE 브라우저에서 판단 경합, 미저장 메모도 포함한다. | 일시정지/취소가 중단을 발생시키지 않고 종료 확정만 중단 처리한다. 중복 이벤트와 이중 세션 생성 여부를 실제 요청으로 확인한다. |
| 2 | 세션 복원·발신자 표시 | 새로고침 복원 요구와 보존할 화면 상태를 정하고, 필요 시 공개 전용 조회 계약을 설계한다. JOB-01·SIDE-01의 발신자 표시는 스포일러가 없는 데이터 유무를 확인한다. | 새로고침 후 이미 본 근거를 읽을 수 있고 미해금 문답·사례 유형·내부 발신자 라벨은 노출되지 않는다. 연락처가 없는 사례의 FE 표시도 합의한다. |
| 3 | 분석 품질·이력 | 실행 출처를 구분할 방법, 11월 19일 대량 생성 경위와 사례 규칙 버전을 확인한다. 누락 제목 17개, 레거시 이벤트명과 소표본 그래프 표기를 점검한다. | 개발·자동화·학습자 지표의 분모를 설명할 수 있고 과거 결과를 같은 정의로 재현할 수 있다. |
| 4 | SYS-08·AI-01~04 | 위험 행동의 교육적 정의와 기록 필요성을 결정한다. AI 입력 최소화·개인정보 제거·사실 근거 연결·응답 형식·지연·예외를 격리 시험하는 통합 계획을 확정한다. | 위험 근거를 설명할 수 있고, 외부 실패·지연에도 확정 점수·기존 결과·예방 수칙과 FALLBACK 계약을 유지한다. |
| 5 | INV·TRAVEL 확장 | 12개 ID의 전용 사례·역할·모의 금융/예약 자료·평가 규칙을 먼저 정의한다. 세션 배정, 공통 질문·전화·자료, 순번·중복 처리·트리거, 메모·평가·피드백을 재사용한다. | 시나리오별 전용 핸들러와 검증된 시드, 공개 범위·가상 거래 경계 및 전체 플레이 회귀가 마련된 뒤 활성화한다. |

이번 작업에서 실제 PostgreSQL 재조회, 현재 8080 빌드의 동일성 검증, 새 회귀·브라우저 실행, 외부 AI 호출은 수행 결과에 포함하지 않았다. 보고서 작성 과정에서 운영 코드·SQL·시드·평가 규칙·DB·서버 설정은 변경하지 않았다.
