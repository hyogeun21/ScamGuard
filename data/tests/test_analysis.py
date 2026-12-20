from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import MagicMock
from uuid import UUID

import pandas as pd
import psycopg
import pytest
from matplotlib import ft2font, font_manager

import main
from src.analysis import analysis
from src.db import extract, inventory_sql, seed_counts
from src import db as db_module
from src.output import draw_behavior, korean_font, publish
from src.sample import sample_connection, SAMPLE_NOW, pg_bin
from src.regression import regression, latest_legacy_results


@pytest.fixture(scope="module")
def conn():
    if not any((pg_bin()/p).is_file() for p in ("initdb","initdb.exe")):
        pytest.skip("Isolated PostgreSQL binaries unavailable")
    with sample_connection(extended=False) as connection:
        yield connection


@pytest.fixture(scope="module")
def raw(conn):
    return extract(conn)


@pytest.fixture(scope="module")
def tables(raw):
    return analysis(raw,now=pd.Timestamp(SAMPLE_NOW))


def test_catalog_manifest_counts_separate_revisions():
    seeds = db_module.seed_catalogue()
    assert seeds.groupby("catalog_revision").size().to_dict() == {"legacy":36,"2.0":36,"2.0.1":72}
    assert seeds.case_id.dropna().is_unique
    new = seeds[seeds.scenario.isin(["INV","TRAVEL"])]
    assert len(new) == 36 and new.company.nunique() == 6
    assert set(new.catalog_revision) == {"2.0.1"}


def test_read_only(conn):
    assert conn.execute("show transaction_read_only").fetchone()==("on",)
    assert conn.execute("show transaction_isolation").fetchone()==("repeatable read",)
    assert conn.execute("show statement_timeout").fetchone()[0] in ("30s","30000ms")
    with pytest.raises(psycopg.errors.ReadOnlySqlTransaction),conn.transaction():
        conn.execute("CREATE TABLE must_be_rejected (x integer)")


def test_existing_grouping_sql(tables):
    assert "GROUP BY GROUPING SETS" in inventory_sql()
    totals = tables["case_inventory"].query("level==7").set_index("scenario")
    assert totals.total_cases.to_dict()=={"JOB":1,"SIDE":1}
    assert totals.active_cases.to_dict()=={"JOB":1,"SIDE":0}
    assert tables["case_inventory"].query("level==0").total_cases.sum()==2
    assert seed_counts().groupby("scenario").seed_cases.sum().to_dict()=={"JOB":54,"SIDE":54,"INV":18,"TRAVEL":18}


def test_cohort_filters(conn):
    r = extract(conn,"SIDE",datetime(2026,1,5,tzinfo=timezone.utc),datetime(2026,1,6,tzinfo=timezone.utc),[UUID(int=3),UUID(int=4)])
    assert r["sessions"].sid.tolist()==[UUID(int=3)]
    for table in ("events","checks","settlements"):
        assert set(r[table].sid)=={UUID(int=3)}


def test_grain_and_minimal_fields(raw):
    assert len(raw["sessions"])==6 and raw["sessions"].sid.is_unique
    assert raw["events"].event_id.is_unique and len(raw["events"])==9
    assert len(raw["checks"])==8 and len(raw["settlements"])==4
    sensitive={"user_id","reason","event_data","content","state_data","memo_text","memo_txt","summary","strengths","recommendation"}
    assert not any(sensitive.intersection(t.columns) for t in raw.values())


def test_status_and_duration(tables):
    r=tables["sessions"].iloc[0]
    assert (r.sessions,r.completed,r.abandoned,r.in_progress,r.long_open)==(6,4,1,1,1)
    assert r.completion_rate==pytest.approx(4/6)
    assert r.mean_minutes==7.5
    assert tables["daily"].started.sum()==6 and tables["daily"].completed.sum()==4


def test_recorded_scores(tables):
    r=tables["scores"].iloc[0]
    assert (r.n,r["mean"],r["median"],r.minimum,r.maximum)==(4,55,60,0,100)
    assert r.std_sample==pytest.approx(pd.Series([100,0,70,50]).std())
    assert (r.judgment_n,r.investigation_n,r.response_n)==(0,0,0)
    assert pd.isna(r.investigation_mean)
    assert tables["score_bands"]["count"].sum()==4


def test_confusion(tables):
    r=tables["decisions"].iloc[0]
    assert (r.tp,r.tn,r.fp,r.fn)==(1,1,1,1)
    assert (r.accuracy,r.precision,r.recall,r.f1)==(.5,.5,.5,.5)


def test_event_replays(raw):
    events=pd.concat([raw["events"],raw["events"].iloc[:1]],ignore_index=True)
    t=analysis({**raw,"events":events})
    assert t["behavior"].events.sum()==len(raw["events"])
    assert t["quality"].set_index("indicator").loc["duplicate_event_rows_removed","count"]==1
    r=t["behavior"].set_index("event_name").loc["OFFICIAL_INFO_VIEWED"]
    assert (r.sessions,r.events,r.per_session,r.session_rate)==(3,3,.5,.5)
    assert t["transitions"]["count"].sum()==len(raw["events"])-raw["events"].sid.nunique()


def test_conflicting_event_id(raw):
    extra=raw["events"].iloc[:1].assign(sequence_no=999)
    with pytest.raises(ValueError):
        analysis({**raw,"events":pd.concat([raw["events"],extra])})


def test_behavior_chart_distinguishes_rare_and_zero():
    from matplotlib.figure import Figure

    total = 31456
    rows = pd.DataFrame([
        ("OFFICIAL_INFO_VIEWED", 18, 11, 11 / total),
        ("NOTE_SAVED", 0, 0, 0.0),
    ], columns=["event_name", "events", "sessions", "session_rate"])
    ax = Figure().subplots()
    draw_behavior(ax, rows, total)
    assert [label.get_text() for label in ax.get_yticklabels()] == ["메모 저장", "공식 정보 열람"]
    assert [text.get_text().split() for text in ax.texts] == [
        ["0%", "0/31,456세션", "0회"], ["0.035%", "11/31,456세션", "18회"],
    ]
    assert [bar.get_width() for bar in ax.patches] == pytest.approx([0, 100 * 11 / total])


def test_check_denominator(tables):
    rows=tables["check_items"].query("target=='P1'").set_index("scenario")
    assert rows.loc["JOB","opportunities"]==2 and rows.loc["JOB","miss_rate"]==.5
    assert rows.loc["SIDE","opportunities"]==2 and rows.loc["SIDE","miss_rate"]==0
    assert rows.loc["SIDE","title"]=="공식 안내"
    assert rows.case_id.nunique()==2


def test_same_item_weight_changes(raw):
    checks=raw["checks"].copy()
    checks.loc[checks.sid.eq(UUID(int=1)),"points"]=15
    rows=analysis({**raw,"checks":checks})["check_items"].query("scenario=='JOB' and target=='P1'")
    assert len(rows)==1 and rows.min_points.iloc[0]==15 and rows.max_points.iloc[0]==20


def test_response_suboptimal(tables):
    r=tables["decision_response"].query("scenario=='SIDE' and correct").iloc[0]
    assert pd.isna(r.below_max_rate) and r.known_scores==0
    assert tables["responses"].groupby("scenario").share.sum().eq(1).all()


def test_side_reviews(tables):
    rows=tables["side_tasks"].set_index("task_type")
    assert rows.loc["ALL","accuracy"]==.5
    assert rows.loc["DOCUMENT","error_rate"]==1 and rows.loc["PRODUCT","error_rate"]==0
    assert tables["side_selections"].share.tolist()==[.5,.5]


def test_side_ledger(tables):
    assert tables["settlements"]["count"].tolist()==[1,1,1,1]
    assert tables["withdrawals"]["count"].tolist()==[1,1,1]
    assert tables["withdrawals"].share.sum()==1


def test_feedback_sources(tables,raw):
    f=tables["feedback_coverage"].iloc[0]
    assert (f.generated,f.not_generated,f.generation_rate)==(3,1,.75)
    assert tables["feedback"].set_index("source").loc["AI","count"]==0
    s=raw["sessions"].copy()
    s.loc[s.sid.eq(UUID(int=1)),"feedback_source"]="AI"
    f=analysis({**raw,"sessions":s})["feedback"].set_index("source")
    assert f.loc["AI","share_of_generated"]==pytest.approx(1/3)


def test_empty_and_zero_denominators(conn):
    t=analysis(extract(conn,ids=[]))
    assert t["scores"].iloc[0].n==0 and pd.isna(t["scores"].iloc[0]["mean"])
    assert pd.isna(t["decisions"].iloc[0].precision)
    assert t["behavior"].session_rate.isna().all()
    assert t["check_items"].empty
    assert pd.isna(t["feedback_coverage"].iloc[0].generation_rate)


def test_missing_data(raw):
    e=raw["events"].copy()
    e.loc[e.event_name.eq("WORK_TASK_COMPLETED"),"correct"]=None
    s=raw["sessions"].copy()
    s.loc[s.sid.eq(UUID(int=1)),"response_points"]=None
    t=analysis({**raw,"events":e,"sessions":s})
    assert t["side_tasks"].accuracy.isna().all()
    assert t["scores"].iloc[0].response_n==0
    assert t["scores"].iloc[0].n==4


def test_regression_inputs():
    t=regression()
    overall=t["regression_rates"].query("scenario=='ALL'")
    assert list(zip(overall.passed,overall.paths))==[(367,378),(392,392)]
    assert t["path_comparison"].comparison.value_counts().to_dict()=={"PASS → PASS":367,"NEW → PASS":14,"FAIL → PASS":11}
    d=t["score_differences"]
    assert d.comparable.eq(d.equal).all()
    assert t["feedback_wording"].query("scenario=='ALL'").flagged.tolist()==[102,0]
    latest=t["latest_legacy_results"].query("scenario=='ALL'").set_index("suite")
    assert tuple(latest.loc["구버전 플레이",["passed","rows"]])==(396,396)
    assert tuple(latest.loc["평가",["passed","rows"]])==(302,302)


def test_latest_regression_uses_only_present_artifacts(tmp_path):
    assert latest_legacy_results(tmp_path).empty
    path=tmp_path/"evaluation-results.csv"
    rows=pd.DataFrame([["AUTOMATED_TEST","JOB","a","X","PASS"],["AUTOMATED_TEST","SIDE","b","X","FAIL"]],
                      columns=["data_source","scenario","file","path","status"])
    rows.to_csv(path,index=False)
    latest=latest_legacy_results(tmp_path)
    assert set(latest.suite)=={"평가"}
    assert latest.query("scenario=='ALL'").iloc[0].pass_rate==.5
    filtered=latest_legacy_results(tmp_path,"SIDE").query("scenario=='ALL'").iloc[0]
    assert (filtered.passed,filtered.rows)==(0,1)
    pd.concat([rows,rows]).to_csv(path,index=False)
    with pytest.raises(ValueError):
        latest_legacy_results(tmp_path)


def test_inventory_separates_versions_flags_and_candidates(conn):
    query = """WITH scenario_case(scenario_id,case_type,difficulty,is_active,content) AS (
        VALUES ('JOB','NORMAL','EASY',true,'{}'::jsonb),
               ('JOB','SCAM','EASY',false,'{"contentVersion":"2.0"}'::jsonb),
               ('JOB','SCAM','MEDIUM',true,'{"contentVersion":"2.0"}'::jsonb),
               ('JOB','SCAM','HARD',true,'{"contentVersion":"3.0"}'::jsonb),
               ('JOB','NORMAL','OTHER',true,'{"contentVersion":"2.0"}'::jsonb))
        SELECT * FROM (""" + inventory_sql() + """) counts WHERE level=7"""
    summary=db_module.frame(conn,query).iloc[0]
    assert (summary.total_cases,summary.legacy_cases,summary.v2_cases,summary.other_version_cases)==(5,1,3,1)
    assert (summary.active_cases,summary.allocation_candidates)==(4,1)


def test_png_csv_and_privacy(tables,tmp_path):
    path=publish(tables,tmp_path,"sample","합성 테스트","테스트 기간",SAMPLE_NOW)
    csv=(tmp_path/"csv/sample/check_items.csv").read_bytes()
    assert csv.startswith(b"\xef\xbb\xbf") and "공식 안내" in csv.decode("utf-8-sig")
    assert len(list((tmp_path/"charts/sample").glob("*.png")))==13
    assert (tmp_path/"charts/sample/confusion.png").read_bytes().startswith(b"\x89PNG")
    font=ft2font.FT2Font(font_manager.findfont(korean_font()))
    assert all(font.get_char_index(ord(ch)) for ch in "조사정답률")
    assert "합성 테스트" in path.read_text(encoding="utf-8")
    assert not any({"sid","event_id","user_id","reason","memo_txt","memo_text"} & set(v.columns) for v in tables.values())


def test_connection_failure_is_sanitized(monkeypatch,capsys):
    def denied():
        raise psycopg.OperationalError("private-secret")
    monkeypatch.setattr(main,"connection",denied)
    assert main.main(["--mode","db"])==2
    output=capsys.readouterr()
    assert "private-secret" not in output.err+output.out


def test_unverified_provenance_rejected():
    with pytest.raises(SystemExit):
        main.main(["--mode","db","--source","learner"])


def test_db_mode_connection_settings(monkeypatch):
    monkeypatch.setenv("PGHOST","example.invalid")
    monkeypatch.setenv("PGPORT","5555")
    connect=MagicMock()
    monkeypatch.setattr(psycopg,"connect",connect)
    with db_module.connection() as reader:
        reader.execute.assert_called_once_with("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
    settings=connect.call_args.kwargs
    assert (settings["host"],settings["port"],settings["connect_timeout"])==("example.invalid","5555",4)
    assert "default_transaction_read_only=on" in settings["options"]
    assert "statement_timeout=30000" in settings["options"]


def test_no_data_export(conn,tmp_path):
    tables=analysis(extract(conn,ids=[]))
    report=publish(tables,tmp_path,"sample","합성 테스트","빈 코호트",SAMPLE_NOW)
    content = report.read_text(encoding="utf-8")
    assert "계산 불가(n=0)" in content and "계산 불가점" not in content
    assert len(list((tmp_path/"charts/sample").glob("*.png")))==13
