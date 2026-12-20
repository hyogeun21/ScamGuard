import argparse
from datetime import datetime, timezone, timedelta
from pathlib import Path
import sys
from uuid import UUID

import pandas as pd
import psycopg

from src.analysis import analysis
from src.db import connection, extract, DATA
from src.output import publish
from src.regression import regression
from src.sample import SAMPLE_NOW, sample_connection, add_sample_context

KST = timezone(timedelta(hours=9))


def instant(value):
    date = datetime.fromisoformat(value)
    return date if date.tzinfo else date.replace(tzinfo=KST)


def main(args=None):
    p = argparse.ArgumentParser(description="ScamGuard 읽기 전용 분석")
    p.add_argument("--mode",required=True,choices=["db","regression","sample"])
    p.add_argument("--scenario",choices=["JOB","SIDE","INV","TRAVEL"])
    p.add_argument("--since",type=instant)
    p.add_argument("--until",type=instant)
    p.add_argument("--session-ids",type=Path,help="UTF-8 text, one UUID per line")
    p.add_argument("--source",choices=["unknown","learner","manual","automated"],default="unknown")
    p.add_argument("--stale-hours",type=int,default=24)
    p.add_argument("--output",type=Path,default=DATA/"output")
    a = p.parse_args(args)
    if a.since and a.until and a.since>=a.until or a.stale_hours<=0:
        p.error("기간 또는 장시간 미완료 기준을 확인하세요.")
    if a.source!="unknown" and (a.mode!="db" or not a.session_ids):
        p.error("출처 지정은 DB 모드에서 명시적으로 분류한 세션 목록과 함께 사용하세요.")
    if a.mode=="regression" and (a.since or a.until or a.session_ids):
        p.error("회귀 CSV는 시나리오 선택만 지원합니다.")
    now = datetime.now(KST)
    try:
        if a.mode=="regression":
            tables = regression(a.scenario)
            label = "자동화 회귀 검증 · 시스템 품질"
            selection = "기존 수정 전·후 및 v2 적용 후 구버전 호환 회귀. 시나리오 "+(a.scenario or "JOB·SIDE")
        else:
            ids = None if a.session_ids is None else [UUID(line.strip()) for line in a.session_ids.read_text(encoding="utf-8-sig").splitlines() if line.strip()]
            sample = a.mode=="sample"
            context = {}
            with (sample_connection(context=context) if sample else connection()) as conn:
                raw = extract(conn,a.scenario,a.since,a.until,ids)
            if sample:
                add_sample_context(raw,context)
            tables = analysis(raw,a.scenario,pd.Timestamp(SAMPLE_NOW if sample else now),a.stale_hours)
            label = "합성 테스트 · 임시 PostgreSQL" if sample else {
                "unknown":"기존 DB · 출처 미확인","learner":"기존 DB · 사용자 지정 학습자",
                "manual":"기존 DB · 사용자 지정 개발/수동 테스트","automated":"기존 DB · 사용자 지정 자동화 테스트"}[a.source]
            selection = (f"생성 시각 범위 [{a.since or '제한 없음'}, {a.until or '제한 없음'}), 시나리오 {a.scenario or '전체'}, "
                         f"세션 목록 {'지정' if ids is not None else '전체'}, 장시간 미완료 기준 {a.stale_hours}시간."
                         + (" 합성 데이터 관찰 기준 2026-01-10 00:00 UTC." if sample else ""))
        print(publish(tables,a.output,a.mode,label,selection,now))
    except psycopg.OperationalError:
        print("DB 연결 또는 읽기 전용 조회를 완료하지 못했습니다. 인증·네트워크·제한시간 설정을 확인하세요.",file=sys.stderr)
        return 2
    except (OSError,ValueError,psycopg.Error) as error:
        print(f"분석 실패 ({type(error).__name__}). 입력 파일, 데이터 형식 및 실행 환경을 확인하세요.",file=sys.stderr)
        return 1
    return 0


if __name__=="__main__":
    raise SystemExit(main())
