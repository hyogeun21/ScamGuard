"""Aggregate each fact table at its own grain. Export aggregates only."""
from datetime import timedelta

import numpy as np
import pandas as pd

from .db import seed_counts
from .learning import SPECIAL_TOOLS, learning_tables

EVENTS = ("MESSAGE_VIEWED","QUESTION_SELECTED","COMPUTER_PAGE_VIEWED","DETAIL_VIEWED",
          "OFFICIAL_INFO_VIEWED","PHONE_CALL_STARTED","PHONE_INQUIRY_SELECTED","NOTE_SAVED",
          "FAQ_VIEWED","NOTICE_VIEWED","HINT_USED","WORK_TASK_COMPLETED","SETTLEMENT_VIEWED","VIRTUAL_WITHDRAWAL_REQUESTED",*SPECIAL_TOOLS)
STATUSES = ("COMPLETED","ABANDONED","IN_PROGRESS")
WITHDRAWALS = ("AVAILABLE","MINIMUM_NOT_MET","DEPOSIT_REQUIRED")
SETTLEMENTS = ("PENDING","AVAILABLE","PAID","BLOCKED")
LABELS = ("NORMAL","SCAM")


def ratio(n,d):
    return n/d if d else np.nan


def groups(frame, columns):
    yield "all","ALL",frame
    for col in columns:
        for value,part in frame.groupby(col,dropna=False,observed=True):
            yield col,value,part


def unique(frame, keys):
    result = frame.drop_duplicates()
    if result.duplicated(keys).any():
        raise ValueError("기본키가 같은 행의 내용이 다릅니다: "+", ".join(keys))
    return result


def distribution(series, categories, column):
    counts = series.fillna("UNKNOWN").value_counts()
    keys = list(dict.fromkeys([*categories,*sorted(counts.index)]))
    return pd.DataFrame([{column:k,"count":int(counts.get(k,0)),"share":ratio(counts.get(k,0),len(series))}
                         for k in keys],columns=[column,"count","share"])


def session_tables(s, now, stale_hours):
    rows = []
    durations = (s.completed_at-s.started_at).dt.total_seconds()/60
    cutoff = now.to_pydatetime() - timedelta(hours=stale_hours)
    for scope,value,g in groups(s,["scenario","difficulty"]):
        complete = g.status.eq("COMPLETED")
        minutes = durations.loc[g.index][complete & durations.loc[g.index].ge(0)]
        stale = g.status.eq("IN_PROGRESS") & g.started_at.le(cutoff)
        rows.append(dict(scope=scope,group=value,sessions=len(g),completed=int(complete.sum()),
                         abandoned=int(g.status.eq("ABANDONED").sum()),in_progress=int(g.status.eq("IN_PROGRESS").sum()),
                         completion_rate=ratio(complete.sum(),len(g)),long_open=int(stale.sum()),duration_n=minutes.count(),
                         mean_minutes=minutes.mean(),median_minutes=minutes.median()))
    start = s.started_at.dt.tz_convert("Asia/Seoul").dt.date.value_counts()
    end = s.loc[s.status.eq("COMPLETED"),"completed_at"].dt.tz_convert("Asia/Seoul").dt.date.value_counts()
    trends = pd.concat([start.rename("started"),end.rename("completed")],axis=1).fillna(0).astype(int)
    return {"sessions":pd.DataFrame(rows),"daily":trends.sort_index().rename_axis("date").reset_index()}


def score_tables(e):
    rows = []
    for scope,value,g in groups(e,["scenario","difficulty","case_type","content_version","evaluation_version"]):
        x = g.score
        rows.append(dict(scope=scope,group=value,n=len(x),mean=x.mean(),median=x.median(),std_sample=x.std(),
                         minimum=x.min(),maximum=x.max(),judgment_mean=g.judgment_points.mean(),
                         investigation_mean=g.investigation_points.mean(),response_mean=g.response_points.mean(),
                         judgment_n=g.judgment_points.count(),investigation_n=g.investigation_points.count(),
                         response_n=g.response_points.count()))
    bands = pd.cut(e.score,[-1,19,39,59,79,100],labels=["0–19","20–39","40–59","60–79","80–100"])
    return {"scores":pd.DataFrame(rows),"score_bands":bands.value_counts(sort=False).rename_axis("band").reset_index(name="count")}


def decision_tables(d):
    rows = []
    for scope,value,g in groups(d,["scenario","difficulty","case_type","content_version","evaluation_version"]):
        actual,chosen = g.case_type,g.judgment
        tp = (actual.eq("SCAM") & chosen.eq("SCAM")).sum()
        fp = (actual.eq("NORMAL") & chosen.eq("SCAM")).sum()
        fn = (actual.eq("SCAM") & chosen.eq("NORMAL")).sum()
        tn = (actual.eq("NORMAL") & chosen.eq("NORMAL")).sum()
        rows.append(dict(scope=scope,group=value,n=len(g),tp=tp,fp=fp,fn=fn,tn=tn,accuracy=ratio(tp+tn,len(g)),
                         actual_scam=tp+fn,actual_normal=tn+fp,detected_rate=ratio(tp,tp+fn),
                         false_alarm_rate=ratio(fp,tn+fp),miss_rate=ratio(fn,tp+fn),
                         precision=ratio(tp,tp+fp),recall=ratio(tp,tp+fn),f1=ratio(2*tp,2*tp+fp+fn)))
    responses = d.groupby(["scenario","response_action"],dropna=False).size().reset_index(name="selections")
    responses["share"] = responses.selections/responses.groupby("scenario").selections.transform("sum")
    score_dist = d.groupby(["scenario","response_action","response_points"],dropna=False).size().reset_index(name="count")
    decision_response = []
    for (sc,correct),g in d.groupby(["scenario","is_correct"]):
        known = g.dropna(subset=["best_response","response_points"])
        less = (known.response_points<known.best_response).sum()
        decision_response.append([sc,correct,len(g),len(known),known.response_points.mean(),less,ratio(less,len(known))])
    return {"decisions":pd.DataFrame(rows),"responses":responses,"response_scores":score_dist,
            "decision_response":pd.DataFrame(decision_response,columns=["scenario","correct","decisions","known_scores",
                                                                         "mean_response","below_max","below_max_rate"])}


def analysis(raw, scenario=None, now=None, stale_hours=24):
    now = pd.Timestamp.now(tz="UTC") if now is None else now
    s = unique(raw["sessions"],["sid"]).copy()
    for k in ("started_at","completed_at"):
        s[k] = pd.to_datetime(s[k],utc=True,errors="coerce")
    for k in ("score","judgment_points","investigation_points","response_points","best_response","rule_response_points"):
        s[k] = pd.to_numeric(s[k],errors="coerce").astype(float)
    if "participant" not in s:
        s["participant"] = pd.NA
    if "account_context" not in s:
        s["account_context"] = "UNAVAILABLE"
    valid_d = s.judgment.isin(LABELS) & s.case_type.isin(LABELS)
    s["is_correct"] = s.judgment.eq(s.case_type)
    complete = s.status.eq("COMPLETED")
    e = s[complete & s.score.notna()]
    d = s[complete & valid_d]
    out = {**session_tables(s,now,stale_hours),**score_tables(e),**decision_tables(d)}

    inv = raw["inventory"].copy()
    inv["inactive_cases"] = inv.total_cases-inv.active_cases
    # The reader view omits scenario.is_active. An empty candidate set is conclusive.
    inv["allocatable_cases"] = inv.allocation_candidates.astype("Int64").where(inv.allocation_candidates.eq(0))
    out["case_inventory"] = inv
    if "catalog_revisions" in raw:
        out["catalog_revisions"] = raw["catalog_revisions"].copy()
    dims = ["scenario","case_type","difficulty","company"]
    companies = raw.get("case_companies",inv.loc[inv.level.eq(0),dims+["total_cases","active_cases"]])
    comparison = seed_counts(scenario).merge(companies,
                                             on=dims,how="outer",validate="one_to_one")
    for col in ("seed_cases","total_cases","active_cases"):
        comparison[col] = comparison[col].fillna(0).astype(int)
    comparison["catalogue_minus_seed"] = comparison.total_cases-comparison.seed_cases
    out["seed_comparison"] = comparison

    events = unique(raw["events"],["event_id"]).merge(s[["sid","scenario"]],on="sid",validate="many_to_one")
    names = list(dict.fromkeys([*EVENTS,*sorted(events.event_name.dropna().unique())]))
    behavior = []
    for name in names:
        g = events[events.event_name.eq(name)]
        n = g.sid.nunique()
        behavior.append([name,len(g),n,ratio(len(g),len(s)),ratio(n,len(s)),g.groupby("sid").sequence_no.min().median()])
    out["behavior"] = pd.DataFrame(behavior,columns=["event_name","events","sessions","per_session","session_rate","median_first_sequence"])
    ordered = events.sort_values(["sid","sequence_no"])
    transitions = ordered.assign(next_event=ordered.groupby("sid").event_name.shift(-1))
    out["transitions"] = transitions.groupby(["event_name","next_event"]).size().reset_index(name="count")

    checks = unique(raw["checks"],["sid","event_name","target"]).merge(
        e[["sid","case_id","scenario","difficulty","content_version","evaluation_version"]],on="sid",validate="many_to_one")
    valid_checks = checks.dropna(subset=["completed","target","event_name"]).copy()
    legacy_goals = valid_checks.loc[valid_checks.event_name.ne("GOAL"),"sid"]
    s["record_generation"] = "UNKNOWN"
    s.loc[s.sid.isin(legacy_goals),"record_generation"] = "LEGACY_EVALUATION_FORMAT"
    s.loc[s.content_version.eq("2.0"),"record_generation"] = "V2_CONTENT"
    valid_checks["missed"] = valid_checks.completed.eq(False).astype(int)
    def check_stats(keys):
        agg = valid_checks.groupby(keys,dropna=False).agg(opportunities=("sid","size"),missed=("missed","sum")).reset_index()
        agg["miss_rate"] = agg.missed/agg.opportunities
        agg["completed_rate"] = 1-agg.miss_rate
        return agg
    check_scope = ["scenario","difficulty","content_version","evaluation_version","case_id"]
    out["case_checks"] = check_stats(check_scope)
    item_key = [*check_scope,"event_name","target"]
    labels = valid_checks.groupby(item_key,dropna=False).agg(
        title=("title","first"),min_points=("points","min"),max_points=("points","max")).reset_index()
    out["check_items"] = check_stats(item_key).merge(labels,on=item_key,validate="one_to_one").sort_values("miss_rate",ascending=False)
    achieved = valid_checks[valid_checks.completed.eq(True) & valid_checks.event_name.eq("GOAL")]
    routes = raw["matched"].drop_duplicates().merge(
        achieved[["sid","target",*check_scope]].rename(columns={"target":"goal_id"}),
        on=["sid","goal_id"],validate="many_to_one")
    out["matched_routes"] = routes.groupby([*check_scope,"goal_id","event_name","target"],
        dropna=False).size().reset_index(name="sessions_matched")
    out["missed_types"] = check_stats(["scenario","evaluation_version","event_name"])
    related = d.dropna(subset=["investigation_points"])
    out["investigation_decision"] = related.groupby(["scenario","investigation_points"]).agg(
        decisions=("sid","size"),accuracy=("is_correct","mean")).reset_index()

    side = events[events.scenario.eq("SIDE")]
    tasks = side[side.event_name.eq("WORK_TASK_COMPLETED")].copy()
    tasks["task_type"] = tasks.task_type.fillna("UNKNOWN")
    task_rows = []
    for kind in sorted(set(tasks.task_type)|{"PRODUCT","DOCUMENT","ALL"}):
        part = tasks if kind=="ALL" else tasks[tasks.task_type.eq(kind)]
        known = part.correct.dropna()
        correct = known.eq(True).sum()
        task_rows.append([kind,len(part),len(known),correct,len(known)-correct,ratio(correct,len(known)),ratio(len(known)-correct,len(known))])
    out["side_tasks"] = pd.DataFrame(task_rows,columns=["task_type","reviews","known","correct","incorrect","accuracy","error_rate"])
    out["side_selections"] = distribution(tasks.selection,["NORMAL","ERROR"],"selection")
    settlements = unique(raw["settlements"],["sid","settlement_id"])
    out["settlements"] = distribution(settlements.loc[settlements.sid.isin(s.loc[s.scenario.eq("SIDE"),"sid"]),"settlement_status"],
                                      SETTLEMENTS,"status")
    out["withdrawals"] = distribution(side.loc[side.event_name.eq("VIRTUAL_WITHDRAWAL_REQUESTED"),"withdrawal"],WITHDRAWALS,"result")
    done = e[e.status.eq("COMPLETED")]
    feedback = distribution(done.feedback_source.fillna("NOT_GENERATED"),["AI","FALLBACK","NOT_GENERATED"],"source")
    generated = done.feedback_source.notna().sum()
    feedback["share_of_generated"] = [ratio(n,generated) if k!="NOT_GENERATED" else np.nan for k,n in zip(feedback.source,feedback["count"])]
    out["feedback"] = feedback
    out["feedback_coverage"] = pd.DataFrame([dict(evaluated_completed=len(done),generated=generated,
        not_generated=len(done)-generated,generation_rate=ratio(generated,len(done)))])
    issues = {
        "sessions_without_evaluation":int(s.score.isna().sum()),"sessions_without_valid_decision":int((~valid_d).sum()),
        "unknown_session_status":int((~s.status.isin(STATUSES)).sum()),
        "completed_missing_or_invalid_duration":int((s.status.eq("COMPLETED") & (s.completed_at.isna()|s.started_at.isna()|(s.completed_at<s.started_at))).sum()),
        "duplicate_event_rows_removed":len(raw["events"])-len(unique(raw["events"],["event_id"])),
        "unknown_task_correctness":int(tasks.correct.isna().sum()),
        "evaluations_outside_completed":int((~complete & s.score.notna()).sum()),
        "decisions_outside_completed":int((~complete & valid_d).sum()),"excluded_invalid_checks":len(checks)-len(valid_checks),
        "decision_differs_from_recorded_evaluation":int((valid_d & s.decision_correct.notna() & s.decision_correct.ne(s.is_correct)).sum()),
        "missing_component_scores":int(e[["judgment_points","investigation_points","response_points"]].isna().any(axis=1).sum()),
    }
    out.update(learning_tables(s, events, valid_checks, settlements))
    issues.update(missing_evaluation_version=int(e.evaluation_version.isna().sum()),
                  missing_content_version=int(s.content_version.isna().sum()),
                  unclassifiable_hints=int((s.difficulty.eq("MEDIUM") & s.content_version.eq("2.0") & s.hint_count.isna()).sum()),
                  duplicate_session_rows_removed=len(raw["sessions"])-len(s),
                  duplicate_goal_rows_removed=len(raw["checks"])-len(unique(raw["checks"],["sid","event_name","target"])))
    out["quality"] = pd.DataFrame(issues.items(),columns=["indicator","count"])
    return out
