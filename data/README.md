# ScamGuard 데이터 분석

Spring Boot와 독립적으로 실행하는 Windows용 Python 분석 모듈이다. JOB·SIDE 세션 통계, 조사 행동, 규칙 평가, SIDE 검수·가상 출금, 피드백 생성 현황을 집계한다. 수정 전후 회귀 CSV는 별도의 시스템 품질 분석으로 다룬다. 기존 SQL의 경로, 스키마 호환성, 재사용한 쿼리와 추가 쿼리의 이유는 [SQL 조사 기록](SQL-inventory.md)에 있다.

## 설치와 실행

아래 PowerShell 명령은 **저장소 루트** 기준이다. 검증 환경은 Windows, Python 3.13.5, PostgreSQL 18.7이다. 독립 가상환경에서 pandas 2.3.3, Matplotlib 3.10.7, psycopg 및 binary 3.2.12, pytest 8.4.2를 사용했다.

```powershell
python -m venv data/.venv
data/.venv/Scripts/python.exe -m pip install -r data/requirements.txt
data/.venv/Scripts/python.exe data/main.py --mode regression
data/.venv/Scripts/python.exe data/main.py --mode sample
data/.venv/Scripts/python.exe data/main.py --mode db
data/.venv/Scripts/python.exe -m pytest -q data/tests
```

- **db**는 libpq의 기존 사용자 인증을 사용한다. PowerShell 프로세스의 PGHOST·PGPORT·PGDATABASE·PGUSER 또는 기본값 localhost·5432·scamguard·postgres를 사용한다. 암호는 설정된 PGPASSWORD 또는 사용자 pgpass로 공급할 수 있다. .env.example은 설정 항목 예시이고 CLI는 .env 파일을 자동으로 읽지 않는다. DB 비밀번호를 명령행에 쓸 필요가 없다.
- **sample**과 DB 통합 테스트는 PostgreSQL의 initdb·pg_ctl이 필요하다. Windows 기본 설치 위치는 `C:\Program Files\PostgreSQL\18\bin`이며 다른 위치라면 PG_BIN을 지정한다. 루프백 임의 포트에서 새 클러스터를 생성하고 data_directory가 직접 만든 경로인지 확인한 뒤 그곳에만 DDL과 합성 데이터를 적재한다. 읽기 전용 연결로 운영 분석과 같은 SQL을 실행하고 임시 인스턴스를 종료한다. 합성 코호트는 사례 2개·세션 6개로 구성되며 장시간 미완료 관찰 기준은 2026-01-10 UTC이다.
- **regression**은 DB 접속 없이 reports/regression 및 reports/regression-after-fix의 case-results.csv와 evaluation-results.csv를 읽는다. data_source가 AUTOMATED_TEST인지, 파일·경로 키가 유일한지 검사한다. 세션 ID, 개인 식별자, 피드백 본문·판단 근거 원문은 내보내지 않는다.
- DB 연결은 연결 제한 4초, 문장 제한 30초, REPEATABLE READ·READ ONLY 트랜잭션이다. 읽기 실패 시 오류 코드로 종료한다. 합성 결과를 기존 DB 결과로 대체하지 않는다. 한 번의 실행에서는 선택한 세션의 데이터를 메모리에서 집계하므로 코호트가 크면 기간을 지정한다.

```powershell
data/.venv/Scripts/python.exe data/main.py --mode db --scenario SIDE --since 2026-11-01 --until 2026-12-01 --stale-hours 48
data/.venv/Scripts/python.exe data/main.py --mode db --session-ids data/session-ids-manual.txt --source manual
data/.venv/Scripts/python.exe data/main.py --mode regression --scenario JOB --output data/output/job
```

기간은 세션 **생성 시각**의 시작 포함·끝 제외다. 시간대가 없으면 한국 시간으로 해석한다. 세션 목록은 UTF-8 텍스트 한 줄에 UUID 하나다. 빈 목록은 빈 코호트다. 스키마에는 출처나 로그인 기반의 개인 학습 이력이 없다. DB의 기본 표기는 unknown이며 learner·manual·automated는 사용자가 출처를 확인한 세션 목록과 함께만 지정할 수 있다. NULL user_id를 출처 판단에 사용하지 않는다. 기본 출력은 다시 실행하면 해당 모드에 덮어 쓴다. 코호트별 결과를 유지하려면 data/output/ 아래의 별도 --output 경로를 지정한다.

## 구조와 산출물

```text
data/
  main.py                    CLI 및 출처·기간 선택
  requirements.txt           가상환경 의존성
  .env.example, .gitignore   환경 설정 예시 및 로컬 데이터 제외
  SQL-inventory.md           기존 SQL·Java·설계와 분석 매핑
  sql/                       sessions, events, checks, settlements 조회
  src/                       db, analysis, regression, sample, output
  tests/test_analysis.py     pytest 및 격리 PostgreSQL 통합 시험
  pytest.ini
  .venv/                     Windows 로컬 실행 환경
  output/
    csv/{db,sample,regression}/
    charts/{db,sample,regression}/
    reports/{db,sample,regression}/analysis.md
```

성공한 모드만 결과를 생성한다. 기본 output/, .venv/, .env 및 표준 이름의 세션 목록은 Git 제외 대상이다. CSV는 Excel용 UTF-8 BOM이며 결측·계산 불가는 NA다. PNG는 맑은 고딕 또는 설치된 한국어 글꼴을 사용한다. 그래프의 부제와 보고서에 데이터 출처를 표시한다.

| 분석 | CSV 이름 또는 묶음 | 해석 |
|---|---|---|
| 사례·세션 | case_inventory, seed_comparison, sessions, daily | 저장소 시드와 실제 조회 집합을 구분. 생성·완료 추이는 코호트의 생성일과 완료일 기준 |
| 점수·판단 | scores, score_bands, decisions, responses, response_scores, decision_response | 저장 총점, 재구성한 세부 점수, 혼동행렬과 대응 분포 |
| 행동·조사 | behavior, transitions, case_checks, check_items, missed_types, investigation_decision | 이벤트 횟수와 수행 세션 수, 첫 순번, 연속 전이, 평가 대상 항목별 누락 |
| SIDE | side_tasks, side_selections, settlements, withdrawals | 업무 검수, 정오, 최종 정산 상태 및 당시 가상 출금 응답 |
| 피드백·품질 | feedback, feedback_coverage, quality | 생성/미생성 및 출처, 제외 행과 미상 데이터 |
| 회귀 | regression_rates, path_comparison, transitions, score_differences, feedback_wording | 공통·신규·제거 경로, 점수 차이, 과거 피드백 문구 표식. 전후는 각각 별도의 자동화 실행 |

플레이 분석은 11개 PNG, 회귀 비교는 4개 PNG를 생성한다. 데이터가 없으면 플레이 수치를 채우지 않고 데이터 없음 또는 계산 불가로 표시한다.

## 지표의 분모와 한계

- 완료율은 COMPLETED/전체 생성 세션이다. ABANDONED는 명시적 중도 종료, IN_PROGRESS는 저장된 상태다. 새로고침·메뉴 이탈 등으로 남는 세션을 포기한 사람의 수로 해석할 수 없다. 장시간 미완료는 관찰 기준 시각에서 설정 시간 이상 경과한 IN_PROGRESS다. 완료 시간은 유효한 완료 시각이 있는 COMPLETED 세션 기준이다.
- 점수 통계의 분모는 평가가 존재하는 세션이며, 미평가 세션은 0점 처리하지 않는다. 총점은 저장값이다. 판단·대응은 **현재** 사례 규칙과 선택값, 조사는 저장 총점에서 두 항목을 뺀 값으로 ResultService와 동일하게 재구성한다. 당시 규칙 버전과 세부 점수 스냅샷은 없다. 평균은 유효값별 분모(n 컬럼), 표준편차는 표본 기준이다.
- 판단 통계는 NORMAL/SCAM 판단이 제출된 세션만 센다. SCAM이 양성이다. 정답률=(TP+TN)/N, precision=TP/(TP+FP), recall=TP/(TP+FN), F1=2TP/(2TP+FP+FN). 분모가 0이면 NA다. 선택 비율은 시나리오별 제출 판단 수, 최고점 미만 대응 비율은 판단 정오별로 대응 점수가 확인되는 세션 수가 분모다. 이는 게임의 대응 배점이며 위험 행동 기록과 동일하지 않다.
- 행동 평균은 전체 선택 세션당 이벤트 수, 수행률은 전체 선택 세션 중 해당 행동을 1회 이상 한 세션의 비율이다. event_id 재시도는 한 번만 센다. 핵심 조사 누락률은 **동일 사례·이벤트·대상이 평가에 포함된 세션** 중 missed_checks에 들어간 비율이다. HUD 지표와 다르다. 조사 점수와 판단의 관계는 해당 점수를 받은 유효 판단 기준이며 인과 해석은 제한된다.
- SIDE 정오 비율은 정오 확인이 가능한 업무 검수, NORMAL/ERROR 선택 비율은 전체 업무 검수, 출금 결과 비율은 전체 가상 출금 요청, 정산 상태 비율은 코호트의 최종 정산 행 기준이다. 업무가 틀렸다고 업체를 사기로 분류하지 않는다. 가상 출금 요청은 실제 돈의 이동이 아니다.
- 생성된 피드백/평가 완료 세션이 생성률이다. feedback.csv에서 share는 전체 완료 평가, share_of_generated는 생성된 피드백 기준이다. AI 0건은 유효한 관측값이다. 자유서술 분석·개인별 향상도·교육 효과를 산출하지 않는다.
- 회귀 통과율은 해당 실행의 선택한 사례·경로 수, 점수 차이는 양쪽 점수가 있는 평가 행 기준이다. 신규 경로와 기존 378개 경로의 분모를 분리한다. 한글 CSV 및 그래프, 실제 합성 DB의 조인 단위와 수치는 테스트에서 검증한다.
