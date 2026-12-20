from uuid import UUID
from contextlib import nullcontext

import pandas as pd
import pytest

import main
from src.analysis import analysis
from src.db import connection, extract
from src.output import publish
from src.sample import SAMPLE_NOW, add_sample_context, pg_bin, sample_connection


@pytest.fixture(scope="module")
def fixture():
    if not any((pg_bin()/p).is_file() for p in ("initdb","initdb.exe")):
        pytest.skip("Isolated PostgreSQL binaries unavailable")
    context = {}
    with sample_connection(context=context) as conn:
        role, restricted = conn.execute("""SELECT current_user,
            NOT has_any_column_privilege(current_user,'public.play_session','SELECT')""").fetchone()
        assert role=="scamguard_reader" and restricted
        raw = extract(conn)
    add_sample_context(raw,context)
    return raw


@pytest.fixture(scope="module")
def result(fixture):
    return analysis(fixture)


def test_observed_versions_and_sample_sizes(result):
    inventory=result["case_inventory"]
    totals=inventory[inventory.level.eq(7)]
    assert (totals.total_cases.sum(),totals.legacy_cases.sum(),totals.v2_cases.sum())==(6,2,4)
    assert (totals.active_cases.sum(),totals.allocation_candidates.sum())==(5,4)
    assert totals.allocatable_cases.isna().all()
    excluded=inventory.loc[inventory.allocation_candidates.eq(0),"allocatable_cases"]
    assert not excluded.empty and excluded.eq(0).all()
    cohorts = result["cohort_results"]
    assert set(cohorts.difficulty)=={"EASY","MEDIUM","HARD"}
    assert set(cohorts.scenario)=={"JOB","SIDE"}
    assert cohorts.sessions.sum()==11 and cohorts.completed.sum()==9
    assert cohorts.score_n.sum()==9 and cohorts.investigation_n.sum()==5
    assert cohorts[cohorts.evaluation_version.isna()].investigation_mean.isna().all()
    assert set(result["record_context"].account_context)=={"LINKED","LEGACY_ANONYMOUS"}


def test_completion_and_confusion(fixture):
    sessions = fixture["sessions"].copy()
    sessions.loc[sessions.sid.isin([UUID(int=101),UUID(int=104)]),"status"] = ["ABANDONED","IN_PROGRESS"]
    t = analysis({**fixture,"sessions":sessions})
    row = t["decisions"].iloc[0]
    assert (row.n,row.tp,row.tn,row.fp,row.fn)==(7,3,2,1,1)
    assert (row.actual_scam,row.actual_normal)==(4,3)
    assert row.detected_rate==.75 and row.miss_rate==.25 and row.false_alarm_rate==pytest.approx(1/3)
    assert t["scores"].iloc[0].n==7
    assert t["quality"].set_index("indicator").loc["evaluations_outside_completed","count"]==2
    t = analysis({**fixture,"sessions":sessions.assign(status="IN_PROGRESS")})
    assert t["scores"].iloc[0].n==t["decisions"].iloc[0].n==0
    assert t["repeat_learning"].empty and t["check_items"].empty


def test_all_scam_strategy(fixture):
    sessions = fixture["sessions"].assign(judgment="SCAM")
    row = analysis({**fixture,"sessions":sessions})["decisions"].iloc[0]
    assert row.detected_rate==row.false_alarm_rate==1 and row.accuracy<1


def test_replayed_goals_routes_and_pages(fixture):
    raw = dict(fixture)
    for key in ("sessions","events","checks","matched","settlements"):
        raw[key] = pd.concat([raw[key],raw[key]], ignore_index=True)
    t = analysis(raw)
    assert t["check_items"].opportunities.sum()==18
    assert t["check_items"].missed.sum()==6
    assert t["matched_routes"].sessions_matched.sum()==7
    faq = t["material_views"].query("event_name=='FAQ_VIEWED'")
    assert faq.views.sum()==6 and faq.unique_session_materials.sum()==3
    private = t["material_views"].query("event_name=='MESSAGE_VIEWED'")
    assert private.views.sum()>0 and private.unique_session_materials.isna().all()


def test_medium_hints_and_temporal_order(result,fixture):
    hints = result["medium_hints"].set_index("hint_count")
    assert hints.sessions.to_dict()=={0:1,1:1,2:1}
    assert hints.score_mean.to_dict()=={0:0,1:80,2:100}
    assert hints.accuracy.to_dict()=={0:0,1:1,2:1}
    assert hints.investigation_mean.to_dict()=={0:0,1:20,2:40}
    assert result["hint_actions"].groupby("period").events.sum().to_dict()=={"AFTER_FIRST":2,"BEFORE_FIRST":2}
    events = fixture["events"].copy()
    events.loc[events.target_id.eq("HINT_2"),"target_id"] = None
    invalid = analysis({**fixture,"events":events})
    assert invalid["medium_hints"].sessions.sum()==2


def test_repeats_sorted_with_comparable_baselines(result,fixture):
    repeat = result["repeat_learning"].set_index(["baseline","attempt"])
    assert set(repeat.case_match)=={"SAME_CASE","DIFFERENT_CASE"}
    assert repeat.loc[("FIRST",3),"score_delta"]==100
    assert repeat.loc[("PREVIOUS",3),"score_delta"]==20
    assert repeat.loc[("PREVIOUS",3),"material_views_delta"]==2
    assert repeat.loc[("FIRST",3),"hint_count_delta"]==2
    s = fixture["sessions"].sample(frac=1,random_state=42)
    rows = s.sid.isin([UUID(int=101),UUID(int=102)])
    s.loc[rows,"completed_at"] = s.loc[rows,"completed_at"].max()
    pd.testing.assert_frame_equal(analysis({**fixture,"sessions":s})["repeat_learning"],result["repeat_learning"])
    s.loc[s.sid.eq(UUID(int=103)),"evaluation_version"] = "other"
    assert analysis({**fixture,"sessions":s})["repeat_coverage"].iloc[0].followups==1


def test_safe_normal_and_unavailable_values(result,fixture):
    safe = result["safe_responses"]
    normal = safe[safe.response_action.isin(["CONTINUE_OFFICIAL","CONTINUE_VERIFIED_WORK"])]
    assert normal.known.sum()==2 and normal.highest.eq(1).all()
    assert safe.loc[safe.evaluation_version.isna(),"highest_rate"].isna().all()
    assert result["virtual_rewards"].iloc[0].known_virtual_total==100
    raw = {**fixture,"sessions":fixture["sessions"].drop(columns=["participant","account_context"]),
           "settlements":fixture["settlements"].drop(columns="paid_amount")}
    t = analysis(raw)
    assert t["repeat_learning"].empty and set(t["record_context"].account_context)=={"UNAVAILABLE"}
    assert pd.isna(t["virtual_rewards"].iloc[0].known_virtual_total)


def test_exports_and_source_classification(result,tmp_path,monkeypatch):
    path = publish(result,tmp_path,"sample","SYNTHETIC","test",SAMPLE_NOW)
    forbidden = {"participant","sid","user_id","event_id","password","password_hash","login_id","nickname",
                 "reason","state_data","event_data","token","session_id"}
    for csv in (tmp_path/"csv/sample").glob("*.csv"):
        frame = pd.read_csv(csv)
        assert not forbidden.intersection(frame.columns)
        assert frame.data_source.eq("SYNTHETIC").all()
        assert "private-fixture-reason" not in csv.read_text(encoding="utf-8-sig")
    assert "private-fixture-reason" not in path.read_text(encoding="utf-8")
    for source in ("learner","manual","automated"):
        with pytest.raises(SystemExit):
            main.main(["--mode","db","--source",source])
    monkeypatch.setenv("PGUSER","postgres")
    with pytest.raises(ValueError),connection():
        pytest.fail("Unexpected connection")


@pytest.mark.parametrize(("source","label"),[("learner","학습자"),("manual","개발/수동"),("automated","자동화"),("unknown","미확인")])
def test_db_provenance_uses_declared_cohort(source,label,fixture,tmp_path,monkeypatch):
    cohort = tmp_path/"cohort.txt"
    selected = UUID(int=1)
    cohort.write_text(str(selected),encoding="utf-8")
    monkeypatch.setattr(main,"connection",lambda:nullcontext(None))
    def read(conn,scenario,since,until,ids):
        assert ids==[selected]
        return {k:v[v.sid.isin(ids)].copy() if "sid" in v else v.copy() for k,v in fixture.items()}
    monkeypatch.setattr(main,"extract",read)
    def capture(tables,root,mode,description,selection,now):
        assert mode=="db" and label in description
        assert tables["sessions"].iloc[0].sessions==1
    monkeypatch.setattr(main,"publish",capture)
    assert main.main(["--mode","db","--source",source,"--session-ids",str(cohort)])==0
