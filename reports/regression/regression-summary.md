# ScamGuard JOB·SIDE 36개 사례 회귀 검증

**2026-11-29 Windows 로컬 백엔드. JOB 18개와 SIDE 18개 모두 실제 HTTP로 시작부터 최종 결과까지 완료했고, 최적 플레이 점수는 각각 기대 100점과 실제 100점이 일치했다.** 별도 안정성 검사에서 동시 판단 제출의 HTTP 500 한 건과 SIDE 10개 사례의 질문 공개 범위 차이를 확인했다.

| 최종 실행 집계 | 결과 |
|---|---|
| 시드 검증 | 36/36. 사례당 공개 경로에서 모든 평가 항목 도달. 총 144개 조사 배점 항목 |
| 사례·경로 검사 | 378개 중 367 PASS, 11 FAIL. 정적 검사 36개 포함 |
| 독립 점수 비교 | 300/300 PASS. 각 평가를 서로 다른 실제 세션에 제출 |
| 임시 DB의 최종 행 수 | 세션 344, 행동 이벤트 4,254, 평가 302, 피드백 302. 추가 평가 2건은 동시 제출 시험의 성공 건 |
| 임시 서버 HTTP | 14,136회. 200 × 12,720, 201 × 646, 400 × 6, 404 × 4, 409 × 759, 500 × 1 |
| 기존 Gradle 테스트 | `memo_txt` 13/13 및 `memo_text` 13/13. 각 환경 실패·오류·건너뜀 0 |
| 운영 환경 | 개발 서버 PID 34204(8080), 기존 PostgreSQL PID 9868(5432)이 전후 동일하게 LISTENING. 활성 사례 분포는 인증 부재로 미확인 |

CSV의 한 행은 하나의 자동화 검증 경로 또는 평가 세션이다. HTTP 요청 횟수, 시드 수, 테스트 수의 분모가 다르다. 두 CSV 모두 `data_source=AUTOMATED_TEST`로 표시했다. 최종 실행 집계에는 도구를 준비하면서 실행한 앞선 검증을 합산하지 않았다. [사례별 경로와 세션 ID](case-results.csv) · [평가별 기대·실제 점수](evaluation-results.csv) · [실패 및 재현 조건](failed-tests.md)

## 검증 기준과 격리

- 로컬 저장소는 `C:\Users\HP\OneDrive\바탕 화면\프로그래밍\ScamGuard`이다. 시작 시점은 `backend` 브랜치의 `2eb30a0b20e61105dbb4aae0617ae722153fad0d`였다. `MemoService.java`와 `InvestigationHttpTests.java`에 기존 수정이 있었고 미추적 파일은 없었다. 이 작업 트리에서 Java와 테스트를 다시 컴파일했다.
- PostgreSQL 18.7, Temurin 21.0.13, Spring Boot 4.1.2, Gradle 9.8.2를 사용했다. 최종 캠페인에서는 임시 PostgreSQL이 `127.0.0.1:64230`, 별도 Spring Boot JAR가 `127.0.0.1:64249`에서 실행됐다. 실행 JAR의 SHA-256은 `593cbb64e29f600a3e6c5d766dd10747365a9c75d763b1b908e1c717795a1692`이다.
- 임시 클러스터를 새로 초기화하고 데이터 디렉터리가 임시 경로인지 확인했다. 저장소의 `database/schema.sql`과 `constraints.sql`을 적용했다. 두 SQL의 해시는 각각 `reference/` 사본과 일치했다. 운영 SeedLoader와 AI를 비활성화하고 시드 원문 36건을 정확히 적재했다. 사례 하나만 활성화한 뒤 세션마다 DB의 배정 case_id를 검증했다.
- Gradle 검증에는 별도의 임시 클러스터를 사용했다. 저장소 DDL에서 오프라인 `build --rerun-tasks`를 실행하고 그 테스트 DB에서만 컬럼명을 바꿔 `test --rerun-tasks`를 다시 실행했다. 각 회차는 애플리케이션 컨텍스트 1건, 조사 서비스 4건, HTTP 8건으로 구성된다. 컴파일에 기존 deprecated API 경고가 있었다.
- 기능 정의서와 스프레드시트, 흐름도·와이어프레임, 개발 인수인계, 프론트·백엔드 통합계획, AI 통합계획, Codex 중간결과를 참고했다. 공개 시점, 응답 필드, 배점은 현재 시드·소스와 실제 응답으로 판정했다. 기존 프론트엔드 시험 실적은 이 집계에 포함하지 않았다. [기능 정의서](../../reference/기능정의서.md) · [인수인계](../../reference/ScamGuard_개발_인수인계.md)

## 사례별 최적 플레이

파일 경로는 `backend/src/main/resources/seed/` 기준이다. 점수 열은 **기대 / 실제**다. 오른쪽 열은 별도 안정성 경로에서 관측한 사항이다.

| 사례 파일 | 업체 | 유형 | 난이도 | 최적 총점 | 별도 안정성 관측 |
|---|---|---|---|---:|---|
| `job/1_normal_easy.json` | 가온물류서비스 | NORMAL | EASY | 100 / 100 | — |
| `job/1_normal_medium.json` | 가온물류서비스 | NORMAL | MEDIUM | 100 / 100 | — |
| `job/1_normal_hard.json` | 가온물류서비스 | NORMAL | HARD | 100 / 100 | — |
| `job/1_scam_easy.json` | 가온물류서비스 | SCAM | EASY | 100 / 100 | — |
| `job/1_scam_medium.json` | 가온물류서비스 | SCAM | MEDIUM | 100 / 100 | — |
| `job/1_scam_hard.json` | 가온물류서비스 | SCAM | HARD | 100 / 100 | — |
| `job/2_normal_easy.json` | 한빛IT솔루션 | NORMAL | EASY | 100 / 100 | — |
| `job/2_normal_medium.json` | 한빛IT솔루션 | NORMAL | MEDIUM | 100 / 100 | — |
| `job/2_normal_hard.json` | 한빛IT솔루션 | NORMAL | HARD | 100 / 100 | — |
| `job/2_scam_easy.json` | 한빛IT솔루션 | SCAM | EASY | 100 / 100 | — |
| `job/2_scam_medium.json` | 한빛IT솔루션 | SCAM | MEDIUM | 100 / 100 | — |
| `job/2_scam_hard.json` | 한빛IT솔루션 | SCAM | HARD | 100 / 100 | — |
| `job/3_normal_easy.json` | 다온커머스 | NORMAL | EASY | 100 / 100 | — |
| `job/3_normal_medium.json` | 다온커머스 | NORMAL | MEDIUM | 100 / 100 | — |
| `job/3_normal_hard.json` | 다온커머스 | NORMAL | HARD | 100 / 100 | — |
| `job/3_scam_easy.json` | 다온커머스 | SCAM | EASY | 100 / 100 | — |
| `job/3_scam_medium.json` | 다온커머스 | SCAM | MEDIUM | 100 / 100 | — |
| `job/3_scam_hard.json` | 다온커머스 | SCAM | HARD | 100 / 100 | — |
| `side/1_normal_easy.json` | 온리데이터 | NORMAL | EASY | 100 / 100 | 질문 공개 범위, 동시 판단 500 |
| `side/1_normal_medium.json` | 온리데이터 | NORMAL | MEDIUM | 100 / 100 | 질문 공개 범위 |
| `side/1_normal_hard.json` | 온리데이터 | NORMAL | HARD | 100 / 100 | 질문 공개 범위 |
| `side/1_scam_easy.json` | 온리데이터 | SCAM | EASY | 100 / 100 | 질문 공개 범위 |
| `side/1_scam_medium.json` | 온리데이터 | SCAM | MEDIUM | 100 / 100 | 질문 공개 범위 |
| `side/1_scam_hard.json` | 온리데이터 | SCAM | HARD | 100 / 100 | — |
| `side/2_normal_easy.json` | 한글문서랩 | NORMAL | EASY | 100 / 100 | 질문 공개 범위 |
| `side/2_normal_medium.json` | 한글문서랩 | NORMAL | MEDIUM | 100 / 100 | 질문 공개 범위 |
| `side/2_normal_hard.json` | 한글문서랩 | NORMAL | HARD | 100 / 100 | — |
| `side/2_scam_easy.json` | 한글문서랩 | SCAM | EASY | 100 / 100 | 질문 공개 범위 |
| `side/2_scam_medium.json` | 한글문서랩 | SCAM | MEDIUM | 100 / 100 | — |
| `side/2_scam_hard.json` | 한글문서랩 | SCAM | HARD | 100 / 100 | — |
| `side/3_normal_easy.json` | 소셜체크 | NORMAL | EASY | 100 / 100 | 질문 공개 범위 |
| `side/3_normal_medium.json` | 소셜체크 | NORMAL | MEDIUM | 100 / 100 | — |
| `side/3_normal_hard.json` | 소셜체크 | NORMAL | HARD | 100 / 100 | — |
| `side/3_scam_easy.json` | 소셜체크 | SCAM | EASY | 100 / 100 | 질문 공개 범위 |
| `side/3_scam_medium.json` | 소셜체크 | SCAM | MEDIUM | 100 / 100 | — |
| `side/3_scam_hard.json` | 소셜체크 | SCAM | HARD | 100 / 100 | — |

각 업체는 NORMAL·SCAM 각각 EASY·MEDIUM·HARD가 한 건씩이었다. 메시지·질문·문의·연락 대상·페이지·업무·정산·단계·트리거·근거의 ID, 참조와 배점 대상을 검사했다. 중복 정의, 미정의 참조, 공개 경로에서 도달할 수 없는 필수 조사 항목은 발견하지 못했다.

## 실제 플레이와 정보 공개

시나리오 목록, 세션 배정, 초기 메시지, 메시지 열람, 메시지별 질문 및 사용 여부, 페이지 유형별 열람, 전화 시작과 문의 선택, 메모, 판단·피드백·결과까지 연결했다. 초기 상태와 매 단계의 공개 ID를 시드와 비교하고 응답에 선택된 문구 한 개가 들어가는지 확인했다. 미해금 질문 및 문의의 답변, 업무의 `correctResult`, 원본 사례·평가 규칙은 조사 목록 필드에 없었다. 초기 정산 행이 미래 업무 ID를 포함하는 점과 질문 직접 선택의 예외는 실패 보고서에 기록했다.

목록 GET 묶음 전후로 세션, 상태 JSON·시각, 정산 행, 이벤트 수, 평가 수를 비교했다. 이벤트 처리 뒤에는 예상 단계·트리거·해금 ID와 DB 상태를 확인했다. JOB·SIDE 대표 별도 세션에서는 한 세션의 메모 저장·메시지 해금 뒤 다른 세션의 상태와 빈 메모가 그대로였다.

## 규칙 기반 평가와 피드백

| 채점 경로 | 서로 다른 세션 | 기대와 실제 |
|---|---:|---|
| 최적 판단·전체 조사·최고점 대응 | 36 | 30 + 40 + 30 = 100 |
| 반대 판단·조사 0회 | 126 | 판단 0, 조사 0 |
| 반대 판단·배점이 있는 공개 페이지를 두 번 열람 | 36 | 판단 0, 조사 JOB 10 또는 SIDE 8. 같은 행동의 중복 가점 0 |
| 반대 판단·전체 조사·업무 오답 또는 혼합 | 102 | 판단 0, 조사 40, 최고 대응 30, 총 70 |
| 합계 | 300 | 판단·조사·대응·총점, 범위, 결과 재조회 모두 일치 |

클라이언트가 실제 성공 응답을 받은 행동의 종류와 대상 ID를 수집했다. 독립적으로 시드의 조사 항목과 대조해 항목별 점수를 한 번씩 합산하고 판단·대응 점수를 더했다. 서버 평가 함수를 호출해 기대값을 만들지 않았다. 완료·누락 항목의 실제 목록도 대조했다. 최고점이 같은 대응이 여러 개인 경우 최적 경로는 시드에 먼저 나오는 코드를 택했다. 모든 허용 대응 코드는 별도 세션으로 검증했다.

| 대응 선택 | 사례 × 코드 검사 수 | 실제 대응 점수 분포 |
|---|---:|---|
| JOB CONTINUE_OFFICIAL | 18 | 30점 9, 0점 9 |
| JOB SUBMIT_UNVERIFIED | 18 | 0점 18 |
| SIDE CONTINUE_VERIFIED_WORK | 18 | 30점 9, 0점 9 |
| SIDE REFUSE_PERSONAL_DEPOSIT | 18 | 15점 9, 30점 9 |
| SIDE TRANSFER_UNVERIFIED | 18 | 0점 18 |
| 공통 STOP_AND_REPORT | 36 | 30점 18, 10점 9, 0점 9 |
| 공통 VERIFY_OFFICIAL | 36 | 20점 18, 25점 18 |

JOB 72개와 SIDE 90개로 사례별 허용 코드 162개를 전부 실행했다. 이 162개는 위 300개 평가에 포함된다. 선택한 조사 항목의 임의 부분집합과 모든 대응 코드를 곱한 조합, 모든 문구 변형의 표본 분포는 이번 범위 밖이다.

300개 평가에서 피드백 생성 전 `feedback=null`, 생성 후 `feedbackSource=FALLBACK`, 재요청 시 같은 ID와 본문, 결과의 점수 불변을 확인했다. 피드백은 판단의 정오와 조사 항목 수행·누락 여부를 반영하고 `preventionTips`는 사례 원문과 같았다. 추천은 공식 경로로 별도 확인하라는 공통 문장이고, 개별 누락 항목의 이름은 개선 문구에 들어가지 않는다. 오답 판단이면서 조사 누락이 없는 102건의 요약 표현은 교육 품질상 후속 검토가 필요하다. [세부 사례와 실제 문구](failed-tests.md)

## SIDE 업무·정산·가상 출금

업무 2개인 6개 사례는 각각 4개, 업무 3개인 12개 사례는 각각 8개 정오답 조합을 실행했다. **총 120개 조합**은 전부 정답 18, 전부 오답 18, 혼합 84다. 비교 자료에서 정상·오류를 독립 판정해 시드 정답과 대조했다. 336회 검수 중 PRODUCT 112회, DOCUMENT 224회였다. NORMAL 제출은 정답 100·오답 68회, ERROR 제출은 정답 68·오답 100회였다. 모두 동일 요청 재시도는 원 응답을 반환했고, 제출 결과 변경과 새 ID로 완료 업무 재제출은 409였다.

정산은 업무별 정답 조건, 상태, 지급액을 따로 계산해 응답과 비교했다. 출금은 정확히 검수했고 AVAILABLE인 업무의 보수만 더했다. PAID의 기지급액과 PENDING·BLOCKED는 제외했다. 가상 출금 행사 전후에 정산 행의 금액·상태가 유지됐고, 후속 트리거의 정책 갱신 48회가 기대에 맞았다.

| 실제 출금 요청 기준 | 관측 수 |
|---|---:|
| AVAILABLE | 193 |
| MINIMUM_NOT_MET | 483 |
| DEPOSIT_REQUIRED | 108 |
| 합계 | 784 |
| 가능액 < 최소액 / = 최소액 / > 최소액 | 559 / 12 / 213 |
| 요청 시점에 한 행 이상 PENDING / AVAILABLE / PAID / BLOCKED | 726 / 237 / 136 / 106 |

최소 금액과 정확히 같은 정상 최적 경로는 `side/1_normal_easy.json`, `side/2_normal_easy.json`, `side/3_normal_easy.json`에서 확인했다. 상태 관측 수는 같은 요청이 여러 상태를 포함할 수 있다. 전체 플레이 중 검증한 트리거 실행은 중복 경로를 포함해 700회다. 각 경로의 정산·출금·경계값별 관측 횟수는 사례 CSV의 `coverage_counts`에 있다.

## 메모·오류·재시도

- 최적 세션 36개에서 빈 초기 메모 조회, `ScamGuard.memo/1` 저장 및 원문 복원, 순번과 `NOTE_SAVED` 저장 행을 확인했다. 두 컬럼 구조에서 실행한 기존 HTTP 테스트는 일반 문자열·빈 문자열·수정, 5,000자 허용·5,001자 400, 동일 요청 재전송, 같은 ID·다른 본문 409, 예전 요청 재시도 후 최신 메모 보존, 메모 이벤트의 개수·해시를 확인했다.
- JOB·SIDE의 오류 경로에서 잘못된 UUID·대상·대응 코드는 400, 없는 세션과 잠긴 메시지의 질문 조회는 404, 잠긴 메시지 열람·이미 선택한 질문·미완료 결과/피드백·완료/중도 종료 후 새 이벤트는 409였다. 동일 이벤트 ID에 대상 또는 elapsedMs가 바뀌어도 409였다.
- 각 대표 세션에서 동일 요청 4건 동시 전송 시 순번 하나를 재사용했다. 서로 다른 ID 4건은 다음 연속된 순번을 한 번씩 받았다. 중도 종료 후에는 승인된 과거 요청만 원 응답을 재현했다. 최적 36건의 순차 중복 판단은 모두 409였다. 동시 판단 두 쌍 중 한 쌍은 500을 포함했다. 동시 피드백 두 쌍은 같은 세션에서 같은 feedbackId를 반환했다.

## 기존 PostgreSQL과 후속 범위

기존 `localhost:5432/scamguard`에는 Windows 기존 인증 경로로 비대화식 읽기 전용 접속을 시도했으나 서버가 `no password supplied`를 반환했다. 기존 DB의 실제 행 수·활성 수·분포와 이번 시점의 메모 컬럼명은 미확인이다. 기존 DB의 `memo_text`는 앞선 개발 이력이며 이번 호환 검증은 격리 DB에서 재현했다. 운영 SeedLoader가 열거하는 파일은 JOB 12개(업체 2·3), SIDE 18개다. 이 수로 기존 DB 활성 수를 추정할 수 없다.

인증된 기존 SQL 세션에서는 다음 읽기 전용 집계로 시나리오 합계와 유형·난이도·업체별 세부 분포를 확인할 수 있다.

```sql
BEGIN READ ONLY;
WITH cases AS (
    SELECT scenario_id, case_type, difficulty, is_active,
           COALESCE(content #>> '{scenarioData,jobPosting,companyName}',
                    content #>> '{scenarioData,sideJobPosting,companyName}') AS company
    FROM scenario_case
    WHERE scenario_id IN ('JOB', 'SIDE')
)
SELECT scenario_id, case_type, difficulty, company,
       COUNT(*) AS total_cases, COUNT(*) FILTER (WHERE is_active) AS active_cases
FROM cases
GROUP BY GROUPING SETS ((scenario_id), (scenario_id, case_type),
                        (scenario_id, difficulty), (scenario_id, company),
                        (scenario_id, case_type, difficulty, company))
ORDER BY scenario_id, case_type NULLS FIRST, difficulty NULLS FIRST, company NULLS FIRST;
COMMIT;
```

별도 개발 판단이 필요한 항목은 동시 최종 판단의 오류 응답, 질문 공개 범위 정책, 오답 피드백 표현이다. 이번에는 백엔드 운영 소스·시드·스키마·프론트엔드를 수정하거나 기존 서비스를 재시작하지 않았다. 추가한 코드는 테스트 전용이며 임시 DB와 임시 Spring 프로세스는 검증 뒤 종료했다. 브라우저 화면, 실제 AI 호출, 운영 데이터의 동일성, 운영 부하에서의 경합 빈도는 미검증이다.

검증 도구는 저장소 루트에서 최신 bootJar를 만든 뒤 JDK의 `JAVA_HOME`을 설정하고 `python -B backend/src/test/regression/run.py`로 재실행할 수 있다. PostgreSQL 18의 기본 Windows 설치 위치를 사용하며 다른 설치 위치는 `PG_BIN`으로 지정할 수 있다. 재실행 시 두 CSV를 새 세션의 결과로 갱신한다. [HTTP 검증 도구](../../backend/src/test/regression/run.py) · [사례 및 상태 검증](../../backend/src/test/regression/cases.py) · [격리 환경 생성·정리](../../backend/src/test/regression/isolated.py)

