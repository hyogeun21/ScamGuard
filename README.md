# ScamGuard

AI 기반 생활형 사기 예방 및 대응 교육 웹 게임

채용, 재택부업, 투자 리딩방, 숙소 예약 시나리오에서 메시지와 공식 자료를 조사하고 정상·사기 판단 및 대응을 연습합니다. 실제 금융 거래가 발생하지 않습니다.

## 구성

- `frontend/` – React/Vite 화면, 게임 및 관련 에셋
- `backend/` – Java 21, Spring Boot REST API, 규칙 기반 평가, 회원·세션 관리, Claude 교육 피드백
- `backend/src/main/resources/seed/v2-ui/` – 최종 2.0.1 시나리오 JSON 72개
- `database/` – PostgreSQL DDL, 스키마 변경 및 권한 관리 SQL
- `data/` – 선택 사항인 Python 데이터 분석 소스

AI 기능은 별도 서버가 아니라 백엔드의 `feedback/` 패키지와 프롬프트·스키마에 통합되어 있습니다. 예전 독립 AI 압축본은 실행에 필요하지 않습니다.

## 로컬 실행 준비

JDK 21, Node.js 22.12 이상(또는 20.19 이상), PostgreSQL 18 및 psql, Git을 준비합니다.
아래는 Windows PowerShell에서 저장소 루트를 기준으로 실행하는 예시입니다.
의존성은 Gradle Wrapper 및 npm으로 다운로드합니다. 로컬 PC 한정 설정이며 외부 공개용 배포 설정이 아닙니다.

### 1. 신규 PostgreSQL 데이터베이스 초기화 (최초 1회)

> 반드시 빈 신규 DB를 사용합니다. 기존 데이터베이스나 실제 학습 기록이 있는 DB에서 초기화 스크립트를 다시 실행하지 마세요.

```powershell
psql -h 127.0.0.1 -U postgres -d postgres
```

psql 프롬프트에서 로컬 개발 전용 계정과 DB를 생성합니다. 비밀번호는 직접 입력하며 저장소에 기록하지 않습니다.

```sql
CREATE ROLE scamguard_dev LOGIN;
\password scamguard_dev
CREATE DATABASE scamguard OWNER scamguard_dev;
\q
```

저장소 루트에서 아래 SQL을 한 번 실행합니다. PostgreSQL의 bin 디렉터리가 PATH에 없으면 psql.exe의 실제 설치 경로를 사용합니다.

```powershell
psql -X -h 127.0.0.1 -U scamguard_dev -d scamguard -v ON_ERROR_STOP=1 -v target_db=scamguard -f database/init-local.sql
```

### 2. 백엔드 시작 (최초 사례 등록 포함)

새 PowerShell에서 다음을 실행합니다. 비밀번호 및 Claude 키는 이 터미널 프로세스에만 설정하며 코드에 입력하지 않습니다.

```powershell
cd backend
$env:SPRING_DATASOURCE_USERNAME = "scamguard_dev"
$env:DB_PASSWORD = [System.Net.NetworkCredential]::new("", (Read-Host "PostgreSQL password" -AsSecureString)).Password

# Claude 없이 실행하는 경우(FALLBACK 피드백)
$env:SCAMGUARD_AI_ENABLED = "false"

# Claude 사용 시 아래 두 줄을 실행
# $env:ANTHROPIC_API_KEY = [System.Net.NetworkCredential]::new("", (Read-Host "Anthropic API key" -AsSecureString)).Password
# $env:SCAMGUARD_AI_ENABLED = "true"

.\gradlew.bat bootRun '--args=--server.address=127.0.0.1 --server.port=8080 --scamguard.cors.origins=http://localhost:5173 --server.servlet.session.cookie.secure=false --scamguard.play.catalog-revision=2.0.1 --scamguard.seed.catalog-revision=2.0.1 --scamguard.seed.job-enabled=true --scamguard.seed.side-enabled=true --scamguard.seed.inv-enabled=true --scamguard.seed.travel-enabled=true'
```

처음 시작할 때 최종 사례 72개를 서버가 등록합니다. 이후 재실행에서는 마지막 네 seed 옵션을 생략하거나 false로 설정해도 됩니다. 같은 2.0.1 판본의 새 사례가 실제 배정되도록 play.catalog-revision 설정은 유지합니다. Claude를 사용하지 않거나 호출이 실패한 경우 기본 교육 피드백을 제공합니다. 로컬 HTTP에서만 cookie.secure=false를 사용합니다. 외부 공개 시에는 HTTPS 및 별도 최소권한 DB 역할을 구성하세요.

### 3. 프론트엔드 실행

별도의 PowerShell을 열고 저장소 루트에서 실행합니다.

```powershell
cd frontend
npm ci
npm run dev -- --host localhost
```

브라우저에서 http://localhost:5173 을 엽니다. 백엔드는 http://127.0.0.1:8080 에서 실행되며 Vite 프록시가 /api 요청을 전달합니다.

## 검증 및 선택 도구

- 프론트엔드: `cd frontend` 후 `npm test`, `npm run build`.
- 백엔드: `cd backend` 후 `.\gradlew.bat test` (일부 통합 검증에는 별도의 테스트 DB가 필요합니다).
- 데이터 분석: `data/requirements.txt`를 별도의 가상환경에 설치합니다. 기존 분석 결과 및 시험 실행 로그는 배포 소스에서 제외하였으므로 회귀 결과를 다시 분석할 때는 검증 결과를 새로 생성해야 합니다. DB 조회는 별도의 읽기 전용 역할 및 분석 뷰가 필요합니다.

게임의 이미지·폰트·오디오와 시나리오 JSON은 실행에 필요한 리소스로 보존했습니다. 폰트의 OFL 라이선스는 `frontend/public/fonts/OFL.txt`에 있습니다. 실제 DB의 데이터, API 키, 비밀번호, 개발자 IDE 설정 및 이전 빌드 결과는 포함하지 않습니다.
