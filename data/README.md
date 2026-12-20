# 데이터 분석 모듈

게임 세션, 사용자의 조사 행동, 평가 점수와 가상 정산 정보를 집계하는 선택적 모듈입니다.
웹 게임 실행 자체에는 필요하지 않습니다.

```powershell
python -m venv data/.venv
data/.venv/Scripts/python.exe -m pip install -r data/requirements.txt
data/.venv/Scripts/python.exe data/main.py --help
data/.venv/Scripts/python.exe -m pytest -q data/tests
```

`--mode sample`은 격리 PostgreSQL 실습 데이터와 권한 설정이 필요합니다. `--mode regression`은 재생성한 테스트 CSV 결과를 참조합니다. `--mode db`는 `database/access/v2`의 읽기 전용 역할 및 분석 뷰를 별도로 설정해야 합니다. 예시 환경 변수는 `.env.example`을 참고합니다. 실제 학습 데이터와 기존 분석 결과는 포함하지 않습니다.
